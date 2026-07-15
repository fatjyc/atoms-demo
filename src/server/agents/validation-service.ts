import { executeAgent } from "./agent-executor";
import { getInternalRunTasks, getInternalTaskForStep } from "./collaboration-repository";
import {
    completeCollaborationTask,
    failCollaborationTask,
    publishRunSummary,
    recordRepairActivity,
    recordValidationActivity,
    startCollaborationTask
} from "./collaboration-hooks";
import { validateGeneratedFileSet, validatePatchSetAgainstFiles } from "./file-protocol";
import { publicAgentError } from "./public-error";
import type { FileSet, PatchSet, QAReport, ValidationResult } from "./schemas";
import {
    beginRepair,
    completeRepairAndRequestValidation,
    completeRunFromQa,
    failRepairAndRun,
    failRunWithEvent,
    failQaAndRun,
    getLatestArtifact,
    getRun,
    getRunSteps,
    listRunEvents,
    recordValidationAndStartQa
} from "./run-repository";

export type QualityGateResult =
    | { status: "completed"; detail: string; snapshotId: string }
    | { status: "repair"; detail: string; repairStepId: string; attempt: number }
    | { status: "failed" | "cancelled"; detail: string };

export type RepairResult =
    | { status: "awaiting_validation"; detail: string; attempt: number }
    | { status: "failed" | "cancelled"; detail: string };

function parseLatestArtifact<T>(runId: string, kind: "file_set" | "validation" | "qa_report") {
    const artifact = getLatestArtifact(runId, kind);
    if (!artifact) throw new Error(`找不到 ${kind} Artifact`);
    return JSON.parse(artifact.contentJson) as T;
}

function applyPatchSet(fileSet: FileSet, patchSet: PatchSet): FileSet {
    validatePatchSetAgainstFiles(patchSet, fileSet.files);
    const files = new Map(fileSet.files.map((file) => [file.path, file.content]));
    for (const change of patchSet.changes) {
        if (change.operation === "delete") files.delete(change.path);
        else if (typeof change.content === "string") files.set(change.path, change.content);
    }
    return validateGeneratedFileSet({
        ...fileSet,
        files: Array.from(files, ([path, content]) => ({ path, content })),
        changedFiles: patchSet.changes.map((change) => change.path),
        implementationSummary: patchSet.summary
    });
}

export function persistValidation(runId: string, validation: ValidationResult) {
    const run = getRun(runId);
    if (!run || run.status !== "validating") throw new Error("Run 当前不接受验证结果");
    const qaStep = getRunSteps(runId).find((step) => step.agent === "qa" && step.status === "queued");
    if (!qaStep) throw new Error("找不到 QA Step");
    if (!recordValidationAndStartQa(runId, qaStep.id, validation, qaStep.sequence)) {
        throw new Error("验证结果已被其他请求处理");
    }
    startCollaborationTask(qaStep.id);
    recordValidationActivity(qaStep.id, validation);
    return { qaStepId: qaStep.id };
}

export async function executeQualityGate(runId: string): Promise<QualityGateResult> {
    const run = getRun(runId);
    if (!run) throw new Error("Run 不存在");
    if (run.status === "cancelled") return { status: "cancelled", detail: "运行已取消" };
    const qaStep = getRunSteps(runId).find((step) => step.agent === "qa" && step.status === "running");
    if (!qaStep) throw new Error("找不到正在执行的 QA Step");
    const fileSet = parseLatestArtifact<FileSet>(runId, "file_set");
    const validation = parseLatestArtifact<ValidationResult>(runId, "validation");
    const taskId = getInternalTaskForStep(qaStep.id)?.task.id;

    let report: QAReport;
    try {
        const result = await executeAgent<QAReport>("quality", {
            runId,
            runStepId: qaStep.id,
            taskId,
            prompt: run.request,
            context: { fileSet, validation }
        });
        report = result.data;
    } catch (error) {
        if (getRun(runId)?.status === "cancelled") return { status: "cancelled", detail: "运行已取消" };
        const message = publicAgentError(error, "QA 服务暂时不可用，请稍后重试");
        failCollaborationTask(qaStep.id, message);
        failRunWithEvent(runId, message, qaStep.id);
        return { status: "failed", detail: message };
    }
    if (getRun(runId)?.status === "cancelled") return { status: "cancelled", detail: "运行已取消" };

    if (validation.valid && report.verdict === "approve") {
        const completed = completeRunFromQa(runId, qaStep.id, report, fileSet.files, fileSet.implementationSummary);
        completeCollaborationTask({ runStepId: qaStep.id, summary: report.summary, artifactId: completed.qaArtifactId, artifactKind: "qa_report" });
        return { status: "completed", detail: report.summary, snapshotId: completed.snapshotId };
    }

    const repairCount = listRunEvents(runId).filter((event) => event.eventType === "repair.completed").length;
    if (report.verdict !== "repair" || repairCount >= 2) {
        const detail = report.summary || "自动修复次数已耗尽";
        failQaAndRun(runId, qaStep.id, report, detail);
        failCollaborationTask(qaStep.id, detail);
        return { status: "failed", detail };
    }

    const attempt = repairCount + 1;
    const repairStepId = beginRepair(runId, qaStep.id, report, attempt);
    recordRepairActivity(qaStep.id, attempt, "started", report.summary);
    return { status: "repair", detail: report.summary, repairStepId, attempt };
}

export async function executeRepair(runId: string): Promise<RepairResult> {
    const run = getRun(runId);
    if (!run) throw new Error("Run 不存在");
    if (run.status === "cancelled") return { status: "cancelled", detail: "运行已取消" };
    const repairStep = [...getRunSteps(runId)].reverse().find((step) => step.agent === "repair" && step.status === "running");
    if (!repairStep) throw new Error("找不到正在执行的 Repair Step");
    const fileSet = parseLatestArtifact<FileSet>(runId, "file_set");
    const validation = parseLatestArtifact<ValidationResult>(runId, "validation");
    const qaReport = parseLatestArtifact<QAReport>(runId, "qa_report");
    const attempt = listRunEvents(runId).filter((event) => event.eventType === "repair.started").length;
    const engineerTask = [...getInternalRunTasks(runId)].reverse().find((row) => row.task.role === "engineer");
    const qaStep = getRunSteps(runId).find((step) => step.agent === "qa");
    let patchSet: PatchSet | undefined;

    try {
        const result = await executeAgent<PatchSet>("repair", {
            runId,
            runStepId: repairStep.id,
            taskId: engineerTask?.task.id,
            prompt: run.request,
            context: { fileSet, validation, qaReport, attempt }
        });
        patchSet = result.data;
        if (getRun(runId)?.status === "cancelled") return { status: "cancelled", detail: "运行已取消" };
        const repairedFileSet = applyPatchSet(fileSet, patchSet);
        completeRepairAndRequestValidation(runId, repairStep.id, patchSet, repairedFileSet, repairedFileSet.files, attempt);
        if (qaStep) recordRepairActivity(qaStep.id, attempt, "completed", patchSet.summary, repairedFileSet);
        return { status: "awaiting_validation", detail: patchSet.summary, attempt };
    } catch (error) {
        if (getRun(runId)?.status === "cancelled") return { status: "cancelled", detail: "运行已取消" };
        const message = publicAgentError(error, "Repair 服务暂时不可用，请稍后重试");
        if (patchSet) failRepairAndRun(runId, repairStep.id, patchSet, message);
        else failRunWithEvent(runId, message, repairStep.id);
        if (qaStep) failCollaborationTask(qaStep.id, message);
        return { status: "failed", detail: message };
    }
}

export async function submitValidation(runId: string, validation: ValidationResult): Promise<void> {
    persistValidation(runId, validation);
    const quality = await executeQualityGate(runId);
    if (quality.status === "repair") {
        const repair = await executeRepair(runId);
        if (repair.status === "failed") await publishRunSummary(runId, "failed", repair.detail);
        return;
    }
    if (quality.status === "completed") await publishRunSummary(runId, "completed", quality.detail, quality.snapshotId);
    if (quality.status === "failed") await publishRunSummary(runId, "failed", quality.detail);
}

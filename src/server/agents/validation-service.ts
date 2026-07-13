import { patchSetSchema, qaReportSchema, type FileSet, type PatchSet, type ValidationResult } from "./schemas";
import { getConfiguredProvider } from "./providers";
import {
    appendRunEvent,
    completeRunWithSnapshot,
    createRepairStep,
    getLatestArtifact,
    getRun,
    getRunSteps,
    listRunEvents,
    saveArtifact,
    setRunStatus,
    setStepStatus
} from "./run-repository";

function parseFileSet(runId: string): FileSet {
    const artifact = getLatestArtifact(runId, "file_set");
    if (!artifact) throw new Error("找不到 Builder FileSet");
    return JSON.parse(artifact.contentJson) as FileSet;
}

function applyPatchSet(fileSet: FileSet, patchSet: PatchSet): FileSet {
    const files = new Map(fileSet.files.map((file) => [file.path, file.content]));
    for (const change of patchSet.changes) {
        if (change.operation === "delete") files.delete(change.path);
        else if (change.content !== undefined) files.set(change.path, change.content);
    }
    return {
        ...fileSet,
        files: Array.from(files, ([path, content]) => ({ path, content })),
        changedFiles: patchSet.changes.map((change) => change.path),
        implementationSummary: patchSet.summary
    };
}

export async function submitValidation(runId: string, validation: ValidationResult): Promise<void> {
    const run = getRun(runId);
    if (!run || run.status !== "validating") throw new Error("Run 当前不接受验证结果");
    const provider = getConfiguredProvider();
    const steps = getRunSteps(runId);
    const qaStep = steps.find((step) => step.agent === "qa" && step.status !== "completed");
    if (!qaStep) throw new Error("找不到 QA Step");
    const fileSet = parseFileSet(runId);

    saveArtifact(qaStep.id, "validation", validation);
    appendRunEvent(runId, "validation.completed", validation);
    setStepStatus(qaStep.id, "running");
    appendRunEvent(runId, "step.started", { stepId: qaStep.id, agent: "qa", sequence: qaStep.sequence });
    const qa = await provider.generateObject({
        task: "qa",
        schema: qaReportSchema,
        system: "根据真实 Sandpack 诊断决定通过、修复或拒绝。",
        prompt: run.request,
        context: { fileSet, validation }
    });
    const qaArtifactId = saveArtifact(qaStep.id, "qa_report", qa.data);

    if (validation.valid && qa.data.verdict === "approve") {
        setStepStatus(qaStep.id, "completed");
        appendRunEvent(runId, "step.completed", { stepId: qaStep.id, agent: "qa", artifactId: qaArtifactId });
        const snapshotId = completeRunWithSnapshot(runId, fileSet.files, fileSet.implementationSummary);
        setRunStatus(runId, "completed");
        appendRunEvent(runId, "snapshot.created", { snapshotId });
        appendRunEvent(runId, "run.completed", { snapshotId });
        return;
    }

    const repairCount = listRunEvents(runId).filter((event) => event.eventType === "repair.completed").length;
    if (qa.data.verdict !== "repair" || repairCount >= 2) {
        setStepStatus(qaStep.id, "failed");
        setRunStatus(runId, "failed");
        appendRunEvent(runId, "run.failed", { message: qa.data.summary || "自动修复次数已耗尽" });
        return;
    }

    setRunStatus(runId, "repairing");
    const repairStepId = createRepairStep(runId);
    setStepStatus(repairStepId, "running");
    appendRunEvent(runId, "repair.started", { stepId: repairStepId, attempt: repairCount + 1 });
    const repair = await provider.generateObject({
        task: "repair",
        schema: patchSetSchema,
        system: "根据诊断对文件进行最小修改，不重构无关代码。",
        prompt: run.request,
        context: { fileSet, validation, qaReport: qa.data }
    });
    const repairedFileSet = applyPatchSet(fileSet, repair.data);
    saveArtifact(repairStepId, "patch_set", repair.data);
    saveArtifact(repairStepId, "file_set", repairedFileSet);
    setStepStatus(repairStepId, "completed");
    appendRunEvent(runId, "repair.completed", { stepId: repairStepId, attempt: repairCount + 1, files: repairedFileSet.files });
    setRunStatus(runId, "validating");
    appendRunEvent(runId, "validation.requested", { files: repairedFileSet.files, attempt: repairCount + 1 });
}

import { patchSetSchema, qaReportSchema, type FileSet, type PatchSet, type ValidationResult } from "./schemas";
import { validateGeneratedFileSet, validatePatchSetAgainstFiles } from "./file-protocol";
import { getConfiguredProvider } from "./providers";
import { publicAgentError } from "./public-error";
import {
    addRunUsage,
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

function parseFileSet(runId: string): FileSet {
    const artifact = getLatestArtifact(runId, "file_set");
    if (!artifact) throw new Error("找不到 Builder FileSet");
    return JSON.parse(artifact.contentJson) as FileSet;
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

export async function submitValidation(runId: string, validation: ValidationResult): Promise<void> {
    const run = getRun(runId);
    if (!run || run.status !== "validating") throw new Error("Run 当前不接受验证结果");
    const provider = getConfiguredProvider();
    const steps = getRunSteps(runId);
    const qaStep = steps.find((step) => step.agent === "qa" && step.status === "queued");
    if (!qaStep) throw new Error("找不到 QA Step");
    const fileSet = parseFileSet(runId);

    if (!recordValidationAndStartQa(runId, qaStep.id, validation, qaStep.sequence)) {
        throw new Error("验证结果已被其他请求处理");
    }
    let qa;
    try {
        qa = await provider.generateObject({
            task: "qa",
            schema: qaReportSchema,
            system: "根据真实 Sandpack 诊断决定通过、修复或拒绝。",
            prompt: run.request,
            context: { fileSet, validation }
        });
    } catch (error) {
        if (getRun(runId)?.status === "cancelled") return;
        failRunWithEvent(runId, publicAgentError(error, "QA 服务暂时不可用，请稍后重试"), qaStep.id);
        return;
    }
    addRunUsage(runId, qa.inputTokens, qa.outputTokens);
    if (getRun(runId)?.status === "cancelled") return;

    if (validation.valid && qa.data.verdict === "approve") {
        completeRunFromQa(runId, qaStep.id, qa.data, fileSet.files, fileSet.implementationSummary);
        return;
    }

    const repairCount = listRunEvents(runId).filter((event) => event.eventType === "repair.completed").length;
    if (qa.data.verdict !== "repair" || repairCount >= 2) {
        failQaAndRun(runId, qaStep.id, qa.data, qa.data.summary || "自动修复次数已耗尽");
        return;
    }

    const repairStepId = beginRepair(runId, qaStep.id, qa.data, repairCount + 1);
    let repair;
    try {
        repair = await provider.generateObject({
            task: "repair",
            schema: patchSetSchema,
            system: "根据诊断对文件进行最小修改，不重构无关代码。",
            prompt: run.request,
            context: { fileSet, validation, qaReport: qa.data, attempt: repairCount + 1 }
        });
        addRunUsage(runId, repair.inputTokens, repair.outputTokens);
        if (getRun(runId)?.status === "cancelled") return;
        const repairedFileSet = applyPatchSet(fileSet, repair.data);
        completeRepairAndRequestValidation(runId, repairStepId, repair.data, repairedFileSet, repairedFileSet.files, repairCount + 1);
    } catch (error) {
        if (getRun(runId)?.status === "cancelled") return;
        const message = publicAgentError(error, "Repair 服务暂时不可用，请稍后重试");
        if (repair) failRepairAndRun(runId, repairStepId, repair.data, message);
        else failRunWithEvent(runId, message, repairStepId);
    }
}

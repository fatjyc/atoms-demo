import { executeAgent } from "./agent-executor";
import { getInternalTaskForStep } from "./collaboration-repository";
import { completeCollaborationTask, failCollaborationTask, startCollaborationTask } from "./collaboration-hooks";
import { parseStoredFiles, validateGeneratedFileSet } from "./file-protocol";
import { publicAgentError } from "./public-error";
import type { AppPlan, FileSet, ProductSpec } from "./schemas";
import {
    completeBuilderAndRequestValidation,
    completeStepWithArtifact,
    failRunWithEvent,
    getLatestArtifact,
    getProjectCurrentSnapshot,
    getRun,
    getRunSteps,
    startRunWithEvent,
    startStepWithEvent
} from "./run-repository";

export type RunStepExecutionResult = "continue" | "awaiting_validation";

function parseArtifact<T>(runId: string, kind: "product_spec" | "app_plan") {
    const artifact = getLatestArtifact(runId, kind);
    return artifact ? JSON.parse(artifact.contentJson) as T : undefined;
}

export async function executeRunStep(runId: string, stepId: string): Promise<RunStepExecutionResult> {
    const run = getRun(runId);
    if (!run) throw new Error("Run 不存在");
    const step = getRunSteps(runId).find((candidate) => candidate.id === stepId);
    if (!step) throw new Error("Run Step 不存在");
    if (step.status === "completed") return step.agent === "builder" ? "awaiting_validation" : "continue";
    if (step.status !== "queued") throw new Error(`Run Step 当前不能执行：${step.status}`);
    if (getRun(runId)?.status === "cancelled") return "continue";

    startStepWithEvent(runId, step.id, { stepId: step.id, agent: step.agent, sequence: step.sequence });
    const taskRow = getInternalTaskForStep(step.id);
    const handoffContext = startCollaborationTask(step.id);
    const snapshot = getProjectCurrentSnapshot(run.projectId);
    const currentFiles = snapshot ? parseStoredFiles(snapshot.filesJson) : undefined;
    const productSpec = parseArtifact<ProductSpec>(runId, "product_spec")
        ?? (snapshot ? parseArtifact<ProductSpec>(snapshot.runId, "product_spec") : undefined);
    const appPlan = parseArtifact<AppPlan>(runId, "app_plan")
        ?? (snapshot ? parseArtifact<AppPlan>(snapshot.runId, "app_plan") : undefined);
    const base = {
        runId,
        runStepId: step.id,
        taskId: taskRow?.task.id,
        prompt: run.request
    };

    if (step.agent === "planner") {
        const result = await executeAgent<ProductSpec>("product_spec", {
            ...base,
            context: handoffContext ?? { currentProductSpec: productSpec, currentFiles }
        });
        if (getRun(runId)?.status === "cancelled") return "continue";
        const artifactId = completeStepWithArtifact(runId, step.id, "product_spec", result.data, { stepId: step.id, agent: step.agent });
        completeCollaborationTask({ runStepId: step.id, summary: result.data.oneLineSummary, artifactId, artifactKind: "product_spec" });
        return "continue";
    }

    if (step.agent === "architect") {
        const result = await executeAgent<AppPlan>("architecture", {
            ...base,
            context: handoffContext ?? { productSpec, currentAppPlan: appPlan, currentFiles }
        });
        if (getRun(runId)?.status === "cancelled") return "continue";
        const artifactId = completeStepWithArtifact(runId, step.id, "app_plan", result.data, { stepId: step.id, agent: step.agent });
        completeCollaborationTask({ runStepId: step.id, summary: `已规划 ${result.data.componentPlan.length} 个组件`, artifactId, artifactKind: "app_plan" });
        return "continue";
    }

    if (step.agent === "builder") {
        const result = await executeAgent<FileSet>("engineering", {
            ...base,
            context: handoffContext ?? { productSpec, appPlan, currentFiles }
        });
        if (getRun(runId)?.status === "cancelled") return "continue";
        const fileSet = validateGeneratedFileSet(result.data);
        const artifactId = completeBuilderAndRequestValidation(runId, step.id, fileSet, { stepId: step.id, agent: step.agent }, fileSet.files);
        completeCollaborationTask({ runStepId: step.id, summary: fileSet.implementationSummary, artifactId, artifactKind: "file_set", fileSet });
        return "awaiting_validation";
    }

    throw new Error(`不支持直接执行的 Run Step：${step.agent}`);
}

export async function executeRun(runId: string): Promise<void> {
    const run = getRun(runId);
    if (!run) throw new Error("Run 不存在");
    if (run.status === "queued" || run.status === "awaiting_approval") {
        startRunWithEvent(runId, { runId, mode: run.mode, provider: run.provider, model: run.model });
    }

    let currentStepId: string | undefined;
    try {
        for (const step of getRunSteps(runId)) {
            if (getRun(runId)?.status === "cancelled") return;
            if (step.agent === "qa" || step.agent === "repair" || step.status === "completed") continue;
            currentStepId = step.id;
            if (await executeRunStep(runId, step.id) === "awaiting_validation") return;
        }
        throw new Error("Builder 未生成文件");
    } catch (error) {
        if (getRun(runId)?.status === "cancelled") return;
        const message = publicAgentError(error, "模型服务暂时不可用，请稍后重试");
        if (currentStepId) failCollaborationTask(currentStepId, message);
        failRunWithEvent(runId, message, currentStepId);
    }
}

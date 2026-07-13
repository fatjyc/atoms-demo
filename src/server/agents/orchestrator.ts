import { appPlanSchema, fileSetSchema, productSpecSchema, type AppPlan, type FileSet, type ProductSpec } from "./schemas";
import { getConfiguredProvider } from "./providers";
import { appendRunEvent, getProjectCurrentSnapshot, getRun, getRunSteps, saveArtifact, setRunStatus, setStepStatus } from "./run-repository";

const instructions = {
    planner: "将用户需求整理为小而完整的产品规格，不生成代码。",
    architect: "根据产品规格设计精简的前端 React 应用结构。",
    builder: "生成符合文件协议、可以在 Sandpack 中运行的 React TypeScript 文件。存在当前文件时只修改完成需求所需的最小文件集合。",
    qa: "根据产品规格、文件集和真实运行诊断判断是否满足核心验收标准。"
};

export async function executeRun(runId: string): Promise<void> {
    const run = getRun(runId);
    if (!run) throw new Error("Run 不存在");
    const provider = getConfiguredProvider();
    const steps = getRunSteps(runId);
    let productSpec: ProductSpec | undefined;
    let appPlan: AppPlan | undefined;
    let fileSet: FileSet | undefined;
    const currentSnapshot = getProjectCurrentSnapshot(run.projectId);
    const currentFiles = currentSnapshot ? JSON.parse(currentSnapshot.filesJson) as Array<{ path: string; content: string }> : undefined;

    setRunStatus(runId, "running");
    appendRunEvent(runId, "run.started", { runId, mode: run.mode, provider: provider.name, model: provider.model });

    try {
        for (const step of steps) {
            if (getRun(runId)?.status === "cancelled") return;
            setStepStatus(step.id, "running");
            appendRunEvent(runId, "step.started", { stepId: step.id, agent: step.agent, sequence: step.sequence });

            if (step.agent === "planner") {
                const result = await provider.generateObject({ task: "planner", schema: productSpecSchema, system: instructions.planner, prompt: run.request, context: { currentFiles } });
                productSpec = result.data;
                const artifactId = saveArtifact(step.id, "product_spec", productSpec);
                setStepStatus(step.id, "completed");
                appendRunEvent(runId, "step.completed", { stepId: step.id, agent: step.agent, artifactId });
            } else if (step.agent === "architect") {
                const result = await provider.generateObject({ task: "architect", schema: appPlanSchema, system: instructions.architect, prompt: run.request, context: productSpec });
                appPlan = result.data;
                const artifactId = saveArtifact(step.id, "app_plan", appPlan);
                setStepStatus(step.id, "completed");
                appendRunEvent(runId, "step.completed", { stepId: step.id, agent: step.agent, artifactId });
            } else if (step.agent === "builder") {
                const result = await provider.generateObject({ task: "builder", schema: fileSetSchema, system: instructions.builder, prompt: run.request, context: { productSpec, appPlan, currentFiles } });
                fileSet = result.data;
                const artifactId = saveArtifact(step.id, "file_set", fileSet);
                setStepStatus(step.id, "completed");
                appendRunEvent(runId, "step.completed", { stepId: step.id, agent: step.agent, artifactId });
                setRunStatus(runId, "validating");
                appendRunEvent(runId, "validation.requested", { files: fileSet.files, attempt: 0 });
                return;
            }
        }
        throw new Error("Builder 未生成文件");
    } catch (error) {
        const message = error instanceof Error ? error.message : "Agent 运行失败";
        setRunStatus(runId, "failed");
        appendRunEvent(runId, "run.failed", { message });
    }
}

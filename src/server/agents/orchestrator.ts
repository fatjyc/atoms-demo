import { appPlanSchema, fileSetSchema, productSpecSchema, type AppPlan, type FileSet, type ProductSpec } from "./schemas";
import { parseStoredFiles, validateGeneratedFileSet } from "./file-protocol";
import { getConfiguredProvider } from "./providers";
import { publicAgentError } from "./public-error";
import {
    addRunUsage,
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

const instructions = {
    planner: "将用户需求整理为小而完整的产品规格，不生成代码。",
    architect: "根据产品规格设计精简的前端 React 应用结构。",
    builder: "生成符合文件协议、可以在 Sandpack 中运行的 React TypeScript 文件。必须提供 /App.tsx，不能使用白名单之外的依赖，并通过状态管理与 onClick、onChange 或 onSubmit 等事件实现至少一个可见状态变化。存在当前文件时只修改完成需求所需的最小文件集合。",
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
    let currentStepId: string | undefined;
    const currentSnapshot = getProjectCurrentSnapshot(run.projectId);
    const currentFiles = currentSnapshot ? parseStoredFiles(currentSnapshot.filesJson) : undefined;
    const currentProductSpec = currentSnapshot
        ? getLatestArtifact(currentSnapshot.runId, "product_spec")?.contentJson
        : undefined;
    const currentAppPlan = currentSnapshot
        ? getLatestArtifact(currentSnapshot.runId, "app_plan")?.contentJson
        : undefined;
    const parsedCurrentProductSpec = currentProductSpec ? JSON.parse(currentProductSpec) as unknown : undefined;
    const parsedCurrentAppPlan = currentAppPlan ? JSON.parse(currentAppPlan) as unknown : undefined;

    startRunWithEvent(runId, { runId, mode: run.mode, provider: provider.name, model: provider.model });

    try {
        for (const step of steps) {
            if (getRun(runId)?.status === "cancelled") return;
            currentStepId = step.id;
            startStepWithEvent(runId, step.id, { stepId: step.id, agent: step.agent, sequence: step.sequence });

            if (step.agent === "planner") {
                const result = await provider.generateObject({
                    task: "planner",
                    schema: productSpecSchema,
                    system: instructions.planner,
                    prompt: run.request,
                    context: { currentProductSpec: parsedCurrentProductSpec, currentFiles }
                });
                addRunUsage(runId, result.inputTokens, result.outputTokens);
                if (getRun(runId)?.status === "cancelled") return;
                productSpec = result.data;
                completeStepWithArtifact(runId, step.id, "product_spec", productSpec, { stepId: step.id, agent: step.agent });
            } else if (step.agent === "architect") {
                const result = await provider.generateObject({
                    task: "architect",
                    schema: appPlanSchema,
                    system: instructions.architect,
                    prompt: run.request,
                    context: {
                        productSpec: productSpec ?? parsedCurrentProductSpec,
                        currentAppPlan: parsedCurrentAppPlan,
                        currentFiles
                    }
                });
                addRunUsage(runId, result.inputTokens, result.outputTokens);
                if (getRun(runId)?.status === "cancelled") return;
                appPlan = result.data;
                completeStepWithArtifact(runId, step.id, "app_plan", appPlan, { stepId: step.id, agent: step.agent });
            } else if (step.agent === "builder") {
                const result = await provider.generateObject({
                    task: "builder",
                    schema: fileSetSchema,
                    system: instructions.builder,
                    prompt: run.request,
                    context: {
                        productSpec: productSpec ?? parsedCurrentProductSpec,
                        appPlan: appPlan ?? parsedCurrentAppPlan,
                        currentFiles
                    }
                });
                addRunUsage(runId, result.inputTokens, result.outputTokens);
                if (getRun(runId)?.status === "cancelled") return;
                fileSet = validateGeneratedFileSet(result.data);
                completeBuilderAndRequestValidation(runId, step.id, fileSet, { stepId: step.id, agent: step.agent }, fileSet.files);
                return;
            }
        }
        throw new Error("Builder 未生成文件");
    } catch (error) {
        if (getRun(runId)?.status === "cancelled") return;
        const message = publicAgentError(error, "模型服务暂时不可用，请稍后重试");
        failRunWithEvent(runId, message, currentStepId);
    }
}

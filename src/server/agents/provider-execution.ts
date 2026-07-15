import type { GenerateObjectRequest, ModelProvider } from "./providers/types";
import { recordProviderCall, reserveProviderCall } from "./run-repository";

export async function generateObjectForRun<T>(input: {
    runId: string;
    runStepId?: string;
    agentTaskId?: string;
    provider: ModelProvider;
    request: GenerateObjectRequest<T>;
}) {
    reserveProviderCall(input.runId, input.request.task);
    const startedAt = Date.now();
    try {
        const result = await input.provider.generateObject(input.request);
        const usage = recordProviderCall({
            runId: input.runId,
            runStepId: input.runStepId,
            agentTaskId: input.agentTaskId,
            task: input.request.task,
            provider: result.provider,
            model: result.model,
            durationMs: Date.now() - startedAt,
            inputTokens: result.inputTokens,
            outputTokens: result.outputTokens
        });
        if (usage.totalTokens > usage.maxTokens) throw new Error(`Run Token 用量超过上限（${usage.maxTokens}）`);
        return result;
    } catch (error) {
        if (!(error instanceof Error && error.message.startsWith("Run Token 用量超过上限"))) {
            recordProviderCall({
                runId: input.runId,
                runStepId: input.runStepId,
                agentTaskId: input.agentTaskId,
                task: input.request.task,
                provider: input.provider.name,
                model: input.provider.model,
                durationMs: Date.now() - startedAt,
                failed: true
            });
        }
        throw error;
    }
}

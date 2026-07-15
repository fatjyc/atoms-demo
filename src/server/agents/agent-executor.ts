import type { DevelopmentAgentRole } from "@/shared/agent-collaboration";
import { getAgentDefinition, type AgentDefinitionKey } from "./agent-registry";
import { getAgentTraceSink, traceSafely } from "./agent-tracing";
import { generateObjectForRun } from "./provider-execution";
import { getConfiguredProviderForRole } from "./providers";

export interface AgentExecutionContext {
    runId: string;
    taskId?: string;
    runStepId?: string;
    prompt: string;
    context?: unknown;
}

export interface AgentExecutionResult<T> {
    data: T;
    provider: string;
    model: string;
    inputTokens?: number;
    outputTokens?: number;
}

export async function executeAgent<T>(key: AgentDefinitionKey, input: AgentExecutionContext): Promise<AgentExecutionResult<T>> {
    const definition = getAgentDefinition<T>(key);
    const provider = getConfiguredProviderForRole(definition.role as DevelopmentAgentRole);
    const trace = getAgentTraceSink();
    await traceSafely(() => trace.startNode({
        runId: input.runId,
        node: key,
        taskId: input.taskId,
        role: definition.role,
        payload: { provider: provider.name, model: provider.model, schema: definition.key }
    }));
    try {
        const result = await generateObjectForRun({
            runId: input.runId,
            runStepId: input.runStepId,
            agentTaskId: input.taskId,
            provider,
            request: {
                task: definition.task,
                schema: definition.schema,
                system: definition.system,
                prompt: input.prompt,
                context: definition.buildContext(input.context)
            }
        });
        await traceSafely(() => trace.endNode({
            runId: input.runId,
            node: key,
            taskId: input.taskId,
            output: { provider: result.provider, model: result.model, inputTokens: result.inputTokens, outputTokens: result.outputTokens }
        }));
        return result;
    } catch (error) {
        await traceSafely(() => trace.endNode({ runId: input.runId, node: key, taskId: input.taskId, error: error instanceof Error ? error.message : "Agent 调用失败" }));
        throw error;
    }
}

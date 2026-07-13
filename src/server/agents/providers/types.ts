import type { z } from "zod";

export type ProviderName = "openai" | "anthropic" | "mock";
export type AgentTask = "planner" | "architect" | "builder" | "qa" | "repair";

export interface GenerateObjectRequest<T> {
    task: AgentTask;
    schema: z.ZodType<T>;
    system: string;
    prompt: string;
    context?: unknown;
}

export interface ModelResult<T> {
    data: T;
    provider: ProviderName;
    model: string;
    inputTokens?: number;
    outputTokens?: number;
}

export interface ModelProvider {
    readonly name: ProviderName;
    readonly model: string;
    generateObject<T>(request: GenerateObjectRequest<T>): Promise<ModelResult<T>>;
}

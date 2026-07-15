import { AnthropicProvider } from "./anthropic";
import { MockProvider } from "./mock";
import { OpenAIProvider } from "./openai";
import type { ModelProvider, ProviderName } from "./types";

function createProvider(provider: ProviderName, model?: string): ModelProvider {
    if (provider === "mock") return new MockProvider(model);
    if (provider === "openai") return new OpenAIProvider(process.env.OPENAI_API_KEY, model || process.env.OPENAI_MODEL || "gpt-5.6");
    if (provider === "anthropic") return new AnthropicProvider(process.env.ANTHROPIC_API_KEY, model || process.env.ANTHROPIC_MODEL);
    throw new Error(`不支持的 AI_PROVIDER：${provider}`);
}

export function getConfiguredProvider(): ModelProvider {
    return createProvider((process.env.AI_PROVIDER ?? "mock") as ProviderName);
}

const roleEnvironmentKeys = {
    leader: "LEADER",
    product: "PRODUCT",
    architect: "ARCHITECT",
    engineer: "ENGINEER",
    quality: "QUALITY"
} as const;

export function getConfiguredProviderForRole(role: keyof typeof roleEnvironmentKeys): ModelProvider {
    const prefix = roleEnvironmentKeys[role];
    const providerValue = process.env[`AGENT_${prefix}_PROVIDER`]?.trim() || process.env.AI_PROVIDER?.trim() || "mock";
    if (!(["mock", "openai", "anthropic"] as const).includes(providerValue as ProviderName)) {
        throw new Error(`不支持的 ${role} Agent Provider：${providerValue}`);
    }
    return createProvider(providerValue as ProviderName, process.env[`AGENT_${prefix}_MODEL`]?.trim() || undefined);
}

export type { ModelProvider, ProviderName } from "./types";

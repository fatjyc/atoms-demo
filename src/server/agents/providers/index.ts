import { AnthropicProvider } from "./anthropic";
import { MockProvider } from "./mock";
import { OpenAIProvider } from "./openai";
import type { ModelProvider, ProviderName } from "./types";

export function getConfiguredProvider(): ModelProvider {
    const provider = (process.env.AI_PROVIDER ?? "mock") as ProviderName;
    if (provider === "mock") return new MockProvider();
    if (provider === "openai") return new OpenAIProvider();
    if (provider === "anthropic") return new AnthropicProvider();
    throw new Error(`不支持的 AI_PROVIDER：${provider}`);
}

export type { ModelProvider, ProviderName } from "./types";

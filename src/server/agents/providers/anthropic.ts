import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { resolveProviderBaseUrl } from "./base-url";
import { buildProviderPrompt } from "./prompt";
import type { GenerateObjectRequest, ModelProvider, ModelResult } from "./types";

export class AnthropicProvider implements ModelProvider {
    readonly name = "anthropic" as const;
    readonly model: string;
    private readonly client: Anthropic;

    constructor(apiKey = process.env.ANTHROPIC_API_KEY, model = process.env.ANTHROPIC_MODEL, baseURL?: string) {
        if (!apiKey) throw new Error("缺少 ANTHROPIC_API_KEY");
        if (!model) throw new Error("缺少 ANTHROPIC_MODEL");
        this.client = new Anthropic({
            apiKey,
            baseURL: resolveProviderBaseUrl(baseURL, process.env.ANTHROPIC_BASE_URL, process.env.AI_BASE_URL, process.env.BASE_URL)
        });
        this.model = model;
    }

    async generateObject<T>(request: GenerateObjectRequest<T>): Promise<ModelResult<T>> {
        const message = await this.client.messages.parse({
            model: this.model,
            max_tokens: 8192,
            system: request.system,
            messages: [{ role: "user", content: buildProviderPrompt(request) }],
            output_config: {
                format: zodOutputFormat(request.schema)
            }
        });

        if (!message.parsed_output) throw new Error("Anthropic 未返回符合 Schema 的结构化结果");
        return {
            data: message.parsed_output,
            provider: this.name,
            model: this.model,
            inputTokens: message.usage.input_tokens,
            outputTokens: message.usage.output_tokens
        };
    }
}

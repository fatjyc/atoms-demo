import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { resolveProviderBaseUrl } from "./base-url";
import { buildProviderPrompt } from "./prompt";
import type { GenerateObjectRequest, ModelProvider, ModelResult } from "./types";

export class OpenAIProvider implements ModelProvider {
    readonly name = "openai" as const;
    readonly model: string;
    private readonly client: OpenAI;

    constructor(apiKey = process.env.OPENAI_API_KEY, model = process.env.OPENAI_MODEL || "gpt-5.6", baseURL?: string) {
        if (!apiKey) throw new Error("缺少 OPENAI_API_KEY");
        this.client = new OpenAI({
            apiKey,
            baseURL: resolveProviderBaseUrl(baseURL, process.env.OPENAI_BASE_URL, process.env.AI_BASE_URL, process.env.BASE_URL)
        });
        this.model = model;
    }

    async generateObject<T>(request: GenerateObjectRequest<T>): Promise<ModelResult<T>> {
        const response = await this.client.responses.parse({
            model: this.model,
            input: [
                { role: "system", content: request.system },
                { role: "user", content: buildProviderPrompt(request) }
            ],
            text: {
                format: zodTextFormat(request.schema, `atoms_demo_${request.task}`)
            }
        });

        if (!response.output_parsed) throw new Error("OpenAI 未返回符合 Schema 的结构化结果");
        return {
            data: response.output_parsed,
            provider: this.name,
            model: this.model,
            inputTokens: response.usage?.input_tokens,
            outputTokens: response.usage?.output_tokens
        };
    }
}

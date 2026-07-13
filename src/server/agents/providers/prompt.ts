import type { GenerateObjectRequest } from "./types";

export function buildProviderPrompt(request: GenerateObjectRequest<unknown>): string {
    const context = request.context === undefined ? "无额外上下文" : JSON.stringify(request.context, null, 2);
    return `${request.prompt}\n\n已有上下文：\n${context}`;
}

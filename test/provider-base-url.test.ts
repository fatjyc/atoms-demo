import { afterEach, describe, expect, test, vi } from "vitest";
import { AnthropicProvider } from "../src/server/agents/providers/anthropic";
import { resolveProviderBaseUrl } from "../src/server/agents/providers/base-url";
import { OpenAIProvider } from "../src/server/agents/providers/openai";

afterEach(() => vi.unstubAllEnvs());

describe("模型 Base URL 配置", () => {
    test("按顺序选择第一个非空地址并规范化尾部斜杠", () => {
        expect(resolveProviderBaseUrl(" ", "https://gateway.example/v1/", "https://fallback.example"))
            .toBe("https://gateway.example/v1");
        expect(resolveProviderBaseUrl(undefined, "")).toBeUndefined();
    });

    test("拒绝无效地址和非 HTTP 协议", () => {
        expect(() => resolveProviderBaseUrl("not-a-url")).toThrow("有效的 HTTP(S) 地址");
        expect(() => resolveProviderBaseUrl("file:///tmp/model")).toThrow("只支持 HTTP 或 HTTPS");
    });

    test("OpenAI 使用厂商专用地址覆盖共享 BASE_URL", () => {
        vi.stubEnv("OPENAI_BASE_URL", "https://openai-gateway.example/v1/");
        vi.stubEnv("AI_BASE_URL", "https://shared.example/v1");
        const provider = new OpenAIProvider("test-key", "test-model");
        const client = (provider as unknown as { client: { baseURL: string } }).client;
        expect(client.baseURL).toBe("https://openai-gateway.example/v1");
    });

    test("Anthropic 可使用通用 BASE_URL 兼容别名", () => {
        vi.stubEnv("BASE_URL", "https://anthropic-gateway.example/");
        const provider = new AnthropicProvider("test-key", "test-model");
        const client = (provider as unknown as { client: { baseURL: string } }).client;
        expect(client.baseURL).toBe("https://anthropic-gateway.example");
    });
});

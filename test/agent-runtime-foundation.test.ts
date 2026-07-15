import { afterEach, describe, expect, test, vi } from "vitest";

const originalEnvironment = { ...process.env };

afterEach(async () => {
    process.env = { ...originalEnvironment };
    const { setAgentTraceSinkForTests } = await import("../src/server/agents/agent-tracing");
    setAgentTraceSinkForTests(undefined);
});

describe("Agent Runtime 基础契约", () => {
    test("运行时默认 LangGraph、支持 legacy 并拒绝未知值", async () => {
        const { getAgentRuntime } = await import("../src/server/agents/runtime-config");
        expect(getAgentRuntime(undefined)).toBe("langgraph");
        expect(getAgentRuntime("legacy")).toBe("legacy");
        expect(() => getAgentRuntime("shadow")).toThrow("不支持的 AGENT_RUNTIME");
    });

    test("Agent Registry 为稳定角色约束 Prompt、Schema 和 Artifact", async () => {
        const { agentDefinitionKeys, getAgentDefinition } = await import("../src/server/agents/agent-registry");
        expect(agentDefinitionKeys).toEqual([
            "leader_plan", "leader_summary", "product_spec", "architecture",
            "engineering", "repair", "quality", "engineer_summary"
        ]);
        for (const key of agentDefinitionKeys) {
            const definition = getAgentDefinition(key);
            expect(definition.system.length).toBeGreaterThan(20);
            expect(definition.schema).toBeTruthy();
            expect(definition.buildContext({ role: definition.role })).toEqual({ role: definition.role });
            expect(definition.role).toMatch(/leader|product|architect|engineer|quality/);
        }
        expect(getAgentDefinition("product_spec").writableArtifacts).toEqual(["product_spec"]);
        expect(getAgentDefinition("engineering").writableArtifacts).toEqual(["file_set"]);
        expect(getAgentDefinition("quality").writableArtifacts).toEqual(["qa_report"]);
        expect(() => getAgentDefinition("unknown" as never)).toThrow("未知 Agent 定义");
    });

    test("角色模型覆盖只影响目标角色，其他角色回退全局配置", async () => {
        process.env.AI_PROVIDER = "mock";
        process.env.AGENT_ENGINEER_PROVIDER = "mock";
        process.env.AGENT_ENGINEER_MODEL = "alex-specialized-model";
        const { getConfiguredProviderForRole } = await import("../src/server/agents/providers");
        expect(getConfiguredProviderForRole("engineer").model).toBe("alex-specialized-model");
        expect(getConfiguredProviderForRole("quality").model).toBe("atoms-demo-mock-v1");
        process.env.AGENT_QUALITY_PROVIDER = "";
        process.env.AGENT_QUALITY_MODEL = "";
        expect(getConfiguredProviderForRole("quality")).toMatchObject({ name: "mock", model: "atoms-demo-mock-v1" });
        process.env.AGENT_LEADER_PROVIDER = "openai";
        process.env.AGENT_LEADER_MODEL = "leader-openai-model";
        process.env.OPENAI_API_KEY = "test-openai-key";
        delete process.env.BASE_URL;
        delete process.env.AI_BASE_URL;
        delete process.env.OPENAI_BASE_URL;
        process.env.AGENT_PRODUCT_PROVIDER = "anthropic";
        process.env.AGENT_PRODUCT_MODEL = "product-anthropic-model";
        process.env.ANTHROPIC_API_KEY = "test-anthropic-key";
        delete process.env.ANTHROPIC_BASE_URL;
        expect(getConfiguredProviderForRole("leader")).toMatchObject({ name: "openai", model: "leader-openai-model" });
        expect(getConfiguredProviderForRole("product")).toMatchObject({ name: "anthropic", model: "product-anthropic-model" });
        process.env.AGENT_PRODUCT_PROVIDER = "unsupported";
        expect(() => getConfiguredProviderForRole("product")).toThrow("不支持的 product Agent Provider");
    });

    test("Trace 只保留白名单元数据并清洗敏感字符串", async () => {
        const { getAgentTraceSink, MemoryAgentTraceSink, NoopAgentTraceSink, sanitizeTracePayload, setAgentTraceSinkForTests, traceSafely } = await import("../src/server/agents/agent-tracing");
        expect(sanitizeTracePayload({
            runId: "run-1",
            summary: "api_key=secret-value cookie=session-token share/private-token /Users/demo/private.txt",
            privateReasoning: "不能上传",
            fileCount: 2
        })).toEqual({
            runId: "run-1",
            summary: "[REDACTED] [REDACTED] [REDACTED] [REDACTED_PATH]",
            fileCount: 2
        });
        const sink = new MemoryAgentTraceSink();
        await sink.startGraph({ runId: "run-1", mode: "quick" });
        await sink.startNode({ runId: "run-1", node: "engineering", role: "engineer", payload: { model: "mock" } });
        await sink.endNode({ runId: "run-1", node: "engineering", output: { fileCount: 2 } });
        await sink.event({ runId: "run-1", type: "interrupt", payload: { type: "validation" } });
        expect(sink.events.map((event) => event.event)).toEqual(["graph.started", "node.started", "node.completed", "interrupt"]);
        process.env.LANGSMITH_TRACING = "false";
        setAgentTraceSinkForTests(undefined);
        expect(getAgentTraceSink()).toBeInstanceOf(NoopAgentTraceSink);
        const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        await expect(traceSafely(async () => { throw new Error("api_key=secret-value"); })).resolves.toBeUndefined();
        expect(warning).toHaveBeenCalledWith("Agent Trace 写入失败", "[REDACTED]");
        warning.mockRestore();
    });
});

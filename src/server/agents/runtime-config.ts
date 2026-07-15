export type AgentRuntimeName = "langgraph" | "legacy";

export function getAgentRuntime(value = process.env.AGENT_RUNTIME): AgentRuntimeName {
    const runtime = value || "langgraph";
    if (runtime !== "langgraph" && runtime !== "legacy") throw new Error(`不支持的 AGENT_RUNTIME：${runtime}`);
    return runtime;
}

export function isLangGraphRuntime() {
    return getAgentRuntime() === "langgraph";
}

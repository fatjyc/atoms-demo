import { RunTree } from "langsmith";

export type TracePayload = Record<string, unknown>;

export interface AgentTraceSink {
    startGraph(input: { runId: string; mode: string; payload?: TracePayload }): Promise<void>;
    startNode(input: { runId: string; node: string; taskId?: string; role?: string; payload?: TracePayload }): Promise<void>;
    endNode(input: { runId: string; node: string; taskId?: string; output?: TracePayload; error?: string }): Promise<void>;
    event(input: { runId: string; type: "interrupt" | "resume"; payload?: TracePayload }): Promise<void>;
    endGraph(input: { runId: string; status: string; output?: TracePayload; error?: string }): Promise<void>;
}

const allowedKeys = new Set([
    "runId", "taskId", "role", "mode", "planVersion", "provider", "model", "schema", "status", "type",
    "artifactKind", "fileCount", "diagnosticsCount", "inputTokens", "outputTokens", "durationMs", "summary", "node"
]);

function sanitizedString(value: string) {
    return value
        .replace(/(sk-[A-Za-z0-9_-]{8,}|api[_-]?key\s*[:=]\s*\S+|cookie\s*[:=]\s*\S+|share\/[-\w]+)/gi, "[REDACTED]")
        .replace(/(?:[A-Za-z]:\\|\/(?:Users|home|root|private|var|etc)\/)[^\s]+/g, "[REDACTED_PATH]")
        .slice(0, 1000);
}

export function sanitizeTracePayload(payload: TracePayload = {}) {
    return Object.fromEntries(Object.entries(payload)
        .filter(([key]) => allowedKeys.has(key))
        .map(([key, value]) => [key, typeof value === "string" ? sanitizedString(value) : value]));
}

export async function traceSafely(action: () => Promise<void>) {
    try {
        await action();
    } catch (error) {
        console.warn("Agent Trace 写入失败", sanitizedString(error instanceof Error ? error.message : "未知错误"));
    }
}

export class NoopAgentTraceSink implements AgentTraceSink {
    async startGraph() {}
    async startNode() {}
    async endNode() {}
    async event() {}
    async endGraph() {}
}

export class MemoryAgentTraceSink implements AgentTraceSink {
    readonly events: Array<{ event: string; runId: string; node?: string; payload?: TracePayload }> = [];
    async startGraph(input: { runId: string; mode: string; payload?: TracePayload }) { this.events.push({ event: "graph.started", runId: input.runId, payload: sanitizeTracePayload({ mode: input.mode, ...input.payload }) }); }
    async startNode(input: { runId: string; node: string; taskId?: string; role?: string; payload?: TracePayload }) { this.events.push({ event: "node.started", runId: input.runId, node: input.node, payload: sanitizeTracePayload({ taskId: input.taskId, role: input.role, ...input.payload }) }); }
    async endNode(input: { runId: string; node: string; taskId?: string; output?: TracePayload; error?: string }) { this.events.push({ event: input.error ? "node.failed" : "node.completed", runId: input.runId, node: input.node, payload: sanitizeTracePayload({ taskId: input.taskId, ...input.output, summary: input.error }) }); }
    async event(input: { runId: string; type: "interrupt" | "resume"; payload?: TracePayload }) { this.events.push({ event: input.type, runId: input.runId, payload: sanitizeTracePayload(input.payload) }); }
    async endGraph(input: { runId: string; status: string; output?: TracePayload; error?: string }) { this.events.push({ event: "graph.completed", runId: input.runId, payload: sanitizeTracePayload({ status: input.status, ...input.output, summary: input.error }) }); }
}

class LangSmithAgentTraceSink implements AgentTraceSink {
    private readonly roots = new Map<string, RunTree>();
    private readonly nodes = new Map<string, RunTree>();

    private safe(action: () => Promise<void>) {
        return action().catch((error) => console.warn("LangSmith Trace 写入失败", sanitizedString(error instanceof Error ? error.message : "未知错误")));
    }

    async startGraph(input: { runId: string; mode: string; payload?: TracePayload }) {
        await this.safe(async () => {
            const tree = new RunTree({
                name: "atoms-development-graph",
                run_type: "chain",
                project_name: process.env.LANGSMITH_PROJECT || "atoms-demo",
                inputs: sanitizeTracePayload({ runId: input.runId, mode: input.mode, ...input.payload }),
                tags: ["atoms-demo", input.mode],
                metadata: { runId: input.runId, mode: input.mode },
                tracingEnabled: true
            });
            this.roots.set(input.runId, tree);
            await tree.postRun();
        });
    }

    async startNode(input: { runId: string; node: string; taskId?: string; role?: string; payload?: TracePayload }) {
        await this.safe(async () => {
            const parent = this.roots.get(input.runId);
            if (!parent) return;
            const tree = parent.createChild({
                name: input.node,
                run_type: "chain",
                inputs: sanitizeTracePayload({ runId: input.runId, taskId: input.taskId, role: input.role, node: input.node, ...input.payload }),
                tags: [input.role ?? "system", input.node, typeof input.payload?.model === "string" ? input.payload.model : "default-model"],
                metadata: sanitizeTracePayload({ runId: input.runId, taskId: input.taskId, role: input.role, node: input.node, ...input.payload })
            });
            this.nodes.set(`${input.runId}:${input.node}:${input.taskId ?? ""}`, tree);
            await tree.postRun();
        });
    }

    async endNode(input: { runId: string; node: string; taskId?: string; output?: TracePayload; error?: string }) {
        await this.safe(async () => {
            const key = `${input.runId}:${input.node}:${input.taskId ?? ""}`;
            const tree = this.nodes.get(key);
            if (!tree) return;
            await tree.end(sanitizeTracePayload(input.output), input.error ? sanitizedString(input.error) : undefined);
            await tree.patchRun();
            this.nodes.delete(key);
        });
    }

    async event(input: { runId: string; type: "interrupt" | "resume"; payload?: TracePayload }) {
        await this.safe(async () => {
            const tree = this.roots.get(input.runId);
            if (!tree) return;
            tree.addEvent({ name: input.type, ...sanitizeTracePayload(input.payload) });
            await tree.patchRun();
        });
    }

    async endGraph(input: { runId: string; status: string; output?: TracePayload; error?: string }) {
        await this.safe(async () => {
            const tree = this.roots.get(input.runId);
            if (!tree) return;
            await tree.end(sanitizeTracePayload({ status: input.status, ...input.output }), input.error ? sanitizedString(input.error) : undefined);
            await tree.patchRun();
            this.roots.delete(input.runId);
        });
    }
}

let traceSink: AgentTraceSink | undefined;

export function getAgentTraceSink() {
    if (traceSink) return traceSink;
    traceSink = process.env.LANGSMITH_TRACING === "true" && process.env.LANGSMITH_API_KEY
        ? new LangSmithAgentTraceSink()
        : new NoopAgentTraceSink();
    return traceSink;
}

export function setAgentTraceSinkForTests(sink?: AgentTraceSink) {
    traceSink = sink;
}

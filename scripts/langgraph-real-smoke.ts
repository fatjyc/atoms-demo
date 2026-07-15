import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

async function main() {
const directory = mkdtempSync(path.join(tmpdir(), "atoms-langgraph-smoke-"));
process.env.DATABASE_PATH = path.join(directory, "atoms-demo.db");
process.env.AGENT_RUNTIME = "langgraph";
process.env.AGENT_COLLABORATION_ENABLED = "true";
process.env.LANGSMITH_TRACING = process.env.LANGSMITH_API_KEY && process.env.SMOKE_LANGSMITH === "true" ? "true" : "false";

if (process.env.SMOKE_ROLE_OVERRIDE === "true") {
    const provider = process.env.AI_PROVIDER;
    const model = provider === "openai" ? process.env.OPENAI_MODEL : provider === "anthropic" ? process.env.ANTHROPIC_MODEL : undefined;
    process.env.AGENT_ENGINEER_PROVIDER = provider;
    process.env.AGENT_ENGINEER_MODEL = model;
}

const { migrate } = await import("drizzle-orm/better-sqlite3/migrator");
const { db, sqlite } = await import("../src/server/db/client");
const { createWorkspace } = await import("../src/server/repositories/workspaces");
const { createProject } = await import("../src/server/repositories/projects");
const { getConfiguredProvider } = await import("../src/server/agents/providers");
const {
    appendProjectMessage,
    approveTeamPlan,
    attachMessageToRun,
    createEngineerModeTasks,
    getInternalRunTasks,
    getLatestTeamPlan,
    materializeApprovedPlanTasks
} = await import("../src/server/agents/collaboration-repository");
const { closeGraphCheckpointerForTests } = await import("../src/server/agents/graph-checkpoint");
const { resumeGraphRun, startGraphRun } = await import("../src/server/agents/graph-runtime");
const { persistValidation } = await import("../src/server/agents/validation-service");
const { getLatestArtifact, getRun, listRunEvents } = await import("../src/server/agents/run-repository");
const { admitRun } = await import("../src/server/guardrails/run-admission");

migrate(db, { migrationsFolder: path.resolve("drizzle") });

const workspace = await createWorkspace("LangGraph 真实模型 Smoke");
const provider = getConfiguredProvider();

async function runQuickSmoke() {
    const project = await createProject(workspace.id, "创建一个简洁的个人阅读清单，支持添加书名、切换已读状态和查看完成数量。");
    const source = appendProjectMessage({
        projectId: project.id,
        workspaceId: workspace.id,
        senderType: "user",
        content: project.initialPrompt,
        idempotencyKey: "real-smoke-quick"
    })!.message;
    const runId = admitRun({ workspaceId: workspace.id, projectId: project.id, mode: "quick", request: source.content, provider: provider.name, model: provider.model });
    attachMessageToRun(source.id, runId, workspace.id);
    createEngineerModeTasks({ projectId: project.id, workspaceId: workspace.id, runId, sourceMessageId: source.id });
    await startGraphRun({ runId, sourceMessageId: source.id, workspaceId: workspace.id });
    if (getRun(runId)?.status !== "validating") throw new Error("工程师模式未进入 Validation Interrupt");
    persistValidation(runId, { valid: true, stage: "compile", diagnostics: [] });
    await resumeGraphRun(runId, { type: "validation_received", validationArtifactId: getLatestArtifact(runId, "validation")?.id });
    return runId;
}

async function runTeamSmoke() {
    const project = await createProject(workspace.id, "创建一个移动端友好的阅读计划应用，支持书目搜索、状态筛选、每周统计和本地持久化。团队先给出可审阅计划。");
    const source = appendProjectMessage({
        projectId: project.id,
        workspaceId: workspace.id,
        senderType: "user",
        content: project.initialPrompt,
        idempotencyKey: "real-smoke-team"
    })!.message;
    const runId = admitRun({ workspaceId: workspace.id, projectId: project.id, mode: "team", request: source.content, provider: provider.name, model: provider.model, planning: true });
    attachMessageToRun(source.id, runId, workspace.id);
    await startGraphRun({ runId, sourceMessageId: source.id, workspaceId: workspace.id });
    const plan = getLatestTeamPlan(runId);
    if (!plan || approveTeamPlan(plan.id, workspace.id) !== "approved") throw new Error("开发团队计划未能确认");
    materializeApprovedPlanTasks(plan.id, workspace.id);
    await resumeGraphRun(runId, { type: "plan_approved", planId: plan.id });
    if (getRun(runId)?.status !== "validating") {
        const run = getRun(runId);
        const recentEvents = listRunEvents(runId).slice(-8).map((event) => ({ type: event.eventType, payload: JSON.parse(event.payloadJson) }));
        throw new Error(`开发团队未进入 Validation Interrupt：${JSON.stringify({ status: run?.status, recentEvents })}`);
    }
    persistValidation(runId, { valid: true, stage: "compile", diagnostics: [] });
    await resumeGraphRun(runId, { type: "validation_received", validationArtifactId: getLatestArtifact(runId, "validation")?.id });
    return runId;
}

function smokeResult(runId: string) {
    const run = getRun(runId);
    const tasks = getInternalRunTasks(runId).map((row) => row.task);
    if (!run || run.status !== "completed") throw new Error(`真实模型 Smoke 未完成：${run?.status ?? "missing"}`);
    if ((run.inputTokens ?? 0) + (run.outputTokens ?? 0) <= 0) throw new Error("真实 Provider 未返回可靠 Token 用量");
    if (tasks.some((task) => task.status !== "completed")) throw new Error("存在未完成的 Agent Task");
    return {
        runId,
        mode: run.mode,
        status: run.status,
        provider: run.provider,
        model: run.model,
        inputTokens: run.inputTokens,
        outputTokens: run.outputTokens,
        tasks: tasks.map((task) => ({ role: task.role, provider: task.provider, model: task.model, inputTokens: task.inputTokens, outputTokens: task.outputTokens }))
    };
}

try {
    const mode = process.env.SMOKE_MODE ?? "all";
    const result: Record<string, unknown> = {};
    if (mode === "all" || mode === "quick") result.quick = smokeResult(await runQuickSmoke());
    if (mode === "all" || mode === "team") result.team = smokeResult(await runTeamSmoke());
    console.log(JSON.stringify(result, null, 2));
} finally {
    closeGraphCheckpointerForTests();
    sqlite.close();
    if (process.env.SMOKE_KEEP_DATA !== "true") rmSync(directory, { recursive: true, force: true });
}
}

void main().catch((error) => {
    console.error(error instanceof Error ? error.message : "LangGraph 真实模型 Smoke 失败");
    process.exitCode = 1;
});

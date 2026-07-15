import { Command, END, interrupt, START, StateGraph } from "@langchain/langgraph";
import { getAgentTraceSink, traceSafely } from "./agent-tracing";
import { getInternalTaskForStep, getLatestTeamPlan } from "./collaboration-repository";
import { failCollaborationTask, publishRunSummary } from "./collaboration-hooks";
import { graphRunnableConfig, getGraphCheckpointer, hasGraphCheckpoint } from "./graph-checkpoint";
import {
    DevelopmentGraphState,
    graphResumeSignalSchema,
    initialDevelopmentGraphState,
    type DevelopmentGraphStateValue,
    type GraphResumeSignal,
    type GraphTerminalStatus
} from "./graph-state";
import { executeRun, executeRunStep } from "./orchestrator";
import { publicAgentError } from "./public-error";
import { getAgentRuntime } from "./runtime-config";
import {
    failRunWithEvent,
    getLatestArtifact,
    getRun,
    getRunSteps,
    listActiveRuns,
    startRunWithEvent
} from "./run-repository";
import { executeTeamPlanning } from "./team-planning-service";
import { executeQualityGate, executeRepair } from "./validation-service";

type GraphRoute = "team_plan" | "approval_gate" | "schedule" | "product" | "architect" | "engineer" | "validation_gate" | "quality" | "repair" | "summary" | typeof END;

function terminalFromRun(status: string): GraphTerminalStatus | null {
    if (status === "completed" || status === "failed" || status === "cancelled") return status;
    if (status === "planning_failed") return "failed";
    return null;
}

function routeFromBusinessState(state: DevelopmentGraphStateValue): GraphRoute {
    const run = getRun(state.runId);
    if (!run) return "summary";
    if (terminalFromRun(run.status)) return "summary";
    if (run.status === "planning") return "team_plan";
    if (run.status === "awaiting_approval") return "approval_gate";
    if (run.status === "validating") return "validation_gate";
    if (run.status === "repairing") return "repair";
    const quality = getRunSteps(run.id).find((step) => step.agent === "qa" && step.status === "running");
    if (quality) return "quality";
    const next = getRunSteps(run.id).find((step) => step.status === "queued" && !["qa", "repair"].includes(step.agent));
    if (!next) return "summary";
    if (next.agent === "planner") return "product";
    if (next.agent === "architect") return "architect";
    return "engineer";
}

async function initializeNode(state: DevelopmentGraphStateValue) {
    const run = getRun(state.runId);
    if (!run || run.projectId !== state.projectId || run.mode !== state.mode) throw new Error("Graph 与业务 Run 不一致");
    if (run.status === "queued") {
        startRunWithEvent(run.id, { runId: run.id, mode: run.mode, provider: run.provider, model: run.model, runtime: "langgraph" });
    }
    return {
        terminalStatus: terminalFromRun(getRun(run.id)?.status ?? "failed"),
        terminalReason: getRun(run.id) ? null : "Run 不存在"
    };
}

async function teamPlanNode(state: DevelopmentGraphStateValue) {
    await executeTeamPlanning({ runId: state.runId, sourceMessageId: state.sourceMessageId, workspaceId: state.workspaceId });
    const plan = getLatestTeamPlan(state.runId);
    return {
        planId: plan?.id ?? null,
        resumeSignalType: null,
        terminalStatus: terminalFromRun(getRun(state.runId)?.status ?? "failed"),
        terminalReason: getRun(state.runId)?.status === "planning_failed" ? "团队计划生成失败" : null
    };
}

async function approvalGateNode(state: DevelopmentGraphStateValue) {
    await traceSafely(() => getAgentTraceSink().event({ runId: state.runId, type: "interrupt", payload: { type: "plan_approval", planVersion: getLatestTeamPlan(state.runId)?.version } }));
    const signal = graphResumeSignalSchema.parse(interrupt({ type: "plan_approval", runId: state.runId, planId: state.planId }));
    if (signal.type === "cancelled") {
        return { resumeSignalType: signal.type, terminalStatus: "cancelled" as const, terminalReason: signal.reason };
    }
    if (signal.type === "plan_adjusted") {
        return { resumeSignalType: signal.type, sourceMessageId: signal.sourceMessageId, planId: null };
    }
    if (signal.type !== "plan_approved" || signal.planId !== state.planId) throw new Error("计划恢复信号与当前 Checkpoint 不匹配");
    const run = getRun(state.runId);
    if (!run || run.status !== "awaiting_approval") throw new Error("Run 当前不接受计划确认信号");
    startRunWithEvent(run.id, { runId: run.id, mode: run.mode, provider: run.provider, model: run.model, runtime: "langgraph", planId: signal.planId });
    return { resumeSignalType: signal.type };
}

function routeAfterApproval(state: DevelopmentGraphStateValue): GraphRoute {
    if (state.terminalStatus) return "summary";
    if (state.resumeSignalType === "plan_adjusted") return "team_plan";
    return "schedule";
}

async function executeRoleNode(state: DevelopmentGraphStateValue, expected: "planner" | "architect" | "builder") {
    const step = getRunSteps(state.runId).find((candidate) => candidate.status === "queued" && candidate.agent === expected);
    if (!step) throw new Error(`找不到待执行的 ${expected} Step`);
    const taskId = getInternalTaskForStep(step.id)?.task.id ?? null;
    try {
        const result = await executeRunStep(state.runId, step.id);
        return { currentStepId: step.id, currentTaskId: taskId, resumeSignalType: null, terminalReason: result === "awaiting_validation" ? "等待浏览器 Validation" : null };
    } catch (error) {
        const message = publicAgentError(error, "Agent 执行失败，请查看任务和运行记录");
        failCollaborationTask(step.id, message);
        failRunWithEvent(state.runId, message, step.id);
        return { currentStepId: step.id, currentTaskId: taskId, terminalStatus: "failed" as const, terminalReason: message };
    }
}

async function validationGateNode(state: DevelopmentGraphStateValue) {
    await traceSafely(() => getAgentTraceSink().event({ runId: state.runId, type: "interrupt", payload: { type: "validation", diagnosticsCount: 0 } }));
    const signal = graphResumeSignalSchema.parse(interrupt({ type: "validation", runId: state.runId, repairCount: state.repairCount }));
    if (signal.type === "cancelled") {
        return { resumeSignalType: signal.type, terminalStatus: "cancelled" as const, terminalReason: signal.reason };
    }
    if (signal.type !== "validation_received") throw new Error("Validation 恢复信号无效");
    const artifact = getLatestArtifact(state.runId, "validation");
    if (!artifact || (signal.validationArtifactId && signal.validationArtifactId !== artifact.id)) {
        throw new Error("Validation 恢复信号与业务记录不一致");
    }
    return { resumeSignalType: signal.type, validationArtifactId: artifact.id, terminalReason: null };
}

async function qualityNode(state: DevelopmentGraphStateValue) {
    const result = await executeQualityGate(state.runId);
    if (result.status === "repair") {
        return { currentStepId: result.repairStepId, repairCount: result.attempt, terminalReason: result.detail };
    }
    if (result.status === "completed") {
        return { terminalStatus: "completed" as const, terminalReason: result.detail, snapshotId: result.snapshotId };
    }
    return { terminalStatus: result.status, terminalReason: result.detail };
}

function routeAfterQuality(state: DevelopmentGraphStateValue): GraphRoute {
    return state.terminalStatus ? "summary" : "repair";
}

async function repairNode(state: DevelopmentGraphStateValue) {
    const result = await executeRepair(state.runId);
    if (result.status === "awaiting_validation") {
        return { repairCount: result.attempt, terminalReason: "等待修复后的 Validation" };
    }
    return { terminalStatus: result.status, terminalReason: result.detail };
}

function routeAfterRepair(state: DevelopmentGraphStateValue): GraphRoute {
    return state.terminalStatus ? "summary" : "validation_gate";
}

async function summaryNode(state: DevelopmentGraphStateValue) {
    const run = getRun(state.runId);
    const status = terminalFromRun(run?.status ?? "failed") ?? state.terminalStatus ?? "failed";
    const detail = state.terminalReason ?? (status === "completed" ? "开发与质量检查已完成" : status === "cancelled" ? "用户取消运行" : "运行未完成");
    await publishRunSummary(state.runId, status, detail, state.snapshotId ?? undefined);
    await traceSafely(() => getAgentTraceSink().endGraph({ runId: state.runId, status, output: { status, repairCount: state.repairCount } }));
    return { terminalStatus: status, terminalReason: detail };
}

let compiledGraph: ReturnType<typeof createDevelopmentGraph> | undefined;

function createDevelopmentGraph() {
    return new StateGraph(DevelopmentGraphState)
        .addNode("initialize", initializeNode)
        .addNode("team_plan", teamPlanNode)
        .addNode("approval_gate", approvalGateNode)
        .addNode("schedule", (state) => ({ terminalStatus: terminalFromRun(getRun(state.runId)?.status ?? "failed") }))
        .addNode("product", (state) => executeRoleNode(state, "planner"))
        .addNode("architect", (state) => executeRoleNode(state, "architect"))
        .addNode("engineer", (state) => executeRoleNode(state, "builder"))
        .addNode("validation_gate", validationGateNode)
        .addNode("quality", qualityNode)
        .addNode("repair", repairNode)
        .addNode("summary", summaryNode)
        .addEdge(START, "initialize")
        .addConditionalEdges("initialize", routeFromBusinessState)
        .addConditionalEdges("team_plan", routeFromBusinessState)
        .addConditionalEdges("approval_gate", routeAfterApproval)
        .addConditionalEdges("schedule", routeFromBusinessState)
        .addEdge("product", "schedule")
        .addEdge("architect", "schedule")
        .addEdge("engineer", "schedule")
        .addEdge("validation_gate", "quality")
        .addConditionalEdges("quality", routeAfterQuality)
        .addConditionalEdges("repair", routeAfterRepair)
        .addEdge("summary", END)
        .compile({ checkpointer: getGraphCheckpointer() });
}

export function getDevelopmentGraph() {
    compiledGraph ??= createDevelopmentGraph();
    return compiledGraph;
}

const activeInvocations = new Map<string, Promise<unknown>>();

async function invokeOnce(runId: string, input: unknown) {
    const active = activeInvocations.get(runId);
    if (active) return active;
    const invocation = getDevelopmentGraph().invoke(input as never, graphRunnableConfig(runId)).finally(() => activeInvocations.delete(runId));
    activeInvocations.set(runId, invocation);
    return invocation;
}

export async function startGraphRun(input: { runId: string; sourceMessageId: string; workspaceId: string }) {
    const run = getRun(input.runId);
    if (!run) throw new Error("Run 不存在");
    if (getAgentRuntime() === "legacy") {
        if (run.mode === "team" && run.status === "planning") {
            return executeTeamPlanning(input);
        }
        return executeRun(run.id);
    }
    await traceSafely(() => getAgentTraceSink().startGraph({ runId: run.id, mode: run.mode, payload: { provider: run.provider, model: run.model } }));
    return invokeOnce(run.id, initialDevelopmentGraphState({
        runId: run.id,
        projectId: run.projectId,
        workspaceId: input.workspaceId,
        sourceMessageId: input.sourceMessageId,
        mode: run.mode
    }));
}

function validateResumeAgainstBusinessState(runId: string, signal: GraphResumeSignal) {
    const run = getRun(runId);
    if (!run) throw new Error("Run 不存在");
    if (signal.type === "plan_approved" && run.status !== "awaiting_approval") throw new Error("Run 当前不接受计划确认信号");
    if (signal.type === "plan_adjusted" && run.status !== "planning") throw new Error("Run 当前不接受计划调整信号");
    if (signal.type === "validation_received" && run.status !== "validating") throw new Error("Run 当前不接受 Validation 信号");
    if (signal.type === "cancelled" && run.status !== "cancelled") throw new Error("Run 尚未进入取消状态");
}

export async function resumeGraphRun(runId: string, rawSignal: GraphResumeSignal, legacyContext?: { workspaceId?: string }) {
    const signal = graphResumeSignalSchema.parse(rawSignal);
    if (getAgentRuntime() === "legacy") {
        if (signal.type === "plan_approved") return executeRun(runId);
        if (signal.type === "plan_adjusted") {
            if (!legacyContext?.workspaceId) throw new Error("Legacy 计划调整缺少 Workspace 上下文");
            return executeTeamPlanning({ runId, sourceMessageId: signal.sourceMessageId, workspaceId: legacyContext.workspaceId });
        }
        return;
    }
    validateResumeAgainstBusinessState(runId, signal);
    if (!(await hasGraphCheckpoint(runId))) throw new Error("找不到可恢复的 LangGraph Checkpoint");
    await traceSafely(() => getAgentTraceSink().event({ runId, type: "resume", payload: { type: signal.type } }));
    return invokeOnce(runId, new Command({ resume: signal }));
}

let recoveryPromise: Promise<void> | undefined;

export function recoverGraphRunsOnce() {
    if (recoveryPromise) return recoveryPromise;
    recoveryPromise = (async () => {
        if (getAgentRuntime() !== "langgraph") return;
        for (const run of listActiveRuns()) {
            if (run.status === "awaiting_approval" || run.status === "validating") continue;
            if (!(await hasGraphCheckpoint(run.id))) {
                failRunWithEvent(run.id, "运行进程重启后缺少 LangGraph Checkpoint，请重新发起本次需求");
                continue;
            }
            try {
                await invokeOnce(run.id, null);
            } catch (error) {
                const message = publicAgentError(error, "LangGraph 恢复失败，请重新发起本次需求");
                if (!terminalFromRun(getRun(run.id)?.status ?? "failed")) failRunWithEvent(run.id, message);
            }
        }
    })();
    return recoveryPromise;
}

export function resetGraphRecoveryForTests() {
    recoveryPromise = undefined;
}

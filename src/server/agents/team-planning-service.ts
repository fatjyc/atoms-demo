import { appendAgentActivity, appendProjectMessage, createTeamPlan } from "./collaboration-repository";
import { appendRunEvent, getRun, setRunStatus } from "./run-repository";
import { executeAgent } from "./agent-executor";
import { publicAgentError } from "./public-error";
import { validateTeamPlan } from "./team-plan";

export async function executeTeamPlanning(input: { runId: string; sourceMessageId: string; workspaceId: string }) {
    const run = getRun(input.runId);
    if (!run || run.status !== "planning") return;
    try {
        const result = await executeAgent("leader_plan", {
            runId: run.id,
            prompt: run.request,
            context: {
                mode: "development_team",
                baseSnapshotId: run.baseSnapshotId,
                limits: { maxTasks: 8, maxHandoffDepth: 4, maxRepairAttempts: 2 }
            }
        });
        if (getRun(run.id)?.status === "cancelled") return;
        const plan = validateTeamPlan(result.data);
        const record = createTeamPlan({
            projectId: run.projectId,
            workspaceId: input.workspaceId,
            runId: run.id,
            sourceMessageId: input.sourceMessageId,
            plan
        });
        if (!record) throw new Error("无法创建团队计划");
        const message = appendProjectMessage({
            projectId: run.projectId,
            workspaceId: input.workspaceId,
            runId: run.id,
            senderType: "agent",
            agentRole: "leader",
            messageType: "plan",
            content: plan.summary,
            idempotencyKey: `plan-message:${record.id}`,
            metadata: { planId: record.id, planVersion: record.version }
        })?.message;
        appendAgentActivity({
            projectId: run.projectId,
            workspaceId: input.workspaceId,
            runId: run.id,
            messageId: message?.id,
            activityType: "task.created",
            agentRole: "leader",
            title: "Mike 已制定开发计划",
            summary: `计划包含 ${plan.tasks.length} 个任务，等待你的确认。`
        });
        setRunStatus(run.id, "awaiting_approval");
        appendRunEvent(run.id, "plan.created", { planId: record.id, version: record.version, taskCount: plan.tasks.length });
        return record;
    } catch (error) {
        if (getRun(run.id)?.status === "cancelled") return;
        const message = publicAgentError(error, "团队计划生成失败，请调整需求后重试");
        setRunStatus(run.id, "planning_failed");
        appendRunEvent(run.id, "plan.failed", { message });
        appendProjectMessage({
            projectId: run.projectId,
            workspaceId: input.workspaceId,
            runId: run.id,
            senderType: "agent",
            agentRole: "leader",
            messageType: "summary",
            content: `计划未能生成：${message}`,
            idempotencyKey: `plan-failed:${run.id}`
        });
    }
}

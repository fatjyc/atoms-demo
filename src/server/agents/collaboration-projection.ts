import { collaborationActivityPayloadSchema, teamPlanSchema } from "@/shared/schemas/collaboration";
import type { getProjectCollaboration } from "./collaboration-repository";
import { getProjectRuns, getRunArtifacts, getRunSteps } from "./run-repository";

type Collaboration = NonNullable<ReturnType<typeof getProjectCollaboration>>;

function parseJson(value: string, fallback: unknown) {
    try {
        return JSON.parse(value) as unknown;
    } catch {
        return fallback;
    }
}

export function projectCollaborationProjection(collaboration: Collaboration) {
    const projected = {
        conversation: {
            id: collaboration.conversation.id,
            projectId: collaboration.conversation.projectId,
            updatedAt: collaboration.conversation.updatedAt.toISOString()
        },
        messages: collaboration.messages.map((message) => ({
            id: message.id,
            sequence: message.sequence,
            senderType: message.senderType,
            agentRole: message.agentRole,
            messageType: message.messageType,
            status: message.status,
            content: message.content,
            mentions: parseJson(message.mentionsJson, []),
            runId: message.runId,
            createdAt: message.createdAt.toISOString()
        })),
        plans: collaboration.plans.map((plan) => {
            const parsedPlan = teamPlanSchema.safeParse(parseJson(plan.planJson, {}));
            return {
                id: plan.id,
                runId: plan.runId,
                version: plan.version,
                status: plan.status,
                goal: plan.goal,
                summary: plan.summary,
                plan: parsedPlan.success ? parsedPlan.data : undefined,
                approvedAt: plan.approvedAt?.toISOString() ?? null,
                createdAt: plan.createdAt.toISOString()
            };
        }),
        tasks: collaboration.tasks.map((task) => ({
            id: task.id,
            runId: task.runId,
            planId: task.planId,
            sequence: task.sequence,
            role: task.role,
            title: task.title,
            description: task.description,
            expectedArtifact: task.expectedArtifact,
            completionCriteria: parseJson(task.completionCriteriaJson, []),
            status: task.status,
            summary: task.summary,
            errorMessage: task.errorMessage,
            provider: task.provider,
            model: task.model,
            inputTokens: task.inputTokens,
            outputTokens: task.outputTokens,
            durationMs: task.durationMs,
            startedAt: task.startedAt?.toISOString() ?? null,
            finishedAt: task.finishedAt?.toISOString() ?? null
        })),
        dependencies: collaboration.dependencies,
        activities: collaboration.activities.map((activity) => {
            const parsedPayload = collaborationActivityPayloadSchema.safeParse(parseJson(activity.payloadJson, {}));
            return {
                id: activity.id,
                sequence: activity.sequence,
                runId: activity.runId,
                taskId: activity.taskId,
                messageId: activity.messageId,
                activityType: activity.activityType,
                agentRole: activity.agentRole,
                title: activity.title,
                summary: activity.summary,
                payload: parsedPayload.success ? parsedPayload.data : {},
                createdAt: activity.createdAt.toISOString()
            };
        })
    };

    const isLegacyProject = projected.plans.length === 0
        && projected.tasks.length === 0
        && projected.activities.length === 0
        && collaboration.messages.every((message) => !message.runId);
    if (!isLegacyProject) return projected;

    const roleByStep = {
        planner: "product",
        architect: "architect",
        builder: "engineer",
        qa: "quality",
        repair: "quality"
    } as const;
    const titleByStep = {
        planner: "整理产品目标",
        architect: "设计应用结构",
        builder: "实现应用",
        qa: "执行质量检查",
        repair: "修复验证问题"
    } as const;
    const statusByStep = {
        queued: "queued",
        running: "running",
        completed: "completed",
        failed: "failed",
        cancelled: "cancelled"
    } as const;
    const runs = getProjectRuns(collaboration.conversation.projectId).reverse();
    let activitySequence = 0;
    let messageSequence = projected.messages.length;

    for (const run of runs) {
        const artifacts = getRunArtifacts(run.id);
        for (const step of getRunSteps(run.id)) {
            const artifact = artifacts.find((item) => item.sequence === step.sequence)?.artifact;
            projected.tasks.push({
                id: `legacy-task-${step.id}`,
                runId: run.id,
                planId: null,
                sequence: step.sequence,
                role: roleByStep[step.agent],
                title: titleByStep[step.agent],
                description: `历史 Run 中的 ${titleByStep[step.agent]}步骤`,
                expectedArtifact: artifact?.kind ?? null,
                completionCriteria: [],
                status: statusByStep[step.status],
                summary: artifact ? `已保存 ${artifact.kind} 产物` : null,
                errorMessage: step.errorMessage,
                provider: null,
                model: null,
                inputTokens: null,
                outputTokens: null,
                durationMs: null,
                startedAt: step.startedAt?.toISOString() ?? null,
                finishedAt: step.finishedAt?.toISOString() ?? null
            });
            activitySequence += 1;
            projected.activities.push({
                id: `legacy-activity-${step.id}`,
                sequence: activitySequence,
                runId: run.id,
                taskId: `legacy-task-${step.id}`,
                messageId: null,
                activityType: artifact ? "artifact.saved" : step.status === "running" ? "task.started" : "task.assigned",
                agentRole: roleByStep[step.agent],
                title: `${titleByStep[step.agent]} · ${statusByStep[step.status]}`,
                summary: artifact ? `历史运行已保存 ${artifact.kind} 产物。` : "由旧版运行记录生成的只读协作活动。",
                payload: artifact ? { artifactId: artifact.id } : {},
                createdAt: (step.finishedAt ?? step.startedAt ?? run.createdAt).toISOString()
            });
        }
        if (["completed", "failed", "cancelled"].includes(run.status)) {
            messageSequence += 1;
            projected.messages.push({
                id: `legacy-message-${run.id}`,
                sequence: messageSequence,
                senderType: "agent",
                agentRole: run.mode === "team" ? "leader" : "engineer",
                messageType: "summary",
                status: "active",
                content: run.status === "completed" ? "历史运行已完成，可继续查看版本、代码和产物。" : run.status === "cancelled" ? "历史运行已取消，已完成的记录仍然保留。" : "历史运行未完成，请查看保留的步骤与产物记录。",
                mentions: [],
                runId: run.id,
                createdAt: (run.finishedAt ?? run.createdAt).toISOString()
            });
        }
    }
    return projected;
}

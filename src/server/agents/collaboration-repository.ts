import { and, asc, desc, eq, gt, inArray, max } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db/client";
import {
    agentActivities,
    agentTaskDependencies,
    agentTasks,
    projectConversations,
    projectMessages,
    projects,
    runs,
    runSteps,
    teamPlans,
    type AgentActivity,
    type AgentTask,
    type ProjectConversation,
    type ProjectMessage,
    type TeamPlanRecord
} from "@/server/db/schema";
import {
    agentActivityTypes,
    agentTaskStatuses,
    developmentAgentRoles,
    type AgentActivityType,
    type AgentTaskStatus,
    type DevelopmentAgentRole
} from "@/shared/agent-collaboration";
import { collaborationActivityPayloadSchema, teamPlanSchema, type TeamPlan } from "@/shared/schemas/collaboration";
import { sortTeamPlanTasks } from "./team-plan";
import { appendRunEvent } from "./run-repository";
import { sanitizeCollaborationText } from "./collaboration-safety";

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type SenderType = "user" | "agent" | "system";
type MessageStatus = "active" | "queued_for_next_run" | "superseded";

const activePlanStatuses = ["draft", "awaiting_approval", "approved"] as const;

function ownedProject(tx: DbTransaction, projectId: string, workspaceId: string) {
    return tx.select().from(projects).where(and(eq(projects.id, projectId), eq(projects.workspaceId, workspaceId))).get();
}

function createConversation(tx: DbTransaction, projectId: string, workspaceId: string, initialPrompt: string) {
    const now = new Date();
    const conversation: ProjectConversation = { id: randomUUID(), projectId, workspaceId, createdAt: now, updatedAt: now };
    tx.insert(projectConversations).values(conversation).run();
    tx.insert(projectMessages).values({
        id: randomUUID(),
        conversationId: conversation.id,
        projectId,
        runId: null,
        sequence: 1,
        senderType: "user",
        agentRole: null,
        messageType: "text",
        status: "active",
        content: initialPrompt,
        mentionsJson: "[]",
        metadataJson: JSON.stringify({ source: "initial_prompt", legacy: true }),
        idempotencyKey: `initial-run:${projectId}`,
        createdAt: now
    }).run();
    return conversation;
}

function ensureConversation(tx: DbTransaction, projectId: string, workspaceId: string) {
    const existing = tx.select().from(projectConversations).where(eq(projectConversations.projectId, projectId)).get();
    if (existing) return existing.workspaceId === workspaceId ? existing : undefined;
    const project = ownedProject(tx, projectId, workspaceId);
    return project ? createConversation(tx, project.id, workspaceId, project.initialPrompt) : undefined;
}

function nextMessageSequence(tx: DbTransaction, conversationId: string) {
    return (tx.select({ value: max(projectMessages.sequence) }).from(projectMessages).where(eq(projectMessages.conversationId, conversationId)).get()?.value ?? 0) + 1;
}

function nextActivitySequence(tx: DbTransaction, conversationId: string) {
    return (tx.select({ value: max(agentActivities.sequence) }).from(agentActivities).where(eq(agentActivities.conversationId, conversationId)).get()?.value ?? 0) + 1;
}

export function getOrCreateProjectConversation(projectId: string, workspaceId: string) {
    return db.transaction((tx) => ensureConversation(tx, projectId, workspaceId));
}

export function getProjectCollaboration(projectId: string, workspaceId: string) {
    return db.transaction((tx) => {
        const conversation = ensureConversation(tx, projectId, workspaceId);
        if (!conversation) return undefined;
        return {
            conversation,
            messages: tx.select().from(projectMessages).where(eq(projectMessages.conversationId, conversation.id)).orderBy(asc(projectMessages.sequence)).all(),
            plans: tx.select().from(teamPlans).where(eq(teamPlans.conversationId, conversation.id)).orderBy(asc(teamPlans.createdAt)).all(),
            tasks: tx.select().from(agentTasks).where(eq(agentTasks.conversationId, conversation.id)).orderBy(asc(agentTasks.sequence)).all(),
            dependencies: tx
                .select({ taskId: agentTaskDependencies.taskId, dependsOnTaskId: agentTaskDependencies.dependsOnTaskId })
                .from(agentTaskDependencies)
                .innerJoin(agentTasks, eq(agentTaskDependencies.taskId, agentTasks.id))
                .where(eq(agentTasks.conversationId, conversation.id))
                .all(),
            activities: tx.select().from(agentActivities).where(eq(agentActivities.conversationId, conversation.id)).orderBy(asc(agentActivities.sequence)).all()
        };
    });
}

export function appendProjectMessage(input: {
    projectId: string;
    workspaceId: string;
    senderType: SenderType;
    content: string;
    idempotencyKey?: string;
    runId?: string;
    agentRole?: DevelopmentAgentRole;
    messageType?: "text" | "plan" | "summary" | "status";
    status?: MessageStatus;
    mentions?: DevelopmentAgentRole[];
    metadata?: Record<string, unknown>;
}): { message: ProjectMessage; created: boolean } | undefined {
    const result = db.transaction((tx) => {
        const conversation = ensureConversation(tx, input.projectId, input.workspaceId);
        if (!conversation) return undefined;
        if (input.agentRole && !developmentAgentRoles.includes(input.agentRole)) throw new Error("Agent 角色无效");
        if (input.runId) {
            const run = tx.select({ id: runs.id }).from(runs).where(and(eq(runs.id, input.runId), eq(runs.projectId, input.projectId))).get();
            if (!run) throw new Error("Run 不属于当前项目");
        }
        if (input.idempotencyKey) {
            const existing = tx.select().from(projectMessages).where(and(
                eq(projectMessages.projectId, input.projectId),
                eq(projectMessages.idempotencyKey, input.idempotencyKey)
            )).get();
            if (existing) return { message: existing, created: false };
        }

        const now = new Date();
        const message: ProjectMessage = {
            id: randomUUID(),
            conversationId: conversation.id,
            projectId: input.projectId,
            runId: input.runId ?? null,
            sequence: nextMessageSequence(tx, conversation.id),
            senderType: input.senderType,
            agentRole: input.agentRole ?? null,
            messageType: input.messageType ?? "text",
            status: input.status ?? "active",
            content: input.senderType === "user" ? input.content : sanitizeCollaborationText(input.content),
            mentionsJson: JSON.stringify(input.mentions ?? []),
            metadataJson: JSON.stringify(input.metadata ?? {}),
            idempotencyKey: input.idempotencyKey ?? null,
            createdAt: now
        };
        tx.insert(projectMessages).values(message).run();
        tx.update(projectConversations).set({ updatedAt: now }).where(eq(projectConversations.id, conversation.id)).run();
        return { message, created: true };
    });
    if (result?.created && result.message.runId) {
        appendRunEvent(result.message.runId, "collaboration.message", {
            messageId: result.message.id,
            sequence: result.message.sequence,
            senderType: result.message.senderType,
            agentRole: result.message.agentRole,
            messageType: result.message.messageType
        });
    }
    return result;
}

export function createTeamPlan(input: {
    projectId: string;
    workspaceId: string;
    runId: string;
    sourceMessageId: string;
    plan: TeamPlan;
}): TeamPlanRecord | undefined {
    const validated = teamPlanSchema.parse(input.plan);
    return db.transaction((tx) => {
        const conversation = ensureConversation(tx, input.projectId, input.workspaceId);
        if (!conversation) return undefined;
        const run = tx.select({ id: runs.id }).from(runs).where(and(eq(runs.id, input.runId), eq(runs.projectId, input.projectId))).get();
        const sourceMessage = tx.select({ id: projectMessages.id }).from(projectMessages).where(and(
            eq(projectMessages.id, input.sourceMessageId),
            eq(projectMessages.conversationId, conversation.id)
        )).get();
        if (!run || !sourceMessage) throw new Error("计划上下文无效");

        const current = tx.select().from(teamPlans).where(and(
            eq(teamPlans.runId, input.runId),
            inArray(teamPlans.status, activePlanStatuses)
        )).get();
        if (current) tx.update(teamPlans).set({ status: "superseded" }).where(eq(teamPlans.id, current.id)).run();
        const version = (tx.select({ value: max(teamPlans.version) }).from(teamPlans).where(eq(teamPlans.runId, input.runId)).get()?.value ?? 0) + 1;
        const record: TeamPlanRecord = {
            id: randomUUID(),
            conversationId: conversation.id,
            projectId: input.projectId,
            runId: input.runId,
            sourceMessageId: input.sourceMessageId,
            supersedesPlanId: current?.id ?? null,
            version,
            status: "awaiting_approval",
            goal: validated.goal,
            summary: validated.summary,
            planJson: JSON.stringify(validated),
            approvedAt: null,
            createdAt: new Date()
        };
        tx.insert(teamPlans).values(record).run();
        return record;
    });
}

export function approveTeamPlan(planId: string, workspaceId: string) {
    return db.transaction((tx) => {
        const plan = tx
            .select({ plan: teamPlans, conversationWorkspaceId: projectConversations.workspaceId })
            .from(teamPlans)
            .innerJoin(projectConversations, eq(teamPlans.conversationId, projectConversations.id))
            .where(eq(teamPlans.id, planId))
            .get();
        if (!plan || plan.conversationWorkspaceId !== workspaceId) return "not-found" as const;
        if (plan.plan.status === "approved") return "already-approved" as const;
        if (plan.plan.status !== "awaiting_approval") return "invalid-state" as const;
        tx.update(teamPlans).set({ status: "approved", approvedAt: new Date() }).where(and(
            eq(teamPlans.id, planId),
            eq(teamPlans.status, "awaiting_approval")
        )).run();
        return "approved" as const;
    });
}

export function cancelTeamPlan(planId: string, workspaceId: string) {
    return db.transaction((tx) => {
        const plan = tx
            .select({ id: teamPlans.id, status: teamPlans.status, conversationWorkspaceId: projectConversations.workspaceId })
            .from(teamPlans)
            .innerJoin(projectConversations, eq(teamPlans.conversationId, projectConversations.id))
            .where(eq(teamPlans.id, planId))
            .get();
        if (!plan || plan.conversationWorkspaceId !== workspaceId) return "not-found" as const;
        if (!activePlanStatuses.includes(plan.status as (typeof activePlanStatuses)[number])) return "invalid-state" as const;
        tx.update(teamPlans).set({ status: "cancelled" }).where(eq(teamPlans.id, planId)).run();
        return "cancelled" as const;
    });
}

export function createTasksForPlan(planId: string, workspaceId: string): AgentTask[] | undefined {
    return db.transaction((tx) => {
        const row = tx
            .select({ plan: teamPlans, conversationWorkspaceId: projectConversations.workspaceId })
            .from(teamPlans)
            .innerJoin(projectConversations, eq(teamPlans.conversationId, projectConversations.id))
            .where(eq(teamPlans.id, planId))
            .get();
        if (!row || row.conversationWorkspaceId !== workspaceId) return undefined;
        if (row.plan.status !== "approved") throw new Error("计划尚未确认");
        const existing = tx.select().from(agentTasks).where(eq(agentTasks.planId, planId)).orderBy(asc(agentTasks.sequence)).all();
        if (existing.length) return existing;

        const plan = teamPlanSchema.parse(JSON.parse(row.plan.planJson));
        const orderedPlanTasks = sortTeamPlanTasks(plan);
        const ids = new Map(orderedPlanTasks.map((task) => [task.key, randomUUID()]));
        const createdAt = new Date();
        const tasks: AgentTask[] = orderedPlanTasks.map((task, sequence) => ({
            id: ids.get(task.key)!,
            conversationId: row.plan.conversationId,
            projectId: row.plan.projectId,
            runId: row.plan.runId,
            planId: row.plan.id,
            runStepId: null,
            sourceMessageId: row.plan.sourceMessageId,
            sequence,
            role: task.role,
            title: task.title,
            description: task.description,
            expectedArtifact: task.expectedArtifact,
            completionCriteriaJson: JSON.stringify(task.completionCriteria),
            status: "queued",
            summary: null,
            errorMessage: null,
            provider: null,
            model: null,
            inputTokens: null,
            outputTokens: null,
            durationMs: null,
            startedAt: null,
            finishedAt: null,
            createdAt
        }));
        tx.insert(agentTasks).values(tasks).run();
        const dependencies = orderedPlanTasks.flatMap((task) => task.dependsOn.map((dependency) => ({
            taskId: ids.get(task.key)!,
            dependsOnTaskId: ids.get(dependency)!
        })));
        if (dependencies.length) tx.insert(agentTaskDependencies).values(dependencies).run();
        return tasks;
    });
}

const stepAgentForRole = {
    product: "planner",
    architect: "architect",
    engineer: "builder",
    quality: "qa"
} as const;

export function materializeApprovedPlanTasks(planId: string, workspaceId: string) {
    const tasks = createTasksForPlan(planId, workspaceId);
    if (!tasks) return undefined;
    return db.transaction((tx) => {
        const currentTasks = tx.select().from(agentTasks).where(eq(agentTasks.planId, planId)).orderBy(asc(agentTasks.sequence)).all();
        const existingSteps = tx.select().from(runSteps).where(eq(runSteps.runId, currentTasks[0]?.runId ?? "")).all();
        if (existingSteps.length) return currentTasks;
        const executableTasks = currentTasks.filter((task): task is typeof task & { role: keyof typeof stepAgentForRole } => task.role in stepAgentForRole);
        const steps = executableTasks.map((task, sequence) => ({
            id: randomUUID(),
            runId: task.runId,
            agent: stepAgentForRole[task.role],
            sequence,
            status: "queued" as const
        }));
        if (steps.length) tx.insert(runSteps).values(steps).run();
        for (const [index, task] of executableTasks.entries()) {
            tx.update(agentTasks).set({ runStepId: steps[index]!.id }).where(eq(agentTasks.id, task.id)).run();
        }
        return tx.select().from(agentTasks).where(eq(agentTasks.planId, planId)).orderBy(asc(agentTasks.sequence)).all();
    });
}

export function createEngineerModeTasks(input: {
    projectId: string;
    workspaceId: string;
    runId: string;
    sourceMessageId: string;
}) {
    return db.transaction((tx) => {
        const conversation = ensureConversation(tx, input.projectId, input.workspaceId);
        if (!conversation) return undefined;
        const run = tx.select().from(runs).where(and(eq(runs.id, input.runId), eq(runs.projectId, input.projectId))).get();
        if (!run) throw new Error("Run 不属于当前项目");
        const existing = tx.select().from(agentTasks).where(eq(agentTasks.runId, input.runId)).orderBy(asc(agentTasks.sequence)).all();
        if (existing.length) return existing;
        const steps = tx.select().from(runSteps).where(eq(runSteps.runId, input.runId)).orderBy(asc(runSteps.sequence)).all();
        const builderStep = steps.find((step) => step.agent === "builder");
        const qaStep = steps.find((step) => step.agent === "qa");
        if (!builderStep || !qaStep) throw new Error("工程师模式缺少必需 Step");
        const now = new Date();
        const engineerTaskId = randomUUID();
        const qualityTaskId = randomUUID();
        const tasks: AgentTask[] = [
            {
                id: engineerTaskId,
                conversationId: conversation.id,
                projectId: input.projectId,
                runId: input.runId,
                planId: null,
                runStepId: builderStep.id,
                sourceMessageId: input.sourceMessageId,
                sequence: 0,
                role: "engineer",
                title: run.baseSnapshotId ? "实现迭代需求" : "实现应用",
                description: run.request,
                expectedArtifact: "file_set",
                completionCriteriaJson: JSON.stringify(["生成文件通过协议", "实现用户要求的可见交互"]),
                status: "queued",
                summary: null,
                errorMessage: null,
                provider: null,
                model: null,
                inputTokens: null,
                outputTokens: null,
                durationMs: null,
                startedAt: null,
                finishedAt: null,
                createdAt: now
            },
            {
                id: qualityTaskId,
                conversationId: conversation.id,
                projectId: input.projectId,
                runId: input.runId,
                planId: null,
                runStepId: qaStep.id,
                sourceMessageId: input.sourceMessageId,
                sequence: 1,
                role: "quality",
                title: "验证实现",
                description: "基于真实编译诊断和验收标准检查实现",
                expectedArtifact: "qa_report",
                completionCriteriaJson: JSON.stringify(["Validation 和核心验收标准通过"]),
                status: "queued",
                summary: null,
                errorMessage: null,
                provider: null,
                model: null,
                inputTokens: null,
                outputTokens: null,
                durationMs: null,
                startedAt: null,
                finishedAt: null,
                createdAt: now
            }
        ];
        tx.insert(agentTasks).values(tasks).run();
        tx.insert(agentTaskDependencies).values({ taskId: qualityTaskId, dependsOnTaskId: engineerTaskId }).run();
        return tasks;
    });
}

export function createDirectTeamModeTasks(input: {
    projectId: string;
    workspaceId: string;
    runId: string;
    sourceMessageId: string;
}) {
    return db.transaction((tx) => {
        const conversation = ensureConversation(tx, input.projectId, input.workspaceId);
        if (!conversation) return undefined;
        const run = tx.select().from(runs).where(and(eq(runs.id, input.runId), eq(runs.projectId, input.projectId))).get();
        if (!run || run.mode !== "team") throw new Error("Run 不是开发团队模式");
        const existing = tx.select().from(agentTasks).where(eq(agentTasks.runId, input.runId)).orderBy(asc(agentTasks.sequence)).all();
        if (existing.length) return existing;
        const steps = tx.select().from(runSteps).where(eq(runSteps.runId, input.runId)).orderBy(asc(runSteps.sequence)).all();
        const stepByAgent = new Map(steps.map((step) => [step.agent, step]));
        const definitions = [
            { role: "product" as const, agent: "planner" as const, title: "整理产品目标", description: "明确用户目标、核心流程和验收标准", expectedArtifact: "product_spec" as const },
            { role: "architect" as const, agent: "architect" as const, title: "设计应用结构", description: "规划组件、交互和文件结构", expectedArtifact: "app_plan" as const },
            { role: "engineer" as const, agent: "builder" as const, title: "实现应用", description: run.request, expectedArtifact: "file_set" as const },
            { role: "quality" as const, agent: "qa" as const, title: "验证实现", description: "根据真实诊断执行质量门禁", expectedArtifact: "qa_report" as const }
        ];
        if (definitions.some((definition) => !stepByAgent.has(definition.agent))) throw new Error("开发团队 Run 缺少必需 Step");
        const ids = definitions.map(() => randomUUID());
        const leaderId = randomUUID();
        const now = new Date();
        const tasks: AgentTask[] = definitions.map((definition, sequence) => ({
            id: ids[sequence]!,
            conversationId: conversation.id,
            projectId: input.projectId,
            runId: input.runId,
            planId: null,
            runStepId: stepByAgent.get(definition.agent)!.id,
            sourceMessageId: input.sourceMessageId,
            sequence,
            role: definition.role,
            title: definition.title,
            description: definition.description,
            expectedArtifact: definition.expectedArtifact,
            completionCriteriaJson: JSON.stringify(["结构化产物已保存并通过后续依赖检查"]),
            status: "queued",
            summary: null,
            errorMessage: null,
            provider: null,
            model: null,
            inputTokens: null,
            outputTokens: null,
            durationMs: null,
            startedAt: null,
            finishedAt: null,
            createdAt: now
        }));
        tasks.push({
            id: leaderId,
            conversationId: conversation.id,
            projectId: input.projectId,
            runId: input.runId,
            planId: null,
            runStepId: null,
            sourceMessageId: input.sourceMessageId,
            sequence: 4,
            role: "leader",
            title: "汇报结果",
            description: "根据真实任务、Validation 和 Snapshot 汇报结果",
            expectedArtifact: null,
            completionCriteriaJson: JSON.stringify(["向用户说明完成项、未完成项和下一步"]),
            status: "queued",
            summary: null,
            errorMessage: null,
            provider: null,
            model: null,
            inputTokens: null,
            outputTokens: null,
            durationMs: null,
            startedAt: null,
            finishedAt: null,
            createdAt: now
        });
        tx.insert(agentTasks).values(tasks).run();
        tx.insert(agentTaskDependencies).values([
            { taskId: ids[1]!, dependsOnTaskId: ids[0]! },
            { taskId: ids[2]!, dependsOnTaskId: ids[1]! },
            { taskId: ids[3]!, dependsOnTaskId: ids[2]! },
            { taskId: leaderId, dependsOnTaskId: ids[3]! }
        ]).run();
        return tasks;
    });
}

export function attachMessageToRun(messageId: string, runId: string, workspaceId: string) {
    const message = db.transaction((tx) => {
        const row = tx
            .select({ message: projectMessages, conversationWorkspaceId: projectConversations.workspaceId })
            .from(projectMessages)
            .innerJoin(projectConversations, eq(projectMessages.conversationId, projectConversations.id))
            .where(eq(projectMessages.id, messageId))
            .get();
        if (!row || row.conversationWorkspaceId !== workspaceId) return undefined;
        const run = tx.select({ id: runs.id }).from(runs).where(and(eq(runs.id, runId), eq(runs.projectId, row.message.projectId))).get();
        if (!run) throw new Error("Run 不属于消息项目");
        tx.update(projectMessages).set({ runId }).where(eq(projectMessages.id, messageId)).run();
        return tx.select().from(projectMessages).where(eq(projectMessages.id, messageId)).get();
    });
    if (message) appendRunEvent(runId, "collaboration.message", {
        messageId: message.id,
        sequence: message.sequence,
        senderType: message.senderType,
        agentRole: message.agentRole,
        messageType: message.messageType
    });
    return message;
}

export function getWorkspaceProjectMessage(messageId: string, projectId: string, workspaceId: string) {
    return db
        .select({ message: projectMessages })
        .from(projectMessages)
        .innerJoin(projectConversations, eq(projectMessages.conversationId, projectConversations.id))
        .where(and(
            eq(projectMessages.id, messageId),
            eq(projectMessages.projectId, projectId),
            eq(projectConversations.workspaceId, workspaceId)
        ))
        .get()?.message;
}

export function activateQueuedProjectMessage(messageId: string, runId: string, workspaceId: string) {
    return db.transaction((tx) => {
        const row = tx
            .select({ message: projectMessages, conversationWorkspaceId: projectConversations.workspaceId })
            .from(projectMessages)
            .innerJoin(projectConversations, eq(projectMessages.conversationId, projectConversations.id))
            .where(eq(projectMessages.id, messageId))
            .get();
        if (!row || row.conversationWorkspaceId !== workspaceId || row.message.status !== "queued_for_next_run") return undefined;
        tx.update(projectMessages).set({ status: "active", runId }).where(and(
            eq(projectMessages.id, messageId),
            eq(projectMessages.status, "queued_for_next_run")
        )).run();
        return tx.select().from(projectMessages).where(eq(projectMessages.id, messageId)).get();
    });
}

export function queueProjectMessage(messageId: string, workspaceId: string) {
    return db.transaction((tx) => {
        const row = tx
            .select({ message: projectMessages, conversationWorkspaceId: projectConversations.workspaceId })
            .from(projectMessages)
            .innerJoin(projectConversations, eq(projectMessages.conversationId, projectConversations.id))
            .where(eq(projectMessages.id, messageId))
            .get();
        if (!row || row.conversationWorkspaceId !== workspaceId || row.message.runId || row.message.status !== "active") return undefined;
        tx.update(projectMessages).set({ status: "queued_for_next_run" }).where(and(
            eq(projectMessages.id, messageId),
            eq(projectMessages.status, "active")
        )).run();
        return tx.select().from(projectMessages).where(eq(projectMessages.id, messageId)).get();
    });
}

const taskTransitions: Record<AgentTaskStatus, AgentTaskStatus[]> = {
    draft: ["queued", "cancelled"],
    queued: ["running", "blocked", "cancelled"],
    running: ["completed", "failed", "cancelled"],
    completed: [],
    failed: [],
    cancelled: [],
    blocked: ["queued", "cancelled"]
};

export function transitionAgentTask(input: {
    taskId: string;
    workspaceId: string;
    status: AgentTaskStatus;
    summary?: string;
    errorMessage?: string;
}) {
    if (!agentTaskStatuses.includes(input.status)) throw new Error("任务状态无效");
    return db.transaction((tx) => {
        const row = tx
            .select({ task: agentTasks, conversationWorkspaceId: projectConversations.workspaceId })
            .from(agentTasks)
            .innerJoin(projectConversations, eq(agentTasks.conversationId, projectConversations.id))
            .where(eq(agentTasks.id, input.taskId))
            .get();
        if (!row || row.conversationWorkspaceId !== input.workspaceId) return undefined;
        if (row.task.status === input.status) return row.task;
        if (!taskTransitions[row.task.status].includes(input.status)) throw new Error(`不能从 ${row.task.status} 转换为 ${input.status}`);
        const now = new Date();
        tx.update(agentTasks).set({
            status: input.status,
            summary: input.summary,
            errorMessage: input.errorMessage,
            startedAt: input.status === "running" ? now : undefined,
            finishedAt: ["completed", "failed", "cancelled"].includes(input.status) ? now : undefined
        }).where(eq(agentTasks.id, input.taskId)).run();
        return tx.select().from(agentTasks).where(eq(agentTasks.id, input.taskId)).get();
    });
}

export function appendAgentActivity(input: {
    projectId: string;
    workspaceId: string;
    activityType: AgentActivityType;
    title: string;
    summary: string;
    runId?: string;
    taskId?: string;
    messageId?: string;
    agentRole?: DevelopmentAgentRole;
    payload?: unknown;
}): AgentActivity | undefined {
    if (!agentActivityTypes.includes(input.activityType)) throw new Error("Activity 类型无效");
    const payload = collaborationActivityPayloadSchema.parse(input.payload ?? {});
    const activity = db.transaction((tx) => {
        const conversation = ensureConversation(tx, input.projectId, input.workspaceId);
        if (!conversation) return undefined;
        if (input.runId) {
            const run = tx.select({ id: runs.id }).from(runs).where(and(eq(runs.id, input.runId), eq(runs.projectId, input.projectId))).get();
            if (!run) throw new Error("Run 不属于当前项目");
        }
        if (input.taskId) {
            const task = tx.select({ id: agentTasks.id }).from(agentTasks).where(and(eq(agentTasks.id, input.taskId), eq(agentTasks.projectId, input.projectId))).get();
            if (!task) throw new Error("任务不属于当前项目");
        }
        const activity: AgentActivity = {
            id: randomUUID(),
            conversationId: conversation.id,
            projectId: input.projectId,
            runId: input.runId ?? null,
            taskId: input.taskId ?? null,
            messageId: input.messageId ?? null,
            sequence: nextActivitySequence(tx, conversation.id),
            activityType: input.activityType,
            agentRole: input.agentRole ?? null,
            title: sanitizeCollaborationText(input.title),
            summary: sanitizeCollaborationText(input.summary),
            payloadJson: JSON.stringify(payload),
            createdAt: new Date()
        };
        tx.insert(agentActivities).values(activity).run();
        return activity;
    });
    if (activity?.runId) appendRunEvent(activity.runId, "collaboration.activity", {
        activityId: activity.id,
        sequence: activity.sequence,
        activityType: activity.activityType,
        taskId: activity.taskId,
        agentRole: activity.agentRole
    });
    return activity;
}

export function listAgentActivities(projectId: string, workspaceId: string, afterSequence = 0, limit = 100) {
    const collaboration = getProjectCollaboration(projectId, workspaceId);
    if (!collaboration) return undefined;
    return db.select().from(agentActivities).where(and(
        eq(agentActivities.conversationId, collaboration.conversation.id),
        afterSequence > 0 ? gt(agentActivities.sequence, afterSequence) : undefined
    )).orderBy(asc(agentActivities.sequence)).limit(Math.min(Math.max(limit, 1), 200)).all();
}

export function getLatestTeamPlan(runId: string) {
    return db.select().from(teamPlans).where(eq(teamPlans.runId, runId)).orderBy(desc(teamPlans.version)).get();
}

export function getWorkspaceTeamPlan(planId: string, workspaceId: string) {
    return db
        .select({ plan: teamPlans })
        .from(teamPlans)
        .innerJoin(projectConversations, eq(teamPlans.conversationId, projectConversations.id))
        .where(and(eq(teamPlans.id, planId), eq(projectConversations.workspaceId, workspaceId)))
        .get()?.plan;
}

export function getInternalTaskForStep(runStepId: string) {
    return db
        .select({ task: agentTasks, workspaceId: projectConversations.workspaceId })
        .from(agentTasks)
        .innerJoin(projectConversations, eq(agentTasks.conversationId, projectConversations.id))
        .where(eq(agentTasks.runStepId, runStepId))
        .get();
}

export function getInternalRunTasks(runId: string) {
    return db
        .select({ task: agentTasks, workspaceId: projectConversations.workspaceId })
        .from(agentTasks)
        .innerJoin(projectConversations, eq(agentTasks.conversationId, projectConversations.id))
        .where(eq(agentTasks.runId, runId))
        .orderBy(asc(agentTasks.sequence))
        .all();
}

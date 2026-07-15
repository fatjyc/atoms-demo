import { developmentAgents, type DevelopmentAgentRole } from "@/shared/agent-collaboration";
import { eq } from "drizzle-orm";
import { db } from "@/server/db/client";
import { agentTasks } from "@/server/db/schema";
import { parseStoredFiles } from "./file-protocol";
import { getProjectCollaboration } from "./collaboration-repository";
import { getProjectCurrentSnapshot, getRun, getRunArtifacts } from "./run-repository";

export interface HandoffContext {
    task: {
        id: string;
        role: DevelopmentAgentRole;
        title: string;
        description: string;
        completionCriteria: unknown;
    };
    userGoal: string;
    plan?: { goal: string; summary: string; version: number };
    dependencies: Array<{ taskId: string; role: DevelopmentAgentRole; title: string; summary?: string | null }>;
    artifacts: Array<{ kind: string; agent: string; content: unknown }>;
    currentFiles?: Array<{ path: string; content: string }>;
    limits: { maxFiles: number; maxRepairAttempts: number };
}

const artifactKindsByRole: Record<DevelopmentAgentRole, string[]> = {
    leader: ["product_spec", "app_plan", "qa_report", "validation"],
    product: ["product_spec"],
    architect: ["product_spec", "app_plan"],
    engineer: ["product_spec", "app_plan", "file_set", "patch_set"],
    quality: ["product_spec", "app_plan", "file_set", "validation", "patch_set", "qa_report"]
};

export function buildHandoffContext(taskId: string, workspaceId: string): HandoffContext | undefined {
    const taskRecord = db.select().from(agentTasks).where(eq(agentTasks.id, taskId)).get();
    if (!taskRecord) return undefined;
    const collaboration = getProjectCollaboration(taskRecord.projectId, workspaceId);
    if (!collaboration) return undefined;
    const task = collaboration.tasks.find((item) => item.id === taskId);
    if (!task) return undefined;
    const run = getRun(task.runId);
    if (!run) return undefined;
    const sourceMessage = collaboration.messages.find((message) => message.id === task.sourceMessageId);
    const plan = task.planId ? collaboration.plans.find((item) => item.id === task.planId) : undefined;
    const dependencyIds = collaboration.dependencies.filter((item) => item.taskId === task.id).map((item) => item.dependsOnTaskId);
    const dependencies = collaboration.tasks.filter((item) => dependencyIds.includes(item.id)).map((item) => ({
        taskId: item.id,
        role: item.role,
        title: item.title,
        summary: item.summary
    }));
    const allowedKinds = new Set(artifactKindsByRole[task.role]);
    const snapshot = getProjectCurrentSnapshot(run.projectId);
    const artifactRows = [...(snapshot ? getRunArtifacts(snapshot.runId) : []), ...getRunArtifacts(run.id)];
    const seenArtifacts = new Set<string>();
    const artifacts = artifactRows
        .filter((item) => !seenArtifacts.has(item.artifact.id) && seenArtifacts.add(item.artifact.id))
        .filter((item) => allowedKinds.has(item.artifact.kind))
        .map((item) => ({ kind: item.artifact.kind, agent: item.agent, content: JSON.parse(item.artifact.contentJson) as unknown }));

    return {
        task: {
            id: task.id,
            role: task.role,
            title: task.title,
            description: task.description,
            completionCriteria: JSON.parse(task.completionCriteriaJson) as unknown
        },
        userGoal: sourceMessage?.content ?? run.request,
        plan: plan ? { goal: plan.goal, summary: plan.summary, version: plan.version } : undefined,
        dependencies,
        artifacts,
        currentFiles: task.role === "engineer" && snapshot ? parseStoredFiles(snapshot.filesJson) : undefined,
        limits: { maxFiles: 24, maxRepairAttempts: 2 }
    };
}

export function handoffSummary(context: HandoffContext) {
    const agent = developmentAgents[context.task.role];
    return `${agent.name} 接收“${context.task.title}”，包含 ${context.dependencies.length} 个前置交接和 ${context.artifacts.length} 个结构化产物。`;
}

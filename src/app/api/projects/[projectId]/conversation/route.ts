import { NextResponse } from "next/server";
import { startGraphRun } from "@/server/agents/graph-runtime";
import {
    appendAgentActivity,
    appendProjectMessage,
    attachMessageToRun,
    createEngineerModeTasks,
    getProjectCollaboration,
    queueProjectMessage
} from "@/server/agents/collaboration-repository";
import { projectCollaborationProjection } from "@/server/agents/collaboration-projection";
import { mentionErrorMessage, parseAgentMentions } from "@/server/agents/mentions";
import { getConfiguredProvider } from "@/server/agents/providers";
import { getActiveProjectRun } from "@/server/agents/run-repository";
import { isAgentCollaborationEnabled } from "@/server/features";
import { findWorkspaceProject } from "@/server/repositories/projects";
import { getWorkspaceId } from "@/server/workspace-session";
import { projectMessageInputSchema } from "@/shared/schemas/collaboration";
import { guardrailErrorResponse, isGuardrailError } from "@/server/guardrails/errors";
import { admitRunRequest } from "@/server/guardrails/run-admission";
import { getWorkspaceUsageSummary } from "@/server/guardrails/usage";

export const runtime = "nodejs";

export async function GET(_: Request, { params }: { params: Promise<{ projectId: string }> }) {
    if (!isAgentCollaborationEnabled()) return NextResponse.json({ error: "开发协作工作台未启用" }, { status: 404 });
    const workspaceId = await getWorkspaceId();
    if (!workspaceId) return NextResponse.json({ error: "Workspace 不存在" }, { status: 401 });
    const { projectId } = await params;
    const project = await findWorkspaceProject(projectId, workspaceId);
    if (!project) return NextResponse.json({ error: "项目不存在" }, { status: 404 });
    const collaboration = getProjectCollaboration(project.id, workspaceId);
    if (!collaboration) return NextResponse.json({ error: "项目会话不存在" }, { status: 404 });
    return NextResponse.json({ ...projectCollaborationProjection(collaboration), usage: getWorkspaceUsageSummary(workspaceId) });
}

export async function POST(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
    if (!isAgentCollaborationEnabled()) return NextResponse.json({ error: "开发协作工作台未启用" }, { status: 404 });
    const workspaceId = await getWorkspaceId();
    if (!workspaceId) return NextResponse.json({ error: "Workspace 不存在" }, { status: 401 });
    const { projectId } = await params;
    const project = await findWorkspaceProject(projectId, workspaceId);
    if (!project) return NextResponse.json({ error: "项目不存在" }, { status: 404 });
    const parsed = projectMessageInputSchema.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "消息无效" }, { status: 400 });
    const mentionError = mentionErrorMessage(parsed.data.content);
    if (mentionError) return NextResponse.json({ error: mentionError }, { status: 400 });
    const mentions = parseAgentMentions(parsed.data.content).roles;
    const activeRun = getActiveProjectRun(project.id);
    const appended = appendProjectMessage({
        projectId: project.id,
        workspaceId,
        senderType: "user",
        content: parsed.data.content,
        mentions,
        idempotencyKey: parsed.data.idempotencyKey,
        status: activeRun ? "queued_for_next_run" : "active",
        metadata: { mode: parsed.data.mode }
    });
    if (!appended) return NextResponse.json({ error: "项目不存在" }, { status: 404 });
    if (!appended.created && appended.message.runId) {
        return NextResponse.json({ message: appended.message, runId: appended.message.runId, duplicate: true }, { status: 200 });
    }
    if (activeRun) {
        return NextResponse.json({ message: appended.message, queued: true, activeRunId: activeRun.id }, { status: 202 });
    }

    const provider = getConfiguredProvider();
    let runId: string;
    try {
        runId = admitRunRequest(request, {
            workspaceId,
            projectId: project.id,
            mode: parsed.data.mode,
            request: parsed.data.content,
            provider: provider.name,
            model: provider.model,
            planning: parsed.data.mode === "team"
        });
    } catch (error) {
        if (isGuardrailError(error)) {
            const queuedMessage = queueProjectMessage(appended.message.id, workspaceId) ?? appended.message;
            return guardrailErrorResponse(error, { queued: true, messageId: queuedMessage.id });
        }
        const concurrentRun = getActiveProjectRun(project.id);
        if (!concurrentRun) throw error;
        const queuedMessage = queueProjectMessage(appended.message.id, workspaceId) ?? appended.message;
        return NextResponse.json({ message: queuedMessage, queued: true, activeRunId: concurrentRun.id }, { status: 202 });
    }
    attachMessageToRun(appended.message.id, runId, workspaceId);

    if (parsed.data.mode === "team") {
        void startGraphRun({ runId, sourceMessageId: appended.message.id, workspaceId });
    } else {
        const tasks = createEngineerModeTasks({ projectId: project.id, workspaceId, runId, sourceMessageId: appended.message.id }) ?? [];
        for (const task of tasks) {
            appendAgentActivity({
                projectId: project.id,
                workspaceId,
                runId,
                taskId: task.id,
                activityType: "task.assigned",
                agentRole: task.role,
                title: `${task.role === "engineer" ? "Alex" : "Quinn"} 已接收任务`,
                summary: task.title
            });
        }
        void startGraphRun({ runId, sourceMessageId: appended.message.id, workspaceId });
    }

    return NextResponse.json({ message: { ...appended.message, runId }, runId, queued: false }, { status: 202 });
}

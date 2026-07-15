import { NextResponse } from "next/server";
import {
    activateQueuedProjectMessage,
    appendAgentActivity,
    createEngineerModeTasks,
    getWorkspaceProjectMessage
} from "@/server/agents/collaboration-repository";
import { startGraphRun } from "@/server/agents/graph-runtime";
import { getConfiguredProvider } from "@/server/agents/providers";
import { getActiveProjectRun } from "@/server/agents/run-repository";
import { isAgentCollaborationEnabled } from "@/server/features";
import { findWorkspaceProject } from "@/server/repositories/projects";
import { getWorkspaceId } from "@/server/workspace-session";
import { guardrailErrorResponse, isGuardrailError } from "@/server/guardrails/errors";
import { admitRunRequest } from "@/server/guardrails/run-admission";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ projectId: string; messageId: string }> }) {
    if (!isAgentCollaborationEnabled()) return NextResponse.json({ error: "开发协作工作台未启用" }, { status: 404 });
    const workspaceId = await getWorkspaceId();
    if (!workspaceId) return NextResponse.json({ error: "Workspace 不存在" }, { status: 401 });
    const { projectId, messageId } = await params;
    const project = await findWorkspaceProject(projectId, workspaceId);
    if (!project) return NextResponse.json({ error: "项目不存在" }, { status: 404 });
    const message = getWorkspaceProjectMessage(messageId, project.id, workspaceId);
    if (!message) return NextResponse.json({ error: "消息不存在" }, { status: 404 });
    if (message.status !== "queued_for_next_run") return NextResponse.json({ error: "消息当前不能启动迭代" }, { status: 409 });
    const active = getActiveProjectRun(project.id);
    if (active) return NextResponse.json({ error: "项目仍有活动 Run" }, { status: 409 });
    const metadata = JSON.parse(message.metadataJson) as { mode?: "quick" | "team" };
    const mode = metadata.mode === "team" ? "team" : "quick";
    const provider = getConfiguredProvider();
    let runId: string;
    try {
        runId = admitRunRequest(request, {
            workspaceId,
            projectId: project.id,
            mode,
            request: message.content,
            provider: provider.name,
            model: provider.model,
            planning: mode === "team"
        });
    } catch (error) {
        if (isGuardrailError(error)) return guardrailErrorResponse(error);
        if (getActiveProjectRun(project.id)) return NextResponse.json({ error: "消息已被其他请求处理" }, { status: 409 });
        throw error;
    }
    if (!activateQueuedProjectMessage(message.id, runId, workspaceId)) return NextResponse.json({ error: "消息已被其他请求处理" }, { status: 409 });
    if (mode === "team") {
        void startGraphRun({ runId, sourceMessageId: message.id, workspaceId });
    } else {
        const tasks = createEngineerModeTasks({ projectId: project.id, workspaceId, runId, sourceMessageId: message.id }) ?? [];
        for (const task of tasks) appendAgentActivity({
            projectId: project.id,
            workspaceId,
            runId,
            taskId: task.id,
            activityType: "task.assigned",
            agentRole: task.role,
            title: "任务已委派",
            summary: task.title
        });
        void startGraphRun({ runId, sourceMessageId: message.id, workspaceId });
    }
    return NextResponse.json({ runId }, { status: 202 });
}

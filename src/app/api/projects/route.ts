import { NextResponse } from "next/server";
import { startGraphRun } from "@/server/agents/graph-runtime";
import {
    appendAgentActivity,
    appendProjectMessage,
    attachMessageToRun,
    createEngineerModeTasks
} from "@/server/agents/collaboration-repository";
import { getConfiguredProvider } from "@/server/agents/providers";
import { isAgentCollaborationEnabled } from "@/server/features";
import { createProject, deleteWorkspaceProject } from "@/server/repositories/projects";
import { getWorkspaceId } from "@/server/workspace-session";
import { createProjectSchema } from "@/shared/schemas/project";
import { guardrailErrorResponse, isGuardrailError } from "@/server/guardrails/errors";
import { admitRunRequest } from "@/server/guardrails/run-admission";

export const runtime = "nodejs";

export async function POST(request: Request) {
    const workspaceId = await getWorkspaceId();
    if (!workspaceId) return NextResponse.json({ error: "请先登录" }, { status: 401 });

    const parsed = createProjectSchema.safeParse(await request.json());
    if (!parsed.success) {
        return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "输入无效" }, { status: 400 });
    }

    const project = await createProject(workspaceId, parsed.data.prompt);
    if (!isAgentCollaborationEnabled() || !parsed.data.startRun) {
        return NextResponse.json({ project, mode: parsed.data.mode }, { status: 201 });
    }

    const source = appendProjectMessage({
        projectId: project.id,
        workspaceId,
        senderType: "user",
        content: parsed.data.prompt,
        idempotencyKey: `initial-run:${project.id}`,
        metadata: { mode: parsed.data.mode, source: "initial_prompt" }
    });
    if (!source) return NextResponse.json({ error: "项目会话创建失败" }, { status: 500 });

    const provider = getConfiguredProvider();
    let runId: string;
    try {
        runId = admitRunRequest(request, {
            workspaceId,
            projectId: project.id,
            mode: parsed.data.mode,
            request: parsed.data.prompt,
            provider: provider.name,
            model: provider.model,
            planning: parsed.data.mode === "team"
        });
    } catch (error) {
        if (isGuardrailError(error)) {
            await deleteWorkspaceProject(project.id, workspaceId);
            return guardrailErrorResponse(error);
        }
        throw error;
    }
    attachMessageToRun(source.message.id, runId, workspaceId);

    if (parsed.data.mode === "team") {
        void startGraphRun({ runId, sourceMessageId: source.message.id, workspaceId });
    } else {
        const tasks = createEngineerModeTasks({
            projectId: project.id,
            workspaceId,
            runId,
            sourceMessageId: source.message.id
        }) ?? [];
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
        void startGraphRun({ runId, sourceMessageId: source.message.id, workspaceId });
    }

    return NextResponse.json({ project, mode: parsed.data.mode, runId }, { status: 201 });
}

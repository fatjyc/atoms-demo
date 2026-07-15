import { NextResponse } from "next/server";
import { startGraphRun } from "@/server/agents/graph-runtime";
import { appendProjectMessage, createDirectTeamModeTasks, createEngineerModeTasks } from "@/server/agents/collaboration-repository";
import { getConfiguredProvider } from "@/server/agents/providers";
import { createRun, getActiveProjectRun } from "@/server/agents/run-repository";
import { findWorkspaceProject } from "@/server/repositories/projects";
import { getWorkspaceId } from "@/server/workspace-session";
import { createRunSchema } from "@/shared/schemas/project";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
    const workspaceId = await getWorkspaceId();
    if (!workspaceId) return NextResponse.json({ error: "Workspace 不存在" }, { status: 401 });
    const { projectId } = await params;
    const project = await findWorkspaceProject(projectId, workspaceId);
    if (!project) return NextResponse.json({ error: "项目不存在" }, { status: 404 });

    const body = await request.json().catch(() => undefined);
    const parsed = createRunSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "运行模式无效" }, { status: 400 });
    const activeRun = getActiveProjectRun(project.id);
    if (activeRun) return NextResponse.json({ runId: activeRun.id }, { status: 200 });
    const provider = getConfiguredProvider();
    let runId: string;
    try {
        runId = createRun(project.id, parsed.data.mode, parsed.data.request ?? project.initialPrompt, provider.name, provider.model);
    } catch (error) {
        const concurrentRun = getActiveProjectRun(project.id);
        if (concurrentRun) return NextResponse.json({ runId: concurrentRun.id }, { status: 200 });
        throw error;
    }
    const source = appendProjectMessage({
        projectId: project.id,
        workspaceId,
        runId,
        senderType: "user",
        content: parsed.data.request ?? project.initialPrompt,
        idempotencyKey: `runs-api:${runId}`,
        metadata: { mode: parsed.data.mode, source: "runs_api" }
    });
    if (!source) return NextResponse.json({ error: "项目会话创建失败" }, { status: 500 });
    if (parsed.data.mode === "team") {
        createDirectTeamModeTasks({ projectId: project.id, workspaceId, runId, sourceMessageId: source.message.id });
    } else {
        createEngineerModeTasks({ projectId: project.id, workspaceId, runId, sourceMessageId: source.message.id });
    }
    void startGraphRun({ runId, sourceMessageId: source.message.id, workspaceId });

    return NextResponse.json({ runId }, { status: 202 });
}

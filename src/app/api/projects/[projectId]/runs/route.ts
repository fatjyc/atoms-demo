import { NextResponse } from "next/server";
import { executeRun } from "@/server/agents/orchestrator";
import { getConfiguredProvider } from "@/server/agents/providers";
import { createRun, getProjectRuns } from "@/server/agents/run-repository";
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

    const parsed = createRunSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "运行模式无效" }, { status: 400 });
    const activeRun = getProjectRuns(project.id).find((run) => ["queued", "running", "validating", "repairing"].includes(run.status));
    if (activeRun) return NextResponse.json({ runId: activeRun.id }, { status: 200 });
    const provider = getConfiguredProvider();
    const runId = createRun(project.id, parsed.data.mode, parsed.data.request ?? project.initialPrompt, provider.name, provider.model);
    void executeRun(runId);

    return NextResponse.json({ runId }, { status: 202 });
}

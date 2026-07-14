import { NextResponse } from "next/server";
import { restoreProjectSnapshot } from "@/server/agents/run-repository";
import { findWorkspaceProject } from "@/server/repositories/projects";
import { getWorkspaceId } from "@/server/workspace-session";

export const runtime = "nodejs";

export async function POST(
    _request: Request,
    { params }: { params: Promise<{ projectId: string; snapshotId: string }> }
) {
    const workspaceId = await getWorkspaceId();
    if (!workspaceId) return NextResponse.json({ error: "Workspace 不存在" }, { status: 401 });
    const { projectId, snapshotId } = await params;
    const project = await findWorkspaceProject(projectId, workspaceId);
    if (!project) return NextResponse.json({ error: "项目不存在" }, { status: 404 });
    try {
        return NextResponse.json({ snapshot: restoreProjectSnapshot(project.id, snapshotId) }, { status: 201 });
    } catch (error) {
        const message = error instanceof Error ? error.message : "恢复失败";
        return NextResponse.json({ error: message }, { status: message.includes("活动 Run") ? 409 : 404 });
    }
}

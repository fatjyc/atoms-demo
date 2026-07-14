import { NextResponse } from "next/server";
import { revokeSnapshotShare } from "@/server/delivery/share-repository";
import { findWorkspaceProject } from "@/server/repositories/projects";
import { getWorkspaceId } from "@/server/workspace-session";

export const runtime = "nodejs";

export async function DELETE(_request: Request, { params }: { params: Promise<{ projectId: string; shareId: string }> }) {
    const workspaceId = await getWorkspaceId();
    if (!workspaceId) return NextResponse.json({ error: "Workspace 不存在" }, { status: 401 });
    const { projectId, shareId } = await params;
    const project = await findWorkspaceProject(projectId, workspaceId);
    if (!project) return NextResponse.json({ error: "项目不存在" }, { status: 404 });
    if (!revokeSnapshotShare(project.id, shareId)) return NextResponse.json({ error: "分享不存在" }, { status: 404 });
    return NextResponse.json({ revoked: true });
}

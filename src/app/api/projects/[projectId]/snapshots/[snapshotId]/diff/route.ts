import { NextResponse } from "next/server";
import { findProjectSnapshot, findSnapshotParent } from "@/server/agents/run-repository";
import { createSnapshotTextDiff } from "@/server/agents/snapshot-diff";
import { findWorkspaceProject } from "@/server/repositories/projects";
import { getWorkspaceId } from "@/server/workspace-session";

export const runtime = "nodejs";

export async function GET(
    request: Request,
    { params }: { params: Promise<{ projectId: string; snapshotId: string }> }
) {
    const workspaceId = await getWorkspaceId();
    if (!workspaceId) return NextResponse.json({ error: "Workspace 不存在" }, { status: 401 });
    const { projectId, snapshotId } = await params;
    const project = await findWorkspaceProject(projectId, workspaceId);
    if (!project) return NextResponse.json({ error: "项目不存在" }, { status: 404 });
    const snapshot = findProjectSnapshot(project.id, snapshotId);
    if (!snapshot) return NextResponse.json({ error: "版本不存在" }, { status: 404 });
    const path = new URL(request.url).searchParams.get("path");
    if (!path) return NextResponse.json({ error: "请选择需要查看的文件" }, { status: 400 });

    try {
        return NextResponse.json(createSnapshotTextDiff(snapshot, findSnapshotParent(snapshot), path));
    } catch (error) {
        return NextResponse.json({ error: error instanceof Error ? error.message : "无法生成差异" }, { status: 400 });
    }
}

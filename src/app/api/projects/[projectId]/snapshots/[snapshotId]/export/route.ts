import { NextResponse } from "next/server";
import { findProjectSnapshot } from "@/server/agents/run-repository";
import { createProjectZipStream, exportFilename } from "@/server/delivery/project-export";
import { findWorkspaceProject } from "@/server/repositories/projects";
import { getWorkspaceId } from "@/server/workspace-session";

export const runtime = "nodejs";

export async function GET(
    _request: Request,
    { params }: { params: Promise<{ projectId: string; snapshotId: string }> }
) {
    const workspaceId = await getWorkspaceId();
    if (!workspaceId) return NextResponse.json({ error: "Workspace 不存在" }, { status: 401 });
    const { projectId, snapshotId } = await params;
    const project = await findWorkspaceProject(projectId, workspaceId);
    if (!project) return NextResponse.json({ error: "项目不存在" }, { status: 404 });
    const snapshot = findProjectSnapshot(project.id, snapshotId);
    if (!snapshot) return NextResponse.json({ error: "版本不存在" }, { status: 404 });

    try {
        return new Response(createProjectZipStream(project, snapshot), {
            headers: {
                "content-type": "application/zip",
                "content-disposition": `attachment; filename="${exportFilename(snapshot)}"`,
                "cache-control": "private, no-store",
                "x-content-type-options": "nosniff"
            }
        });
    } catch (error) {
        return NextResponse.json({ error: error instanceof Error ? error.message : "导出失败" }, { status: 400 });
    }
}

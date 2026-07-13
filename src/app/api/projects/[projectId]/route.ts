import { NextResponse } from "next/server";
import { getProjectCurrentSnapshot, getRunArtifacts, listProjectSnapshots } from "@/server/agents/run-repository";
import { findWorkspaceProject } from "@/server/repositories/projects";
import { getWorkspaceId } from "@/server/workspace-session";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ projectId: string }> }) {
    const workspaceId = await getWorkspaceId();
    if (!workspaceId) return NextResponse.json({ error: "Workspace 不存在" }, { status: 401 });
    const { projectId } = await params;
    const project = await findWorkspaceProject(projectId, workspaceId);
    if (!project) return NextResponse.json({ error: "项目不存在" }, { status: 404 });
    const snapshot = getProjectCurrentSnapshot(project.id);
    const projectSnapshots = listProjectSnapshots(project.id);
    return NextResponse.json({
        project,
        snapshot: snapshot ? { ...snapshot, files: JSON.parse(snapshot.filesJson) as Array<{ path: string; content: string }> } : null,
        snapshots: projectSnapshots.map((item) => ({
            id: item.id,
            versionNumber: item.versionNumber,
            summary: item.summary,
            createdAt: item.createdAt,
            isCurrent: item.id === project.currentSnapshotId,
            files: JSON.parse(item.filesJson) as Array<{ path: string; content: string }>
        })),
        artifacts: snapshot ? getRunArtifacts(snapshot.runId).map((item) => ({
            id: item.artifact.id,
            kind: item.artifact.kind,
            agent: item.agent,
            content: JSON.parse(item.artifact.contentJson) as unknown
        })) : []
    });
}

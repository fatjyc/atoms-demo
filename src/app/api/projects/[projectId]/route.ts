import { NextResponse } from "next/server";
import { findSnapshotParent, getProjectCurrentSnapshot, getProjectRuns, getRunArtifacts, getRunSteps, listProjectSnapshots } from "@/server/agents/run-repository";
import { deleteWorkspaceProject, findWorkspaceProject } from "@/server/repositories/projects";
import { getWorkspaceId } from "@/server/workspace-session";
import { parseStoredFiles } from "@/server/agents/file-protocol";
import { classifySnapshotChanges } from "@/server/agents/snapshot-diff";
import { getWorkspaceUsageSummary } from "@/server/guardrails/usage";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ projectId: string }> }) {
    const workspaceId = await getWorkspaceId();
    if (!workspaceId) return NextResponse.json({ error: "Workspace 不存在" }, { status: 401 });
    const { projectId } = await params;
    const project = await findWorkspaceProject(projectId, workspaceId);
    if (!project) return NextResponse.json({ error: "项目不存在" }, { status: 404 });
    const snapshot = getProjectCurrentSnapshot(project.id);
    const projectSnapshots = listProjectSnapshots(project.id);
    const latestRun = getProjectRuns(project.id)[0];
    const latestRunArtifacts = latestRun ? getRunArtifacts(latestRun.id) : [];
    const snapshotArtifacts = snapshot ? getRunArtifacts(snapshot.runId) : [];
    const visibleArtifacts = latestRunArtifacts.length ? latestRunArtifacts : snapshotArtifacts;
    return NextResponse.json({
        project,
        snapshot: snapshot ? { ...snapshot, files: parseStoredFiles(snapshot.filesJson) } : null,
        snapshots: projectSnapshots.map((item) => ({
            id: item.id,
            versionNumber: item.versionNumber,
            summary: item.summary,
            sourceType: item.sourceType,
            restoredFromSnapshotId: item.restoredFromSnapshotId,
            createdAt: item.createdAt,
            isCurrent: item.id === project.currentSnapshotId,
            files: parseStoredFiles(item.filesJson),
            changes: classifySnapshotChanges(item, findSnapshotParent(item))
        })),
        artifacts: visibleArtifacts.map((item) => ({
            id: item.artifact.id,
            kind: item.artifact.kind,
            agent: item.agent,
            content: JSON.parse(item.artifact.contentJson) as unknown,
            createdAt: item.artifact.createdAt
        })),
        latestRun: latestRun ? {
            ...latestRun,
            steps: getRunSteps(latestRun.id).map((step) => ({
                ...step,
                artifactId: latestRunArtifacts.find((item) => item.agent === step.agent)?.artifact.id
            }))
        } : null,
        usage: getWorkspaceUsageSummary(workspaceId)
    });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ projectId: string }> }) {
    const workspaceId = await getWorkspaceId();
    if (!workspaceId) return NextResponse.json({ error: "Workspace 不存在" }, { status: 401 });
    const { projectId } = await params;
    const result = await deleteWorkspaceProject(projectId, workspaceId);
    if (result === "not-found") return NextResponse.json({ error: "项目不存在" }, { status: 404 });
    if (result === "active-run") return NextResponse.json({ error: "项目仍有活动 Run，结束后才能删除" }, { status: 409 });
    return NextResponse.json({ deleted: true });
}

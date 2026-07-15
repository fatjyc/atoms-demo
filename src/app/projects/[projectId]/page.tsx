import { notFound, redirect } from "next/navigation";
import { findWorkspaceProject } from "@/server/repositories/projects";
import { findSnapshotParent, getProjectCurrentSnapshot, getProjectRuns, getRunArtifacts, getRunSteps, listProjectSnapshots } from "@/server/agents/run-repository";
import { getWorkspaceId } from "@/server/workspace-session";
import { parseStoredFiles } from "@/server/agents/file-protocol";
import { classifySnapshotChanges } from "@/server/agents/snapshot-diff";
import { ProjectClient } from "./project-client";
import { getProjectCollaboration } from "@/server/agents/collaboration-repository";
import { projectCollaborationProjection } from "@/server/agents/collaboration-projection";
import { isAgentCollaborationEnabled } from "@/server/features";
import { getWorkspaceUsageSummary } from "@/server/guardrails/usage";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function ProjectPage({
    params,
    searchParams
}: {
    params: Promise<{ projectId: string }>;
    searchParams: Promise<{ mode?: string }>;
}) {
    const workspaceId = await getWorkspaceId();
    if (!workspaceId) redirect("/");
    const { projectId } = await params;
    const project = await findWorkspaceProject(projectId, workspaceId);
    if (!project) notFound();
    const query = await searchParams;
    const latestRun = getProjectRuns(project.id)[0];
    const mode = latestRun?.mode ?? (query.mode === "quick" ? "quick" : "team");
    const snapshot = getProjectCurrentSnapshot(project.id);
    const initialFiles = snapshot ? parseStoredFiles(snapshot.filesJson) : [];
    const initialSnapshots = listProjectSnapshots(project.id).map((item) => ({
        id: item.id,
        versionNumber: item.versionNumber,
        summary: item.summary,
        sourceType: item.sourceType,
        restoredFromSnapshotId: item.restoredFromSnapshotId,
        createdAt: item.createdAt.toISOString(),
        isCurrent: item.id === project.currentSnapshotId,
        files: parseStoredFiles(item.filesJson),
        changes: classifySnapshotChanges(item, findSnapshotParent(item))
    }));
    const snapshotArtifacts = snapshot ? getRunArtifacts(snapshot.runId) : [];
    const latestArtifacts = latestRun ? getRunArtifacts(latestRun.id) : [];
    const visibleArtifacts = latestArtifacts.length ? latestArtifacts : snapshotArtifacts;
    const initialArtifacts = visibleArtifacts.map((item) => ({
        id: item.artifact.id,
        kind: item.artifact.kind,
        agent: item.agent,
        content: JSON.parse(item.artifact.contentJson) as unknown,
        createdAt: item.artifact.createdAt.toISOString()
    }));
    const latestRunArtifacts = latestArtifacts;
    const collaborationEnabled = isAgentCollaborationEnabled();
    const collaboration = collaborationEnabled ? getProjectCollaboration(project.id, workspaceId) : undefined;
    const initialUsage = getWorkspaceUsageSummary(workspaceId);
    const initialRun = latestRun ? {
        id: latestRun.id,
        status: latestRun.status,
        mode: latestRun.mode,
        provider: latestRun.provider,
        model: latestRun.model,
        inputTokens: latestRun.inputTokens,
        outputTokens: latestRun.outputTokens,
        startedAt: latestRun.startedAt?.toISOString() ?? null,
        finishedAt: latestRun.finishedAt?.toISOString() ?? null,
        steps: getRunSteps(latestRun.id).map((step) => ({
            id: step.id,
            agent: step.agent,
            status: step.status,
            artifactId: latestRunArtifacts.find((item) => item.agent === step.agent)?.artifact.id
        }))
    } : undefined;

    return (
        <ProjectClient
            project={{ id: project.id, name: project.name, initialPrompt: project.initialPrompt }}
            mode={mode}
            initialFiles={initialFiles}
            initialSnapshots={initialSnapshots}
            initialArtifacts={initialArtifacts}
            initialRun={initialRun}
            initialUsage={initialUsage}
            collaborationEnabled={collaborationEnabled}
            initialCollaboration={collaboration ? { ...projectCollaborationProjection(collaboration), usage: initialUsage } : undefined}
        />
    );
}

import { notFound, redirect } from "next/navigation";
import { findWorkspaceProject } from "@/server/repositories/projects";
import { getProjectCurrentSnapshot, getRunArtifacts, listProjectSnapshots } from "@/server/agents/run-repository";
import { getWorkspaceId } from "@/server/workspace-session";
import { ProjectClient } from "./project-client";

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
    const mode = query.mode === "quick" ? "quick" : "team";
    const snapshot = getProjectCurrentSnapshot(project.id);
    const initialFiles = snapshot ? JSON.parse(snapshot.filesJson) as Array<{ path: string; content: string }> : [];
    const initialSnapshots = listProjectSnapshots(project.id).map((item) => ({
        id: item.id,
        versionNumber: item.versionNumber,
        summary: item.summary,
        createdAt: item.createdAt.toISOString(),
        isCurrent: item.id === project.currentSnapshotId,
        files: JSON.parse(item.filesJson) as Array<{ path: string; content: string }>
    }));
    const initialArtifacts = snapshot ? getRunArtifacts(snapshot.runId).map((item) => ({
        id: item.artifact.id,
        kind: item.artifact.kind,
        agent: item.agent,
        content: JSON.parse(item.artifact.contentJson) as unknown
    })) : [];

    return (
        <ProjectClient
            project={{ id: project.id, name: project.name, initialPrompt: project.initialPrompt }}
            mode={mode}
            initialFiles={initialFiles}
            initialSnapshots={initialSnapshots}
            initialArtifacts={initialArtifacts}
        />
    );
}

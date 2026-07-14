import { notFound, redirect } from "next/navigation";
import { parseStoredFiles } from "@/server/agents/file-protocol";
import { findProjectSnapshot } from "@/server/agents/run-repository";
import { findWorkspaceProject } from "@/server/repositories/projects";
import { getWorkspaceId } from "@/server/workspace-session";
import { StandalonePreviewClient } from "./standalone-preview-client";

export const dynamic = "force-dynamic";

export default async function StandalonePreviewPage({ params }: { params: Promise<{ projectId: string; snapshotId: string }> }) {
    const workspaceId = await getWorkspaceId();
    if (!workspaceId) redirect("/");
    const { projectId, snapshotId } = await params;
    const project = await findWorkspaceProject(projectId, workspaceId);
    if (!project) notFound();
    const snapshot = findProjectSnapshot(project.id, snapshotId);
    if (!snapshot) notFound();

    return <StandalonePreviewClient projectName={project.name} versionNumber={snapshot.versionNumber} files={parseStoredFiles(snapshot.filesJson)} />;
}

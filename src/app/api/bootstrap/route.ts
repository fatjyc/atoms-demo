import { NextResponse } from "next/server";
import { listWorkspaceProjects } from "@/server/repositories/projects";
import { findWorkspace } from "@/server/repositories/workspaces";
import { getCurrentSession } from "@/server/workspace-session";

export const runtime = "nodejs";

export async function GET() {
    const session = await getCurrentSession();
    if (!session) return NextResponse.json({ user: null, workspace: null, projects: [] });
    const workspace = await findWorkspace(session.workspace.id);
    if (!workspace) return NextResponse.json({ user: null, workspace: null, projects: [] });

    return NextResponse.json({
        user: { id: session.user.id, email: session.user.email, displayName: session.user.displayName },
        workspace,
        projects: await listWorkspaceProjects(workspace.id)
    });
}

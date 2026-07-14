import { NextResponse } from "next/server";
import { findProjectSnapshot } from "@/server/agents/run-repository";
import { createSnapshotShare, listSnapshotShares } from "@/server/delivery/share-repository";
import { findWorkspaceProject } from "@/server/repositories/projects";
import { getWorkspaceId } from "@/server/workspace-session";

export const runtime = "nodejs";

function shareView(request: Request, share: ReturnType<typeof createSnapshotShare>) {
    const publicOrigin = process.env.PUBLIC_APP_URL?.trim()
        ? new URL(process.env.PUBLIC_APP_URL).origin
        : new URL(request.url).origin;
    return {
        id: share.id,
        url: new URL(`/share/${share.token}`, publicOrigin).toString(),
        createdAt: share.createdAt,
        revokedAt: share.revokedAt
    };
}

async function authorize(params: Promise<{ projectId: string; snapshotId: string }>) {
    const workspaceId = await getWorkspaceId();
    if (!workspaceId) return { error: NextResponse.json({ error: "Workspace 不存在" }, { status: 401 }) };
    const { projectId, snapshotId } = await params;
    const project = await findWorkspaceProject(projectId, workspaceId);
    if (!project) return { error: NextResponse.json({ error: "项目不存在" }, { status: 404 }) };
    if (!findProjectSnapshot(project.id, snapshotId)) return { error: NextResponse.json({ error: "版本不存在" }, { status: 404 }) };
    return { project, snapshotId };
}

export async function GET(request: Request, { params }: { params: Promise<{ projectId: string; snapshotId: string }> }) {
    const authorized = await authorize(params);
    if (authorized.error) return authorized.error;
    return NextResponse.json({ shares: listSnapshotShares(authorized.project.id, authorized.snapshotId).map((share) => shareView(request, share)) });
}

export async function POST(request: Request, { params }: { params: Promise<{ projectId: string; snapshotId: string }> }) {
    const authorized = await authorize(params);
    if (authorized.error) return authorized.error;
    try {
        const share = createSnapshotShare(authorized.project.id, authorized.snapshotId);
        return NextResponse.json({ share: shareView(request, share) }, { status: 201 });
    } catch (error) {
        return NextResponse.json({ error: error instanceof Error ? error.message : "创建分享失败" }, { status: 404 });
    }
}

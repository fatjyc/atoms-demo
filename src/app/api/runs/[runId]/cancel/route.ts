import { NextResponse } from "next/server";
import { appendRunEvent, getRun, setRunStatus } from "@/server/agents/run-repository";
import { findWorkspaceProject } from "@/server/repositories/projects";
import { getWorkspaceId } from "@/server/workspace-session";

export const runtime = "nodejs";

export async function POST(_request: Request, { params }: { params: Promise<{ runId: string }> }) {
    const { runId } = await params;
    const run = getRun(runId);
    if (!run) return NextResponse.json({ error: "Run 不存在" }, { status: 404 });
    const workspaceId = await getWorkspaceId();
    if (!workspaceId || !(await findWorkspaceProject(run.projectId, workspaceId))) {
        return NextResponse.json({ error: "Run 不存在" }, { status: 404 });
    }
    if (["completed", "failed", "cancelled"].includes(run.status)) {
        return NextResponse.json({ error: "Run 已经结束" }, { status: 409 });
    }
    setRunStatus(runId, "cancelled");
    appendRunEvent(runId, "run.cancelled", {});
    return NextResponse.json({ cancelled: true });
}

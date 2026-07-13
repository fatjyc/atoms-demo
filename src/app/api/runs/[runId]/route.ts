import { NextResponse } from "next/server";
import { getRun, getRunSteps, listRunEvents } from "@/server/agents/run-repository";
import { findWorkspaceProject } from "@/server/repositories/projects";
import { getWorkspaceId } from "@/server/workspace-session";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ runId: string }> }) {
    const { runId } = await params;
    const run = getRun(runId);
    if (!run) return NextResponse.json({ error: "Run 不存在" }, { status: 404 });
    const workspaceId = await getWorkspaceId();
    if (!workspaceId || !(await findWorkspaceProject(run.projectId, workspaceId))) {
        return NextResponse.json({ error: "Run 不存在" }, { status: 404 });
    }
    return NextResponse.json({ run, steps: getRunSteps(runId), events: listRunEvents(runId) });
}

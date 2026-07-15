import { NextResponse } from "next/server";
import { cancelRunRecord, getRun } from "@/server/agents/run-repository";
import { findWorkspaceProject } from "@/server/repositories/projects";
import { getWorkspaceId } from "@/server/workspace-session";
import { publishRunSummary } from "@/server/agents/collaboration-hooks";
import { resumeGraphRun } from "@/server/agents/graph-runtime";
import { getAgentRuntime } from "@/server/agents/runtime-config";

export const runtime = "nodejs";

export async function POST(_request: Request, { params }: { params: Promise<{ runId: string }> }) {
    const { runId } = await params;
    const run = getRun(runId);
    if (!run) return NextResponse.json({ error: "Run 不存在" }, { status: 404 });
    const workspaceId = await getWorkspaceId();
    if (!workspaceId || !(await findWorkspaceProject(run.projectId, workspaceId))) {
        return NextResponse.json({ error: "Run 不存在" }, { status: 404 });
    }
    const result = cancelRunRecord(runId);
    if (result === "terminal") {
        return NextResponse.json({ error: "Run 已经结束" }, { status: 409 });
    }
    if (result === "cancelled") {
        if (getAgentRuntime() === "legacy") {
            await publishRunSummary(runId, "cancelled", "后续任务已停止，已完成的产物和活动记录仍然保留。");
        } else {
            void resumeGraphRun(runId, { type: "cancelled", reason: "后续任务已停止，已完成的产物和活动记录仍然保留。" });
        }
    }
    return NextResponse.json({ cancelled: true });
}

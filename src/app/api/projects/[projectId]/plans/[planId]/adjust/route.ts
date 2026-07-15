import { NextResponse } from "next/server";
import { appendProjectMessage, getWorkspaceTeamPlan } from "@/server/agents/collaboration-repository";
import { mentionErrorMessage, parseAgentMentions } from "@/server/agents/mentions";
import { restartRunPlanning } from "@/server/agents/run-repository";
import { resumeGraphRun } from "@/server/agents/graph-runtime";
import { isAgentCollaborationEnabled } from "@/server/features";
import { findWorkspaceProject } from "@/server/repositories/projects";
import { getWorkspaceId } from "@/server/workspace-session";
import { projectMessageInputSchema } from "@/shared/schemas/collaboration";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ projectId: string; planId: string }> }) {
    if (!isAgentCollaborationEnabled()) return NextResponse.json({ error: "开发协作工作台未启用" }, { status: 404 });
    const workspaceId = await getWorkspaceId();
    if (!workspaceId) return NextResponse.json({ error: "Workspace 不存在" }, { status: 401 });
    const { projectId, planId } = await params;
    const project = await findWorkspaceProject(projectId, workspaceId);
    if (!project) return NextResponse.json({ error: "项目不存在" }, { status: 404 });
    const plan = getWorkspaceTeamPlan(planId, workspaceId);
    if (!plan || plan.projectId !== project.id) return NextResponse.json({ error: "计划不存在" }, { status: 404 });
    if (plan.status !== "awaiting_approval") return NextResponse.json({ error: "只有待确认计划可以调整" }, { status: 409 });
    const parsed = projectMessageInputSchema.safeParse({ ...(await request.json().catch(() => undefined)), mode: "team" });
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "调整要求无效" }, { status: 400 });
    const mentionError = mentionErrorMessage(parsed.data.content);
    if (mentionError) return NextResponse.json({ error: mentionError }, { status: 400 });
    const appended = appendProjectMessage({
        projectId: project.id,
        workspaceId,
        runId: plan.runId,
        senderType: "user",
        content: parsed.data.content,
        mentions: parseAgentMentions(parsed.data.content).roles,
        idempotencyKey: parsed.data.idempotencyKey,
        metadata: { mode: "team", adjustsPlanId: plan.id }
    });
    if (!appended) return NextResponse.json({ error: "项目不存在" }, { status: 404 });
    if (!appended.created) return NextResponse.json({ messageId: appended.message.id, duplicate: true }, { status: 200 });
    restartRunPlanning(plan.runId, appended.message.content);
    void resumeGraphRun(plan.runId, { type: "plan_adjusted", planId: plan.id, sourceMessageId: appended.message.id }, { workspaceId });
    return NextResponse.json({ messageId: appended.message.id, runId: plan.runId }, { status: 202 });
}

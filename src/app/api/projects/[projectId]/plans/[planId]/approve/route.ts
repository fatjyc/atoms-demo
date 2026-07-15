import { NextResponse } from "next/server";
import { appendAgentActivity, approveTeamPlan, getWorkspaceTeamPlan, materializeApprovedPlanTasks } from "@/server/agents/collaboration-repository";
import { resumeGraphRun } from "@/server/agents/graph-runtime";
import { isAgentCollaborationEnabled } from "@/server/features";
import { findWorkspaceProject } from "@/server/repositories/projects";
import { getWorkspaceId } from "@/server/workspace-session";

export const runtime = "nodejs";

export async function POST(_: Request, { params }: { params: Promise<{ projectId: string; planId: string }> }) {
    if (!isAgentCollaborationEnabled()) return NextResponse.json({ error: "开发协作工作台未启用" }, { status: 404 });
    const workspaceId = await getWorkspaceId();
    if (!workspaceId) return NextResponse.json({ error: "Workspace 不存在" }, { status: 401 });
    const { projectId, planId } = await params;
    const project = await findWorkspaceProject(projectId, workspaceId);
    if (!project) return NextResponse.json({ error: "项目不存在" }, { status: 404 });
    const plan = getWorkspaceTeamPlan(planId, workspaceId);
    if (!plan || plan.projectId !== project.id) return NextResponse.json({ error: "计划不存在" }, { status: 404 });
    const result = approveTeamPlan(plan.id, workspaceId);
    if (result === "not-found") return NextResponse.json({ error: "计划不存在" }, { status: 404 });
    if (result === "invalid-state") return NextResponse.json({ error: "计划当前不能确认" }, { status: 409 });
    if (result === "already-approved") return NextResponse.json({ planId: plan.id, runId: plan.runId, duplicate: true }, { status: 200 });

    const tasks = materializeApprovedPlanTasks(plan.id, workspaceId) ?? [];
    for (const task of tasks) {
        appendAgentActivity({
            projectId: project.id,
            workspaceId,
            runId: plan.runId,
            taskId: task.id,
            activityType: "task.assigned",
            agentRole: task.role,
            title: "任务已委派",
            summary: task.title
        });
    }
    void resumeGraphRun(plan.runId, { type: "plan_approved", planId: plan.id });
    return NextResponse.json({ planId: plan.id, runId: plan.runId, taskCount: tasks.length }, { status: 202 });
}

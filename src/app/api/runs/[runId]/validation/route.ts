import { NextResponse } from "next/server";
import { resumeGraphRun } from "@/server/agents/graph-runtime";
import { getAgentRuntime } from "@/server/agents/runtime-config";
import { persistValidation, submitValidation } from "@/server/agents/validation-service";
import { validationResultSchema } from "@/server/agents/schemas";
import { getLatestArtifact, getRun } from "@/server/agents/run-repository";
import { findWorkspaceProject } from "@/server/repositories/projects";
import { getWorkspaceId } from "@/server/workspace-session";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ runId: string }> }) {
    const parsed = validationResultSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "验证结果格式无效" }, { status: 400 });
    const { runId } = await params;
    const run = getRun(runId);
    const workspaceId = await getWorkspaceId();
    if (!run || !workspaceId || !(await findWorkspaceProject(run.projectId, workspaceId))) {
        return NextResponse.json({ error: "Run 不存在" }, { status: 404 });
    }
    try {
        if (getAgentRuntime() === "legacy") {
            await submitValidation(runId, parsed.data);
        } else {
            persistValidation(runId, parsed.data);
            const artifact = getLatestArtifact(runId, "validation");
            await resumeGraphRun(runId, { type: "validation_received", validationArtifactId: artifact?.id });
        }
        return NextResponse.json({ accepted: true });
    } catch (error) {
        return NextResponse.json({ error: error instanceof Error ? error.message : "验证处理失败" }, { status: 409 });
    }
}

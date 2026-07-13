import { NextResponse } from "next/server";
import { createProject } from "@/server/repositories/projects";
import { getWorkspaceId } from "@/server/workspace-session";
import { createProjectSchema } from "@/shared/schemas/project";

export const runtime = "nodejs";

export async function POST(request: Request) {
    const workspaceId = await getWorkspaceId();
    if (!workspaceId) return NextResponse.json({ error: "请先登录" }, { status: 401 });

    const parsed = createProjectSchema.safeParse(await request.json());
    if (!parsed.success) {
        return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "输入无效" }, { status: 400 });
    }

    const project = await createProject(workspaceId, parsed.data.prompt);
    return NextResponse.json({ project, mode: parsed.data.mode }, { status: 201 });
}

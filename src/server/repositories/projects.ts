import { and, desc, eq, inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db/client";
import { projects, runs, type Project } from "@/server/db/schema";

function createProjectName(prompt: string): string {
    const normalized = prompt.replace(/[。！？.!?]/g, " ").trim();
    return normalized.split(/\s+/).slice(0, 8).join(" ").slice(0, 72) || "未命名项目";
}

export async function createProject(workspaceId: string, prompt: string): Promise<Project> {
    const now = new Date();
    const project: Project = {
        id: randomUUID(),
        workspaceId,
        name: createProjectName(prompt),
        initialPrompt: prompt,
        currentSnapshotId: null,
        createdAt: now,
        updatedAt: now
    };

    db.insert(projects).values(project).run();
    return project;
}

export async function listWorkspaceProjects(workspaceId: string): Promise<Project[]> {
    return db.select().from(projects).where(eq(projects.workspaceId, workspaceId)).orderBy(desc(projects.updatedAt)).all();
}

export async function findWorkspaceProject(projectId: string, workspaceId: string): Promise<Project | undefined> {
    return db.select().from(projects).where(and(eq(projects.id, projectId), eq(projects.workspaceId, workspaceId))).get();
}

export async function deleteWorkspaceProject(projectId: string, workspaceId: string): Promise<"deleted" | "not-found" | "active-run"> {
    const project = await findWorkspaceProject(projectId, workspaceId);
    if (!project) return "not-found";

    const activeRun = db
        .select({ id: runs.id })
        .from(runs)
        .where(and(eq(runs.projectId, projectId), inArray(runs.status, ["planning", "awaiting_approval", "queued", "running", "validating", "repairing"])))
        .get();
    if (activeRun) return "active-run";

    db.delete(projects).where(and(eq(projects.id, projectId), eq(projects.workspaceId, workspaceId))).run();
    return "deleted";
}

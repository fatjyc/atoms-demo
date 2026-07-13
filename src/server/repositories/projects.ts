import { desc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db/client";
import { projects, type Project } from "@/server/db/schema";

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
    const project = db.select().from(projects).where(eq(projects.id, projectId)).get();
    return project?.workspaceId === workspaceId ? project : undefined;
}

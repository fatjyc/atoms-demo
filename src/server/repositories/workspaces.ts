import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db/client";
import { workspaces, type Workspace } from "@/server/db/schema";

export async function createWorkspace(displayName: string, userId?: string): Promise<Workspace> {
    const workspace: Workspace = {
        id: randomUUID(),
        userId: userId ?? null,
        displayName,
        createdAt: new Date()
    };

    db.insert(workspaces).values(workspace).run();
    return workspace;
}

export async function findWorkspace(id: string): Promise<Workspace | undefined> {
    return db.select().from(workspaces).where(eq(workspaces.id, id)).get();
}

import { and, desc, eq, isNull } from "drizzle-orm";
import { randomBytes, randomUUID } from "node:crypto";
import { db } from "@/server/db/client";
import { projects, snapshots, snapshotShares } from "@/server/db/schema";
import { parseStoredFiles } from "@/server/agents/file-protocol";

export function createSnapshotShare(projectId: string, snapshotId: string) {
    const snapshot = db.select({ id: snapshots.id }).from(snapshots).where(and(eq(snapshots.id, snapshotId), eq(snapshots.projectId, projectId))).get();
    if (!snapshot) throw new Error("版本不存在");
    const existing = db.select().from(snapshotShares).where(and(
        eq(snapshotShares.projectId, projectId),
        eq(snapshotShares.snapshotId, snapshotId),
        isNull(snapshotShares.revokedAt)
    )).orderBy(desc(snapshotShares.createdAt)).get();
    if (existing) return existing;

    const share = {
        id: randomUUID(),
        projectId,
        snapshotId,
        token: randomBytes(32).toString("base64url"),
        createdAt: new Date(),
        revokedAt: null
    };
    try {
        db.insert(snapshotShares).values(share).run();
    } catch (error) {
        const concurrent = db.select().from(snapshotShares).where(and(
            eq(snapshotShares.projectId, projectId),
            eq(snapshotShares.snapshotId, snapshotId),
            isNull(snapshotShares.revokedAt)
        )).get();
        if (concurrent) return concurrent;
        throw error;
    }
    return share;
}

export function listSnapshotShares(projectId: string, snapshotId: string) {
    return db.select().from(snapshotShares).where(and(
        eq(snapshotShares.projectId, projectId),
        eq(snapshotShares.snapshotId, snapshotId)
    )).orderBy(desc(snapshotShares.createdAt)).all();
}

export function revokeSnapshotShare(projectId: string, shareId: string) {
    const share = db.select().from(snapshotShares).where(and(eq(snapshotShares.id, shareId), eq(snapshotShares.projectId, projectId))).get();
    if (!share) return false;
    if (!share.revokedAt) db.update(snapshotShares).set({ revokedAt: new Date() }).where(eq(snapshotShares.id, share.id)).run();
    return true;
}

export function findPublicSnapshotShare(token: string) {
    const result = db
        .select({ share: snapshotShares, project: projects, snapshot: snapshots })
        .from(snapshotShares)
        .innerJoin(projects, eq(snapshotShares.projectId, projects.id))
        .innerJoin(snapshots, eq(snapshotShares.snapshotId, snapshots.id))
        .where(and(eq(snapshotShares.token, token), isNull(snapshotShares.revokedAt)))
        .get();
    if (!result) return undefined;
    return {
        project: { name: result.project.name },
        snapshot: {
            versionNumber: result.snapshot.versionNumber,
            summary: result.snapshot.summary,
            sourceType: result.snapshot.sourceType,
            createdAt: result.snapshot.createdAt,
            files: parseStoredFiles(result.snapshot.filesJson)
        }
    };
}

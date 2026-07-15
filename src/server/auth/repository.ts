import { and, eq, gt } from "drizzle-orm";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { db } from "@/server/db/client";
import { demoCreditAccounts, sessions, users, workspaces } from "@/server/db/schema";
import { getGuardrailConfig } from "@/server/guardrails/config";

export const sessionMaxAgeSeconds = 60 * 60 * 24 * 30;

export function hashSessionToken(token: string): string {
    return createHash("sha256").update(token).digest("hex");
}

export function findUserByEmail(email: string) {
    return db.select().from(users).where(eq(users.email, email.trim().toLowerCase())).get();
}

export function createUserWithWorkspace(input: { email: string; displayName: string; passwordHash: string }) {
    const now = new Date();
    const userId = randomUUID();
    const workspaceId = randomUUID();
    db.transaction((tx) => {
        tx.insert(users).values({ id: userId, email: input.email.trim().toLowerCase(), displayName: input.displayName, passwordHash: input.passwordHash, createdAt: now }).run();
        tx.insert(workspaces).values({ id: workspaceId, userId, displayName: `${input.displayName} 的工作室`, createdAt: now }).run();
        tx.insert(demoCreditAccounts).values({
            workspaceId,
            grantedCredits: getGuardrailConfig().defaultCredits,
            consumedCredits: 0,
            createdAt: now,
            updatedAt: now
        }).run();
    });
    return {
        user: db.select().from(users).where(eq(users.id, userId)).get()!,
        workspace: db.select().from(workspaces).where(eq(workspaces.id, workspaceId)).get()!
    };
}

export function createSession(userId: string) {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + sessionMaxAgeSeconds * 1000);
    db.insert(sessions).values({
        id: randomUUID(),
        userId,
        tokenHash: hashSessionToken(token),
        expiresAt,
        createdAt: new Date()
    }).run();
    return { token, expiresAt };
}

export function deleteSession(token: string): void {
    db.delete(sessions).where(eq(sessions.tokenHash, hashSessionToken(token))).run();
}

export function findSessionContext(token: string) {
    const tokenHash = hashSessionToken(token);
    const context = db
        .select({ user: users, workspace: workspaces, session: sessions })
        .from(sessions)
        .innerJoin(users, eq(sessions.userId, users.id))
        .innerJoin(workspaces, eq(workspaces.userId, users.id))
        .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())))
        .get();
    if (!context) db.delete(sessions).where(eq(sessions.tokenHash, tokenHash)).run();
    return context;
}

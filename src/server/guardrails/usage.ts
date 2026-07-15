import { and, count, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/server/db/client";
import { demoCreditAccounts, demoUsageLedger, projects, runs } from "@/server/db/schema";
import { getGuardrailConfig } from "./config";

export const activeRunStatuses = ["planning", "awaiting_approval", "queued", "running", "validating", "repairing"] as const;

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export function utcDay(date = new Date()): string {
    return date.toISOString().slice(0, 10);
}

export function ensureCreditAccount(tx: DbTransaction, workspaceId: string, now = new Date()) {
    const existing = tx.select().from(demoCreditAccounts).where(eq(demoCreditAccounts.workspaceId, workspaceId)).get();
    if (existing) return existing;
    const config = getGuardrailConfig();
    tx.insert(demoCreditAccounts).values({
        workspaceId,
        grantedCredits: config.defaultCredits,
        consumedCredits: 0,
        createdAt: now,
        updatedAt: now
    }).run();
    return tx.select().from(demoCreditAccounts).where(eq(demoCreditAccounts.workspaceId, workspaceId)).get()!;
}

export function dailyReservedCredits(tx: DbTransaction, day: string): number {
    return tx.select({ value: sql<number>`coalesce(sum(case when ${demoUsageLedger.eventType} = 'reserved' then ${demoUsageLedger.credits} else -${demoUsageLedger.credits} end), 0)` })
        .from(demoUsageLedger)
        .where(eq(demoUsageLedger.utcDay, day))
        .get()?.value ?? 0;
}

export function activeRunCounts(tx: DbTransaction, workspaceId: string) {
    const workspace = tx.select({ value: count() })
        .from(runs)
        .innerJoin(projects, eq(runs.projectId, projects.id))
        .where(and(eq(projects.workspaceId, workspaceId), inArray(runs.status, [...activeRunStatuses])))
        .get()?.value ?? 0;
    const global = tx.select({ value: count() }).from(runs).where(inArray(runs.status, [...activeRunStatuses])).get()?.value ?? 0;
    return { workspace, global };
}

export interface WorkspaceUsageSummary {
    remainingCredits: number;
    grantedCredits: number;
    consumedCredits: number;
    quickRunCost: number;
    teamRunCost: number;
    runsEnabled: boolean;
    configurationValid: boolean;
    workspaceBusy: boolean;
    systemBusy: boolean;
    dailyBudgetExhausted: boolean;
}

export function getWorkspaceUsageSummary(workspaceId: string, now = new Date()): WorkspaceUsageSummary {
    return db.transaction((tx) => {
        const config = getGuardrailConfig();
        const account = ensureCreditAccount(tx, workspaceId, now);
        const active = activeRunCounts(tx, workspaceId);
        const dayCredits = dailyReservedCredits(tx, utcDay(now));
        return {
            remainingCredits: Math.max(0, account.grantedCredits - account.consumedCredits),
            grantedCredits: account.grantedCredits,
            consumedCredits: account.consumedCredits,
            quickRunCost: config.quickRunCost,
            teamRunCost: config.teamRunCost,
            runsEnabled: config.runsEnabled,
            configurationValid: config.runConfigValid,
            workspaceBusy: active.workspace >= config.maxActiveRunsPerWorkspace,
            systemBusy: active.global >= config.maxActiveRunsGlobal,
            dailyBudgetExhausted: dayCredits >= config.maxDailyRunCredits
        };
    });
}

import { and, asc, desc, eq, max } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db/client";
import { artifacts, projects, runEvents, runs, runSteps, snapshots } from "@/server/db/schema";
import type { ProviderName } from "./providers";

export function createRun(projectId: string, mode: "quick" | "team", request: string, provider: ProviderName, model: string) {
    const runId = randomUUID();
    const agents = mode === "team" ? ["planner", "architect", "builder", "qa"] as const : ["builder", "qa"] as const;
    const now = new Date();

    db.transaction((tx) => {
        tx.insert(runs).values({ id: runId, projectId, mode, request, status: "queued", provider, model, createdAt: now }).run();
        tx.insert(runSteps).values(agents.map((agent, sequence) => ({
            id: randomUUID(), runId, agent, sequence, status: "queued" as const
        }))).run();
    });
    return runId;
}

export function getRun(runId: string) {
    return db.select().from(runs).where(eq(runs.id, runId)).get();
}

export function getRunSteps(runId: string) {
    return db.select().from(runSteps).where(eq(runSteps.runId, runId)).orderBy(asc(runSteps.sequence)).all();
}

export function setRunStatus(runId: string, status: "running" | "validating" | "repairing" | "completed" | "failed" | "cancelled") {
    db.update(runs).set({
        status,
        startedAt: status === "running" ? new Date() : undefined,
        finishedAt: ["completed", "failed", "cancelled"].includes(status) ? new Date() : undefined
    }).where(eq(runs.id, runId)).run();
}

export function setStepStatus(stepId: string, status: "running" | "completed" | "failed") {
    db.update(runSteps).set({
        status,
        startedAt: status === "running" ? new Date() : undefined,
        finishedAt: ["completed", "failed"].includes(status) ? new Date() : undefined
    }).where(eq(runSteps.id, stepId)).run();
}

export function saveArtifact(stepId: string, kind: "product_spec" | "app_plan" | "file_set" | "validation" | "qa_report" | "patch_set", content: unknown) {
    const id = randomUUID();
    db.insert(artifacts).values({ id, runStepId: stepId, kind, contentJson: JSON.stringify(content), createdAt: new Date() }).run();
    return id;
}

export function getLatestArtifact(runId: string, kind: "file_set" | "validation" | "qa_report" | "patch_set") {
    return db
        .select({ artifact: artifacts })
        .from(artifacts)
        .innerJoin(runSteps, eq(artifacts.runStepId, runSteps.id))
        .where(and(eq(runSteps.runId, runId), eq(artifacts.kind, kind)))
        .orderBy(desc(artifacts.createdAt))
        .get()?.artifact;
}

export function createRepairStep(runId: string) {
    const sequence = getRunSteps(runId).length;
    const id = randomUUID();
    db.insert(runSteps).values({ id, runId, agent: "repair", sequence, status: "queued" }).run();
    return id;
}

export function appendRunEvent(runId: string, eventType: string, payload: unknown) {
    const current = db.select({ value: max(runEvents.sequence) }).from(runEvents).where(eq(runEvents.runId, runId)).get();
    const sequence = (current?.value ?? 0) + 1;
    db.insert(runEvents).values({ id: randomUUID(), runId, sequence, eventType, payloadJson: JSON.stringify(payload), createdAt: new Date() }).run();
    return sequence;
}

export function listRunEvents(runId: string, after = 0) {
    return db.select().from(runEvents).where(and(eq(runEvents.runId, runId))).orderBy(asc(runEvents.sequence)).all().filter((event) => event.sequence > after);
}

export function completeRunWithSnapshot(runId: string, files: unknown, summary: string) {
    const run = getRun(runId);
    if (!run) throw new Error("Run 不存在");
    const latest = db.select({ version: max(snapshots.versionNumber) }).from(snapshots).where(eq(snapshots.projectId, run.projectId)).get();
    const project = db.select().from(projects).where(eq(projects.id, run.projectId)).get();
    const snapshotId = randomUUID();
    db.transaction((tx) => {
        tx.insert(snapshots).values({
            id: snapshotId,
            projectId: run.projectId,
            runId,
            parentSnapshotId: project?.currentSnapshotId ?? null,
            versionNumber: (latest?.version ?? 0) + 1,
            summary,
            filesJson: JSON.stringify(files),
            createdAt: new Date()
        }).run();
        tx.update(projects).set({ currentSnapshotId: snapshotId, updatedAt: new Date() }).where(eq(projects.id, run.projectId)).run();
    });
    return snapshotId;
}

export function getProjectRuns(projectId: string) {
    return db.select().from(runs).where(eq(runs.projectId, projectId)).orderBy(desc(runs.createdAt)).all();
}

export function getRunArtifacts(runId: string) {
    return db
        .select({ artifact: artifacts, agent: runSteps.agent, sequence: runSteps.sequence })
        .from(artifacts)
        .innerJoin(runSteps, eq(artifacts.runStepId, runSteps.id))
        .where(eq(runSteps.runId, runId))
        .orderBy(asc(runSteps.sequence), asc(artifacts.createdAt))
        .all();
}

export function getProjectCurrentSnapshot(projectId: string) {
    const project = db.select().from(projects).where(eq(projects.id, projectId)).get();
    if (!project?.currentSnapshotId) return undefined;
    return db.select().from(snapshots).where(eq(snapshots.id, project.currentSnapshotId)).get();
}

export function listProjectSnapshots(projectId: string) {
    return db.select().from(snapshots).where(eq(snapshots.projectId, projectId)).orderBy(desc(snapshots.versionNumber)).all();
}

export function restoreProjectSnapshot(projectId: string, sourceSnapshotId: string) {
    const source = db.select().from(snapshots).where(and(eq(snapshots.id, sourceSnapshotId), eq(snapshots.projectId, projectId))).get();
    if (!source) throw new Error("历史版本不存在");
    const project = db.select().from(projects).where(eq(projects.id, projectId)).get();
    if (!project) throw new Error("项目不存在");
    const versionNumber = (db.select({ version: max(snapshots.versionNumber) }).from(snapshots).where(eq(snapshots.projectId, projectId)).get()?.version ?? 0) + 1;
    const runId = randomUUID();
    const snapshotId = randomUUID();
    const now = new Date();

    db.transaction((tx) => {
        tx.insert(runs).values({
            id: runId,
            projectId,
            mode: "quick",
            request: `恢复版本 v${source.versionNumber}`,
            status: "completed",
            provider: "mock",
            model: "system-restore",
            startedAt: now,
            finishedAt: now,
            createdAt: now
        }).run();
        tx.insert(snapshots).values({
            id: snapshotId,
            projectId,
            runId,
            parentSnapshotId: project.currentSnapshotId,
            versionNumber,
            summary: `从 v${source.versionNumber} 恢复`,
            filesJson: source.filesJson,
            createdAt: now
        }).run();
        tx.update(projects).set({ currentSnapshotId: snapshotId, updatedAt: now }).where(eq(projects.id, projectId)).run();
    });
    return db.select().from(snapshots).where(eq(snapshots.id, snapshotId)).get();
}

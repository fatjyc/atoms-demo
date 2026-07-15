import { and, asc, count, desc, eq, inArray, max, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db/client";
import { agentTasks, artifacts, projects, runEvents, runs, runSteps, snapshots } from "@/server/db/schema";
import type { ProviderName } from "./providers";
import { validateGeneratedFiles } from "./file-protocol";

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type RunStatus = "planning" | "awaiting_approval" | "planning_failed" | "running" | "validating" | "repairing" | "completed" | "failed" | "cancelled";
type StepStatus = "queued" | "running" | "completed" | "failed" | "cancelled";
type ArtifactKind = "product_spec" | "app_plan" | "file_set" | "validation" | "qa_report" | "patch_set";

function runStatusValues(status: RunStatus) {
    return {
        status,
        startedAt: ["planning", "running"].includes(status) ? new Date() : undefined,
        finishedAt: ["planning_failed", "completed", "failed", "cancelled"].includes(status) ? new Date() : undefined
    };
}

function stepStatusValues(status: StepStatus, errorMessage?: string) {
    return {
        status,
        startedAt: status === "running" ? new Date() : undefined,
        finishedAt: ["completed", "failed", "cancelled"].includes(status) ? new Date() : undefined,
        errorMessage
    };
}

function insertRunEvent(tx: DbTransaction, runId: string, eventType: string, payload: unknown) {
    const current = tx.select({ value: max(runEvents.sequence) }).from(runEvents).where(eq(runEvents.runId, runId)).get();
    const sequence = (current?.value ?? 0) + 1;
    tx.insert(runEvents).values({ id: randomUUID(), runId, sequence, eventType, payloadJson: JSON.stringify(payload), createdAt: new Date() }).run();
    return sequence;
}

function insertArtifact(tx: DbTransaction, stepId: string, kind: ArtifactKind, content: unknown) {
    const id = randomUUID();
    tx.insert(artifacts).values({ id, runStepId: stepId, kind, contentJson: JSON.stringify(content), createdAt: new Date() }).run();
    return id;
}

export function createRun(projectId: string, mode: "quick" | "team", request: string, provider: ProviderName, model: string) {
    const runId = randomUUID();
    const agents = mode === "team" ? ["planner", "architect", "builder", "qa"] as const : ["builder", "qa"] as const;
    const now = new Date();
    const project = db.select({ currentSnapshotId: projects.currentSnapshotId }).from(projects).where(eq(projects.id, projectId)).get();

    db.transaction((tx) => {
        tx.insert(runs).values({ id: runId, projectId, mode, request, baseSnapshotId: project?.currentSnapshotId ?? null, status: "queued", provider, model, createdAt: now }).run();
        tx.insert(runSteps).values(agents.map((agent, sequence) => ({
            id: randomUUID(), runId, agent, sequence, status: "queued" as const
        }))).run();
    });
    return runId;
}

export function createPlanningRun(projectId: string, request: string, provider: ProviderName, model: string) {
    const runId = randomUUID();
    const project = db.select({ currentSnapshotId: projects.currentSnapshotId }).from(projects).where(eq(projects.id, projectId)).get();
    db.insert(runs).values({
        id: runId,
        projectId,
        mode: "team",
        request,
        baseSnapshotId: project?.currentSnapshotId ?? null,
        status: "planning",
        provider,
        model,
        startedAt: new Date(),
        createdAt: new Date()
    }).run();
    return runId;
}

export function getRun(runId: string) {
    return db.select().from(runs).where(eq(runs.id, runId)).get();
}

export function getRunWorkspaceId(runId: string) {
    return db.select({ workspaceId: projects.workspaceId })
        .from(runs)
        .innerJoin(projects, eq(runs.projectId, projects.id))
        .where(eq(runs.id, runId))
        .get()?.workspaceId;
}

export function getRunSteps(runId: string) {
    return db.select().from(runSteps).where(eq(runSteps.runId, runId)).orderBy(asc(runSteps.sequence)).all();
}

export function addRunUsage(runId: string, inputTokens?: number, outputTokens?: number) {
    if (inputTokens === undefined && outputTokens === undefined) return;
    db.update(runs).set({
        inputTokens: inputTokens === undefined ? undefined : sql`coalesce(${runs.inputTokens}, 0) + ${inputTokens}`,
        outputTokens: outputTokens === undefined ? undefined : sql`coalesce(${runs.outputTokens}, 0) + ${outputTokens}`
    }).where(eq(runs.id, runId)).run();
}

function positiveLimit(value: string | undefined, fallback: number) {
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function reserveProviderCall(runId: string, task: string) {
    return db.transaction((tx) => {
        const run = tx.select().from(runs).where(eq(runs.id, runId)).get();
        if (!run || (["planning_failed", "completed", "failed", "cancelled"].includes(run.status) && task !== "run_summary")) {
            throw new Error("Run 已结束，不能继续调用 Provider");
        }
        const maxCalls = positiveLimit(process.env.MAX_PROVIDER_CALLS_PER_RUN, 12);
        const maxTokens = positiveLimit(process.env.MAX_PROVIDER_TOKENS_PER_RUN, 120_000);
        const calls = tx.select({ value: count() }).from(runEvents).where(and(
            eq(runEvents.runId, runId),
            eq(runEvents.eventType, "provider.started")
        )).get()?.value ?? 0;
        if (calls >= maxCalls) throw new Error(`Provider 调用次数已达到上限（${maxCalls} 次）`);
        if ((run.inputTokens ?? 0) + (run.outputTokens ?? 0) >= maxTokens) throw new Error(`Run Token 用量已达到上限（${maxTokens}）`);
        insertRunEvent(tx, runId, "provider.started", { task, call: calls + 1 });
        return { call: calls + 1, maxCalls, maxTokens };
    });
}

export function recordProviderCall(input: {
    runId: string;
    runStepId?: string;
    agentTaskId?: string;
    task: string;
    provider: ProviderName;
    model: string;
    durationMs: number;
    inputTokens?: number;
    outputTokens?: number;
    failed?: boolean;
}) {
    return db.transaction((tx) => {
        if (input.inputTokens !== undefined || input.outputTokens !== undefined) {
            tx.update(runs).set({
                inputTokens: input.inputTokens === undefined ? undefined : sql`coalesce(${runs.inputTokens}, 0) + ${input.inputTokens}`,
                outputTokens: input.outputTokens === undefined ? undefined : sql`coalesce(${runs.outputTokens}, 0) + ${input.outputTokens}`
            }).where(eq(runs.id, input.runId)).run();
        }
        if (input.runStepId || input.agentTaskId) {
            tx.update(agentTasks).set({
                provider: input.provider,
                model: input.model,
                durationMs: sql`coalesce(${agentTasks.durationMs}, 0) + ${input.durationMs}`,
                inputTokens: input.inputTokens === undefined ? undefined : sql`coalesce(${agentTasks.inputTokens}, 0) + ${input.inputTokens}`,
                outputTokens: input.outputTokens === undefined ? undefined : sql`coalesce(${agentTasks.outputTokens}, 0) + ${input.outputTokens}`
            }).where(input.agentTaskId ? eq(agentTasks.id, input.agentTaskId) : eq(agentTasks.runStepId, input.runStepId!)).run();
        }
        insertRunEvent(tx, input.runId, input.failed ? "provider.failed" : "provider.completed", {
            task: input.task,
            provider: input.provider,
            model: input.model,
            durationMs: input.durationMs,
            ...(input.inputTokens === undefined ? {} : { inputTokens: input.inputTokens }),
            ...(input.outputTokens === undefined ? {} : { outputTokens: input.outputTokens })
        });
        const run = tx.select({ inputTokens: runs.inputTokens, outputTokens: runs.outputTokens }).from(runs).where(eq(runs.id, input.runId)).get();
        const totalTokens = (run?.inputTokens ?? 0) + (run?.outputTokens ?? 0);
        return { totalTokens, maxTokens: positiveLimit(process.env.MAX_PROVIDER_TOKENS_PER_RUN, 120_000) };
    });
}

export function setRunStatus(runId: string, status: RunStatus) {
    db.update(runs).set({
        status,
        startedAt: ["planning", "running"].includes(status) ? new Date() : undefined,
        finishedAt: ["planning_failed", "completed", "failed", "cancelled"].includes(status) ? new Date() : undefined
    }).where(eq(runs.id, runId)).run();
}

export function restartRunPlanning(runId: string, request: string) {
    db.update(runs).set({
        request,
        status: "planning",
        startedAt: new Date(),
        finishedAt: null
    }).where(eq(runs.id, runId)).run();
}

export function setStepStatus(stepId: string, status: "running" | "completed" | "failed") {
    db.update(runSteps).set({
        status,
        startedAt: status === "running" ? new Date() : undefined,
        finishedAt: ["completed", "failed"].includes(status) ? new Date() : undefined
    }).where(eq(runSteps.id, stepId)).run();
}

export function startRunWithEvent(runId: string, payload: unknown) {
    db.transaction((tx) => {
        tx.update(runs).set(runStatusValues("running")).where(eq(runs.id, runId)).run();
        insertRunEvent(tx, runId, "run.started", payload);
    });
}

export function startStepWithEvent(runId: string, stepId: string, payload: unknown) {
    db.transaction((tx) => {
        tx.update(runSteps).set(stepStatusValues("running")).where(eq(runSteps.id, stepId)).run();
        insertRunEvent(tx, runId, "step.started", payload);
    });
}

export function completeStepWithArtifact(runId: string, stepId: string, kind: ArtifactKind, content: unknown, payload: Record<string, unknown>) {
    return db.transaction((tx) => {
        const artifactId = insertArtifact(tx, stepId, kind, content);
        tx.update(runSteps).set(stepStatusValues("completed")).where(eq(runSteps.id, stepId)).run();
        insertRunEvent(tx, runId, "step.completed", { ...payload, artifactId });
        return artifactId;
    });
}

export function completeBuilderAndRequestValidation(runId: string, stepId: string, fileSet: unknown, payload: Record<string, unknown>, files: unknown) {
    return db.transaction((tx) => {
        const artifactId = insertArtifact(tx, stepId, "file_set", fileSet);
        tx.update(runSteps).set(stepStatusValues("completed")).where(eq(runSteps.id, stepId)).run();
        tx.update(runs).set(runStatusValues("validating")).where(eq(runs.id, runId)).run();
        insertRunEvent(tx, runId, "step.completed", { ...payload, artifactId });
        insertRunEvent(tx, runId, "validation.requested", { files, attempt: 0 });
        return artifactId;
    });
}

export function failRunWithEvent(runId: string, message: string, stepId?: string) {
    db.transaction((tx) => {
        if (stepId) tx.update(runSteps).set(stepStatusValues("failed", message)).where(eq(runSteps.id, stepId)).run();
        tx.update(runs).set(runStatusValues("failed")).where(eq(runs.id, runId)).run();
        insertRunEvent(tx, runId, "run.failed", { message });
    });
}

export function recordValidationAndStartQa(runId: string, qaStepId: string, validation: unknown, sequence: number) {
    return db.transaction((tx) => {
        const run = tx.select().from(runs).where(eq(runs.id, runId)).get();
        const qaStep = tx.select().from(runSteps).where(eq(runSteps.id, qaStepId)).get();
        if (run?.status !== "validating" || qaStep?.status !== "queued") return false;
        insertArtifact(tx, qaStepId, "validation", validation);
        insertRunEvent(tx, runId, "validation.completed", validation);
        tx.update(runSteps).set(stepStatusValues("running")).where(eq(runSteps.id, qaStepId)).run();
        insertRunEvent(tx, runId, "step.started", { stepId: qaStepId, agent: "qa", sequence });
        return true;
    });
}

export function completeRunFromQa(runId: string, qaStepId: string, qaReport: unknown, files: unknown, summary: string) {
    const validatedFiles = validateGeneratedFiles(files as Array<{ path: string; content: string }>);
    return db.transaction((tx) => {
        const run = tx.select().from(runs).where(eq(runs.id, runId)).get();
        if (!run || run.status === "cancelled") throw new Error("Run 已取消");
        const project = tx.select().from(projects).where(eq(projects.id, run.projectId)).get();
        if (!project) throw new Error("项目不存在");
        const latest = tx.select({ version: max(snapshots.versionNumber) }).from(snapshots).where(eq(snapshots.projectId, run.projectId)).get();
        const qaArtifactId = insertArtifact(tx, qaStepId, "qa_report", qaReport);
        const snapshotId = randomUUID();
        const repaired = tx.select({ id: runEvents.id }).from(runEvents).where(and(eq(runEvents.runId, runId), eq(runEvents.eventType, "repair.completed"))).get();

        tx.update(runSteps).set(stepStatusValues("completed")).where(eq(runSteps.id, qaStepId)).run();
        insertRunEvent(tx, runId, "step.completed", { stepId: qaStepId, agent: "qa", artifactId: qaArtifactId });
        tx.insert(snapshots).values({
            id: snapshotId,
            projectId: run.projectId,
            runId,
            parentSnapshotId: run.baseSnapshotId ?? project.currentSnapshotId,
            sourceType: repaired ? "repair" : run.baseSnapshotId ? "iteration" : "generation",
            restoredFromSnapshotId: null,
            versionNumber: (latest?.version ?? 0) + 1,
            summary,
            filesJson: JSON.stringify(validatedFiles),
            createdAt: new Date()
        }).run();
        tx.update(projects).set({ currentSnapshotId: snapshotId, updatedAt: new Date() }).where(eq(projects.id, run.projectId)).run();
        tx.update(runs).set(runStatusValues("completed")).where(eq(runs.id, runId)).run();
        insertRunEvent(tx, runId, "snapshot.created", { snapshotId });
        insertRunEvent(tx, runId, "run.completed", { snapshotId });
        return { snapshotId, qaArtifactId };
    });
}

export function failQaAndRun(runId: string, qaStepId: string, qaReport: unknown, message: string) {
    db.transaction((tx) => {
        insertArtifact(tx, qaStepId, "qa_report", qaReport);
        tx.update(runSteps).set(stepStatusValues("failed", message)).where(eq(runSteps.id, qaStepId)).run();
        tx.update(runs).set(runStatusValues("failed")).where(eq(runs.id, runId)).run();
        insertRunEvent(tx, runId, "run.failed", { message });
    });
}

export function beginRepair(runId: string, qaStepId: string, qaReport: unknown, attempt: number) {
    return db.transaction((tx) => {
        insertArtifact(tx, qaStepId, "qa_report", qaReport);
        tx.update(runSteps).set(stepStatusValues("queued")).where(eq(runSteps.id, qaStepId)).run();
        tx.update(runs).set(runStatusValues("repairing")).where(eq(runs.id, runId)).run();
        const sequence = tx.select({ value: max(runSteps.sequence) }).from(runSteps).where(eq(runSteps.runId, runId)).get()?.value ?? -1;
        const repairStepId = randomUUID();
        tx.insert(runSteps).values({ id: repairStepId, runId, agent: "repair", sequence: sequence + 1, status: "running", startedAt: new Date() }).run();
        insertRunEvent(tx, runId, "repair.started", { stepId: repairStepId, attempt });
        return repairStepId;
    });
}

export function completeRepairAndRequestValidation(runId: string, repairStepId: string, patchSet: unknown, repairedFileSet: unknown, files: unknown, attempt: number) {
    db.transaction((tx) => {
        insertArtifact(tx, repairStepId, "patch_set", patchSet);
        insertArtifact(tx, repairStepId, "file_set", repairedFileSet);
        tx.update(runSteps).set(stepStatusValues("completed")).where(eq(runSteps.id, repairStepId)).run();
        tx.update(runs).set(runStatusValues("validating")).where(eq(runs.id, runId)).run();
        insertRunEvent(tx, runId, "repair.completed", { stepId: repairStepId, attempt, files });
        insertRunEvent(tx, runId, "validation.requested", { files, attempt });
    });
}

export function failRepairAndRun(runId: string, repairStepId: string, patchSet: unknown, message: string) {
    db.transaction((tx) => {
        insertArtifact(tx, repairStepId, "patch_set", patchSet);
        tx.update(runSteps).set(stepStatusValues("failed", message)).where(eq(runSteps.id, repairStepId)).run();
        tx.update(runs).set(runStatusValues("failed")).where(eq(runs.id, runId)).run();
        insertRunEvent(tx, runId, "run.failed", { message });
    });
}

export function cancelRunRecord(runId: string) {
    return db.transaction((tx) => {
        const run = tx.select().from(runs).where(eq(runs.id, runId)).get();
        if (!run) return "not-found" as const;
        if (["completed", "failed", "cancelled"].includes(run.status)) return "terminal" as const;
        tx.update(runs).set(runStatusValues("cancelled")).where(eq(runs.id, runId)).run();
        tx.update(runSteps)
            .set(stepStatusValues("cancelled"))
            .where(and(eq(runSteps.runId, runId), inArray(runSteps.status, ["queued", "running"])))
            .run();
        tx.update(agentTasks)
            .set({ status: "cancelled", finishedAt: new Date(), errorMessage: "用户取消运行" })
            .where(and(eq(agentTasks.runId, runId), inArray(agentTasks.status, ["draft", "queued", "running", "blocked"])))
            .run();
        insertRunEvent(tx, runId, "run.cancelled", {});
        return "cancelled" as const;
    });
}

export function saveArtifact(stepId: string, kind: "product_spec" | "app_plan" | "file_set" | "validation" | "qa_report" | "patch_set", content: unknown) {
    const id = randomUUID();
    db.insert(artifacts).values({ id, runStepId: stepId, kind, contentJson: JSON.stringify(content), createdAt: new Date() }).run();
    return id;
}

export function getLatestArtifact(runId: string, kind: ArtifactKind) {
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
    return db.transaction((tx) => insertRunEvent(tx, runId, eventType, payload));
}

export function listRunEvents(runId: string, after = 0) {
    return db.select().from(runEvents).where(and(eq(runEvents.runId, runId))).orderBy(asc(runEvents.sequence)).all().filter((event) => event.sequence > after);
}

export function completeRunWithSnapshot(runId: string, files: unknown, summary: string) {
    const validatedFiles = validateGeneratedFiles(files as Array<{ path: string; content: string }>);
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
            parentSnapshotId: run.baseSnapshotId ?? project?.currentSnapshotId ?? null,
            sourceType: run.baseSnapshotId ? "iteration" : "generation",
            restoredFromSnapshotId: null,
            versionNumber: (latest?.version ?? 0) + 1,
            summary,
            filesJson: JSON.stringify(validatedFiles),
            createdAt: new Date()
        }).run();
        tx.update(projects).set({ currentSnapshotId: snapshotId, updatedAt: new Date() }).where(eq(projects.id, run.projectId)).run();
    });
    return snapshotId;
}

export function getProjectRuns(projectId: string) {
    return db.select().from(runs).where(eq(runs.projectId, projectId)).orderBy(desc(runs.createdAt)).all();
}

export function getActiveProjectRun(projectId: string) {
    return db.select().from(runs).where(and(
        eq(runs.projectId, projectId),
        inArray(runs.status, ["planning", "awaiting_approval", "queued", "running", "validating", "repairing"])
    )).orderBy(desc(runs.createdAt)).get();
}

export function listActiveRuns() {
    return db.select().from(runs).where(inArray(runs.status, [
        "planning", "awaiting_approval", "queued", "running", "validating", "repairing"
    ])).orderBy(asc(runs.createdAt)).all();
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

export function findProjectSnapshot(projectId: string, snapshotId: string) {
    return db.select().from(snapshots).where(and(eq(snapshots.projectId, projectId), eq(snapshots.id, snapshotId))).get();
}

export function findSnapshotParent(snapshot: typeof snapshots.$inferSelect) {
    if (!snapshot.parentSnapshotId) return undefined;
    return db.select().from(snapshots).where(and(
        eq(snapshots.id, snapshot.parentSnapshotId),
        eq(snapshots.projectId, snapshot.projectId)
    )).get();
}

export function restoreProjectSnapshot(projectId: string, sourceSnapshotId: string) {
    const source = db.select().from(snapshots).where(and(eq(snapshots.id, sourceSnapshotId), eq(snapshots.projectId, projectId))).get();
    if (!source) throw new Error("历史版本不存在");
    const project = db.select().from(projects).where(eq(projects.id, projectId)).get();
    if (!project) throw new Error("项目不存在");
    if (getActiveProjectRun(projectId)) throw new Error("项目仍有活动 Run，结束后才能恢复版本");
    const current = project.currentSnapshotId ? db.select().from(snapshots).where(eq(snapshots.id, project.currentSnapshotId)).get() : undefined;
    if (current?.sourceType === "restore" && current.restoredFromSnapshotId === source.id) return current;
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
            baseSnapshotId: project.currentSnapshotId,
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
            sourceType: "restore",
            restoredFromSnapshotId: source.id,
            versionNumber,
            summary: `从 v${source.versionNumber} 恢复`,
            filesJson: source.filesJson,
            createdAt: now
        }).run();
        tx.update(projects).set({ currentSnapshotId: snapshotId, updatedAt: now }).where(eq(projects.id, projectId)).run();
    });
    return db.select().from(snapshots).where(eq(snapshots.id, snapshotId)).get();
}

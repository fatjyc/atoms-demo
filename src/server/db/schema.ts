import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

const timestamp = (name: string) => integer(name, { mode: "timestamp_ms" }).notNull();

export const users = sqliteTable(
    "users",
    {
        id: text("id").primaryKey(),
        email: text("email").notNull(),
        passwordHash: text("password_hash").notNull(),
        displayName: text("display_name").notNull(),
        createdAt: timestamp("created_at")
    },
    (table) => [uniqueIndex("users_email_idx").on(table.email)]
);

export const sessions = sqliteTable(
    "sessions",
    {
        id: text("id").primaryKey(),
        userId: text("user_id")
            .notNull()
            .references(() => users.id, { onDelete: "cascade" }),
        tokenHash: text("token_hash").notNull(),
        expiresAt: timestamp("expires_at"),
        createdAt: timestamp("created_at")
    },
    (table) => [uniqueIndex("sessions_token_hash_idx").on(table.tokenHash), index("sessions_user_idx").on(table.userId)]
);

export const workspaces = sqliteTable(
    "workspaces",
    {
        id: text("id").primaryKey(),
        userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
        displayName: text("display_name").notNull(),
        createdAt: timestamp("created_at")
    },
    (table) => [uniqueIndex("workspaces_user_idx").on(table.userId)]
);

export const projects = sqliteTable(
    "projects",
    {
        id: text("id").primaryKey(),
        workspaceId: text("workspace_id")
            .notNull()
            .references(() => workspaces.id, { onDelete: "cascade" }),
        name: text("name").notNull(),
        initialPrompt: text("initial_prompt").notNull(),
        currentSnapshotId: text("current_snapshot_id"),
        createdAt: timestamp("created_at"),
        updatedAt: timestamp("updated_at")
    },
    (table) => [index("projects_workspace_updated_idx").on(table.workspaceId, table.updatedAt)]
);

export const runs = sqliteTable(
    "runs",
    {
        id: text("id").primaryKey(),
        projectId: text("project_id")
            .notNull()
            .references(() => projects.id, { onDelete: "cascade" }),
        mode: text("mode", { enum: ["quick", "team"] }).notNull(),
        request: text("request").notNull(),
        baseSnapshotId: text("base_snapshot_id"),
        status: text("status", {
            enum: ["queued", "running", "validating", "repairing", "completed", "failed", "cancelled"]
        }).notNull(),
        provider: text("provider", { enum: ["openai", "anthropic", "mock"] }).notNull(),
        model: text("model").notNull(),
        inputTokens: integer("input_tokens"),
        outputTokens: integer("output_tokens"),
        startedAt: integer("started_at", { mode: "timestamp_ms" }),
        finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
        createdAt: timestamp("created_at")
    },
    (table) => [
        index("runs_project_created_idx").on(table.projectId, table.createdAt),
        uniqueIndex("runs_project_active_idx").on(table.projectId).where(sql`${table.status} in ('queued', 'running', 'validating', 'repairing')`)
    ]
);

export const runSteps = sqliteTable(
    "run_steps",
    {
        id: text("id").primaryKey(),
        runId: text("run_id")
            .notNull()
            .references(() => runs.id, { onDelete: "cascade" }),
        agent: text("agent", { enum: ["planner", "architect", "builder", "qa", "repair"] }).notNull(),
        sequence: integer("sequence").notNull(),
        status: text("status", { enum: ["queued", "running", "completed", "failed", "cancelled"] }).notNull(),
        startedAt: integer("started_at", { mode: "timestamp_ms" }),
        finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
        errorMessage: text("error_message")
    },
    (table) => [uniqueIndex("run_steps_run_sequence_idx").on(table.runId, table.sequence)]
);

export const artifacts = sqliteTable(
    "artifacts",
    {
        id: text("id").primaryKey(),
        runStepId: text("run_step_id")
            .notNull()
            .references(() => runSteps.id, { onDelete: "cascade" }),
        kind: text("kind", { enum: ["product_spec", "app_plan", "file_set", "validation", "qa_report", "patch_set"] }).notNull(),
        contentJson: text("content_json").notNull(),
        createdAt: timestamp("created_at")
    },
    (table) => [index("artifacts_step_idx").on(table.runStepId)]
);

export const snapshots = sqliteTable(
    "snapshots",
    {
        id: text("id").primaryKey(),
        projectId: text("project_id")
            .notNull()
            .references(() => projects.id, { onDelete: "cascade" }),
        runId: text("run_id")
            .notNull()
            .references(() => runs.id, { onDelete: "cascade" }),
        parentSnapshotId: text("parent_snapshot_id"),
        sourceType: text("source_type", { enum: ["generation", "iteration", "repair", "restore"] }).notNull().default("generation"),
        restoredFromSnapshotId: text("restored_from_snapshot_id"),
        versionNumber: integer("version_number").notNull(),
        summary: text("summary").notNull(),
        filesJson: text("files_json").notNull(),
        createdAt: timestamp("created_at")
    },
    (table) => [uniqueIndex("snapshots_project_version_idx").on(table.projectId, table.versionNumber)]
);

export const snapshotShares = sqliteTable(
    "snapshot_shares",
    {
        id: text("id").primaryKey(),
        projectId: text("project_id")
            .notNull()
            .references(() => projects.id, { onDelete: "cascade" }),
        snapshotId: text("snapshot_id")
            .notNull()
            .references(() => snapshots.id, { onDelete: "cascade" }),
        token: text("token").notNull(),
        createdAt: timestamp("created_at"),
        revokedAt: integer("revoked_at", { mode: "timestamp_ms" })
    },
    (table) => [
        uniqueIndex("snapshot_shares_token_idx").on(table.token),
        uniqueIndex("snapshot_shares_active_snapshot_idx").on(table.snapshotId).where(sql`${table.revokedAt} is null`),
        index("snapshot_shares_snapshot_idx").on(table.snapshotId, table.createdAt)
    ]
);

export const runEvents = sqliteTable(
    "run_events",
    {
        id: text("id").primaryKey(),
        runId: text("run_id")
            .notNull()
            .references(() => runs.id, { onDelete: "cascade" }),
        sequence: integer("sequence").notNull(),
        eventType: text("event_type").notNull(),
        payloadJson: text("payload_json").notNull(),
        createdAt: timestamp("created_at")
    },
    (table) => [uniqueIndex("run_events_run_sequence_idx").on(table.runId, table.sequence)]
);

export type Workspace = typeof workspaces.$inferSelect;
export type User = typeof users.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type Run = typeof runs.$inferSelect;
export type RunStep = typeof runSteps.$inferSelect;
export type Artifact = typeof artifacts.$inferSelect;
export type Snapshot = typeof snapshots.$inferSelect;
export type SnapshotShare = typeof snapshotShares.$inferSelect;
export type RunEventRecord = typeof runEvents.$inferSelect;

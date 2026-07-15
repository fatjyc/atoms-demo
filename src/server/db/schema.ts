import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import {
    agentActivityTypes,
    agentTaskStatuses,
    collaborationMessageStatuses,
    collaborationMessageTypes,
    developmentAgentRoles,
    teamPlanStatuses
} from "@/shared/agent-collaboration";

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

export const demoCreditAccounts = sqliteTable(
    "demo_credit_accounts",
    {
        workspaceId: text("workspace_id")
            .primaryKey()
            .references(() => workspaces.id, { onDelete: "cascade" }),
        grantedCredits: integer("granted_credits").notNull(),
        consumedCredits: integer("consumed_credits").notNull().default(0),
        createdAt: timestamp("created_at"),
        updatedAt: timestamp("updated_at")
    },
    (table) => [
        check("demo_credit_accounts_granted_nonnegative", sql`${table.grantedCredits} >= 0`),
        check("demo_credit_accounts_consumed_valid", sql`${table.consumedCredits} >= 0 and ${table.consumedCredits} <= ${table.grantedCredits}`)
    ]
);

export const rateLimitBuckets = sqliteTable(
    "rate_limit_buckets",
    {
        action: text("action", { enum: ["register", "login", "run"] }).notNull(),
        sourceHash: text("source_hash").notNull(),
        windowStartedAt: timestamp("window_started_at"),
        requestCount: integer("request_count").notNull().default(0),
        expiresAt: timestamp("expires_at"),
        updatedAt: timestamp("updated_at")
    },
    (table) => [
        primaryKey({ columns: [table.action, table.sourceHash, table.windowStartedAt] }),
        index("rate_limit_buckets_expiry_idx").on(table.expiresAt),
        check("rate_limit_buckets_count_positive", sql`${table.requestCount} >= 0`)
    ]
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
            enum: ["planning", "awaiting_approval", "planning_failed", "queued", "running", "validating", "repairing", "completed", "failed", "cancelled"]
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
        uniqueIndex("runs_project_active_idx").on(table.projectId).where(sql`${table.status} in ('planning', 'awaiting_approval', 'queued', 'running', 'validating', 'repairing')`)
    ]
);

export const demoUsageLedger = sqliteTable(
    "demo_usage_ledger",
    {
        id: text("id").primaryKey(),
        workspaceId: text("workspace_id")
            .notNull()
            .references(() => workspaces.id, { onDelete: "cascade" }),
        runId: text("run_id")
            .notNull()
            .references(() => runs.id, { onDelete: "cascade" }),
        mode: text("mode", { enum: ["quick", "team"] }).notNull(),
        eventType: text("event_type", { enum: ["reserved", "refunded"] }).notNull(),
        credits: integer("credits").notNull(),
        utcDay: text("utc_day").notNull(),
        createdAt: timestamp("created_at")
    },
    (table) => [
        uniqueIndex("demo_usage_ledger_run_event_idx").on(table.runId, table.eventType),
        index("demo_usage_ledger_workspace_created_idx").on(table.workspaceId, table.createdAt),
        index("demo_usage_ledger_utc_day_idx").on(table.utcDay, table.eventType),
        check("demo_usage_ledger_credits_positive", sql`${table.credits} > 0`)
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

export const projectConversations = sqliteTable(
    "project_conversations",
    {
        id: text("id").primaryKey(),
        projectId: text("project_id")
            .notNull()
            .references(() => projects.id, { onDelete: "cascade" }),
        workspaceId: text("workspace_id")
            .notNull()
            .references(() => workspaces.id, { onDelete: "cascade" }),
        createdAt: timestamp("created_at"),
        updatedAt: timestamp("updated_at")
    },
    (table) => [
        uniqueIndex("project_conversations_project_idx").on(table.projectId),
        index("project_conversations_workspace_updated_idx").on(table.workspaceId, table.updatedAt)
    ]
);

export const projectMessages = sqliteTable(
    "project_messages",
    {
        id: text("id").primaryKey(),
        conversationId: text("conversation_id")
            .notNull()
            .references(() => projectConversations.id, { onDelete: "cascade" }),
        projectId: text("project_id")
            .notNull()
            .references(() => projects.id, { onDelete: "cascade" }),
        runId: text("run_id").references(() => runs.id, { onDelete: "set null" }),
        sequence: integer("sequence").notNull(),
        senderType: text("sender_type", { enum: ["user", "agent", "system"] }).notNull(),
        agentRole: text("agent_role", { enum: developmentAgentRoles }),
        messageType: text("message_type", { enum: collaborationMessageTypes }).notNull().default("text"),
        status: text("status", { enum: collaborationMessageStatuses }).notNull().default("active"),
        content: text("content").notNull(),
        mentionsJson: text("mentions_json").notNull().default("[]"),
        metadataJson: text("metadata_json").notNull().default("{}"),
        idempotencyKey: text("idempotency_key"),
        createdAt: timestamp("created_at")
    },
    (table) => [
        uniqueIndex("project_messages_conversation_sequence_idx").on(table.conversationId, table.sequence),
        uniqueIndex("project_messages_project_idempotency_idx").on(table.projectId, table.idempotencyKey).where(sql`${table.idempotencyKey} is not null`),
        index("project_messages_project_created_idx").on(table.projectId, table.createdAt),
        index("project_messages_run_idx").on(table.runId)
    ]
);

export const teamPlans = sqliteTable(
    "team_plans",
    {
        id: text("id").primaryKey(),
        conversationId: text("conversation_id")
            .notNull()
            .references(() => projectConversations.id, { onDelete: "cascade" }),
        projectId: text("project_id")
            .notNull()
            .references(() => projects.id, { onDelete: "cascade" }),
        runId: text("run_id")
            .notNull()
            .references(() => runs.id, { onDelete: "cascade" }),
        sourceMessageId: text("source_message_id")
            .notNull()
            .references(() => projectMessages.id, { onDelete: "cascade" }),
        supersedesPlanId: text("supersedes_plan_id"),
        version: integer("version").notNull(),
        status: text("status", { enum: teamPlanStatuses }).notNull(),
        goal: text("goal").notNull(),
        summary: text("summary").notNull(),
        planJson: text("plan_json").notNull(),
        approvedAt: integer("approved_at", { mode: "timestamp_ms" }),
        createdAt: timestamp("created_at")
    },
    (table) => [
        uniqueIndex("team_plans_run_version_idx").on(table.runId, table.version),
        uniqueIndex("team_plans_run_active_idx").on(table.runId).where(sql`${table.status} in ('draft', 'awaiting_approval', 'approved')`),
        index("team_plans_project_created_idx").on(table.projectId, table.createdAt),
        index("team_plans_conversation_idx").on(table.conversationId)
    ]
);

export const agentTasks = sqliteTable(
    "agent_tasks",
    {
        id: text("id").primaryKey(),
        conversationId: text("conversation_id")
            .notNull()
            .references(() => projectConversations.id, { onDelete: "cascade" }),
        projectId: text("project_id")
            .notNull()
            .references(() => projects.id, { onDelete: "cascade" }),
        runId: text("run_id")
            .notNull()
            .references(() => runs.id, { onDelete: "cascade" }),
        planId: text("plan_id").references(() => teamPlans.id, { onDelete: "set null" }),
        runStepId: text("run_step_id").references(() => runSteps.id, { onDelete: "set null" }),
        sourceMessageId: text("source_message_id").references(() => projectMessages.id, { onDelete: "set null" }),
        sequence: integer("sequence").notNull(),
        role: text("role", { enum: developmentAgentRoles }).notNull(),
        title: text("title").notNull(),
        description: text("description").notNull(),
        expectedArtifact: text("expected_artifact", { enum: ["product_spec", "app_plan", "file_set", "validation", "qa_report", "patch_set"] }),
        completionCriteriaJson: text("completion_criteria_json").notNull().default("[]"),
        status: text("status", { enum: agentTaskStatuses }).notNull(),
        summary: text("summary"),
        errorMessage: text("error_message"),
        provider: text("provider", { enum: ["openai", "anthropic", "mock"] }),
        model: text("model"),
        inputTokens: integer("input_tokens"),
        outputTokens: integer("output_tokens"),
        durationMs: integer("duration_ms"),
        startedAt: integer("started_at", { mode: "timestamp_ms" }),
        finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
        createdAt: timestamp("created_at")
    },
    (table) => [
        uniqueIndex("agent_tasks_run_sequence_idx").on(table.runId, table.sequence),
        index("agent_tasks_project_status_idx").on(table.projectId, table.status),
        index("agent_tasks_conversation_idx").on(table.conversationId, table.sequence),
        index("agent_tasks_run_step_idx").on(table.runStepId)
    ]
);

export const agentTaskDependencies = sqliteTable(
    "agent_task_dependencies",
    {
        taskId: text("task_id")
            .notNull()
            .references(() => agentTasks.id, { onDelete: "cascade" }),
        dependsOnTaskId: text("depends_on_task_id")
            .notNull()
            .references(() => agentTasks.id, { onDelete: "cascade" })
    },
    (table) => [
        primaryKey({ columns: [table.taskId, table.dependsOnTaskId] }),
        index("agent_task_dependencies_parent_idx").on(table.dependsOnTaskId)
    ]
);

export const agentActivities = sqliteTable(
    "agent_activities",
    {
        id: text("id").primaryKey(),
        conversationId: text("conversation_id")
            .notNull()
            .references(() => projectConversations.id, { onDelete: "cascade" }),
        projectId: text("project_id")
            .notNull()
            .references(() => projects.id, { onDelete: "cascade" }),
        runId: text("run_id").references(() => runs.id, { onDelete: "cascade" }),
        taskId: text("task_id").references(() => agentTasks.id, { onDelete: "cascade" }),
        messageId: text("message_id").references(() => projectMessages.id, { onDelete: "set null" }),
        sequence: integer("sequence").notNull(),
        activityType: text("activity_type", { enum: agentActivityTypes }).notNull(),
        agentRole: text("agent_role", { enum: developmentAgentRoles }),
        title: text("title").notNull(),
        summary: text("summary").notNull(),
        payloadJson: text("payload_json").notNull().default("{}"),
        createdAt: timestamp("created_at")
    },
    (table) => [
        uniqueIndex("agent_activities_conversation_sequence_idx").on(table.conversationId, table.sequence),
        index("agent_activities_project_created_idx").on(table.projectId, table.createdAt),
        index("agent_activities_run_idx").on(table.runId, table.sequence),
        index("agent_activities_task_idx").on(table.taskId)
    ]
);

export type Workspace = typeof workspaces.$inferSelect;
export type DemoCreditAccount = typeof demoCreditAccounts.$inferSelect;
export type DemoUsageLedgerRecord = typeof demoUsageLedger.$inferSelect;
export type RateLimitBucket = typeof rateLimitBuckets.$inferSelect;
export type User = typeof users.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type Run = typeof runs.$inferSelect;
export type RunStep = typeof runSteps.$inferSelect;
export type Artifact = typeof artifacts.$inferSelect;
export type Snapshot = typeof snapshots.$inferSelect;
export type SnapshotShare = typeof snapshotShares.$inferSelect;
export type RunEventRecord = typeof runEvents.$inferSelect;
export type ProjectConversation = typeof projectConversations.$inferSelect;
export type ProjectMessage = typeof projectMessages.$inferSelect;
export type TeamPlanRecord = typeof teamPlans.$inferSelect;
export type AgentTask = typeof agentTasks.$inferSelect;
export type AgentTaskDependency = typeof agentTaskDependencies.$inferSelect;
export type AgentActivity = typeof agentActivities.$inferSelect;

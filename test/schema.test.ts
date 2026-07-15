import { getTableName } from "drizzle-orm";
import { describe, expect, test } from "vitest";
import {
    agentActivities,
    agentTaskDependencies,
    agentTasks,
    artifacts,
    demoCreditAccounts,
    demoUsageLedger,
    projectConversations,
    projectMessages,
    projects,
    runEvents,
    runs,
    runSteps,
    rateLimitBuckets,
    sessions,
    snapshotShares,
    snapshots,
    teamPlans,
    users,
    workspaces
} from "../src/server/db/schema";

describe("数据库 Schema", () => {
    test("包含 Agent 工作流需要的核心数据表", () => {
        expect([users, sessions, workspaces, projects, runs, runSteps, artifacts, snapshots, snapshotShares, runEvents].map(getTableName)).toEqual([
            "users",
            "sessions",
            "workspaces",
            "projects",
            "runs",
            "run_steps",
            "artifacts",
            "snapshots",
            "snapshot_shares",
            "run_events"
        ]);
    });

    test("包含开发协作会话、计划、任务和 Activity 数据表", () => {
        expect([projectConversations, projectMessages, teamPlans, agentTasks, agentTaskDependencies, agentActivities].map(getTableName)).toEqual([
            "project_conversations",
            "project_messages",
            "team_plans",
            "agent_tasks",
            "agent_task_dependencies",
            "agent_activities"
        ]);
    });

    test("包含公开 Demo 防滥用数据表", () => {
        expect([demoCreditAccounts, demoUsageLedger, rateLimitBuckets].map(getTableName)).toEqual([
            "demo_credit_accounts",
            "demo_usage_ledger",
            "rate_limit_buckets"
        ]);
    });
});

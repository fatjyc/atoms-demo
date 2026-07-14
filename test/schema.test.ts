import { getTableName } from "drizzle-orm";
import { describe, expect, test } from "vitest";
import { artifacts, projects, runEvents, runs, runSteps, sessions, snapshotShares, snapshots, users, workspaces } from "../src/server/db/schema";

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
});

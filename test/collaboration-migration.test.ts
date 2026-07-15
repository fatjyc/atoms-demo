import Database from "better-sqlite3";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

const legacyMigrations = [
    "0000_sour_bloodstrike.sql",
    "0001_wealthy_vengeance.sql",
    "0002_hot_kylun.sql",
    "0003_shiny_leo.sql",
    "0004_sloppy_jubilee.sql",
    "0005_icy_wind_dancer.sql"
];

function runMigration(database: Database.Database, filename: string) {
    const source = readFileSync(path.resolve("drizzle", filename), "utf8");
    for (const statement of source.split("--> statement-breakpoint").map((item) => item.trim()).filter(Boolean)) {
        database.exec(statement);
    }
}

describe("开发协作数据迁移", () => {
    test("只新增协作表且保留已有项目运行与交付数据", () => {
        const database = new Database(":memory:");
        database.pragma("foreign_keys = ON");
        for (const migration of legacyMigrations) runMigration(database, migration);

        const now = Date.now();
        database.exec(`
            INSERT INTO users VALUES ('user-1', 'existing@example.com', 'hash', '已有用户', ${now});
            INSERT INTO workspaces VALUES ('workspace-1', '已有空间', ${now}, 'user-1');
            INSERT INTO projects VALUES ('project-1', 'workspace-1', '已有项目', '已有需求', NULL, ${now}, ${now});
            INSERT INTO runs (id, project_id, mode, request, status, provider, model, created_at, base_snapshot_id)
                VALUES ('run-1', 'project-1', 'quick', '已有需求', 'completed', 'mock', 'mock-v1', ${now}, NULL);
            INSERT INTO run_steps VALUES ('step-1', 'run-1', 'builder', 0, 'completed', ${now}, ${now}, NULL);
            INSERT INTO artifacts VALUES ('artifact-1', 'step-1', 'file_set', '{"files":[]}', ${now});
            INSERT INTO snapshots (id, project_id, run_id, parent_snapshot_id, version_number, summary, files_json, created_at, source_type, restored_from_snapshot_id)
                VALUES ('snapshot-1', 'project-1', 'run-1', NULL, 1, '已有版本', '[]', ${now}, 'generation', NULL);
            UPDATE projects SET current_snapshot_id = 'snapshot-1' WHERE id = 'project-1';
            INSERT INTO snapshot_shares VALUES ('share-1', 'project-1', 'snapshot-1', 'existing-token', ${now}, NULL);
            INSERT INTO run_events VALUES ('event-1', 'run-1', 1, 'run.completed', '{}', ${now});
        `);

        const migration = readFileSync(path.resolve("drizzle/0006_dusty_genesis.sql"), "utf8");
        expect(migration).not.toMatch(/\b(?:ALTER|DROP)\s+TABLE\b/i);
        runMigration(database, "0006_dusty_genesis.sql");
        runMigration(database, "0007_wonderful_masque.sql");

        expect(database.prepare("SELECT name, current_snapshot_id FROM projects").get()).toEqual({
            name: "已有项目",
            current_snapshot_id: "snapshot-1"
        });
        expect(database.prepare("SELECT status, mode FROM runs").get()).toEqual({ status: "completed", mode: "quick" });
        expect(database.prepare("SELECT COUNT(*) AS count FROM artifacts").get()).toEqual({ count: 1 });
        expect(database.prepare("SELECT COUNT(*) AS count FROM snapshots").get()).toEqual({ count: 1 });
        expect(database.prepare("SELECT COUNT(*) AS count FROM snapshot_shares").get()).toEqual({ count: 1 });
        expect(database.prepare("SELECT COUNT(*) AS count FROM project_conversations").get()).toEqual({ count: 0 });
        expect(database.prepare("SELECT COUNT(*) AS count FROM agent_tasks").get()).toEqual({ count: 0 });
        database.close();
    });
});

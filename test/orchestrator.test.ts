import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const testDirectory = mkdtempSync(path.join(tmpdir(), "atoms-demo-test-"));
process.env.DATABASE_PATH = path.join(testDirectory, "atoms-demo.db");
process.env.AI_PROVIDER = "mock";

describe("Agent 编排集成", () => {
    beforeAll(async () => {
        const { migrate } = await import("drizzle-orm/better-sqlite3/migrator");
        const { db } = await import("../src/server/db/client");
        migrate(db, { migrationsFolder: path.resolve("drizzle") });
    });

    afterAll(async () => {
        const { sqlite } = await import("../src/server/db/client");
        sqlite.close();
        rmSync(testDirectory, { recursive: true, force: true });
    });

    test("团队模式产生事件、产物和快照", async () => {
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject, findWorkspaceProject } = await import("../src/server/repositories/projects");
        const { MockProvider } = await import("../src/server/agents/providers/mock");
        const { createRun, getRun, getRunSteps, listRunEvents } = await import("../src/server/agents/run-repository");
        const { executeRun } = await import("../src/server/agents/orchestrator");
        const { submitValidation } = await import("../src/server/agents/validation-service");

        const workspace = await createWorkspace("测试工作室");
        const project = await createProject(workspace.id, "创建一个包含搜索和完成状态的阅读管理应用");
        const provider = new MockProvider();
        const runId = createRun(project.id, "team", project.initialPrompt, provider.name, provider.model);

        await executeRun(runId);
        expect(getRun(runId)?.status).toBe("validating");
        await submitValidation(runId, { valid: true, stage: "compile", diagnostics: [] });

        expect(getRun(runId)?.status).toBe("completed");
        expect(getRunSteps(runId).map((step) => step.status)).toEqual(["completed", "completed", "completed", "completed"]);
        expect(listRunEvents(runId).map((event) => event.eventType)).toContain("run.completed");
        expect((await findWorkspaceProject(project.id, workspace.id))?.currentSnapshotId).toBeTruthy();
    });

    test("编译错误触发 Repair 后可以重新验证", async () => {
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { MockProvider } = await import("../src/server/agents/providers/mock");
        const { createRun, getRun, getRunSteps, listRunEvents } = await import("../src/server/agents/run-repository");
        const { executeRun } = await import("../src/server/agents/orchestrator");
        const { submitValidation } = await import("../src/server/agents/validation-service");

        const workspace = await createWorkspace("修复测试");
        const project = await createProject(workspace.id, "创建一个支持完成状态的任务应用");
        const provider = new MockProvider();
        const runId = createRun(project.id, "team", project.initialPrompt, provider.name, provider.model);

        await executeRun(runId);
        await submitValidation(runId, {
            valid: false,
            stage: "compile",
            diagnostics: [{ severity: "error", message: "Cannot resolve ./missing" }]
        });

        expect(getRun(runId)?.status).toBe("validating");
        expect(listRunEvents(runId).map((event) => event.eventType)).toContain("repair.completed");
        expect(getRunSteps(runId).some((step) => step.agent === "repair" && step.status === "completed")).toBe(true);

        await submitValidation(runId, { valid: true, stage: "compile", diagnostics: [] });
        expect(getRun(runId)?.status).toBe("completed");
    });

    test("恢复历史快照时创建新的头部版本", async () => {
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { MockProvider } = await import("../src/server/agents/providers/mock");
        const { createRun, listProjectSnapshots, restoreProjectSnapshot } = await import("../src/server/agents/run-repository");
        const { executeRun } = await import("../src/server/agents/orchestrator");
        const { submitValidation } = await import("../src/server/agents/validation-service");

        const workspace = await createWorkspace("版本测试");
        const project = await createProject(workspace.id, "创建一个阅读管理应用");
        const provider = new MockProvider();

        for (const request of [project.initialPrompt, "增加每周统计区域"]) {
            const runId = createRun(project.id, "team", request, provider.name, provider.model);
            await executeRun(runId);
            await submitValidation(runId, { valid: true, stage: "compile", diagnostics: [] });
        }

        const beforeRestore = listProjectSnapshots(project.id);
        expect(beforeRestore.map((item) => item.versionNumber)).toEqual([2, 1]);
        const restored = restoreProjectSnapshot(project.id, beforeRestore[1]!.id);
        expect(restored?.versionNumber).toBe(3);
        expect(listProjectSnapshots(project.id)).toHaveLength(3);
        expect(restored?.filesJson).toBe(beforeRestore[1]!.filesJson);
    });

    test("用户密码、Session 和 Workspace 归属可以完整验证", async () => {
        const { hashPassword, verifyPassword } = await import("../src/server/auth/password");
        const { createSession, createUserWithWorkspace, deleteSession, findSessionContext } = await import("../src/server/auth/repository");
        const { createProject, findWorkspaceProject } = await import("../src/server/repositories/projects");

        const passwordHash = await hashPassword("correct-horse");
        expect(passwordHash).not.toContain("correct-horse");
        expect(await verifyPassword("correct-horse", passwordHash)).toBe(true);
        expect(await verifyPassword("wrong-password", passwordHash)).toBe(false);

        const accountA = createUserWithWorkspace({ email: "OWNER@example.com", displayName: "Owner", passwordHash });
        const accountB = createUserWithWorkspace({ email: "viewer@example.com", displayName: "Viewer", passwordHash });
        const session = createSession(accountA.user.id);
        expect(findSessionContext(session.token)?.workspace.id).toBe(accountA.workspace.id);

        const privateProject = await createProject(accountA.workspace.id, "创建一个只属于当前用户的项目");
        expect(await findWorkspaceProject(privateProject.id, accountA.workspace.id)).toBeTruthy();
        expect(await findWorkspaceProject(privateProject.id, accountB.workspace.id)).toBeUndefined();

        deleteSession(session.token);
        expect(findSessionContext(session.token)).toBeUndefined();
    });
});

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

    test("快速模式和团队模式创建确定的 Step 顺序", async () => {
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { MockProvider } = await import("../src/server/agents/providers/mock");
        const { createRun, getRunSteps } = await import("../src/server/agents/run-repository");

        const workspace = await createWorkspace("模式测试");
        const quickProject = await createProject(workspace.id, "创建一个快速模式任务应用");
        const teamProject = await createProject(workspace.id, "创建一个团队模式任务应用");
        const provider = new MockProvider();
        const quickRunId = createRun(quickProject.id, "quick", quickProject.initialPrompt, provider.name, provider.model);
        const teamRunId = createRun(teamProject.id, "team", teamProject.initialPrompt, provider.name, provider.model);

        expect(getRunSteps(quickRunId).map((step) => [step.sequence, step.agent, step.status])).toEqual([
            [0, "builder", "queued"],
            [1, "qa", "queued"]
        ]);
        expect(getRunSteps(teamRunId).map((step) => [step.sequence, step.agent, step.status])).toEqual([
            [0, "planner", "queued"],
            [1, "architect", "queued"],
            [2, "builder", "queued"],
            [3, "qa", "queued"]
        ]);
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
        const events = listRunEvents(runId);
        expect(events.map((event) => event.eventType)).toContain("run.completed");
        expect(events.map((event) => event.sequence)).toEqual(events.map((_, index) => index + 1));
        expect(listRunEvents(runId, 3)[0]?.sequence).toBe(4);
        expect((await findWorkspaceProject(project.id, workspace.id))?.currentSnapshotId).toBeTruthy();
    });

    test("Run 只累计 Provider 确认返回的 Token 用量", async () => {
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { MockProvider } = await import("../src/server/agents/providers/mock");
        const { addRunUsage, createRun, getRun } = await import("../src/server/agents/run-repository");

        const workspace = await createWorkspace("Token 测试");
        const project = await createProject(workspace.id, "创建一个任务应用");
        const provider = new MockProvider();
        const runId = createRun(project.id, "quick", project.initialPrompt, provider.name, provider.model);

        expect(getRun(runId)?.inputTokens).toBeNull();
        addRunUsage(runId, 12, 5);
        addRunUsage(runId, 3, 2);
        expect(getRun(runId)?.inputTokens).toBe(15);
        expect(getRun(runId)?.outputTokens).toBe(7);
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

    test("并发 Validation 只允许一个请求认领 QA", async () => {
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { MockProvider } = await import("../src/server/agents/providers/mock");
        const { createRun, getRun, listProjectSnapshots } = await import("../src/server/agents/run-repository");
        const { executeRun } = await import("../src/server/agents/orchestrator");
        const { submitValidation } = await import("../src/server/agents/validation-service");

        const workspace = await createWorkspace("并发验证测试");
        const project = await createProject(workspace.id, "创建一个任务应用");
        const provider = new MockProvider();
        const runId = createRun(project.id, "quick", project.initialPrompt, provider.name, provider.model);
        await executeRun(runId);

        const results = await Promise.allSettled([
            submitValidation(runId, { valid: true, stage: "compile", diagnostics: [] }),
            submitValidation(runId, { valid: true, stage: "compile", diagnostics: [] })
        ]);
        expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
        expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
        expect(getRun(runId)?.status).toBe("completed");
        expect(listProjectSnapshots(project.id)).toHaveLength(1);
    });

    test("第二次自动修复成功后只创建一个 Snapshot", async () => {
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { MockProvider } = await import("../src/server/agents/providers/mock");
        const { createRun, getRun, listProjectSnapshots, listRunEvents } = await import("../src/server/agents/run-repository");
        const { executeRun } = await import("../src/server/agents/orchestrator");
        const { submitValidation } = await import("../src/server/agents/validation-service");

        const workspace = await createWorkspace("二次修复测试");
        const project = await createProject(workspace.id, "[mock:repair-second] 创建一个任务应用");
        const provider = new MockProvider();
        const runId = createRun(project.id, "quick", project.initialPrompt, provider.name, provider.model);
        await executeRun(runId);
        const diagnostic = { valid: false as const, stage: "compile" as const, diagnostics: [{ severity: "error" as const, message: "Cannot resolve ./missing" }] };
        await submitValidation(runId, diagnostic);
        await submitValidation(runId, diagnostic);
        await submitValidation(runId, { valid: true, stage: "compile", diagnostics: [] });

        expect(getRun(runId)?.status).toBe("completed");
        expect(listRunEvents(runId).filter((event) => event.eventType === "repair.completed")).toHaveLength(2);
        expect(listProjectSnapshots(project.id)).toHaveLength(1);
    });

    test("无效 PatchSet 会失败并保留补丁证据", async () => {
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { MockProvider } = await import("../src/server/agents/providers/mock");
        const { createRun, getRun, getRunArtifacts, getRunSteps, listProjectSnapshots } = await import("../src/server/agents/run-repository");
        const { executeRun } = await import("../src/server/agents/orchestrator");
        const { submitValidation } = await import("../src/server/agents/validation-service");

        const workspace = await createWorkspace("无效补丁测试");
        const project = await createProject(workspace.id, "[mock:invalid-patch] 创建一个任务应用");
        const provider = new MockProvider();
        const runId = createRun(project.id, "quick", project.initialPrompt, provider.name, provider.model);
        await executeRun(runId);
        await submitValidation(runId, { valid: false, stage: "compile", diagnostics: [{ severity: "error", message: "Cannot resolve ./missing" }] });

        expect(getRun(runId)?.status).toBe("failed");
        expect(getRunSteps(runId).find((step) => step.agent === "repair")?.status).toBe("failed");
        expect(getRunArtifacts(runId).some((item) => item.artifact.kind === "patch_set")).toBe(true);
        expect(listProjectSnapshots(project.id)).toHaveLength(0);
    });

    test("修复次数耗尽后保留全部诊断和 Patch，且不创建 Snapshot", async () => {
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { MockProvider } = await import("../src/server/agents/providers/mock");
        const { createRun, getRun, getRunArtifacts, listProjectSnapshots } = await import("../src/server/agents/run-repository");
        const { executeRun } = await import("../src/server/agents/orchestrator");
        const { submitValidation } = await import("../src/server/agents/validation-service");

        const workspace = await createWorkspace("修复耗尽测试");
        const project = await createProject(workspace.id, "[mock:repair-exhausted] 创建一个任务应用");
        const provider = new MockProvider();
        const runId = createRun(project.id, "quick", project.initialPrompt, provider.name, provider.model);
        await executeRun(runId);
        const diagnostic = { valid: false as const, stage: "compile" as const, diagnostics: [{ severity: "error" as const, message: "Cannot resolve ./missing" }] };
        await submitValidation(runId, diagnostic);
        await submitValidation(runId, diagnostic);
        await submitValidation(runId, diagnostic);

        const artifactKinds = getRunArtifacts(runId).map((item) => item.artifact.kind);
        expect(getRun(runId)?.status).toBe("failed");
        expect(artifactKinds.filter((kind) => kind === "validation")).toHaveLength(3);
        expect(artifactKinds.filter((kind) => kind === "patch_set")).toHaveLength(2);
        expect(artifactKinds.filter((kind) => kind === "qa_report")).toHaveLength(3);
        expect(listProjectSnapshots(project.id)).toHaveLength(0);
    });

    test("取消运行会终止未完成 Step，且 Provider 返回后不再写入产物", async () => {
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { MockProvider } = await import("../src/server/agents/providers/mock");
        const { cancelRunRecord, createRun, getRun, getRunArtifacts, getRunSteps, listRunEvents } = await import("../src/server/agents/run-repository");
        const { executeRun } = await import("../src/server/agents/orchestrator");

        const workspace = await createWorkspace("取消测试");
        const project = await createProject(workspace.id, "[mock:slow] 创建一个任务应用");
        const provider = new MockProvider();
        const runId = createRun(project.id, "quick", project.initialPrompt, provider.name, provider.model);
        const execution = executeRun(runId);

        await new Promise((resolve) => setTimeout(resolve, 100));
        expect(cancelRunRecord(runId)).toBe("cancelled");
        await execution;

        expect(getRun(runId)?.status).toBe("cancelled");
        expect(getRunSteps(runId).every((step) => step.status === "cancelled")).toBe(true);
        expect(getRunArtifacts(runId)).toHaveLength(0);
        expect(listRunEvents(runId).map((event) => event.eventType)).toEqual(["run.started", "step.started", "provider.started", "run.cancelled", "provider.completed"]);
    });

    test("Schema 失败会同时结束当前 Step 和 Run", async () => {
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { MockProvider } = await import("../src/server/agents/providers/mock");
        const { createRun, getRun, getRunSteps, listRunEvents } = await import("../src/server/agents/run-repository");
        const { executeRun } = await import("../src/server/agents/orchestrator");

        const workspace = await createWorkspace("失败测试");
        const project = await createProject(workspace.id, "[mock:invalid] 创建一个任务应用");
        const provider = new MockProvider();
        const runId = createRun(project.id, "team", project.initialPrompt, provider.name, provider.model);
        await executeRun(runId);

        expect(getRun(runId)?.status).toBe("failed");
        expect(getRunSteps(runId)[0]?.status).toBe("failed");
        expect(getRunSteps(runId)[0]?.errorMessage).toBeTruthy();
        const events = listRunEvents(runId);
        expect(events.map((event) => event.sequence)).toEqual(events.map((_, index) => index + 1));
        expect(events.at(-1)?.eventType).toBe("run.failed");
    });

    test("恢复历史快照时创建新的头部版本", async () => {
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { MockProvider } = await import("../src/server/agents/providers/mock");
        const { createRun, getRun, listProjectSnapshots, restoreProjectSnapshot } = await import("../src/server/agents/run-repository");
        const { executeRun } = await import("../src/server/agents/orchestrator");
        const { submitValidation } = await import("../src/server/agents/validation-service");

        const workspace = await createWorkspace("版本测试");
        const project = await createProject(workspace.id, "创建一个阅读管理应用");
        const provider = new MockProvider();

        const runIds: string[] = [];
        for (const request of [project.initialPrompt, "增加每周统计区域"]) {
            const runId = createRun(project.id, "team", request, provider.name, provider.model);
            runIds.push(runId);
            await executeRun(runId);
            await submitValidation(runId, { valid: true, stage: "compile", diagnostics: [] });
        }

        const beforeRestore = listProjectSnapshots(project.id);
        expect(beforeRestore.map((item) => item.versionNumber)).toEqual([2, 1]);
        expect(beforeRestore.map((item) => item.sourceType)).toEqual(["iteration", "generation"]);
        expect(beforeRestore[0]?.parentSnapshotId).toBe(beforeRestore[1]?.id);
        expect(getRun(runIds[1]!)?.baseSnapshotId).toBe(beforeRestore[1]?.id);
        const restored = restoreProjectSnapshot(project.id, beforeRestore[1]!.id);
        expect(restored?.versionNumber).toBe(3);
        expect(restored?.sourceType).toBe("restore");
        expect(restored?.parentSnapshotId).toBe(beforeRestore[0]?.id);
        expect(restored?.restoredFromSnapshotId).toBe(beforeRestore[1]?.id);
        expect(listProjectSnapshots(project.id)).toHaveLength(3);
        expect(restored?.filesJson).toBe(beforeRestore[1]!.filesJson);
    });

    test("用户密码、Session 和 Workspace 归属可以完整验证", async () => {
        const { eq } = await import("drizzle-orm");
        const { hashPassword, verifyPassword } = await import("../src/server/auth/password");
        const { createSession, createUserWithWorkspace, deleteSession, findSessionContext, hashSessionToken } = await import("../src/server/auth/repository");
        const { db } = await import("../src/server/db/client");
        const { sessions } = await import("../src/server/db/schema");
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

        const expiredSession = createSession(accountA.user.id);
        db.update(sessions)
            .set({ expiresAt: new Date(Date.now() - 1_000) })
            .where(eq(sessions.tokenHash, hashSessionToken(expiredSession.token)))
            .run();
        expect(findSessionContext(expiredSession.token)).toBeUndefined();
        expect(db.select().from(sessions).where(eq(sessions.tokenHash, hashSessionToken(expiredSession.token))).get()).toBeUndefined();
    });
});

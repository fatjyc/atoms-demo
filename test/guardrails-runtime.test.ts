import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const testDirectory = mkdtempSync(path.join(tmpdir(), "atoms-guardrails-"));
process.env.DATABASE_PATH = path.join(testDirectory, "atoms-demo.db");
process.env = { ...process.env, NODE_ENV: "test" };
process.env.AI_PROVIDER = "mock";
process.env.RUNS_ENABLED = "true";
process.env.DEMO_CREDITS_PER_WORKSPACE = "3";
process.env.DEMO_QUICK_RUN_COST = "1";
process.env.DEMO_TEAM_RUN_COST = "2";
process.env.MAX_ACTIVE_RUNS_PER_WORKSPACE = "1";
process.env.MAX_ACTIVE_RUNS_GLOBAL = "2";
process.env.MAX_DAILY_RUN_CREDITS = "30";
process.env.RATE_LIMIT_HASH_SECRET = "guardrails-test-secret";
process.env.TRUST_PROXY_HEADERS = "true";

describe("公开 Demo 用量与来源 Guardrail", () => {
    beforeAll(async () => {
        const { migrate } = await import("drizzle-orm/better-sqlite3/migrator");
        const { db } = await import("../src/server/db/client");
        migrate(db, { migrationsFolder: path.resolve("drizzle") });
    });

    beforeEach(async () => {
        process.env.RUNS_ENABLED = "true";
        process.env.DEMO_CREDITS_PER_WORKSPACE = "3";
        process.env.DEMO_QUICK_RUN_COST = "1";
        process.env.DEMO_TEAM_RUN_COST = "2";
        process.env.MAX_ACTIVE_RUNS_PER_WORKSPACE = "1";
        process.env.MAX_ACTIVE_RUNS_GLOBAL = "2";
        process.env.MAX_DAILY_RUN_CREDITS = "30";
        process.env.REGISTRATION_RATE_LIMIT = "3";
        process.env.REGISTRATION_RATE_WINDOW_SECONDS = "3600";
        const { db } = await import("../src/server/db/client");
        const { demoCreditAccounts, demoUsageLedger, projects, rateLimitBuckets, runs, runSteps, sessions, users, workspaces } = await import("../src/server/db/schema");
        db.delete(demoUsageLedger).run();
        db.delete(runSteps).run();
        db.delete(runs).run();
        db.delete(projects).run();
        db.delete(demoCreditAccounts).run();
        db.delete(workspaces).run();
        db.delete(sessions).run();
        db.delete(users).run();
        db.delete(rateLimitBuckets).run();
    });

    test("注册关闭或移出白名单不影响既有账号凭据", async () => {
        const { createUserWithWorkspace, findUserByEmail } = await import("../src/server/auth/repository");
        const { hashPassword, verifyPassword } = await import("../src/server/auth/password");
        const passwordHash = await hashPassword("existing-user-password");
        createUserWithWorkspace({ email: "existing@example.com", displayName: "既有用户", passwordHash });
        process.env.REGISTRATION_MODE = "closed";
        process.env.REGISTRATION_ALLOWED_EMAILS = "reviewer@example.com";
        const existing = findUserByEmail("existing@example.com");
        expect(existing).toBeTruthy();
        await expect(verifyPassword("existing-user-password", existing!.passwordHash)).resolves.toBe(true);
    });

    test("既有 Workspace 惰性初始化并按模式原子扣点", async () => {
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { db } = await import("../src/server/db/client");
        const { runs } = await import("../src/server/db/schema");
        const { admitRun } = await import("../src/server/guardrails/run-admission");
        const { getWorkspaceUsageSummary } = await import("../src/server/guardrails/usage");
        const { eq } = await import("drizzle-orm");
        const workspace = await createWorkspace("额度测试空间");
        const quickProject = await createProject(workspace.id, "创建一个快速模式额度测试应用");
        const quickRunId = admitRun({ workspaceId: workspace.id, projectId: quickProject.id, mode: "quick", request: quickProject.initialPrompt, provider: "mock", model: "mock" });
        expect(getWorkspaceUsageSummary(workspace.id)).toMatchObject({ remainingCredits: 2, consumedCredits: 1 });
        db.update(runs).set({ status: "completed", finishedAt: new Date() }).where(eq(runs.id, quickRunId)).run();

        const teamProject = await createProject(workspace.id, "创建一个团队模式额度测试应用");
        admitRun({ workspaceId: workspace.id, projectId: teamProject.id, mode: "team", request: teamProject.initialPrompt, provider: "mock", model: "mock", planning: true });
        expect(getWorkspaceUsageSummary(workspace.id)).toMatchObject({ remainingCredits: 0, consumedCredits: 3 });
    });

    test("额度不足不会创建 Run 或产生负数余额", async () => {
        process.env.DEMO_CREDITS_PER_WORKSPACE = "1";
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { admitRun } = await import("../src/server/guardrails/run-admission");
        const { getWorkspaceUsageSummary } = await import("../src/server/guardrails/usage");
        const workspace = await createWorkspace("额度不足空间");
        const project = await createProject(workspace.id, "创建一个团队额度不足测试应用");
        expect(() => admitRun({ workspaceId: workspace.id, projectId: project.id, mode: "team", request: project.initialPrompt, provider: "mock", model: "mock", planning: true }))
            .toThrow("体验点不足");
        expect(getWorkspaceUsageSummary(workspace.id)).toMatchObject({ remainingCredits: 1, consumedCredits: 0 });
    });

    test("同 Workspace 跨项目并发和全站并发均被限制", async () => {
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { admitRun } = await import("../src/server/guardrails/run-admission");
        const firstWorkspace = await createWorkspace("并发空间一");
        const firstProject = await createProject(firstWorkspace.id, "创建第一个并发测试应用");
        admitRun({ workspaceId: firstWorkspace.id, projectId: firstProject.id, mode: "quick", request: firstProject.initialPrompt, provider: "mock", model: "mock" });
        const secondProject = await createProject(firstWorkspace.id, "创建第二个并发测试应用");
        expect(() => admitRun({ workspaceId: firstWorkspace.id, projectId: secondProject.id, mode: "quick", request: secondProject.initialPrompt, provider: "mock", model: "mock" }))
            .toThrow("当前工作空间已有任务运行中");

        process.env.MAX_ACTIVE_RUNS_GLOBAL = "1";
        const secondWorkspace = await createWorkspace("并发空间二");
        const thirdProject = await createProject(secondWorkspace.id, "创建全站并发测试应用");
        expect(() => admitRun({ workspaceId: secondWorkspace.id, projectId: thirdProject.id, mode: "quick", request: thirdProject.initialPrompt, provider: "mock", model: "mock" }))
            .toThrow("当前体验人数较多");
    });

    test("UTC 每日预算与运行开关无副作用拒绝新 Run", async () => {
        process.env.MAX_DAILY_RUN_CREDITS = "1";
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { db } = await import("../src/server/db/client");
        const { runs } = await import("../src/server/db/schema");
        const { eq } = await import("drizzle-orm");
        const { admitRun } = await import("../src/server/guardrails/run-admission");
        const firstWorkspace = await createWorkspace("每日预算空间一");
        const firstProject = await createProject(firstWorkspace.id, "创建每日预算第一个应用");
        const runId = admitRun({ workspaceId: firstWorkspace.id, projectId: firstProject.id, mode: "quick", request: firstProject.initialPrompt, provider: "mock", model: "mock" });
        db.update(runs).set({ status: "completed", finishedAt: new Date() }).where(eq(runs.id, runId)).run();
        const secondWorkspace = await createWorkspace("每日预算空间二");
        const secondProject = await createProject(secondWorkspace.id, "创建每日预算第二个应用");
        expect(() => admitRun({ workspaceId: secondWorkspace.id, projectId: secondProject.id, mode: "quick", request: secondProject.initialPrompt, provider: "mock", model: "mock" }))
            .toThrow("今日公开体验额度已用完");

        process.env.RUNS_ENABLED = "false";
        expect(() => admitRun({ workspaceId: secondWorkspace.id, projectId: secondProject.id, mode: "quick", request: secondProject.initialPrompt, provider: "mock", model: "mock" }))
            .toThrow("生成服务正在维护");
    });

    test("并发争用最后额度时最多一个请求成功", async () => {
        process.env.DEMO_CREDITS_PER_WORKSPACE = "1";
        process.env.MAX_ACTIVE_RUNS_PER_WORKSPACE = "2";
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { admitRun } = await import("../src/server/guardrails/run-admission");
        const workspace = await createWorkspace("最后额度空间");
        const projects = await Promise.all([
            createProject(workspace.id, "创建争用额度的第一个应用"),
            createProject(workspace.id, "创建争用额度的第二个应用")
        ]);
        const results = await Promise.allSettled(projects.map((project) => Promise.resolve().then(() => admitRun({
            workspaceId: workspace.id,
            projectId: project.id,
            mode: "quick",
            request: project.initialPrompt,
            provider: "mock",
            model: "mock"
        }))));
        expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
        expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    });

    test("来源限速持久化窗口、未知来源与窗口重置", async () => {
        process.env.REGISTRATION_RATE_LIMIT = "2";
        process.env.TRUST_PROXY_HEADERS = "true";
        const { consumeRateLimit, requestSource, sourceDigest } = await import("../src/server/guardrails/rate-limit");
        const request = new Request("https://example.test/api/auth/register", { headers: { "x-forwarded-for": "203.0.113.9, 127.0.0.1" } });
        const now = new Date("2026-07-15T00:10:00.000Z");
        expect(requestSource(request, true)).toBe("203.0.113.9");
        expect(requestSource(request, false)).toBe("unknown");
        expect(sourceDigest("203.0.113.9", "secret")).not.toContain("203.0.113.9");
        expect(consumeRateLimit("register", request, now).remaining).toBe(1);
        expect(consumeRateLimit("register", request, now).remaining).toBe(0);
        expect(() => consumeRateLimit("register", request, now)).toThrow("请求过于频繁");
        expect(() => consumeRateLimit("register", new Request(request.url, { headers: { "x-forwarded-for": "198.51.100.2" } }), now)).not.toThrow();
        expect(() => consumeRateLimit("register", request, new Date("2026-07-15T01:10:00.000Z"))).not.toThrow();
    });

    afterAll(() => rmSync(testDirectory, { recursive: true, force: true }));
});

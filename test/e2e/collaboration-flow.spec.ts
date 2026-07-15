import { expect, test } from "@playwright/test";
import { createProject, login, register, uniqueAccount } from "./helpers";

test.setTimeout(120_000);

async function latestRun(page: import("@playwright/test").Page, projectId: string) {
    return (await (await page.request.get(`/api/projects/${projectId}`)).json() as { latestRun: { id: string; status: string } | null }).latestRun;
}

test("工程师模式通过持续会话完成生成和再次迭代", async ({ page }) => {
    await register(page, uniqueAccount("collab-engineer"));
    await createProject(page, "创建一个支持搜索和完成状态的阅读任务应用", "quick");
    const projectId = page.url().split("/projects/")[1]!.split("?")[0]!;
    await expect(page.getByRole("complementary", { name: "开发团队协作会话" })).toBeVisible();
    await expect(page.getByText("Alex 工程师", { exact: true })).toBeVisible();

    let firstRunId = "";
    await expect.poll(async () => {
        const run = await latestRun(page, projectId);
        firstRunId = run?.id ?? "";
        return run?.status;
    }, { timeout: 30_000 }).toBe("validating");
    await page.request.post(`/api/runs/${firstRunId}/validation`, { data: { valid: true, stage: "compile", diagnostics: [] } });
    await expect(page.locator(".run-state")).toHaveText(/^(运行完成|已完成)$/, { timeout: 30_000 });
    await expect(page.getByText("Alex 已汇报运行结果", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /v1 · 当前/ })).toBeVisible();

    await page.getByLabel("发送给 Alex").fill("@Alex 增加一个仅查看已完成项目的筛选按钮");
    await page.getByRole("button", { name: "发送 ↗" }).click();
    let secondRunId = "";
    await expect.poll(async () => {
        const run = await latestRun(page, projectId);
        secondRunId = run?.id ?? "";
        return run?.id !== firstRunId ? run?.status : "等待新 Run";
    }, { timeout: 30_000 }).toBe("validating");
    await page.request.post(`/api/runs/${secondRunId}/validation`, { data: { valid: true, stage: "compile", diagnostics: [] } });
    await expect(page.getByRole("button", { name: /v2 · 当前/ })).toBeVisible({ timeout: 30_000 });
});

test("开发团队支持计划调整、确认、专业交接和负责人总结", async ({ page }) => {
    await register(page, uniqueAccount("collab-team"));
    await createProject(page, "创建一个包含搜索、状态筛选和每周统计的阅读管理应用", "team");
    const projectId = page.url().split("/projects/")[1]!.split("?")[0]!;
    await expect(page.getByText("Mike 的开发团队", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "确认并执行" })).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".team-plan-card li")).toHaveCount(5);
    await page.locator(".team-directory > summary").click();
    const directory = page.getByRole("region", { name: "Agent 角色目录" });
    await expect(directory).toBeVisible();
    await expect(directory.locator("article")).toHaveCount(5);
    for (const title of ["团队负责人", "产品经理", "系统架构师", "软件工程师", "质量工程师"]) {
        await expect(directory.getByText(title, { exact: true })).toBeVisible();
    }
    await expect(directory.getByText("计划中", { exact: true })).toHaveCount(5);
    await page.locator(".team-directory > summary").click();

    await page.getByRole("button", { name: "调整计划" }).click();
    await page.getByLabel("补充要求并重新规划").fill("请调整计划：保留产品和架构步骤，并强调移动端可访问性");
    await page.getByRole("button", { name: "重新规划" }).click();
    await expect(page.getByText("PLAN v2", { exact: true })).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "确认并执行" }).click();

    let runId = "";
    await expect.poll(async () => {
        const run = await latestRun(page, projectId);
        runId = run?.id ?? "";
        return run?.status;
    }, { timeout: 30_000 }).toBe("validating");
    const conversation = await (await page.request.get(`/api/projects/${projectId}/conversation`)).json() as {
        tasks: Array<{ role: string; status: string }>;
        activities: Array<{ activityType: string }>;
    };
    expect(conversation.tasks.map((task) => task.role)).toEqual(["product", "architect", "engineer", "quality", "leader"]);
    expect(conversation.activities.map((activity) => activity.activityType)).toContain("task.handoff");

    await page.request.post(`/api/runs/${runId}/validation`, { data: { valid: true, stage: "compile", diagnostics: [] } });
    await expect(page.getByText("Mike 已完成汇报", { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".collaboration-tasks article.completed")).toHaveCount(5);
    await expect(page.getByRole("button", { name: /v1 · 当前/ })).toBeVisible();
});

test("运行期间消息会幂等排队，并在取消、刷新和重新登录后恢复", async ({ page }) => {
    const account = uniqueAccount("collab-queue");
    await register(page, account);
    await createProject(page, "[mock:slow] 创建一个支持完成状态的阅读任务应用", "quick");
    const projectId = page.url().split("/projects/")[1]!.split("?")[0]!;
    let firstRunId = "";
    await expect.poll(async () => {
        const run = await latestRun(page, projectId);
        firstRunId = run?.id ?? "";
        return firstRunId.length > 0;
    }, { timeout: 30_000 }).toBe(true);

    const queuedRequest = {
        data: {
            content: "@Alex 增加一个只显示已完成项目的筛选按钮",
            mode: "quick",
            idempotencyKey: "e2e-queued-message-idempotency"
        }
    };
    expect((await page.request.post(`/api/projects/${projectId}/conversation`, queuedRequest)).status()).toBe(202);
    expect((await page.request.post(`/api/projects/${projectId}/conversation`, queuedRequest)).status()).toBe(202);
    const queuedConversation = await (await page.request.get(`/api/projects/${projectId}/conversation`)).json() as {
        messages: Array<{ content: string; status: string }>;
    };
    expect(queuedConversation.messages.filter((message) => message.content.includes("只显示已完成项目"))).toEqual([
        expect.objectContaining({ status: "queued_for_next_run" })
    ]);

    expect((await page.request.post(`/api/runs/${firstRunId}/cancel`)).status()).toBe(200);
    await expect.poll(async () => (await latestRun(page, projectId))?.status).toBe("cancelled");
    await page.reload();
    await expect(page.getByText(/当前 Run 结束后可继续执行/)).toBeVisible();
    await page.getByRole("button", { name: "开始下一次迭代" }).click();

    let secondRunId = "";
    await expect.poll(async () => {
        const run = await latestRun(page, projectId);
        secondRunId = run?.id ?? "";
        return run?.id !== firstRunId ? run?.status : "等待下一次迭代";
    }, { timeout: 30_000 }).toBe("validating");
    await page.request.post(`/api/runs/${secondRunId}/validation`, { data: { valid: true, stage: "compile", diagnostics: [] } });
    await expect(page.getByRole("button", { name: /v1 · 当前/ })).toBeVisible({ timeout: 30_000 });

    const unsupportedMention = await page.request.post(`/api/projects/${projectId}/conversation`, {
        data: { content: "@David 帮我分析业务数据", mode: "quick", idempotencyKey: "unsupported-agent-route" }
    });
    expect(unsupportedMention.status()).toBe(400);
    await expect(unsupportedMention.json()).resolves.toMatchObject({ error: expect.stringContaining("Demo 范围") });

    await page.goto("/");
    await page.getByRole("button", { name: /退出/ }).click();
    await login(page, account);
    await page.goto(`/projects/${projectId}`);
    await expect(page.getByText("@Alex 增加一个只显示已完成项目的筛选按钮", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /v1 · 当前/ })).toBeVisible();
});

test("手机端可切换会话与应用并完成计划确认、发消息和取消", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await register(page, uniqueAccount("collab-mobile"));
    await createProject(page, "[mock:slow] 创建一个兼顾手机可访问性的阅读管理应用", "team");
    const projectId = page.url().split("/projects/")[1]!.split("?")[0]!;

    await expect(page.getByRole("button", { name: "会话", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "应用", exact: true }).click();
    await expect(page.locator(".workspace-canvas nav")).toBeVisible();
    await page.getByRole("button", { name: "会话", exact: true }).click();
    await expect(page.getByRole("button", { name: "确认并执行" })).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "确认并执行" }).click();
    await page.getByLabel("补充消息将排队到下一次迭代").fill("@Alex 请确保手机按钮有足够的点击区域");
    await page.getByRole("button", { name: "发送 ↗" }).click();
    await expect(page.getByText(/当前 Run 结束后可继续执行/)).toBeVisible();
    await page.getByRole("button", { name: "取消 Run" }).click();
    await expect.poll(async () => (await latestRun(page, projectId))?.status).toBe("cancelled");

    for (const width of [390, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.reload();
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, `${width}px 不应出现横向页面溢出`).toBeLessThanOrEqual(1);
        await expect(page.getByRole("complementary", { name: "开发团队协作会话" })).toBeVisible();
        if (width > 720) await expect(page.locator(".workspace-canvas")).toBeVisible();
    }
});

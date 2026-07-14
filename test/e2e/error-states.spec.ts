import { expect, test } from "@playwright/test";
import { register, uniqueAccount } from "./helpers";

test("首页初始化失败后可以重新连接", async ({ page }) => {
    await page.route("**/api/bootstrap", (route) => route.abort("failed"));
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "无法打开工作室。" })).toBeVisible();

    await page.unroute("**/api/bootstrap");
    await page.getByRole("button", { name: "重新连接" }).click();
    await expect(page.getByRole("button", { name: "创建账号并进入 →" })).toBeVisible();
});

test("Session 失效时创建项目会返回登录界面", async ({ page, context }) => {
    await register(page, uniqueAccount("expired"));
    await page.getByLabel("你想构建什么？").fill("创建一个用于验证 Session 失效状态的任务应用");
    await context.clearCookies();
    await page.getByRole("button", { name: "组建 Agent 团队 ↗" }).click();

    await expect(page.getByText("登录已过期，请重新登录", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "创建账号并进入 →" })).toBeVisible();
});

test("已删除项目显示中文不可用页面", async ({ page }) => {
    await register(page, uniqueAccount("missing"));
    const response = await page.request.post("/api/projects", {
        data: { prompt: "创建一个用于验证项目不可用页面的任务应用", mode: "quick" }
    });
    const { project } = await response.json() as { project: { id: string } };
    expect((await page.request.delete(`/api/projects/${project.id}`)).ok()).toBe(true);

    const navigation = await page.goto(`/projects/${project.id}`);
    expect(navigation?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "这个项目不存在，或你没有访问权限。" })).toBeVisible();
});

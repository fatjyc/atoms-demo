import { expect, test } from "@playwright/test";

test("白名单模式解释限制、拒绝未受邀邮箱并允许受邀邮箱", async ({ page }) => {
    test.skip(process.env.E2E_REGISTRATION_MODE !== "allowlist", "仅在白名单模式专项验证中运行");
    await page.goto("/");
    await expect(page.getByText("当前仅限受邀邮箱注册。请使用维护者加入白名单的邮箱。")).toBeVisible();

    await page.getByLabel("你的名称").fill("未受邀用户");
    await page.getByLabel("邮箱").fill("not-in-list@example.com");
    await page.getByLabel("密码").fill("test-password-123");
    await page.getByRole("button", { name: "创建账号并进入 →" }).click();
    await expect(page.getByText("该邮箱暂未获得体验资格")).toBeVisible();

    await page.getByLabel("邮箱").fill("reviewer@example.com");
    await page.getByRole("button", { name: "创建账号并进入 →" }).click();
    await expect(page.getByText("你想构建什么？", { exact: true })).toBeVisible();
});

test("关闭注册时给出说明并保留既有账号登录入口", async ({ page }) => {
    test.skip(process.env.E2E_REGISTRATION_MODE !== "closed", "仅在关闭注册专项验证中运行");
    await page.goto("/");
    await expect(page.getByText("当前暂不开放新注册，已有账号仍可正常登录。")).toBeVisible();
    await expect(page.getByRole("button", { name: "创建账号并进入 →" })).toBeDisabled();
    await page.getByRole("button", { name: "登录" }).click();
    await expect(page.getByRole("button", { name: "登录工作室 →" })).toBeVisible();
});

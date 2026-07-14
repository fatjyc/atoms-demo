import { expect, test } from "@playwright/test";
import { login, register, uniqueAccount } from "./helpers";

test("认证表单会即时指出非法输入并在修正后恢复", async ({ page }) => {
    await page.goto("/");

    const email = page.getByLabel("邮箱");
    const password = page.getByLabel("密码");
    const submit = page.getByRole("button", { name: "创建账号并进入 →" });

    await page.getByLabel("你的名称").fill("测试用户");
    await email.fill("not-an-email");
    await password.fill("short");

    await expect(page.getByText("请输入有效邮箱", { exact: true })).toBeVisible();
    await expect(page.getByText("密码至少需要 8 个字符", { exact: true })).toBeVisible();
    await expect(email).toHaveAttribute("aria-invalid", "true");
    await expect(password).toHaveAttribute("aria-invalid", "true");
    await expect(submit).toBeDisabled();

    await email.fill("valid@example.com");
    await password.fill("valid-password");

    await expect(page.getByText("请输入有效邮箱", { exact: true })).toBeHidden();
    await expect(page.getByText("密码至少需要 8 个字符", { exact: true })).toBeHidden();
    await expect(email).toHaveAttribute("aria-invalid", "false");
    await expect(password).toHaveAttribute("aria-invalid", "false");
    await expect(submit).toBeEnabled();

    await page.getByRole("button", { name: "登录" }).click();
    await email.fill("still-invalid");
    await password.fill("tiny");
    await expect(page.getByText("请输入有效邮箱", { exact: true })).toBeVisible();
    await expect(page.getByText("密码至少需要 8 个字符", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "登录工作室 →" })).toBeDisabled();
});

test("注册、刷新、重复邮箱、退出和重新登录流程", async ({ page }) => {
    const account = uniqueAccount("auth");
    await register(page, account);

    await page.reload();
    await expect(page.getByText("你想构建什么？", { exact: true })).toBeVisible();

    const duplicate = await page.request.post("/api/auth/register", {
        data: account
    });
    expect(duplicate.status()).toBe(409);
    await expect(duplicate.json()).resolves.toMatchObject({ error: "该邮箱已经注册" });

    await page.getByRole("button", { name: `${account.displayName} · 退出` }).click();
    await expect(page.getByRole("heading", { name: "创建账号。 开始构建。" })).toBeVisible();

    await page.getByRole("button", { name: "登录" }).click();
    await page.getByLabel("邮箱").fill(account.email);
    await page.getByLabel("密码").fill("incorrect-password");
    await page.getByRole("button", { name: "登录工作室 →" }).click();
    await expect(page.getByText("邮箱或密码错误", { exact: true })).toBeVisible();

    await login(page, account);
});

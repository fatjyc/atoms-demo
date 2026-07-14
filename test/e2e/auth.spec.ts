import { expect, test } from "@playwright/test";
import { login, register, uniqueAccount } from "./helpers";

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

import { expect, test } from "@playwright/test";
import { register, uniqueAccount } from "./helpers";

test("工作台展示体验点、输入错误并在创建 Run 后刷新额度", async ({ page }) => {
    await register(page, uniqueAccount("guardrail-usage"));
    await expect(page.getByText("100 / 100", { exact: true })).toBeVisible();

    await page.getByLabel("你想构建什么？").fill("做个应用");
    await expect(page.getByText("请至少输入 12 个字符，更具体地描述想生成的应用。")).toBeVisible();

    await page.getByLabel("你想构建什么？").fill("创建一个可以添加、筛选和完成任务的个人效率应用");
    await page.getByRole("button", { name: "工程师模式", exact: true }).click();
    await page.getByRole("button", { name: "交给 Alex 构建 ↗" }).click();
    await expect(page).toHaveURL(/\/projects\//, { timeout: 20_000 });
    await expect(page.getByText("体验点 99 / 100", { exact: true })).toBeVisible();
});

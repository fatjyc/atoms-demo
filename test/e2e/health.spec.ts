import { expect, test } from "@playwright/test";

test("公开健康检查和首页可以访问", async ({ page, request }) => {
    const response = await request.get("/api/health");
    expect(response.ok()).toBe(true);
    await expect(response.json()).resolves.toMatchObject({ status: "ok", database: "sqlite" });

    await page.goto("/");
    await expect(page.getByText("Atoms Demo", { exact: true }).first()).toBeVisible();
});

import { expect, test } from "@playwright/test";
import { createCompletedProjectViaApi, register, uniqueAccount } from "./helpers";

test("所有者可以从界面导出、创建、复制、打开并撤销公开分享", async ({ context, page, request }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await register(page, uniqueAccount("delivery-ui"));
    const { project } = await createCompletedProjectViaApi(page);
    await page.goto(`/projects/${project.id}`);

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "导出所选版本 ZIP" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("atoms-demo-v1.zip");
    await expect(page.getByText("v1 已导出", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "创建公开分享" }).click();
    await expect(page.getByText("公开分享已启用", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "复制" }).click();
    await expect(page.getByText("公开链接已复制", { exact: true })).toBeVisible();
    const publicUrl = await page.evaluate(() => navigator.clipboard.readText());
    const publicResponse = await request.get(publicUrl);
    expect(publicResponse.status()).toBe(200);

    const popupPromise = page.waitForEvent("popup");
    await page.getByRole("link", { name: "打开公开页" }).click();
    const popup = await popupPromise;
    await expect(popup.getByText("公开快照 v1", { exact: false })).toBeVisible();
    await popup.close();

    await page.getByRole("button", { name: "撤销" }).click();
    await expect(page.getByText("公开链接已撤销", { exact: true })).toBeVisible();
    expect((await request.get(publicUrl)).status()).toBe(404);
});

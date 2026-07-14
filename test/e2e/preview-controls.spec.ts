import { expect, test } from "@playwright/test";
import { createCompletedProjectViaApi, register, uniqueAccount } from "./helpers";

test("代码文件、设备尺寸、刷新和独立预览均绑定当前 Snapshot", async ({ page }) => {
    await register(page, uniqueAccount("preview"));
    const { project, snapshotId } = await createCompletedProjectViaApi(page);
    await page.goto(`/projects/${project.id}`);

    await page.getByRole("button", { name: "手机" }).click();
    await expect(page.locator(".sandpack-viewport.mobile")).toBeVisible();
    await page.getByRole("button", { name: "平板" }).click();
    await expect(page.locator(".sandpack-viewport.tablet")).toBeVisible();
    await page.getByRole("button", { name: "桌面" }).click();
    await expect(page.locator(".sandpack-viewport.desktop")).toBeVisible();

    await page.getByRole("button", { name: "刷新", exact: true }).click();
    await expect(page.locator(".sandpack-stage iframe")).toBeVisible();

    await page.getByRole("button", { name: "代码" }).click();
    await expect(page.getByRole("complementary", { name: "生成文件列表" })).toBeVisible();
    await page.getByRole("button", { name: "/styles.css" }).click();
    await expect(page.getByRole("button", { name: "/styles.css" })).toHaveClass(/active/);

    await page.getByRole("button", { name: "预览" }).click();
    const popupPromise = page.waitForEvent("popup");
    await page.getByRole("link", { name: "新窗口" }).click();
    const popup = await popupPromise;
    await expect(popup).toHaveURL(new RegExp(`/projects/${project.id}/preview/${snapshotId}`));
    await expect(popup.getByText("版本 v1", { exact: true })).toBeVisible();
    await popup.close();
});

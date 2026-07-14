import { expect, test } from "@playwright/test";
import { createCompletedProjectViaApi, register, uniqueAccount } from "./helpers";

const widths = [1440, 1024, 768, 390];

async function expectNoPageOverflow(page: import("@playwright/test").Page) {
    await expect.poll(() => page.evaluate(() => ({ width: document.documentElement.scrollWidth, viewport: window.innerWidth }))).toEqual(expect.objectContaining({ viewport: page.viewportSize()!.width }));
    const dimensions = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, viewport: window.innerWidth }));
    expect(dimensions.width).toBeLessThanOrEqual(dimensions.viewport + 1);
}

test("核心页面在四种评审宽度下可操作且无破坏性横向溢出", async ({ page }) => {
    await register(page, uniqueAccount("responsive"));
    const { project, snapshotId } = await createCompletedProjectViaApi(page, "创建一个可搜索并切换完成状态的阅读管理应用", "team");
    const shareResponse = await page.request.post(`/api/projects/${project.id}/snapshots/${snapshotId}/shares`);
    const { share } = await shareResponse.json() as { share: { url: string } };

    for (const width of widths) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto("/");
        await expect(page.getByLabel("你想构建什么？")).toBeVisible();
        await expectNoPageOverflow(page);

        await page.goto(`/projects/${project.id}`);
        await expect(page.getByRole("button", { name: "产物" })).toBeVisible();
        await page.getByRole("button", { name: "产物" }).click();
        await expect(page.getByRole("button", { name: /产品规格/ })).toBeVisible();
        await expect(page.getByRole("button", { name: "导出所选版本 ZIP" })).toBeVisible();
        await expect(page.getByText("公开分享已启用", { exact: true })).toBeVisible();
        await expectNoPageOverflow(page);

        await page.goto(share.url);
        await expect(page.getByRole("navigation", { name: "公开预览工具" })).toBeVisible();
        await expectNoPageOverflow(page);
    }
});

test("核心控件具备可访问名称、键盘焦点和状态语义", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page.keyboard.press("Tab");
    await expect(page.locator(":focus-visible")).toBeVisible();

    const unnamedControls = await page.locator("button, input, textarea, select, a[href]").evaluateAll((elements) => elements.filter((element) => {
        const text = element.textContent?.trim();
        const aria = element.getAttribute("aria-label") || element.getAttribute("aria-labelledby") || element.getAttribute("title");
        const id = element.getAttribute("id");
        const label = id ? document.querySelector(`label[for=\"${CSS.escape(id)}\"]`) : null;
        return !text && !aria && !label;
    }).length);
    expect(unnamedControls).toBe(0);
});

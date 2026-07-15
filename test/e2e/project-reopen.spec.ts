import { expect, test } from "@playwright/test";
import { register, uniqueAccount, waitForRunCompletion } from "./helpers";

test.setTimeout(120_000);

test("活动 Run 刷新后恢复，并可从首页重新打开完整项目状态", async ({ page }) => {
    await register(page, uniqueAccount("reopen"));
    const createResponse = await page.request.post("/api/projects", {
        data: { prompt: "[mock:slow] 创建一个可以切换完成状态的阅读管理应用", mode: "quick" }
    });
    const { project } = await createResponse.json() as { project: { id: string } };
    const projectResponse = await page.goto(`/projects/${project.id}?mode=quick`);
    expect(projectResponse?.ok()).toBe(true);

    await expect(page.getByText("Agent 团队运行中", { exact: true })).toBeVisible({ timeout: 20_000 });
    await page.reload();
    await expect(page.getByText("Agent 团队运行中", { exact: true })).toBeVisible();

    let runId = "";
    await expect.poll(async () => {
        const response = await page.request.get(`/api/projects/${project.id}`);
        const body = await response.json() as { latestRun: { id: string; status: string } };
        runId = body.latestRun.id;
        return body.latestRun.status;
    }, { timeout: 30_000 }).toBe("validating");

    const validation = await page.request.post(`/api/runs/${runId}/validation`, {
        data: { valid: true, stage: "compile", diagnostics: [] }
    });
    expect(validation.ok()).toBe(true);
    await waitForRunCompletion(page);
    await expect(page.getByText("v1 · 当前", { exact: true })).toBeVisible();
    const firstArtifactTab = page.getByRole("navigation").getByRole("button", { name: "产物" });
    await firstArtifactTab.evaluate((element: HTMLButtonElement) => element.click());
    await expect(firstArtifactTab).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: /生成文件/ })).toBeVisible();

    await page.getByRole("link", { name: "Atoms Demo" }).click();
    await expect(page.getByText("最近项目", { exact: true })).toBeVisible();
    await page.locator(".recent-project-open").filter({ hasText: "创建一个可以切换完成状态的阅读管理应用" }).click();

    await expect(page.getByText("v1 · 当前", { exact: true })).toBeVisible();
    await expect(page.getByText("已完成", { exact: true })).toBeVisible();
    await page.getByRole("navigation").getByRole("button", { name: "预览" }).click();
    await expect(page.locator(".sandpack-stage iframe")).toBeVisible({ timeout: 60_000 });
    const reopenedArtifactTab = page.getByRole("navigation").getByRole("button", { name: "产物" });
    await reopenedArtifactTab.evaluate((element: HTMLButtonElement) => element.click());
    await expect(reopenedArtifactTab).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: /生成文件/ })).toBeVisible();
});

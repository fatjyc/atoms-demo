import { expect, test } from "@playwright/test";
import { createProject, register, uniqueAccount } from "./helpers";

test.setTimeout(120_000);

test("全新用户通过团队模式完成生成并操作真实预览", async ({ page }) => {
    await register(page, uniqueAccount("core-flow"));
    await createProject(page, "创建一个支持搜索、完成状态和每周统计的阅读管理应用", "team");
    const projectId = page.url().split("/projects/")[1]!.split("?")[0]!;
    await page.getByRole("button", { name: "确认并执行" }).click();
    let runId = "";
    await expect.poll(async () => {
        const state = await (await page.request.get(`/api/projects/${projectId}`)).json() as { latestRun: { id: string; status: string } | null };
        if (!state.latestRun) return "等待创建";
        runId = state.latestRun.id;
        return state.latestRun.status;
    }, { timeout: 30_000 }).toBe("validating");
    await page.request.post(`/api/runs/${runId}/validation`, { data: { valid: true, stage: "compile", diagnostics: [] } });
    await expect(page.locator(".run-state")).toHaveText("已完成", { timeout: 30_000 });

    await expect(page.locator(".collaboration-tasks article.completed")).toHaveCount(5);

    const preview = page.frameLocator(".sandpack-stage iframe");
    await expect(preview.getByRole("button", { name: "标记完成" })).toBeVisible({ timeout: 30_000 });
    await preview.getByRole("button", { name: "标记完成" }).click();
    await expect(preview.getByRole("button", { name: "已完成" })).toBeVisible();
});

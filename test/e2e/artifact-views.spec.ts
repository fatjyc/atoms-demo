import { expect, test } from "@playwright/test";
import { createCompletedProjectViaApi, register, uniqueAccount } from "./helpers";

test("团队模式的主要 Artifact 使用结构化中文视图", async ({ page }) => {
    await register(page, uniqueAccount("artifacts"));
    const { project } = await createCompletedProjectViaApi(page, "创建一个可搜索并切换完成状态的阅读管理应用", "team");
    await page.goto(`/projects/${project.id}`);
    await page.getByRole("button", { name: "产物" }).click();

    await page.getByRole("button", { name: /产品规格/ }).click();
    await expect(page.getByRole("heading", { name: project.name })).toBeVisible();
    await expect(page.getByRole("heading", { name: "验收标准" })).toBeVisible();

    await page.getByRole("button", { name: /应用架构/ }).click();
    await expect(page.getByRole("heading", { name: "页面、组件与交互计划" })).toBeVisible();

    await page.getByRole("button", { name: /生成文件/ }).click();
    await expect(page.getByRole("heading", { name: "文件清单" })).toBeVisible();

    await page.getByRole("button", { name: /QA 报告/ }).click();
    await expect(page.getByRole("heading", { name: "问题清单" })).toBeVisible();
    await expect(page.getByText("QA 未发现阻塞问题", { exact: true })).toBeVisible();
});

test("失败 Run 仍可查看诊断、QA 和无效修复补丁", async ({ page }) => {
    await register(page, uniqueAccount("failed-artifacts"));
    const projectResponse = await page.request.post("/api/projects", {
        data: { prompt: "[mock:invalid-patch] 创建一个任务应用", mode: "quick" }
    });
    const { project } = await projectResponse.json() as { project: { id: string } };
    const runResponse = await page.request.post(`/api/projects/${project.id}/runs`, { data: { mode: "quick" } });
    const { runId } = await runResponse.json() as { runId: string };
    await expect.poll(async () => {
        const response = await page.request.get(`/api/runs/${runId}`);
        return ((await response.json()) as { run: { status: string } }).run.status;
    }).toBe("validating");
    await page.request.post(`/api/runs/${runId}/validation`, {
        data: { valid: false, stage: "compile", diagnostics: [{ severity: "error", message: "Cannot resolve ./missing" }] }
    });

    await page.goto(`/projects/${project.id}`);
    await page.getByRole("button", { name: "产物" }).click();
    await page.getByRole("button", { name: /运行诊断/ }).click();
    await expect(page.getByRole("heading", { name: "发现阻塞问题" })).toBeVisible();
    await page.getByRole("button", { name: /QA 报告/ }).click();
    await expect(page.locator(".artifact-content").getByText("Sandpack 返回阻塞错误，需要修复生成文件", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: /修复补丁/ }).click();
    await expect(page.getByText("/../escape.ts", { exact: true })).toBeVisible();
});

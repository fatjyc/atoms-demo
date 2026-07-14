import { expect, test } from "@playwright/test";
import { register, uniqueAccount } from "./helpers";

const invalidValidation = { valid: false, stage: "compile", diagnostics: [{ severity: "error", message: "Cannot resolve ./missing" }] };

test("自动修复成功后展示补丁、诊断和 Repair 来源快照", async ({ page }) => {
    await register(page, uniqueAccount("repair-success"));
    const projectResponse = await page.request.post("/api/projects", { data: { prompt: "[mock:repair] 创建一个支持完成状态的任务应用", mode: "quick" } });
    const { project } = await projectResponse.json() as { project: { id: string } };
    const runResponse = await page.request.post(`/api/projects/${project.id}/runs`, { data: { mode: "quick" } });
    const { runId } = await runResponse.json() as { runId: string };
    await expect.poll(async () => ((await (await page.request.get(`/api/runs/${runId}`)).json()) as { run: { status: string } }).run.status).toBe("validating");
    await page.request.post(`/api/runs/${runId}/validation`, { data: invalidValidation });
    await page.request.post(`/api/runs/${runId}/validation`, { data: { valid: true, stage: "compile", diagnostics: [] } });
    await expect.poll(async () => ((await (await page.request.get(`/api/runs/${runId}`)).json()) as { run: { status: string } }).run.status).toBe("completed");

    await page.goto(`/projects/${project.id}`);
    await expect(page.getByRole("button", { name: /v1 · 当前/ })).toContainText("自动修复");
    await page.getByRole("button", { name: "产物" }).click();
    await page.getByRole("button", { name: /修复补丁/ }).click();
    await expect(page.getByRole("heading", { name: "根据编译诊断生成最小文件替换" })).toBeVisible();
});

test("修复耗尽后保留两次补丁和最终失败证据", async ({ page }) => {
    await register(page, uniqueAccount("repair-exhausted-ui"));
    const response = await page.request.post("/api/projects", { data: { prompt: "[mock:repair-exhausted] 创建一个支持完成状态的任务应用", mode: "quick" } });
    const { project } = await response.json() as { project: { id: string } };
    const runResponse = await page.request.post(`/api/projects/${project.id}/runs`, { data: { mode: "quick" } });
    const { runId } = await runResponse.json() as { runId: string };
    await expect.poll(async () => ((await (await page.request.get(`/api/runs/${runId}`)).json()) as { run: { status: string } }).run.status).toBe("validating");
    await page.request.post(`/api/runs/${runId}/validation`, { data: invalidValidation });
    await page.request.post(`/api/runs/${runId}/validation`, { data: invalidValidation });
    await page.request.post(`/api/runs/${runId}/validation`, { data: invalidValidation });
    await expect.poll(async () => ((await (await page.request.get(`/api/runs/${runId}`)).json()) as { run: { status: string } }).run.status).toBe("failed");

    await page.goto(`/projects/${project.id}`);
    await expect(page.getByText("运行失败", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "产物" }).click();
    await expect(page.getByRole("button", { name: /修复补丁/ })).toHaveCount(2);
    await expect(page.getByRole("button", { name: /运行诊断/ })).toHaveCount(3);
});

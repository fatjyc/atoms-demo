import { expect, test } from "@playwright/test";
import { createCompletedProjectViaApi, login, register, uniqueAccount } from "./helpers";

test("迭代、历史预览、Diff、恢复和刷新保持不可变版本", async ({ page }) => {
    const account = uniqueAccount("versioning");
    await register(page, account);
    const { project, snapshotId: firstSnapshotId } = await createCompletedProjectViaApi(page, "创建一个支持搜索和完成状态的阅读管理应用", "team");

    const iterationResponse = await page.request.post(`/api/projects/${project.id}/runs`, {
        data: { mode: "team", request: "增加每周统计区域" }
    });
    expect(iterationResponse.status()).toBe(202);
    const { runId } = await iterationResponse.json() as { runId: string };
    await expect.poll(async () => (await (await page.request.get(`/api/runs/${runId}`)).json() as { run: { status: string } }).run.status).toBe("validating");
    expect((await page.request.post(`/api/runs/${runId}/validation`, { data: { valid: true, stage: "compile", diagnostics: [] } })).ok()).toBe(true);
    await expect.poll(async () => (await (await page.request.get(`/api/runs/${runId}`)).json() as { run: { status: string } }).run.status).toBe("completed");

    const stateBefore = await (await page.request.get(`/api/projects/${project.id}`)).json() as {
        project: { currentSnapshotId: string };
        snapshots: Array<{ id: string; versionNumber: number; sourceType: string; changes: Array<{ path: string; status: string }> }>;
    };
    const secondSnapshot = stateBefore.snapshots.find((item) => item.versionNumber === 2)!;
    expect(secondSnapshot.sourceType).toBe("iteration");
    expect(secondSnapshot.changes.some((item) => item.status === "modified")).toBe(true);

    await page.goto(`/projects/${project.id}`);
    const firstVersionButton = page.getByRole("button", { name: /v1/ });
    await firstVersionButton.click();
    await expect(firstVersionButton).toHaveClass(/active/);
    const stateAfterPreview = await (await page.request.get(`/api/projects/${project.id}`)).json() as { project: { currentSnapshotId: string } };
    expect(stateAfterPreview.project.currentSnapshotId).toBe(stateBefore.project.currentSnapshotId);

    await page.getByRole("navigation").getByRole("button", { name: "变更" }).click();
    await page.getByRole("button", { name: /App\.tsx/ }).click();
    await expect(page.locator(".monaco-diff-editor .monaco-diff-editor")).toBeVisible({ timeout: 15_000 });

    await page.getByRole("button", { name: "恢复为新版本" }).click();
    await expect(page.getByRole("button", { name: /v3 · 当前/ })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("button", { name: /v3 · 当前/ })).toContainText("历史恢复");

    const finalState = await (await page.request.get(`/api/projects/${project.id}`)).json() as {
        project: { currentSnapshotId: string };
        snapshots: Array<{ id: string; versionNumber: number; restoredFromSnapshotId: string | null }>;
    };
    const restored = finalState.snapshots.find((item) => item.versionNumber === 3)!;
    expect(finalState.project.currentSnapshotId).toBe(restored.id);
    expect(restored.restoredFromSnapshotId).toBe(firstSnapshotId);

    await page.goto("/");
    await page.getByRole("button", { name: `${account.displayName} · 退出` }).click();
    await login(page, account);
    await page.locator(".recent-project-open").filter({ hasText: "阅读管理应用" }).click();
    await expect(page.getByRole("button", { name: /v3 · 当前/ })).toContainText("历史恢复");
});

import { expect, test } from "@playwright/test";
import { register, uniqueAccount } from "./helpers";

test("创建 Run、恢复、分享和删除在重复提交下保持幂等", async ({ page }) => {
    await register(page, uniqueAccount("concurrency"));
    const projectResponse = await page.request.post("/api/projects", { data: { prompt: "创建一个用于验证并发保护的任务管理应用", mode: "quick" } });
    const { project } = await projectResponse.json() as { project: { id: string } };

    const runResponses = await Promise.all([
        page.request.post(`/api/projects/${project.id}/runs`, { data: { mode: "quick" } }),
        page.request.post(`/api/projects/${project.id}/runs`, { data: { mode: "quick" } })
    ]);
    const runIds = await Promise.all(runResponses.map(async (response) => ((await response.json()) as { runId: string }).runId));
    expect(new Set(runIds).size).toBe(1);
    const runId = runIds[0]!;
    await expect.poll(async () => ((await (await page.request.get(`/api/runs/${runId}`)).json()) as { run: { status: string } }).run.status).toBe("validating");
    await page.request.post(`/api/runs/${runId}/validation`, { data: { valid: true, stage: "compile", diagnostics: [] } });
    await expect.poll(async () => ((await (await page.request.get(`/api/runs/${runId}`)).json()) as { run: { status: string } }).run.status).toBe("completed");
    const initialState = await (await page.request.get(`/api/projects/${project.id}`)).json() as { snapshots: Array<{ id: string }> };
    const sourceSnapshotId = initialState.snapshots[0]!.id;

    const restoreResponses = await Promise.all([
        page.request.post(`/api/projects/${project.id}/snapshots/${sourceSnapshotId}/restore`),
        page.request.post(`/api/projects/${project.id}/snapshots/${sourceSnapshotId}/restore`)
    ]);
    const restoredIds = await Promise.all(restoreResponses.map(async (response) => ((await response.json()) as { snapshot: { id: string } }).snapshot.id));
    expect(new Set(restoredIds).size).toBe(1);
    const restoredState = await (await page.request.get(`/api/projects/${project.id}`)).json() as { snapshots: Array<{ id: string }> };
    expect(restoredState.snapshots).toHaveLength(2);

    const shareResponses = await Promise.all([
        page.request.post(`/api/projects/${project.id}/snapshots/${restoredIds[0]}/shares`),
        page.request.post(`/api/projects/${project.id}/snapshots/${restoredIds[0]}/shares`)
    ]);
    const shareIds = await Promise.all(shareResponses.map(async (response) => ((await response.json()) as { share: { id: string } }).share.id));
    expect(new Set(shareIds).size).toBe(1);

    const deleteResponses = await Promise.all([
        page.request.delete(`/api/projects/${project.id}`),
        page.request.delete(`/api/projects/${project.id}`)
    ]);
    expect(deleteResponses.map((response) => response.status()).sort()).toEqual([200, 404]);
});

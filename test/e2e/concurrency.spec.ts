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

test("并发协作消息只启动一个 Run，计划确认只物化一组任务", async ({ page }) => {
    await register(page, uniqueAccount("collaboration-concurrency"));
    const projectResponse = await page.request.post("/api/projects", {
        data: { prompt: "创建一个用于验证协作并发的任务应用", mode: "quick" }
    });
    const { project } = await projectResponse.json() as { project: { id: string } };
    const messageResponses = await Promise.all([
        page.request.post(`/api/projects/${project.id}/conversation`, {
            data: { content: "@Alex 增加第一个并发功能要求", mode: "quick", idempotencyKey: "concurrent-message-one" }
        }),
        page.request.post(`/api/projects/${project.id}/conversation`, {
            data: { content: "@Alex 增加第二个并发功能要求", mode: "quick", idempotencyKey: "concurrent-message-two" }
        })
    ]);
    const messageBodies = await Promise.all(messageResponses.map((response) => response.json() as Promise<{ runId?: string; activeRunId?: string }>));
    const activeRunIds = messageBodies.map((body) => body.runId ?? body.activeRunId).filter(Boolean);
    expect(new Set(activeRunIds).size).toBe(1);
    const conversation = await (await page.request.get(`/api/projects/${project.id}/conversation`)).json() as {
        messages: Array<{ content: string; status: string; runId: string | null }>;
    };
    const concurrentMessages = conversation.messages.filter((message) => message.content.includes("并发功能要求"));
    expect(concurrentMessages.filter((message) => message.runId)).toHaveLength(1);
    expect(concurrentMessages.filter((message) => message.status === "queued_for_next_run")).toHaveLength(1);
    await page.request.post(`/api/runs/${activeRunIds[0]}/cancel`);

    const teamProjectResponse = await page.request.post("/api/projects", {
        data: { prompt: "创建一个用于验证计划并发确认的阅读管理应用", mode: "team" }
    });
    const { project: teamProject } = await teamProjectResponse.json() as { project: { id: string } };
    const planningResponse = await page.request.post(`/api/projects/${teamProject.id}/conversation`, {
        data: { content: "请规划并实现带搜索和统计的阅读应用", mode: "team", idempotencyKey: "concurrent-plan-source" }
    });
    const { runId } = await planningResponse.json() as { runId: string };
    let planId = "";
    await expect.poll(async () => {
        const state = await (await page.request.get(`/api/projects/${teamProject.id}/conversation`)).json() as { plans: Array<{ id: string }> };
        planId = state.plans.at(-1)?.id ?? "";
        return planId.length > 0;
    }, { timeout: 30_000 }).toBe(true);
    const approvals = await Promise.all([
        page.request.post(`/api/projects/${teamProject.id}/plans/${planId}/approve`),
        page.request.post(`/api/projects/${teamProject.id}/plans/${planId}/approve`)
    ]);
    expect(approvals.map((response) => response.status()).sort()).toEqual([200, 202]);
    const approvedState = await (await page.request.get(`/api/projects/${teamProject.id}/conversation`)).json() as { tasks: Array<{ runId: string }> };
    expect(approvedState.tasks.filter((task) => task.runId === runId)).toHaveLength(5);
    await page.request.post(`/api/runs/${runId}/cancel`);
});

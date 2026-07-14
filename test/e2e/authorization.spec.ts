import { expect, test } from "@playwright/test";
import { register, uniqueAccount } from "./helpers";

test("私有项目和 Run 接口严格隔离工作区", async ({ browser, request }) => {
    const ownerContext = await browser.newContext();
    const visitorContext = await browser.newContext();
    const ownerPage = await ownerContext.newPage();
    const visitorPage = await visitorContext.newPage();

    try {
        await register(ownerPage, uniqueAccount("owner"));
        await register(visitorPage, uniqueAccount("visitor"));

        const projectResponse = await ownerPage.request.post("/api/projects", {
            data: { prompt: "创建一个可以切换完成状态的任务管理应用", mode: "quick" }
        });
        expect(projectResponse.status()).toBe(201);
        const { project } = await projectResponse.json() as { project: { id: string } };

        const unauthenticatedProject = await request.get(`/api/projects/${project.id}`);
        expect(unauthenticatedProject.status()).toBe(401);
        const crossWorkspaceProject = await visitorPage.request.get(`/api/projects/${project.id}`);
        expect(crossWorkspaceProject.status()).toBe(404);

        const runResponse = await ownerPage.request.post(`/api/projects/${project.id}/runs`, {
            data: { mode: "quick" }
        });
        expect(runResponse.status()).toBe(202);
        const { runId } = await runResponse.json() as { runId: string };

        await expect.poll(async () => {
            const response = await ownerPage.request.get(`/api/runs/${runId}`);
            const body = await response.json() as { run: { status: string } };
            return body.run.status;
        }).toBe("validating");

        expect((await visitorPage.request.get(`/api/runs/${runId}`)).status()).toBe(404);
        expect((await visitorPage.request.post(`/api/runs/${runId}/cancel`)).status()).toBe(404);
        expect((await visitorPage.request.post(`/api/runs/${runId}/validation`, {
            data: { valid: true, stage: "compile", diagnostics: [] }
        })).status()).toBe(404);
        expect((await visitorPage.request.get(`/api/runs/${runId}/events`)).status()).toBe(404);

        const validation = await ownerPage.request.post(`/api/runs/${runId}/validation`, {
            data: { valid: true, stage: "compile", diagnostics: [] }
        });
        expect(validation.ok()).toBe(true);

        await expect.poll(async () => {
            const response = await ownerPage.request.get(`/api/runs/${runId}`);
            const body = await response.json() as { run: { status: string } };
            return body.run.status;
        }).toBe("completed");

        const projectState = await ownerPage.request.get(`/api/projects/${project.id}`);
        const projectBody = await projectState.json() as { snapshots: Array<{ id: string }> };
        const snapshotId = projectBody.snapshots[0]?.id;
        expect(snapshotId).toBeTruthy();
        expect((await visitorPage.request.post(`/api/projects/${project.id}/snapshots/${snapshotId}/restore`)).status()).toBe(404);
        expect((await visitorPage.request.get(`/api/projects/${project.id}/snapshots/${snapshotId}/export`)).status()).toBe(404);
        expect((await ownerPage.request.get(`/api/projects/${project.id}/snapshots/missing-snapshot/export`)).status()).toBe(404);
        const exportResponse = await ownerPage.request.get(`/api/projects/${project.id}/snapshots/${snapshotId}/export`);
        expect(exportResponse.status()).toBe(200);
        expect(exportResponse.headers()["content-type"]).toBe("application/zip");
        expect(exportResponse.headers()["content-disposition"]).toContain("atoms-demo-v1.zip");
        expect(Buffer.from(await exportResponse.body()).subarray(0, 2).toString()).toBe("PK");
    } finally {
        await ownerContext.close();
        await visitorContext.close();
    }
});

import { expect, test } from "@playwright/test";
import { createCompletedProjectViaApi, register, uniqueAccount } from "./helpers";

test("公开 Snapshot 分享可创建、查看、隔离并撤销", async ({ browser, page, request }) => {
    await register(page, uniqueAccount("share-owner"));
    const { project, snapshotId } = await createCompletedProjectViaApi(page);
    const createResponse = await page.request.post(`/api/projects/${project.id}/snapshots/${snapshotId}/shares`);
    expect(createResponse.status()).toBe(201);
    const { share } = await createResponse.json() as { share: { id: string; url: string } };
    const token = new URL(share.url).pathname.split("/").at(-1)!;
    expect(token.length).toBeGreaterThan(32);

    const publicResponse = await request.get(`/api/public/shares/${token}`);
    expect(publicResponse.status()).toBe(200);
    const publicBody = await publicResponse.json() as Record<string, unknown>;
    expect(publicBody).toHaveProperty("project");
    expect(publicBody).toHaveProperty("snapshot");
    expect(JSON.stringify(publicBody)).not.toContain("initialPrompt");
    expect(JSON.stringify(publicBody)).not.toContain("workspaceId");
    expect(JSON.stringify(publicBody)).not.toContain("artifacts");
    expect(JSON.stringify(publicBody)).not.toContain("conversation");
    expect(JSON.stringify(publicBody)).not.toContain("messages");
    expect(JSON.stringify(publicBody)).not.toContain("plans");
    expect(JSON.stringify(publicBody)).not.toContain("agentTasks");
    expect(JSON.stringify(publicBody)).not.toContain("activities");
    expect(JSON.stringify(publicBody)).not.toContain("idempotencyKey");
    expect(JSON.stringify(publicBody)).not.toContain("metadataJson");
    expect((await request.get("/api/public/shares/not-a-real-token")).status()).toBe(404);

    const publicContext = await browser.newContext();
    const publicPage = await publicContext.newPage();
    await publicPage.goto(`/share/${token}`);
    await expect(publicPage.getByText("公开快照 v1", { exact: false })).toBeVisible();
    const mobileButton = publicPage.getByRole("button", { name: "手机" });
    await mobileButton.evaluate((element: HTMLButtonElement) => element.click());
    await expect(mobileButton).toHaveAttribute("aria-pressed", "true");
    await expect(publicPage.locator(".sandpack-viewport.mobile")).toBeVisible();

    const visitorContext = await browser.newContext();
    const visitorPage = await visitorContext.newPage();
    await register(visitorPage, uniqueAccount("share-visitor"));
    expect((await visitorPage.request.get(`/api/projects/${project.id}/snapshots/${snapshotId}/shares`)).status()).toBe(404);
    expect((await visitorPage.request.delete(`/api/projects/${project.id}/shares/${share.id}`)).status()).toBe(404);

    expect((await page.request.delete(`/api/projects/${project.id}/shares/${share.id}`)).status()).toBe(200);
    expect((await request.get(`/api/public/shares/${token}`)).status()).toBe(404);

    await publicContext.close();
    await visitorContext.close();
});

test("删除项目会使公开分享立即失效", async ({ page, request }) => {
    await register(page, uniqueAccount("share-delete"));
    const { project, snapshotId } = await createCompletedProjectViaApi(page);
    const response = await page.request.post(`/api/projects/${project.id}/snapshots/${snapshotId}/shares`);
    const { share } = await response.json() as { share: { url: string } };
    const token = new URL(share.url).pathname.split("/").at(-1)!;
    expect((await request.get(`/api/public/shares/${token}`)).status()).toBe(200);
    expect((await page.request.delete(`/api/projects/${project.id}`)).status()).toBe(200);
    expect((await request.get(`/api/public/shares/${token}`)).status()).toBe(404);
});

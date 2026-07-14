import { expect, test } from "@playwright/test";
import { register, uniqueAccount } from "./helpers";

test("所有者可以删除普通项目，但不能删除存在活动 Run 的项目", async ({ page }) => {
    await register(page, uniqueAccount("delete"));

    const deletableResponse = await page.request.post("/api/projects", {
        data: { prompt: "创建一个用于测试删除流程的简单任务应用", mode: "quick" }
    });
    const { project: deletableProject } = await deletableResponse.json() as { project: { id: string; name: string } };

    await page.reload();
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: `删除项目 ${deletableProject.name}` }).click();
    await expect(page.getByRole("button", { name: `删除项目 ${deletableProject.name}` })).toHaveCount(0);
    expect((await page.request.get(`/api/projects/${deletableProject.id}`)).status()).toBe(404);

    const activeResponse = await page.request.post("/api/projects", {
        data: { prompt: "[mock:slow] 创建一个用于测试活动运行保护的任务应用", mode: "team" }
    });
    const { project: activeProject } = await activeResponse.json() as { project: { id: string } };
    const runResponse = await page.request.post(`/api/projects/${activeProject.id}/runs`, {
        data: { mode: "team" }
    });
    expect(runResponse.status()).toBe(202);

    const blockedDelete = await page.request.delete(`/api/projects/${activeProject.id}`);
    expect(blockedDelete.status()).toBe(409);
    await expect(blockedDelete.json()).resolves.toMatchObject({ error: "项目仍有活动 Run，结束后才能删除" });
});

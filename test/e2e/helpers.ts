import { expect, type Page } from "@playwright/test";

export interface TestAccount {
    displayName: string;
    email: string;
    password: string;
}

export function uniqueAccount(prefix = "e2e"): TestAccount {
    const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    return {
        displayName: "端到端测试用户",
        email: `${prefix}-${id}@example.com`,
        password: "test-password-123"
    };
}

export async function register(page: Page, account: TestAccount) {
    await page.goto("/");
    await page.getByLabel("你的名称").fill(account.displayName);
    await page.getByLabel("邮箱").fill(account.email);
    await page.getByLabel("密码").fill(account.password);
    await page.getByRole("button", { name: "创建账号并进入 →" }).click();
    await expect(page.getByText("你想构建什么？", { exact: true })).toBeVisible();
}

export async function login(page: Page, account: TestAccount) {
    await page.goto("/");
    await page.getByRole("button", { name: "登录" }).click();
    await page.getByLabel("邮箱").fill(account.email);
    await page.getByLabel("密码").fill(account.password);
    await page.getByRole("button", { name: "登录工作室 →" }).click();
    await expect(page.getByText("你想构建什么？", { exact: true })).toBeVisible();
}

export async function createProject(page: Page, prompt: string, mode: "quick" | "team" = "team") {
    await page.getByLabel("你想构建什么？").fill(prompt);
    await page.getByRole("button", { name: mode === "team" ? "开发团队" : "工程师模式", exact: true }).click();
    await page.getByRole("button", { name: mode === "team" ? "组建开发团队 ↗" : "交给 Alex 构建 ↗" }).click();
    await expect(page).toHaveURL(/\/projects\//, { timeout: 20_000 });
}

export async function waitForRunCompletion(page: Page) {
    await expect(page.getByText(/^(运行完成|已完成)$/)).toBeVisible({ timeout: 60_000 });
}

export async function waitForPreviewReady(page: Page) {
    await expect(page.getByText("预览已就绪", { exact: true })).toBeVisible({ timeout: 60_000 });
}

export async function createCompletedProjectViaApi(page: Page, prompt = "创建一个可以切换完成状态的任务应用", mode: "quick" | "team" = "quick") {
    const projectResponse = await page.request.post("/api/projects", { data: { prompt, mode } });
    expect(projectResponse.status()).toBe(201);
    const { project } = await projectResponse.json() as { project: { id: string; name: string } };
    const runResponse = await page.request.post(`/api/projects/${project.id}/runs`, { data: { mode } });
    expect(runResponse.status()).toBe(202);
    const { runId } = await runResponse.json() as { runId: string };

    await expect.poll(async () => {
        const response = await page.request.get(`/api/runs/${runId}`);
        const body = await response.json() as { run: { status: string } };
        return body.run.status;
    }).toBe("validating");
    expect((await page.request.post(`/api/runs/${runId}/validation`, {
        data: { valid: true, stage: "compile", diagnostics: [] }
    })).ok()).toBe(true);
    await expect.poll(async () => {
        const response = await page.request.get(`/api/runs/${runId}`);
        const body = await response.json() as { run: { status: string } };
        return body.run.status;
    }).toBe("completed");

    const stateResponse = await page.request.get(`/api/projects/${project.id}`);
    const state = await stateResponse.json() as { snapshots: Array<{ id: string }> };
    return { project, runId, snapshotId: state.snapshots[0]!.id };
}

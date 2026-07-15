import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { z } from "zod";

const testDirectory = mkdtempSync(path.join(tmpdir(), "atoms-provider-budget-"));
process.env.DATABASE_PATH = path.join(testDirectory, "atoms-demo.db");

describe("Provider 调用预算与任务元数据", () => {
    beforeAll(async () => {
        const { migrate } = await import("drizzle-orm/better-sqlite3/migrator");
        const { db } = await import("../src/server/db/client");
        migrate(db, { migrationsFolder: path.resolve("drizzle") });
    });

    async function createContext(label: string) {
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { createRun, getRunSteps } = await import("../src/server/agents/run-repository");
        const { appendProjectMessage, createEngineerModeTasks } = await import("../src/server/agents/collaboration-repository");
        const workspace = await createWorkspace(`${label}空间`);
        const project = await createProject(workspace.id, `创建${label}应用`);
        const message = appendProjectMessage({ projectId: project.id, workspaceId: workspace.id, senderType: "user", content: project.initialPrompt, idempotencyKey: `${label}-message` })!.message;
        const runId = createRun(project.id, "quick", message.content, "mock", "budget-model");
        createEngineerModeTasks({ projectId: project.id, workspaceId: workspace.id, runId, sourceMessageId: message.id });
        return { workspace, project, runId, builderStepId: getRunSteps(runId)[0]!.id };
    }

    const resultSchema = z.object({ ok: z.literal(true) });
    const provider = {
        name: "mock" as const,
        model: "budget-model",
        async generateObject<T>(request: { schema: z.ZodType<T> }) {
            return {
                data: request.schema.parse({ ok: true }),
                provider: "mock" as const,
                model: "budget-model",
                inputTokens: 8,
                outputTokens: 5
            };
        }
    };

    test("只记录 Provider 确认返回的模型、耗时和 Token", async () => {
        process.env.MAX_PROVIDER_CALLS_PER_RUN = "4";
        process.env.MAX_PROVIDER_TOKENS_PER_RUN = "100";
        const context = await createContext("元数据");
        const { generateObjectForRun } = await import("../src/server/agents/provider-execution");
        const { getProjectCollaboration } = await import("../src/server/agents/collaboration-repository");
        const { getRun } = await import("../src/server/agents/run-repository");

        await generateObjectForRun({
            runId: context.runId,
            runStepId: context.builderStepId,
            provider,
            request: { task: "builder", schema: resultSchema, system: "测试", prompt: "测试" }
        });

        const task = getProjectCollaboration(context.project.id, context.workspace.id)?.tasks[0];
        expect(task).toMatchObject({ provider: "mock", model: "budget-model", inputTokens: 8, outputTokens: 5 });
        expect(task?.durationMs).toBeGreaterThanOrEqual(0);
        expect(getRun(context.runId)).toMatchObject({ inputTokens: 8, outputTokens: 5 });
    });

    test("拒绝超过调用次数和可靠 Token 总量的后续调用", async () => {
        const { generateObjectForRun } = await import("../src/server/agents/provider-execution");
        process.env.MAX_PROVIDER_CALLS_PER_RUN = "1";
        process.env.MAX_PROVIDER_TOKENS_PER_RUN = "100";
        const callContext = await createContext("调用上限");
        const request = { task: "builder" as const, schema: resultSchema, system: "测试", prompt: "测试" };
        await generateObjectForRun({ runId: callContext.runId, runStepId: callContext.builderStepId, provider, request });
        await expect(generateObjectForRun({ runId: callContext.runId, runStepId: callContext.builderStepId, provider, request })).rejects.toThrow("调用次数已达到上限");

        process.env.MAX_PROVIDER_CALLS_PER_RUN = "4";
        process.env.MAX_PROVIDER_TOKENS_PER_RUN = "10";
        const tokenContext = await createContext("Token 上限");
        await expect(generateObjectForRun({ runId: tokenContext.runId, runStepId: tokenContext.builderStepId, provider, request })).rejects.toThrow("Token 用量超过上限");
        await expect(generateObjectForRun({ runId: tokenContext.runId, runStepId: tokenContext.builderStepId, provider, request })).rejects.toThrow("Token 用量已达到上限");
    });

    afterAll(async () => {
        delete process.env.MAX_PROVIDER_CALLS_PER_RUN;
        delete process.env.MAX_PROVIDER_TOKENS_PER_RUN;
        const { sqlite } = await import("../src/server/db/client");
        sqlite.close();
        rmSync(testDirectory, { recursive: true, force: true });
    });
});

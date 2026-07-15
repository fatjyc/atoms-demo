import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const testDirectory = mkdtempSync(path.join(tmpdir(), "atoms-collaboration-events-"));
process.env.DATABASE_PATH = path.join(testDirectory, "atoms-demo.db");
process.env.AI_PROVIDER = "mock";

describe("协作事件可靠性", () => {
    beforeAll(async () => {
        const { migrate } = await import("drizzle-orm/better-sqlite3/migrator");
        const { db } = await import("../src/server/db/client");
        migrate(db, { migrationsFolder: path.resolve("drizzle") });
    });

    test("使用稳定序号重放事件且不暴露敏感活动内容", async () => {
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { MockProvider } = await import("../src/server/agents/providers/mock");
        const { createRun, listRunEvents } = await import("../src/server/agents/run-repository");
        const {
            appendAgentActivity,
            appendProjectMessage,
            attachMessageToRun,
            getProjectCollaboration
        } = await import("../src/server/agents/collaboration-repository");
        const workspace = await createWorkspace("事件重放空间");
        const project = await createProject(workspace.id, "创建事件重放应用");
        const provider = new MockProvider();
        const message = appendProjectMessage({
            projectId: project.id,
            workspaceId: workspace.id,
            senderType: "user",
            content: "@Alex 创建一个事件重放应用",
            idempotencyKey: "event-replay-message"
        })!.message;
        const runId = createRun(project.id, "quick", message.content, provider.name, provider.model);
        attachMessageToRun(message.id, runId, workspace.id);
        const activity = appendAgentActivity({
            projectId: project.id,
            workspaceId: workspace.id,
            runId,
            activityType: "task.started",
            agentRole: "engineer",
            title: "Alex 开始实现 api_key=secret-value",
            summary: "Bearer abc.def.ghi 不应进入客户端事件"
        })!;

        const allEvents = listRunEvents(runId);
        expect(allEvents.map((event) => event.sequence)).toEqual([1, 2]);
        expect(allEvents.map((event) => event.eventType)).toEqual(["collaboration.message", "collaboration.activity"]);
        expect(listRunEvents(runId, 1).map((event) => event.sequence)).toEqual([2]);
        expect(listRunEvents(runId, 1).map((event) => event.id)).toEqual(listRunEvents(runId, 1).map((event) => event.id));
        expect(allEvents[1]?.payloadJson).not.toContain("secret-value");
        expect(allEvents[1]?.payloadJson).not.toContain("abc.def.ghi");
        expect(activity.title).toContain("已隐藏敏感信息");
        expect(getProjectCollaboration(project.id, workspace.id)?.activities[0]?.id).toBe(activity.id);
    });

    test("Run 终态、最终消息与权威协作投影保持一致", async () => {
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { MockProvider } = await import("../src/server/agents/providers/mock");
        const { createRun, getRun, listRunEvents } = await import("../src/server/agents/run-repository");
        const { executeRun } = await import("../src/server/agents/orchestrator");
        const { submitValidation } = await import("../src/server/agents/validation-service");
        const {
            appendProjectMessage,
            attachMessageToRun,
            createEngineerModeTasks,
            getProjectCollaboration
        } = await import("../src/server/agents/collaboration-repository");
        const workspace = await createWorkspace("终态一致性空间");
        const project = await createProject(workspace.id, "创建终态一致性应用");
        const provider = new MockProvider();
        const message = appendProjectMessage({
            projectId: project.id,
            workspaceId: workspace.id,
            senderType: "user",
            content: "@Alex 创建终态一致性应用",
            idempotencyKey: "terminal-consistency-message"
        })!.message;
        const runId = createRun(project.id, "quick", message.content, provider.name, provider.model);
        attachMessageToRun(message.id, runId, workspace.id);
        createEngineerModeTasks({ projectId: project.id, workspaceId: workspace.id, runId, sourceMessageId: message.id });

        await executeRun(runId);
        await submitValidation(runId, { valid: true, stage: "compile", diagnostics: [] });

        const collaboration = getProjectCollaboration(project.id, workspace.id)!;
        const events = listRunEvents(runId);
        expect(getRun(runId)?.status).toBe("completed");
        expect(new Set(events.map((event) => event.sequence)).size).toBe(events.length);
        expect(collaboration.tasks.every((task) => task.status === "completed")).toBe(true);
        expect(collaboration.messages.some((item) => item.runId === runId && item.messageType === "summary")).toBe(true);
        expect(collaboration.activities.some((item) => item.runId === runId && item.activityType === "run.summary")).toBe(true);
    });

    afterAll(async () => {
        const { sqlite } = await import("../src/server/db/client");
        sqlite.close();
        rmSync(testDirectory, { recursive: true, force: true });
    });
});

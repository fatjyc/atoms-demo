import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const testDirectory = mkdtempSync(path.join(tmpdir(), "atoms-langgraph-runtime-"));
process.env.DATABASE_PATH = path.join(testDirectory, "atoms-demo.db");
process.env.AI_PROVIDER = "mock";
process.env.AGENT_RUNTIME = "langgraph";

describe("LangGraph Agent 运行时", () => {
    beforeAll(async () => {
        const { migrate } = await import("drizzle-orm/better-sqlite3/migrator");
        const { db } = await import("../src/server/db/client");
        migrate(db, { migrationsFolder: path.resolve("drizzle") });
    });

    test("工程师模式在 Validation Interrupt 后恢复并完成", async () => {
        const { MemoryAgentTraceSink, setAgentTraceSinkForTests } = await import("../src/server/agents/agent-tracing");
        const {
            appendProjectMessage,
            attachMessageToRun,
            createEngineerModeTasks
        } = await import("../src/server/agents/collaboration-repository");
        const { startGraphRun, resumeGraphRun } = await import("../src/server/agents/graph-runtime");
        const { hasGraphCheckpoint } = await import("../src/server/agents/graph-checkpoint");
        const { persistValidation } = await import("../src/server/agents/validation-service");
        const { createRun, getLatestArtifact, getRun, getRunArtifacts } = await import("../src/server/agents/run-repository");
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");

        const trace = new MemoryAgentTraceSink();
        setAgentTraceSinkForTests(trace);
        const workspace = await createWorkspace("LangGraph 工程师模式");
        const project = await createProject(workspace.id, "创建一个可交互的任务应用");
        const message = appendProjectMessage({
            projectId: project.id,
            workspaceId: workspace.id,
            senderType: "user",
            content: project.initialPrompt,
            idempotencyKey: "langgraph-quick-source"
        })!.message;
        const runId = createRun(project.id, "quick", message.content, "mock", "atoms-demo-mock-v1");
        attachMessageToRun(message.id, runId, workspace.id);
        createEngineerModeTasks({ projectId: project.id, workspaceId: workspace.id, runId, sourceMessageId: message.id });

        await startGraphRun({ runId, sourceMessageId: message.id, workspaceId: workspace.id });
        expect(getRun(runId)?.status).toBe("validating");
        expect(await hasGraphCheckpoint(runId)).toBe(true);

        persistValidation(runId, { valid: true, stage: "compile", diagnostics: [] });
        await resumeGraphRun(runId, { type: "validation_received", validationArtifactId: getLatestArtifact(runId, "validation")?.id });

        expect(getRun(runId)?.status).toBe("completed");
        expect(trace.events.map((event) => event.event)).toContain("resume");
        expect(trace.events.some((event) => event.node === "engineering")).toBe(true);
        expect(trace.events.some((event) => event.node === "quality")).toBe(true);
        expect(trace.events.some((event) => event.node === "engineer_summary")).toBe(true);
        expect(trace.events.some((event) => ["leader_plan", "product_spec", "architecture", "leader_summary"].includes(event.node ?? ""))).toBe(false);
        const artifactCount = getRunArtifacts(runId).length;
        await expect(resumeGraphRun(runId, { type: "validation_received" })).rejects.toThrow("Run 当前不接受 Validation 信号");
        expect(getRunArtifacts(runId)).toHaveLength(artifactCount);
    });

    test("团队模式先暂停等待计划确认，再继续专业 Agent", async () => {
        const {
            appendProjectMessage,
            approveTeamPlan,
            attachMessageToRun,
            getLatestTeamPlan,
            materializeApprovedPlanTasks
        } = await import("../src/server/agents/collaboration-repository");
        const { startGraphRun, resumeGraphRun } = await import("../src/server/agents/graph-runtime");
        const { persistValidation } = await import("../src/server/agents/validation-service");
        const { createPlanningRun, getLatestArtifact, getRun } = await import("../src/server/agents/run-repository");
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");

        const workspace = await createWorkspace("LangGraph 团队模式");
        const project = await createProject(workspace.id, "创建一个阅读管理应用");
        const message = appendProjectMessage({
            projectId: project.id,
            workspaceId: workspace.id,
            senderType: "user",
            content: project.initialPrompt,
            idempotencyKey: "langgraph-team-source"
        })!.message;
        const runId = createPlanningRun(project.id, message.content, "mock", "atoms-demo-mock-v1");
        attachMessageToRun(message.id, runId, workspace.id);

        await startGraphRun({ runId, sourceMessageId: message.id, workspaceId: workspace.id });
        expect(getRun(runId)?.status).toBe("awaiting_approval");
        const plan = getLatestTeamPlan(runId)!;
        expect(approveTeamPlan(plan.id, workspace.id)).toBe("approved");
        materializeApprovedPlanTasks(plan.id, workspace.id);

        await resumeGraphRun(runId, { type: "plan_approved", planId: plan.id });
        expect(getRun(runId)?.status).toBe("validating");

        persistValidation(runId, { valid: true, stage: "compile", diagnostics: [] });
        await resumeGraphRun(runId, { type: "validation_received", validationArtifactId: getLatestArtifact(runId, "validation")?.id });
        expect(getRun(runId)?.status).toBe("completed");
    });

    test("恢复扫描保持暂停 Run，并安全终止缺少 Checkpoint 的旧活动 Run", async () => {
        const { appendProjectMessage, attachMessageToRun } = await import("../src/server/agents/collaboration-repository");
        const { recoverGraphRunsOnce, resetGraphRecoveryForTests, startGraphRun } = await import("../src/server/agents/graph-runtime");
        const { createPlanningRun, createRun, getRun } = await import("../src/server/agents/run-repository");
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");

        const workspace = await createWorkspace("LangGraph 恢复测试");
        const pausedProject = await createProject(workspace.id, "创建一个需要确认计划的应用");
        const pausedMessage = appendProjectMessage({
            projectId: pausedProject.id,
            workspaceId: workspace.id,
            senderType: "user",
            content: pausedProject.initialPrompt,
            idempotencyKey: "langgraph-recovery-paused"
        })!.message;
        const pausedRunId = createPlanningRun(pausedProject.id, pausedMessage.content, "mock", "atoms-demo-mock-v1");
        attachMessageToRun(pausedMessage.id, pausedRunId, workspace.id);
        await startGraphRun({ runId: pausedRunId, sourceMessageId: pausedMessage.id, workspaceId: workspace.id });

        const legacyProject = await createProject(workspace.id, "创建一个旧运行");
        const legacyRunId = createRun(legacyProject.id, "quick", legacyProject.initialPrompt, "mock", "atoms-demo-mock-v1");
        resetGraphRecoveryForTests();
        await recoverGraphRunsOnce();

        expect(getRun(pausedRunId)?.status).toBe("awaiting_approval");
        expect(getRun(legacyRunId)?.status).toBe("failed");
    });

    test("计划调整生成新版本并再次等待确认", async () => {
        const {
            appendProjectMessage,
            attachMessageToRun,
            getLatestTeamPlan
        } = await import("../src/server/agents/collaboration-repository");
        const { resumeGraphRun, startGraphRun } = await import("../src/server/agents/graph-runtime");
        const { createPlanningRun, getRun, restartRunPlanning } = await import("../src/server/agents/run-repository");
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");

        const workspace = await createWorkspace("LangGraph 计划调整");
        const project = await createProject(workspace.id, "创建一个任务应用");
        const source = appendProjectMessage({ projectId: project.id, workspaceId: workspace.id, senderType: "user", content: project.initialPrompt, idempotencyKey: "plan-adjust-source" })!.message;
        const runId = createPlanningRun(project.id, source.content, "mock", "atoms-demo-mock-v1");
        attachMessageToRun(source.id, runId, workspace.id);
        await startGraphRun({ runId, sourceMessageId: source.id, workspaceId: workspace.id });
        const firstPlan = getLatestTeamPlan(runId)!;
        const adjustment = appendProjectMessage({ projectId: project.id, workspaceId: workspace.id, runId, senderType: "user", content: "请简化为局部样式修改", idempotencyKey: "plan-adjust-message" })!.message;
        restartRunPlanning(runId, adjustment.content);

        await resumeGraphRun(runId, { type: "plan_adjusted", planId: firstPlan.id, sourceMessageId: adjustment.id });

        const secondPlan = getLatestTeamPlan(runId)!;
        expect(secondPlan.version).toBe(2);
        expect(secondPlan.supersedesPlanId).toBe(firstPlan.id);
        expect(JSON.parse(secondPlan.planJson).skippedRoles).toHaveLength(2);
        expect(getRun(runId)?.status).toBe("awaiting_approval");
    });

    test("工程师模式经过 Repair 和第二次 Validation 后完成", async () => {
        const { appendProjectMessage, attachMessageToRun, createEngineerModeTasks } = await import("../src/server/agents/collaboration-repository");
        const { resumeGraphRun, startGraphRun } = await import("../src/server/agents/graph-runtime");
        const { persistValidation } = await import("../src/server/agents/validation-service");
        const { createRun, getLatestArtifact, getRun, listRunEvents } = await import("../src/server/agents/run-repository");
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");

        const workspace = await createWorkspace("LangGraph Repair");
        const project = await createProject(workspace.id, "[mock:repair] 创建一个任务应用");
        const source = appendProjectMessage({ projectId: project.id, workspaceId: workspace.id, senderType: "user", content: project.initialPrompt, idempotencyKey: "repair-source" })!.message;
        const runId = createRun(project.id, "quick", source.content, "mock", "atoms-demo-mock-v1");
        attachMessageToRun(source.id, runId, workspace.id);
        createEngineerModeTasks({ projectId: project.id, workspaceId: workspace.id, runId, sourceMessageId: source.id });
        await startGraphRun({ runId, sourceMessageId: source.id, workspaceId: workspace.id });

        persistValidation(runId, { valid: false, stage: "compile", diagnostics: [{ severity: "error", message: "Cannot resolve ./missing" }] });
        await resumeGraphRun(runId, { type: "validation_received", validationArtifactId: getLatestArtifact(runId, "validation")?.id });
        expect(getRun(runId)?.status).toBe("validating");
        expect(listRunEvents(runId).some((event) => event.eventType === "repair.completed")).toBe(true);

        persistValidation(runId, { valid: true, stage: "compile", diagnostics: [] });
        await resumeGraphRun(runId, { type: "validation_received", validationArtifactId: getLatestArtifact(runId, "validation")?.id });
        expect(getRun(runId)?.status).toBe("completed");
    }, 15_000);

    test("Validation 暂停期间取消后不会继续调用质量 Agent", async () => {
        const { appendProjectMessage, attachMessageToRun, createEngineerModeTasks, getProjectCollaboration } = await import("../src/server/agents/collaboration-repository");
        const { resumeGraphRun, startGraphRun } = await import("../src/server/agents/graph-runtime");
        const { cancelRunRecord, createRun, getRun, listRunEvents } = await import("../src/server/agents/run-repository");
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");

        const workspace = await createWorkspace("LangGraph 取消");
        const project = await createProject(workspace.id, "创建一个可以取消的任务应用");
        const source = appendProjectMessage({ projectId: project.id, workspaceId: workspace.id, senderType: "user", content: project.initialPrompt, idempotencyKey: "cancel-source" })!.message;
        const runId = createRun(project.id, "quick", source.content, "mock", "atoms-demo-mock-v1");
        attachMessageToRun(source.id, runId, workspace.id);
        createEngineerModeTasks({ projectId: project.id, workspaceId: workspace.id, runId, sourceMessageId: source.id });
        await startGraphRun({ runId, sourceMessageId: source.id, workspaceId: workspace.id });
        expect(cancelRunRecord(runId)).toBe("cancelled");
        await resumeGraphRun(runId, { type: "cancelled", reason: "用户取消测试" });

        expect(getRun(runId)?.status).toBe("cancelled");
        expect(listRunEvents(runId).filter((event) => event.eventType === "provider.started")).toHaveLength(2);
        expect(getProjectCollaboration(project.id, workspace.id)?.messages.some((message) => message.messageType === "summary")).toBe(true);
    });

    test("总结 Agent 失败时发布明确标记的确定性降级汇报", async () => {
        const { appendProjectMessage, attachMessageToRun, createEngineerModeTasks, getProjectCollaboration } = await import("../src/server/agents/collaboration-repository");
        const { resumeGraphRun, startGraphRun } = await import("../src/server/agents/graph-runtime");
        const { persistValidation } = await import("../src/server/agents/validation-service");
        const { createRun, getLatestArtifact, getRun } = await import("../src/server/agents/run-repository");
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");

        const workspace = await createWorkspace("LangGraph 总结降级");
        const project = await createProject(workspace.id, "[mock:summary-failed] 创建一个任务应用");
        const source = appendProjectMessage({ projectId: project.id, workspaceId: workspace.id, senderType: "user", content: project.initialPrompt, idempotencyKey: "summary-fallback-source" })!.message;
        const runId = createRun(project.id, "quick", source.content, "mock", "atoms-demo-mock-v1");
        attachMessageToRun(source.id, runId, workspace.id);
        createEngineerModeTasks({ projectId: project.id, workspaceId: workspace.id, runId, sourceMessageId: source.id });
        await startGraphRun({ runId, sourceMessageId: source.id, workspaceId: workspace.id });
        persistValidation(runId, { valid: true, stage: "compile", diagnostics: [] });
        await resumeGraphRun(runId, { type: "validation_received", validationArtifactId: getLatestArtifact(runId, "validation")?.id });

        expect(getRun(runId)?.status).toBe("completed");
        const summary = getProjectCollaboration(project.id, workspace.id)?.messages.findLast((message) => message.messageType === "summary");
        expect(summary?.content).toContain("由系统依据真实运行状态生成");
    });

    test("团队图覆盖精简计划、计划失败和专业交接失败", async () => {
        const { appendProjectMessage, approveTeamPlan, attachMessageToRun, getInternalRunTasks, getLatestTeamPlan, materializeApprovedPlanTasks } = await import("../src/server/agents/collaboration-repository");
        const { resumeGraphRun, startGraphRun } = await import("../src/server/agents/graph-runtime");
        const { createPlanningRun, getRun, listRunEvents } = await import("../src/server/agents/run-repository");
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");

        const workspace = await createWorkspace("LangGraph 团队失败矩阵");
        const failedPlanProject = await createProject(workspace.id, "[mock:plan-failed] 创建一个任务应用");
        const failedPlanSource = appendProjectMessage({ projectId: failedPlanProject.id, workspaceId: workspace.id, senderType: "user", content: failedPlanProject.initialPrompt, idempotencyKey: "failed-plan-source" })!.message;
        const failedPlanRunId = createPlanningRun(failedPlanProject.id, failedPlanSource.content, "mock", "atoms-demo-mock-v1");
        attachMessageToRun(failedPlanSource.id, failedPlanRunId, workspace.id);
        await startGraphRun({ runId: failedPlanRunId, sourceMessageId: failedPlanSource.id, workspaceId: workspace.id });
        expect(getRun(failedPlanRunId)?.status).toBe("planning_failed");

        const handoffProject = await createProject(workspace.id, "[mock:handoff-failed] 修复按钮样式 bug");
        const handoffSource = appendProjectMessage({ projectId: handoffProject.id, workspaceId: workspace.id, senderType: "user", content: handoffProject.initialPrompt, idempotencyKey: "failed-handoff-source" })!.message;
        const handoffRunId = createPlanningRun(handoffProject.id, handoffSource.content, "mock", "atoms-demo-mock-v1");
        attachMessageToRun(handoffSource.id, handoffRunId, workspace.id);
        await startGraphRun({ runId: handoffRunId, sourceMessageId: handoffSource.id, workspaceId: workspace.id });
        const compactPlan = getLatestTeamPlan(handoffRunId)!;
        expect(JSON.parse(compactPlan.planJson).tasks).toHaveLength(3);
        expect(approveTeamPlan(compactPlan.id, workspace.id)).toBe("approved");
        materializeApprovedPlanTasks(compactPlan.id, workspace.id);
        await resumeGraphRun(handoffRunId, { type: "plan_approved", planId: compactPlan.id });

        expect(getRun(handoffRunId)?.status).toBe("failed");
        expect(getInternalRunTasks(handoffRunId).find((row) => row.task.role === "quality")?.task.status).toBe("blocked");
        const providerTasks = listRunEvents(handoffRunId).filter((event) => event.eventType === "provider.started").map((event) => JSON.parse(event.payloadJson).task);
        expect(providerTasks).not.toContain("planner");
        expect(providerTasks).not.toContain("architect");
    });

    test("工程师图在两次 Repair 后明确失败", async () => {
        const { appendProjectMessage, attachMessageToRun, createEngineerModeTasks } = await import("../src/server/agents/collaboration-repository");
        const { resumeGraphRun, startGraphRun } = await import("../src/server/agents/graph-runtime");
        const { persistValidation } = await import("../src/server/agents/validation-service");
        const { createRun, getLatestArtifact, getRun, listRunEvents } = await import("../src/server/agents/run-repository");
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");

        const workspace = await createWorkspace("LangGraph Repair 耗尽");
        const project = await createProject(workspace.id, "[mock:repair-exhausted] 创建一个任务应用");
        const source = appendProjectMessage({ projectId: project.id, workspaceId: workspace.id, senderType: "user", content: project.initialPrompt, idempotencyKey: "repair-exhausted-source" })!.message;
        const runId = createRun(project.id, "quick", source.content, "mock", "atoms-demo-mock-v1");
        attachMessageToRun(source.id, runId, workspace.id);
        createEngineerModeTasks({ projectId: project.id, workspaceId: workspace.id, runId, sourceMessageId: source.id });
        await startGraphRun({ runId, sourceMessageId: source.id, workspaceId: workspace.id });

        for (let attempt = 0; attempt < 3; attempt += 1) {
            persistValidation(runId, { valid: false, stage: "compile", diagnostics: [{ severity: "error", message: "Cannot resolve ./missing" }] });
            await resumeGraphRun(runId, { type: "validation_received", validationArtifactId: getLatestArtifact(runId, "validation")?.id });
        }

        expect(getRun(runId)?.status).toBe("failed");
        expect(listRunEvents(runId).filter((event) => event.eventType === "repair.completed")).toHaveLength(2);
    }, 20_000);

    test("两个 Run 可以并发写入同一 SQLite Checkpoint，legacy 仍可读取业务数据", async () => {
        const { appendProjectMessage, attachMessageToRun, createEngineerModeTasks } = await import("../src/server/agents/collaboration-repository");
        const { startGraphRun } = await import("../src/server/agents/graph-runtime");
        const { getAgentRuntime } = await import("../src/server/agents/runtime-config");
        const { createRun, getRun } = await import("../src/server/agents/run-repository");
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");

        const workspace = await createWorkspace("LangGraph 并发 Checkpoint");
        const inputs = [];
        for (const suffix of ["A", "B"]) {
            const project = await createProject(workspace.id, `创建并发任务 ${suffix}`);
            const source = appendProjectMessage({ projectId: project.id, workspaceId: workspace.id, senderType: "user", content: project.initialPrompt, idempotencyKey: `checkpoint-concurrent-${suffix}` })!.message;
            const runId = createRun(project.id, "quick", source.content, "mock", "atoms-demo-mock-v1");
            attachMessageToRun(source.id, runId, workspace.id);
            createEngineerModeTasks({ projectId: project.id, workspaceId: workspace.id, runId, sourceMessageId: source.id });
            inputs.push({ runId, sourceMessageId: source.id, workspaceId: workspace.id });
        }
        await Promise.all(inputs.map(startGraphRun));
        expect(inputs.map((input) => getRun(input.runId)?.status)).toEqual(["validating", "validating"]);

        process.env.AGENT_RUNTIME = "legacy";
        expect(getAgentRuntime()).toBe("legacy");
        expect(inputs.map((input) => getRun(input.runId)?.projectId)).toHaveLength(2);
        process.env.AGENT_RUNTIME = "langgraph";
    });

    test("工程师图在同一项目创建第二个 Snapshot 迭代", async () => {
        const { appendProjectMessage, attachMessageToRun, createEngineerModeTasks } = await import("../src/server/agents/collaboration-repository");
        const { resumeGraphRun, startGraphRun } = await import("../src/server/agents/graph-runtime");
        const { persistValidation } = await import("../src/server/agents/validation-service");
        const { createRun, getLatestArtifact, listProjectSnapshots } = await import("../src/server/agents/run-repository");
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");

        const workspace = await createWorkspace("LangGraph 工程师迭代");
        const project = await createProject(workspace.id, "创建一个任务应用");
        for (const [index, content] of [project.initialPrompt, "为任务应用增加紧凑统计区域"].entries()) {
            const source = appendProjectMessage({ projectId: project.id, workspaceId: workspace.id, senderType: "user", content, idempotencyKey: `engineer-iteration-${index}` })!.message;
            const runId = createRun(project.id, "quick", content, "mock", "atoms-demo-mock-v1");
            attachMessageToRun(source.id, runId, workspace.id);
            createEngineerModeTasks({ projectId: project.id, workspaceId: workspace.id, runId, sourceMessageId: source.id });
            await startGraphRun({ runId, sourceMessageId: source.id, workspaceId: workspace.id });
            persistValidation(runId, { valid: true, stage: "compile", diagnostics: [] });
            await resumeGraphRun(runId, { type: "validation_received", validationArtifactId: getLatestArtifact(runId, "validation")?.id });
        }
        expect(listProjectSnapshots(project.id).map((snapshot) => snapshot.versionNumber).sort()).toEqual([1, 2]);
    });

    afterAll(async () => {
        const { closeGraphCheckpointerForTests } = await import("../src/server/agents/graph-checkpoint");
        const { sqlite } = await import("../src/server/db/client");
        closeGraphCheckpointerForTests();
        sqlite.close();
        rmSync(testDirectory, { recursive: true, force: true });
    });
});

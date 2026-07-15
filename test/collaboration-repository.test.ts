import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const testDirectory = mkdtempSync(path.join(tmpdir(), "atoms-collaboration-repository-"));
process.env.DATABASE_PATH = path.join(testDirectory, "atoms-demo.db");
process.env.AI_PROVIDER = "mock";

describe("开发协作 Repository", () => {
    beforeAll(async () => {
        const { migrate } = await import("drizzle-orm/better-sqlite3/migrator");
        const { db } = await import("../src/server/db/client");
        migrate(db, { migrationsFolder: path.resolve("drizzle") });
    });

    test("创建持久会话并以稳定序号追加幂等消息", async () => {
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { appendProjectMessage, getOrCreateProjectConversation, getProjectCollaboration } = await import("../src/server/agents/collaboration-repository");
        const workspace = await createWorkspace("协作空间");
        const project = await createProject(workspace.id, "创建一个协作任务应用");

        const firstConversation = getOrCreateProjectConversation(project.id, workspace.id)!;
        const secondConversation = getOrCreateProjectConversation(project.id, workspace.id)!;
        expect(secondConversation.id).toBe(firstConversation.id);

        const first = appendProjectMessage({
            projectId: project.id,
            workspaceId: workspace.id,
            senderType: "user",
            content: "@Alex 请增加一个搜索输入框",
            mentions: ["engineer"],
            idempotencyKey: "message-idempotency-1"
        })!;
        const duplicate = appendProjectMessage({
            projectId: project.id,
            workspaceId: workspace.id,
            senderType: "user",
            content: "不会重复保存",
            idempotencyKey: "message-idempotency-1"
        })!;

        expect(first.created).toBe(true);
        expect(duplicate.created).toBe(false);
        expect(duplicate.message.id).toBe(first.message.id);
        expect(getProjectCollaboration(project.id, workspace.id)?.messages.map((message) => message.sequence)).toEqual([1, 2]);
    });

    test("计划确认、任务依赖、状态转换和 Activity 均可恢复", async () => {
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { MockProvider } = await import("../src/server/agents/providers/mock");
        const { createRun } = await import("../src/server/agents/run-repository");
        const {
            appendAgentActivity,
            appendProjectMessage,
            approveTeamPlan,
            createTasksForPlan,
            createTeamPlan,
            getProjectCollaboration,
            transitionAgentTask
        } = await import("../src/server/agents/collaboration-repository");

        const workspace = await createWorkspace("计划空间");
        const project = await createProject(workspace.id, "创建一个团队协作应用");
        const provider = new MockProvider();
        const runId = createRun(project.id, "team", project.initialPrompt, provider.name, provider.model);
        const source = appendProjectMessage({
            projectId: project.id,
            workspaceId: workspace.id,
            senderType: "user",
            content: "请先规划，再实现并完成质量检查",
            idempotencyKey: "team-source-message"
        })!.message;
        const plan = createTeamPlan({
            projectId: project.id,
            workspaceId: workspace.id,
            runId,
            sourceMessageId: source.id,
            plan: {
                goal: "完成经过验证的应用",
                summary: "Alex 实现，Quinn 验证，Mike 汇报。",
                skippedRoles: [
                    { role: "product", reason: "需求边界明确" },
                    { role: "architect", reason: "单页面结构简单" }
                ],
                tasks: [
                    { key: "build", title: "实现应用", description: "生成前端文件", role: "engineer", dependsOn: [], expectedArtifact: "file_set", completionCriteria: ["候选文件通过协议"] },
                    { key: "quality", title: "质量检查", description: "检查真实诊断", role: "quality", dependsOn: ["build"], expectedArtifact: "qa_report", completionCriteria: ["Validation 通过"] },
                    { key: "summary", title: "汇报结果", description: "总结完成情况", role: "leader", dependsOn: ["quality"], expectedArtifact: null, completionCriteria: ["向用户说明结果"] }
                ]
            }
        })!;

        expect(approveTeamPlan(plan.id, workspace.id)).toBe("approved");
        expect(approveTeamPlan(plan.id, workspace.id)).toBe("already-approved");
        const tasks = createTasksForPlan(plan.id, workspace.id)!;
        expect(tasks.map((task) => [task.role, task.status])).toEqual([
            ["engineer", "queued"],
            ["quality", "queued"],
            ["leader", "queued"]
        ]);
        expect(createTasksForPlan(plan.id, workspace.id)?.map((task) => task.id)).toEqual(tasks.map((task) => task.id));

        expect(transitionAgentTask({ taskId: tasks[0]!.id, workspaceId: workspace.id, status: "running" })?.status).toBe("running");
        expect(transitionAgentTask({ taskId: tasks[0]!.id, workspaceId: workspace.id, status: "completed", summary: "生成 2 个文件" })?.status).toBe("completed");
        const activity = appendAgentActivity({
            projectId: project.id,
            workspaceId: workspace.id,
            runId,
            taskId: tasks[0]!.id,
            activityType: "file.changed",
            agentRole: "engineer",
            title: "Alex 写入文件",
            summary: "新增 2 个文件",
            payload: { files: [{ path: "/App.tsx", operation: "added" }] }
        })!;
        expect(activity.sequence).toBe(1);

        const restored = getProjectCollaboration(project.id, workspace.id)!;
        expect(restored.plans[0]?.status).toBe("approved");
        expect(restored.dependencies).toHaveLength(2);
        expect(restored.tasks[0]?.summary).toBe("生成 2 个文件");
        expect(restored.activities[0]?.activityType).toBe("file.changed");
    });

    test("其他工作区无法读取或写入项目协作数据", async () => {
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { appendAgentActivity, appendProjectMessage, getProjectCollaboration } = await import("../src/server/agents/collaboration-repository");
        const owner = await createWorkspace("所有者空间");
        const attacker = await createWorkspace("其他空间");
        const project = await createProject(owner.id, "创建一个私有项目");

        expect(getProjectCollaboration(project.id, attacker.id)).toBeUndefined();
        expect(appendProjectMessage({
            projectId: project.id,
            workspaceId: attacker.id,
            senderType: "user",
            content: "尝试写入其他空间",
            idempotencyKey: "cross-workspace-message"
        })).toBeUndefined();
        expect(appendAgentActivity({
            projectId: project.id,
            workspaceId: attacker.id,
            activityType: "task.created",
            title: "非法活动",
            summary: "不应写入"
        })).toBeUndefined();
        expect(getProjectCollaboration(project.id, owner.id)?.messages).toHaveLength(1);
    });

    test("旧项目无需回填即可投影为只读协作时间线", async () => {
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { MockProvider } = await import("../src/server/agents/providers/mock");
        const { createRun } = await import("../src/server/agents/run-repository");
        const { getProjectCollaboration } = await import("../src/server/agents/collaboration-repository");
        const { projectCollaborationProjection } = await import("../src/server/agents/collaboration-projection");
        const workspace = await createWorkspace("旧项目空间");
        const project = await createProject(workspace.id, "迁移前创建的任务应用");
        const provider = new MockProvider();
        const runId = createRun(project.id, "quick", project.initialPrompt, provider.name, provider.model);

        const collaboration = getProjectCollaboration(project.id, workspace.id)!;
        expect(collaboration.tasks).toHaveLength(0);
        const projection = projectCollaborationProjection(collaboration);
        expect(projection.tasks.map((task) => task.role)).toEqual(["engineer", "quality"]);
        expect(projection.activities.every((activity) => activity.runId === runId)).toBe(true);
        expect(getProjectCollaboration(project.id, workspace.id)?.tasks).toHaveLength(0);
    });

    test("工程师模式任务沿用真实 Validation、Snapshot 与取消边界", async () => {
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { MockProvider } = await import("../src/server/agents/providers/mock");
        const { createRun, cancelRunRecord, getRun } = await import("../src/server/agents/run-repository");
        const { executeRun } = await import("../src/server/agents/orchestrator");
        const { submitValidation } = await import("../src/server/agents/validation-service");
        const { appendProjectMessage, createEngineerModeTasks, getProjectCollaboration } = await import("../src/server/agents/collaboration-repository");
        const workspace = await createWorkspace("工程师协作空间");
        const project = await createProject(workspace.id, "创建一个工程师模式任务应用");
        const provider = new MockProvider();
        const message = appendProjectMessage({ projectId: project.id, workspaceId: workspace.id, senderType: "user", content: "@Alex 实现任务应用", idempotencyKey: "engineer-flow-message" })!.message;
        const runId = createRun(project.id, "quick", message.content, provider.name, provider.model);
        createEngineerModeTasks({ projectId: project.id, workspaceId: workspace.id, runId, sourceMessageId: message.id });

        await executeRun(runId);
        expect(getRun(runId)?.status).toBe("validating");
        await submitValidation(runId, { valid: true, stage: "compile", diagnostics: [] });
        expect(getRun(runId)?.status).toBe("completed");
        const collaboration = getProjectCollaboration(project.id, workspace.id)!;
        expect(collaboration.tasks.map((task) => task.status)).toEqual(["completed", "completed"]);
        expect(collaboration.messages.some((item) => item.agentRole === "engineer" && item.messageType === "summary")).toBe(true);

        const slowProject = await createProject(workspace.id, "[mock:slow] 创建一个可取消应用");
        const slowMessage = appendProjectMessage({ projectId: slowProject.id, workspaceId: workspace.id, senderType: "user", content: "@Alex 实现可取消应用", idempotencyKey: "engineer-cancel-message" })!.message;
        const slowRunId = createRun(slowProject.id, "quick", slowProject.initialPrompt, provider.name, provider.model);
        createEngineerModeTasks({ projectId: slowProject.id, workspaceId: workspace.id, runId: slowRunId, sourceMessageId: slowMessage.id });
        const execution = executeRun(slowRunId);
        await new Promise((resolve) => setTimeout(resolve, 100));
        expect(cancelRunRecord(slowRunId)).toBe("cancelled");
        await execution;
        expect(getProjectCollaboration(slowProject.id, workspace.id)?.tasks.every((task) => task.status === "cancelled")).toBe(true);
    });

    test("开发团队完成规划、确认、专业交接、质量门禁和负责人总结", async () => {
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { MockProvider } = await import("../src/server/agents/providers/mock");
        const { createPlanningRun, getRun } = await import("../src/server/agents/run-repository");
        const { executeRun } = await import("../src/server/agents/orchestrator");
        const { submitValidation } = await import("../src/server/agents/validation-service");
        const { executeTeamPlanning } = await import("../src/server/agents/team-planning-service");
        const {
            appendProjectMessage,
            approveTeamPlan,
            getLatestTeamPlan,
            getProjectCollaboration,
            materializeApprovedPlanTasks
        } = await import("../src/server/agents/collaboration-repository");
        const workspace = await createWorkspace("团队协作空间");
        const project = await createProject(workspace.id, "创建一个包含搜索和统计的阅读管理应用");
        const provider = new MockProvider();
        const source = appendProjectMessage({ projectId: project.id, workspaceId: workspace.id, senderType: "user", content: project.initialPrompt, idempotencyKey: "team-flow-message" })!.message;
        const runId = createPlanningRun(project.id, source.content, provider.name, provider.model);

        await executeTeamPlanning({ runId, sourceMessageId: source.id, workspaceId: workspace.id });
        expect(getRun(runId)?.status).toBe("awaiting_approval");
        const plan = getLatestTeamPlan(runId)!;
        expect(plan.status).toBe("awaiting_approval");
        expect(approveTeamPlan(plan.id, workspace.id)).toBe("approved");
        const tasks = materializeApprovedPlanTasks(plan.id, workspace.id)!;
        expect(tasks.map((task) => task.role)).toEqual(["product", "architect", "engineer", "quality", "leader"]);

        await executeRun(runId);
        expect(getRun(runId)?.status).toBe("validating");
        await submitValidation(runId, { valid: true, stage: "compile", diagnostics: [] });
        expect(getRun(runId)?.status).toBe("completed");

        const collaboration = getProjectCollaboration(project.id, workspace.id)!;
        expect(collaboration.tasks.map((task) => task.status)).toEqual(["completed", "completed", "completed", "completed", "completed"]);
        expect(collaboration.activities.map((item) => item.activityType)).toEqual(expect.arrayContaining([
            "task.started",
            "artifact.saved",
            "file.changed",
            "validation.completed",
            "task.handoff",
            "run.summary"
        ]));
        expect(collaboration.messages.some((item) => item.agentRole === "leader" && item.messageType === "plan")).toBe(true);
        expect(collaboration.messages.some((item) => item.agentRole === "leader" && item.messageType === "summary")).toBe(true);
    });

    test("规划失败与开发交接失败进入明确终态并阻止后续任务", async () => {
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { MockProvider } = await import("../src/server/agents/providers/mock");
        const { createPlanningRun, getRun } = await import("../src/server/agents/run-repository");
        const { executeRun } = await import("../src/server/agents/orchestrator");
        const { executeTeamPlanning } = await import("../src/server/agents/team-planning-service");
        const {
            appendProjectMessage,
            approveTeamPlan,
            getLatestTeamPlan,
            getProjectCollaboration,
            materializeApprovedPlanTasks
        } = await import("../src/server/agents/collaboration-repository");
        const workspace = await createWorkspace("失败交接空间");
        const provider = new MockProvider();

        const planningProject = await createProject(workspace.id, "[mock:plan-failed] 创建团队应用");
        const planningMessage = appendProjectMessage({ projectId: planningProject.id, workspaceId: workspace.id, senderType: "user", content: planningProject.initialPrompt, idempotencyKey: "planning-failed-message" })!.message;
        const planningRunId = createPlanningRun(planningProject.id, planningMessage.content, provider.name, provider.model);
        await executeTeamPlanning({ runId: planningRunId, sourceMessageId: planningMessage.id, workspaceId: workspace.id });
        expect(getRun(planningRunId)?.status).toBe("planning_failed");

        const handoffProject = await createProject(workspace.id, "[mock:handoff-failed] 创建团队应用");
        const handoffMessage = appendProjectMessage({ projectId: handoffProject.id, workspaceId: workspace.id, senderType: "user", content: handoffProject.initialPrompt, idempotencyKey: "handoff-failed-message" })!.message;
        const handoffRunId = createPlanningRun(handoffProject.id, handoffMessage.content, provider.name, provider.model);
        await executeTeamPlanning({ runId: handoffRunId, sourceMessageId: handoffMessage.id, workspaceId: workspace.id });
        const plan = getLatestTeamPlan(handoffRunId)!;
        expect(approveTeamPlan(plan.id, workspace.id)).toBe("approved");
        materializeApprovedPlanTasks(plan.id, workspace.id);
        await executeRun(handoffRunId);

        expect(getRun(handoffRunId)?.status).toBe("failed");
        expect(getProjectCollaboration(handoffProject.id, workspace.id)?.tasks.map((task) => task.status)).toEqual([
            "completed",
            "completed",
            "failed",
            "blocked",
            "blocked"
        ]);
    });

    test("取消检查覆盖规划、QA Provider 和自动修复安全边界", async () => {
        const { createWorkspace } = await import("../src/server/repositories/workspaces");
        const { createProject } = await import("../src/server/repositories/projects");
        const { MockProvider } = await import("../src/server/agents/providers/mock");
        const { cancelRunRecord, createPlanningRun, createRun, getRun, listProjectSnapshots, listRunEvents } = await import("../src/server/agents/run-repository");
        const { executeRun } = await import("../src/server/agents/orchestrator");
        const { submitValidation } = await import("../src/server/agents/validation-service");
        const { executeTeamPlanning } = await import("../src/server/agents/team-planning-service");
        const { appendProjectMessage, createEngineerModeTasks, getProjectCollaboration } = await import("../src/server/agents/collaboration-repository");
        const workspace = await createWorkspace("取消边界空间");
        const provider = new MockProvider();

        const planningProject = await createProject(workspace.id, "[mock:slow] 创建团队应用");
        const planningMessage = appendProjectMessage({ projectId: planningProject.id, workspaceId: workspace.id, senderType: "user", content: planningProject.initialPrompt, idempotencyKey: "cancel-planning-message" })!.message;
        const planningRunId = createPlanningRun(planningProject.id, planningMessage.content, provider.name, provider.model);
        const planning = executeTeamPlanning({ runId: planningRunId, sourceMessageId: planningMessage.id, workspaceId: workspace.id });
        await new Promise((resolve) => setTimeout(resolve, 100));
        expect(cancelRunRecord(planningRunId)).toBe("cancelled");
        await planning;
        expect(getProjectCollaboration(planningProject.id, workspace.id)?.plans).toHaveLength(0);

        const qaProject = await createProject(workspace.id, "[mock:slow] 创建工程师应用");
        const qaMessage = appendProjectMessage({ projectId: qaProject.id, workspaceId: workspace.id, senderType: "user", content: qaProject.initialPrompt, idempotencyKey: "cancel-qa-message" })!.message;
        const qaRunId = createRun(qaProject.id, "quick", qaMessage.content, provider.name, provider.model);
        createEngineerModeTasks({ projectId: qaProject.id, workspaceId: workspace.id, runId: qaRunId, sourceMessageId: qaMessage.id });
        await executeRun(qaRunId);
        const qa = submitValidation(qaRunId, { valid: true, stage: "compile", diagnostics: [] });
        await new Promise((resolve) => setTimeout(resolve, 100));
        expect(cancelRunRecord(qaRunId)).toBe("cancelled");
        await qa;
        expect(listProjectSnapshots(qaProject.id)).toHaveLength(0);

        const repairProject = await createProject(workspace.id, "[mock:slow-repair] 创建修复应用");
        const repairMessage = appendProjectMessage({ projectId: repairProject.id, workspaceId: workspace.id, senderType: "user", content: repairProject.initialPrompt, idempotencyKey: "cancel-repair-message" })!.message;
        const repairRunId = createRun(repairProject.id, "quick", repairMessage.content, provider.name, provider.model);
        createEngineerModeTasks({ projectId: repairProject.id, workspaceId: workspace.id, runId: repairRunId, sourceMessageId: repairMessage.id });
        await executeRun(repairRunId);
        const repair = submitValidation(repairRunId, { valid: false, stage: "compile", diagnostics: [{ severity: "error", message: "Cannot resolve ./missing" }] });
        await new Promise((resolve) => setTimeout(resolve, 2_200));
        expect(cancelRunRecord(repairRunId)).toBe("cancelled");
        await repair;
        expect(getRun(repairRunId)?.status).toBe("cancelled");
        expect(listRunEvents(repairRunId).some((event) => event.eventType === "repair.completed")).toBe(false);
        expect(listProjectSnapshots(repairProject.id)).toHaveLength(0);
    }, 20_000);

    afterAll(async () => {
        const { sqlite } = await import("../src/server/db/client");
        sqlite.close();
        rmSync(testDirectory, { recursive: true, force: true });
    });
});

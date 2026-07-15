import { executeAgent } from "./agent-executor";
import type { FileSet, RunSummary, ValidationResult } from "./schemas";
import {
    appendAgentActivity,
    appendProjectMessage,
    getInternalRunTasks,
    getInternalTaskForStep,
    transitionAgentTask
} from "./collaboration-repository";
import { buildHandoffContext, handoffSummary } from "./handoff-context";
import { appendRunEvent, getLatestArtifact, getProjectCurrentSnapshot, getRun, getRunWorkspaceId, listRunEvents } from "./run-repository";
import { parseStoredFiles } from "./file-protocol";

export function startCollaborationTask(runStepId: string) {
    const row = getInternalTaskForStep(runStepId);
    if (!row) return undefined;
    const task = transitionAgentTask({ taskId: row.task.id, workspaceId: row.workspaceId, status: "running" });
    if (!task) return undefined;
    const context = buildHandoffContext(task.id, row.workspaceId);
    appendAgentActivity({
        projectId: task.projectId,
        workspaceId: row.workspaceId,
        runId: task.runId,
        taskId: task.id,
        activityType: "task.started",
        agentRole: task.role,
        title: `${task.title}已开始`,
        summary: context ? handoffSummary(context) : `${task.title}已开始执行。`
    });
    return context;
}

function fileOperations(projectId: string, fileSet: FileSet) {
    const snapshot = getProjectCurrentSnapshot(projectId);
    const previous = new Map((snapshot ? parseStoredFiles(snapshot.filesJson) : []).map((file) => [file.path, file.content]));
    const next = new Map(fileSet.files.map((file) => [file.path, file.content]));
    const changed = new Set(fileSet.changedFiles);
    return [...new Set([...previous.keys(), ...next.keys()])]
        .filter((path) => changed.has(path) || previous.get(path) !== next.get(path))
        .map((path) => ({
            path,
            operation: !previous.has(path) ? "added" as const : !next.has(path) ? "removed" as const : "modified" as const
        }));
}

export function completeCollaborationTask(input: {
    runStepId: string;
    summary: string;
    artifactId?: string;
    artifactKind?: string;
    fileSet?: FileSet;
}) {
    const row = getInternalTaskForStep(input.runStepId);
    if (!row) return;
    const task = transitionAgentTask({ taskId: row.task.id, workspaceId: row.workspaceId, status: "completed", summary: input.summary });
    if (!task) return;
    if (input.artifactId && input.artifactKind) {
        appendAgentActivity({
            projectId: task.projectId,
            workspaceId: row.workspaceId,
            runId: task.runId,
            taskId: task.id,
            activityType: "artifact.saved",
            agentRole: task.role,
            title: "结构化产物已保存",
            summary: `${task.title}已保存 ${input.artifactKind}。`,
            payload: { artifactId: input.artifactId }
        });
    }
    if (input.fileSet) {
        const files = fileOperations(task.projectId, input.fileSet);
        appendAgentActivity({
            projectId: task.projectId,
            workspaceId: row.workspaceId,
            runId: task.runId,
            taskId: task.id,
            activityType: "file.changed",
            agentRole: task.role,
            title: "候选文件已生成",
            summary: `Alex 完成 ${files.length} 个文件变化。`,
            payload: { files }
        });
    }

    const runTasks = getInternalRunTasks(task.runId);
    const next = runTasks.find((candidate) => candidate.task.status === "queued" && candidate.task.sequence > task.sequence);
    if (next) {
        appendAgentActivity({
            projectId: task.projectId,
            workspaceId: row.workspaceId,
            runId: task.runId,
            taskId: task.id,
            activityType: "task.handoff",
            agentRole: task.role,
            title: "任务已交接",
            summary: `${task.title}完成，下一步由 ${next.task.title} 接手。`
        });
    }
}

export function failCollaborationTask(runStepId: string, message: string) {
    const row = getInternalTaskForStep(runStepId);
    if (!row) return;
    transitionAgentTask({ taskId: row.task.id, workspaceId: row.workspaceId, status: "failed", errorMessage: message });
    const runTasks = getInternalRunTasks(row.task.runId);
    for (const candidate of runTasks.filter((item) => item.task.status === "queued" && item.task.sequence > row.task.sequence)) {
        transitionAgentTask({ taskId: candidate.task.id, workspaceId: row.workspaceId, status: "blocked", errorMessage: `前置任务失败：${row.task.title}` });
        appendAgentActivity({
            projectId: candidate.task.projectId,
            workspaceId: row.workspaceId,
            runId: candidate.task.runId,
            taskId: candidate.task.id,
            activityType: "task.blocked",
            agentRole: candidate.task.role,
            title: "任务已受阻",
            summary: `${candidate.task.title}因前置任务失败而停止。`
        });
    }
}

function fallbackRunSummary(status: "completed" | "failed" | "cancelled", detail: string): RunSummary {
    return {
        status,
        headline: status === "completed" ? "开发任务已完成" : status === "cancelled" ? "本次运行已取消" : "本次运行未完成",
        summary: detail,
        completedItems: status === "completed" ? ["实现已保存并通过质量门禁"] : [],
        validationSummary: status === "completed" ? "真实 Sandpack Validation 和 Quinn 质量检查已通过。" : "请查看运行诊断和任务状态了解未完成原因。",
        unfinishedItems: status === "completed" ? [] : [detail],
        nextSteps: status === "completed" ? ["继续预览、查看代码或发起下一次迭代"] : ["根据诊断调整需求后重新运行"]
    };
}

function summaryContent(summary: RunSummary, degraded: boolean) {
    const sections = [summary.headline, summary.summary, summary.validationSummary];
    if (summary.completedItems.length) sections.push(`已完成：${summary.completedItems.join("；")}`);
    if (summary.unfinishedItems.length) sections.push(`未完成：${summary.unfinishedItems.join("；")}`);
    if (summary.nextSteps.length) sections.push(`下一步：${summary.nextSteps.join("；")}`);
    if (degraded) sections.push("说明：总结模型调用失败，本消息由系统依据真实运行状态生成。");
    return sections.join("\n\n");
}

export async function publishRunSummary(runId: string, status: "completed" | "failed" | "cancelled", detail: string, snapshotId?: string) {
    const run = getRun(runId);
    const rows = getInternalRunTasks(runId);
    if (!run) return;
    if (listRunEvents(runId).some((event) => event.eventType === `run.summary.${status}`)) return;
    const workspaceId = rows[0]?.workspaceId ?? getRunWorkspaceId(runId);
    if (!workspaceId) return;
    const leader = rows.find((row) => row.task.role === "leader");
    if (leader && leader.task.status === "queued") {
        transitionAgentTask({
            taskId: leader.task.id,
            workspaceId,
            status: "running"
        });
    }
    const summaryRole = run.mode === "quick" ? "engineer" as const : "leader" as const;
    let degraded = false;
    let summary: RunSummary;
    try {
        const result = await executeAgent<RunSummary>(run.mode === "quick" ? "engineer_summary" : "leader_summary", {
            runId,
            taskId: leader?.task.status === "queued" ? leader.task.id : undefined,
            prompt: run.request,
            context: {
                status,
                detail,
                snapshotId,
                tasks: rows.map((row) => ({ role: row.task.role, title: row.task.title, status: row.task.status, summary: row.task.summary, error: row.task.errorMessage })),
                validation: getLatestArtifact(runId, "validation")?.contentJson,
                qaReport: getLatestArtifact(runId, "qa_report")?.contentJson
            }
        });
        summary = result.data;
    } catch {
        degraded = true;
        summary = fallbackRunSummary(status, detail);
    }
    const content = summaryContent(summary, degraded);
    if (leader && getInternalRunTasks(runId).find((row) => row.task.id === leader.task.id)?.task.status === "running") {
        transitionAgentTask({ taskId: leader.task.id, workspaceId, status: "completed", summary: summary.summary });
    }
    const message = appendProjectMessage({
        projectId: run.projectId,
        workspaceId,
        runId,
        senderType: "agent",
        agentRole: summaryRole,
        messageType: "summary",
        content,
        idempotencyKey: `run-summary:${runId}:${status}`,
        metadata: { status, snapshotId }
    })?.message;
    appendAgentActivity({
        projectId: run.projectId,
        workspaceId,
        runId,
        messageId: message?.id,
        activityType: "run.summary",
        agentRole: summaryRole,
        title: run.mode === "quick" ? "Alex 已汇报运行结果" : status === "completed" ? "Mike 已完成汇报" : "Mike 已汇报运行结果",
        summary: content,
        payload: snapshotId ? { snapshotId } : {}
    });
    appendRunEvent(runId, `run.summary.${status}`, { degraded, snapshotId, role: summaryRole });
}

export function recordValidationActivity(runStepId: string, validation: ValidationResult) {
    const row = getInternalTaskForStep(runStepId);
    if (!row) return;
    appendAgentActivity({
        projectId: row.task.projectId,
        workspaceId: row.workspaceId,
        runId: row.task.runId,
        taskId: row.task.id,
        activityType: "validation.completed",
        agentRole: "quality",
        title: validation.valid ? "运行验证通过" : "运行验证发现问题",
        summary: validation.valid ? "Sandpack 编译与运行诊断通过。" : `发现 ${validation.diagnostics.length} 条诊断，质量工程师将决定是否修复。`,
        payload: {
            diagnostics: validation.diagnostics.map((item) => ({ severity: item.severity, message: item.message, file: item.file }))
        }
    });
}

export function recordRepairActivity(runStepId: string, attempt: number, status: "started" | "completed", summary: string, fileSet?: FileSet) {
    const row = getInternalTaskForStep(runStepId);
    if (!row) return;
    appendAgentActivity({
        projectId: row.task.projectId,
        workspaceId: row.workspaceId,
        runId: row.task.runId,
        taskId: row.task.id,
        activityType: status === "started" ? "repair.started" : "repair.completed",
        agentRole: "engineer",
        title: status === "started" ? `开始第 ${attempt} 次自动修复` : `第 ${attempt} 次自动修复完成`,
        summary,
        payload: {
            attempt,
            files: fileSet ? fileOperations(row.task.projectId, fileSet) : undefined
        }
    });
}

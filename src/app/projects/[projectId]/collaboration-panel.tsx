"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { developmentAgents, type DevelopmentAgentRole } from "@/shared/agent-collaboration";

export interface CollaborationView {
    usage: UsageView;
    conversation: { id: string; projectId: string; updatedAt: string };
    messages: Array<{
        id: string;
        sequence: number;
        senderType: "user" | "agent" | "system";
        agentRole: DevelopmentAgentRole | null;
        messageType: "text" | "plan" | "summary" | "status";
        status: "active" | "queued_for_next_run" | "superseded";
        content: string;
        mentions: unknown;
        runId: string | null;
        createdAt: string;
    }>;
    plans: Array<{
        id: string;
        runId: string;
        version: number;
        status: "draft" | "awaiting_approval" | "approved" | "superseded" | "cancelled";
        goal: string;
        summary: string;
        plan?: { tasks?: Array<{ key: string; title: string; role: DevelopmentAgentRole; dependsOn: string[] }> };
        approvedAt: string | null;
        createdAt: string;
    }>;
    tasks: Array<{
        id: string;
        runId: string;
        planId: string | null;
        sequence: number;
        role: DevelopmentAgentRole;
        title: string;
        description: string;
        expectedArtifact: string | null;
        completionCriteria: unknown;
        status: "draft" | "queued" | "running" | "completed" | "failed" | "cancelled" | "blocked";
        summary: string | null;
        errorMessage: string | null;
        provider: "openai" | "anthropic" | "mock" | null;
        model: string | null;
        inputTokens: number | null;
        outputTokens: number | null;
        durationMs: number | null;
        startedAt: string | null;
        finishedAt: string | null;
    }>;
    dependencies: Array<{ taskId: string; dependsOnTaskId: string }>;
    activities: Array<{
        id: string;
        sequence: number;
        runId: string | null;
        taskId: string | null;
        messageId: string | null;
        activityType: string;
        agentRole: DevelopmentAgentRole | null;
        title: string;
        summary: string;
        payload: { artifactId?: string; snapshotId?: string; files?: Array<{ path: string; operation: string }> };
        createdAt: string;
    }>;
}

export interface UsageView {
    remainingCredits: number;
    grantedCredits: number;
    consumedCredits: number;
    quickRunCost: number;
    teamRunCost: number;
    runsEnabled: boolean;
    configurationValid: boolean;
    workspaceBusy: boolean;
    systemBusy: boolean;
    dailyBudgetExhausted: boolean;
}

const statusLabels = {
    draft: "草案",
    queued: "等待",
    running: "进行中",
    completed: "完成",
    failed: "失败",
    cancelled: "取消",
    blocked: "受阻"
} as const;

function AgentIdentity({ role }: { role: DevelopmentAgentRole }) {
    const agent = developmentAgents[role];
    return <span className={`agent-avatar ${role}`} aria-hidden="true">{agent.name.slice(0, 1)}</span>;
}

export function CollaborationPanel({
    projectId,
    initial,
    mode,
    autoStart,
    activeRunId,
    onRunStarted,
    onCancelRun,
    onOpenArtifact,
    onOpenCode,
    onOpenChanges,
    onOpenPreview
}: {
    projectId: string;
    initial: CollaborationView;
    mode: "quick" | "team";
    autoStart: boolean;
    activeRunId?: string;
    onRunStarted: (runId: string) => void;
    onCancelRun: () => void;
    onOpenArtifact: (artifactId: string) => void;
    onOpenCode: (path?: string) => void;
    onOpenChanges: () => void;
    onOpenPreview: () => void;
}) {
    const [data, setData] = useState(initial);
    const [message, setMessage] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [adjustingPlanId, setAdjustingPlanId] = useState<string>();
    const started = useRef(false);
    const scrollRef = useRef<HTMLDivElement>(null);

    const refresh = useCallback(async () => {
        const response = await fetch(`/api/projects/${projectId}/conversation`);
        if (!response.ok) return;
        setData(await response.json() as CollaborationView);
    }, [projectId]);

    const send = useCallback(async (content: string, idempotencyKey = crypto.randomUUID()) => {
        const target = adjustingPlanId
            ? `/api/projects/${projectId}/plans/${adjustingPlanId}/adjust`
            : `/api/projects/${projectId}/conversation`;
        setBusy(true);
        setError("");
        try {
            const response = await fetch(target, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ content, mode, idempotencyKey })
            });
            const body = await response.json() as { error?: string; runId?: string; queued?: boolean };
            if (!response.ok) {
                if (body.queued) setMessage("");
                throw new Error(body.error ?? "消息发送失败");
            }
            if (body.runId) onRunStarted(body.runId);
            setMessage("");
            setAdjustingPlanId(undefined);
            await refresh();
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "消息发送失败");
            await refresh();
        } finally {
            setBusy(false);
        }
    }, [adjustingPlanId, mode, onRunStarted, projectId, refresh]);

    useEffect(() => {
        if (!autoStart || started.current) return;
        started.current = true;
        const initialMessage = initial.messages[0]?.content;
        if (!initialMessage) return;
        const timer = window.setTimeout(() => void send(initialMessage, `initial-run:${projectId}`), 0);
        return () => window.clearTimeout(timer);
    }, [autoStart, initial.messages, projectId, send]);

    useEffect(() => {
        const timer = window.setInterval(() => void refresh(), activeRunId ? 900 : 3500);
        return () => window.clearInterval(timer);
    }, [activeRunId, refresh]);

    useEffect(() => {
        const handleUpdate = () => void refresh();
        window.addEventListener("atoms:collaboration-updated", handleUpdate);
        return () => window.removeEventListener("atoms:collaboration-updated", handleUpdate);
    }, [refresh]);

    useEffect(() => {
        const container = scrollRef.current;
        if (container) container.scrollTop = container.scrollHeight;
    }, [data.activities.length, data.messages.length, data.plans.length]);

    const timeline = useMemo(() => [
        ...data.messages.map((item) => ({ kind: "message" as const, createdAt: item.createdAt, item })),
        ...data.activities.map((item) => ({ kind: "activity" as const, createdAt: item.createdAt, item }))
    ].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()), [data.activities, data.messages]);
    const currentPlan = [...data.plans].reverse().find((plan) => ["awaiting_approval", "approved"].includes(plan.status));
    const currentTasks = activeRunId ? data.tasks.filter((task) => task.runId === activeRunId) : data.tasks.slice(-5);
    const mentionAgents = mode === "team" ? ["leader", "product", "architect", "engineer", "quality"] as const : ["engineer", "quality"] as const;
    const defaultDirectoryRoles: DevelopmentAgentRole[] = mode === "team"
        ? ["leader", "product", "architect", "engineer", "quality"]
        : ["engineer", "quality"];
    const plannedTasks = currentPlan?.plan?.tasks ?? [];
    const participatingRoles = new Set([...plannedTasks.map((task) => task.role), ...currentTasks.map((task) => task.role)]);
    const plannedTaskByRole = new Map(plannedTasks.map((task) => [task.role, task]));
    const taskByRole = new Map(currentTasks.map((task) => [task.role, task]));
    const visibleDirectoryRoles = participatingRoles.size ? defaultDirectoryRoles.filter((role) => participatingRoles.has(role)) : defaultDirectoryRoles;
    const latestAnnouncement = useMemo(() => {
        const latestActivity = data.activities.at(-1);
        if (latestActivity) return `${latestActivity.title}。${latestActivity.summary}`;
        const latestAgentMessage = [...data.messages].reverse().find((item) => item.agentRole);
        return latestAgentMessage ? `${developmentAgents[latestAgentMessage.agentRole!].name}：${latestAgentMessage.content}` : "协作会话已就绪";
    }, [data.activities, data.messages]);

    async function approvePlan(planId: string) {
        setBusy(true);
        setError("");
        try {
            const response = await fetch(`/api/projects/${projectId}/plans/${planId}/approve`, { method: "POST" });
            const body = await response.json() as { error?: string; runId?: string };
            if (!response.ok) throw new Error(body.error ?? "计划确认失败");
            if (body.runId) onRunStarted(body.runId);
            await refresh();
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "计划确认失败");
        } finally {
            setBusy(false);
        }
    }

    async function startQueuedMessage(messageId: string) {
        setBusy(true);
        setError("");
        try {
            const response = await fetch(`/api/projects/${projectId}/conversation/messages/${messageId}/run`, { method: "POST" });
            const body = await response.json() as { error?: string; runId?: string };
            if (!response.ok || !body.runId) throw new Error(body.error ?? "无法启动下一次迭代");
            onRunStarted(body.runId);
            await refresh();
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "无法启动下一次迭代");
            await refresh();
        } finally {
            setBusy(false);
        }
    }

    const runCost = mode === "team" ? data.usage.teamRunCost : data.usage.quickRunCost;
    const newRunBlockedReason = !data.usage.configurationValid
        ? "生成服务安全配置暂不可用。"
        : !data.usage.runsEnabled
            ? "生成服务正在维护，消息内容会保留。"
            : data.usage.systemBusy
                ? "当前体验人数较多，请稍后再试。"
                : data.usage.dailyBudgetExhausted
                    ? "今日公开体验额度已用完，请明天再试。"
                    : data.usage.remainingCredits < runCost
                        ? `本次运行需要 ${runCost} 点，当前剩余 ${data.usage.remainingCredits} 点。`
                        : "";

    return (
        <aside className="collaboration-panel" aria-label="开发团队协作会话">
            <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">{latestAnnouncement}</p>
            <header className="collaboration-heading">
                <div><span className="eyebrow">开发协作</span><strong>{mode === "team" ? "Mike 的开发团队" : "Alex 工程师"}</strong></div>
                <details className="team-directory">
                    <summary aria-label="查看 Agent 职责">
                        <span className="team-avatar-stack" aria-hidden="true">
                            {visibleDirectoryRoles.slice(0, 3).map((role) => <span className="team-avatar-chip" data-tooltip={`${developmentAgents[role].name} · ${developmentAgents[role].title}`} key={role}><AgentIdentity role={role} /></span>)}
                            {visibleDirectoryRoles.length > 3 ? <span className="team-avatar-more">+{visibleDirectoryRoles.length - 3}</span> : null}
                        </span>
                        <span className="team-directory-trigger">成员</span>
                    </summary>
                    <section className="team-directory-menu" aria-label="Agent 角色目录">
                        <header><span>AGENT DIRECTORY</span><strong>开发代理</strong><p>每位 Agent 都有明确职责，并通过任务和产物完成交接。</p></header>
                        {(Object.entries(developmentAgents) as Array<[DevelopmentAgentRole, (typeof developmentAgents)[DevelopmentAgentRole]]>).map(([role, agent]) => (
                            <article key={role} className={visibleDirectoryRoles.includes(role) ? "active" : "inactive"}>
                                <AgentIdentity role={role} />
                                <div className="team-directory-copy">
                                    <strong><b>{agent.name}</b><span>{agent.title}</span></strong>
                                    <p>{agent.responsibility}</p>
                                    <small>{taskByRole.get(role)?.title ?? plannedTaskByRole.get(role)?.title ?? (visibleDirectoryRoles.includes(role) ? "本次运行待分配任务" : "当前模式未参与")}</small>
                                </div>
                                <em>{taskByRole.has(role) ? statusLabels[taskByRole.get(role)!.status] : plannedTaskByRole.has(role) ? "计划中" : visibleDirectoryRoles.includes(role) ? "参与" : "离线"}</em>
                            </article>
                        ))}
                    </section>
                </details>
            </header>

            <div className="collaboration-timeline" ref={scrollRef} aria-label="协作时间线">
                {timeline.map((entry) => entry.kind === "message" ? (
                    <article aria-label={`${entry.item.agentRole ? developmentAgents[entry.item.agentRole].name : "你"} 的消息`} className={`conversation-message ${entry.item.senderType} ${entry.item.agentRole ?? "user"}`} key={`message-${entry.item.id}`}>
                        <header>
                            {entry.item.agentRole ? <AgentIdentity role={entry.item.agentRole} /> : <span className="agent-avatar user" aria-hidden="true">你</span>}
                            <strong>{entry.item.agentRole ? developmentAgents[entry.item.agentRole].name : "你"}</strong>
                            <time>{new Date(entry.item.createdAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}</time>
                        </header>
                        <p>{entry.item.content}</p>
                        {entry.item.status === "queued_for_next_run" ? <span className="queued-message">当前 Run 结束后可继续执行{!activeRunId ? <button type="button" disabled={busy} onClick={() => void startQueuedMessage(entry.item.id)}>开始下一次迭代</button> : null}</span> : null}
                    </article>
                ) : (
                    <details aria-label={`活动：${entry.item.title}`} className={`activity-card ${entry.item.activityType}`} key={`activity-${entry.item.id}`}>
                        <summary><span>{entry.item.activityType.startsWith("file") ? "FILE" : entry.item.activityType.startsWith("validation") ? "CHECK" : "ACT"}</span><strong>{entry.item.title}</strong></summary>
                        <p>{entry.item.summary}</p>
                        {entry.item.payload.files?.length ? <div className="activity-files">{entry.item.payload.files.map((file) => <button type="button" onClick={() => onOpenCode(file.path)} key={file.path}>{file.operation} · {file.path}</button>)}</div> : null}
                        {entry.item.payload.artifactId ? <button className="activity-link" type="button" onClick={() => onOpenArtifact(entry.item.payload.artifactId!)}>查看结构化产物</button> : null}
                        {entry.item.payload.snapshotId ? <><button className="activity-link" type="button" onClick={onOpenPreview}>打开生成预览</button><button className="activity-link" type="button" onClick={onOpenChanges}>检查版本变更</button></> : null}
                    </details>
                ))}

                {currentPlan ? <section aria-label={`开发计划 v${currentPlan.version}`} className={`team-plan-card ${currentPlan.status}`}>
                    <header><span>PLAN v{currentPlan.version}</span><strong>{currentPlan.goal}</strong></header>
                    <p>{currentPlan.summary}</p>
                    <ol>{currentPlan.plan?.tasks?.map((task) => <li key={task.key}><AgentIdentity role={task.role} /><span><strong>{task.title}</strong><small>{developmentAgents[task.role].name}{task.dependsOn.length ? ` · 依赖 ${task.dependsOn.join("、")}` : " · 可直接开始"}</small></span></li>)}</ol>
                    {currentPlan.status === "awaiting_approval" ? <div className="plan-actions">
                        <button type="button" disabled={busy} onClick={() => void approvePlan(currentPlan.id)}>确认并执行</button>
                        <button type="button" disabled={busy} onClick={() => { setAdjustingPlanId(currentPlan.id); setMessage("请调整计划："); }}>调整计划</button>
                    </div> : <span className="plan-approved">计划已确认，团队正在执行</span>}
                </section> : null}

                {currentTasks.length ? <section className="collaboration-tasks" aria-label="Agent 任务">
                    {currentTasks.map((task) => <article aria-label={`${developmentAgents[task.role].name} 的任务：${task.title}`} className={task.status} key={task.id}>
                        <AgentIdentity role={task.role} />
                        <div><strong>{task.title}</strong><p>{task.summary ?? task.description}</p><span>{developmentAgents[task.role].name} · {statusLabels[task.status]}</span>{task.provider ? <small className="task-runtime">{task.provider} / {task.model}{task.durationMs !== null ? ` · ${(task.durationMs / 1000).toFixed(1)} 秒` : ""}{task.inputTokens !== null || task.outputTokens !== null ? ` · ${task.inputTokens ?? 0} 输入 / ${task.outputTokens ?? 0} 输出 Token` : ""}</small> : null}</div>
                    </article>)}
                </section> : null}
            </div>

            <div className="collaboration-shortcuts" aria-label="工作区快捷操作">
                <button type="button" onClick={onOpenPreview}>预览</button>
                <button type="button" onClick={() => onOpenCode()}>代码</button>
                <button type="button" onClick={onOpenChanges}>变更</button>
                {activeRunId ? <button type="button" onClick={onCancelRun}>取消 Run</button> : null}
            </div>
            <form className="collaboration-composer" onSubmit={(event) => { event.preventDefault(); if (message.trim()) void send(message.trim()); }}>
                <label htmlFor="collaboration-message">{adjustingPlanId ? "补充要求并重新规划" : activeRunId ? "补充消息将排队到下一次迭代" : `发送给 ${mode === "team" ? "Mike 的开发团队" : "Alex"}`}</label>
                <div className="collaboration-credits"><span>体验点 {data.usage.remainingCredits} / {data.usage.grantedCredits}</span><small>本模式每次运行 {runCost} 点</small></div>
                <div className="mention-suggestions" aria-label="可提及的开发成员">
                    {mentionAgents.map((role) => <button type="button" key={role} onClick={() => setMessage((current) => `${current}${current && !current.endsWith(" ") ? " " : ""}@${developmentAgents[role].name} `)}>@{developmentAgents[role].name}</button>)}
                </div>
                <textarea id="collaboration-message" value={message} onChange={(event) => setMessage(event.target.value)} maxLength={4000} rows={3} placeholder={mode === "team" ? "描述目标，或使用 @Alex、@Emma、@Bob 定向沟通…" : "描述功能、Bug 或希望调整的视觉效果…"} />
                <div><span>{message.length}/4000</span>{adjustingPlanId ? <button type="button" onClick={() => { setAdjustingPlanId(undefined); setMessage(""); }}>取消调整</button> : null}<button type="submit" disabled={busy || message.trim().length < 6 || (!activeRunId && !adjustingPlanId && Boolean(newRunBlockedReason))}>{busy ? "处理中…" : adjustingPlanId ? "重新规划" : "发送 ↗"}</button></div>
                {!activeRunId && !adjustingPlanId && newRunBlockedReason ? <p className="collaboration-warning" role="status">{newRunBlockedReason}</p> : null}
                {error ? <p className="collaboration-error" role="alert">{error}</p> : null}
            </form>
        </aside>
    );
}

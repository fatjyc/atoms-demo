"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { SandpackWorkspace, type GeneratedFile } from "./sandpack-workspace";
import { ArtifactContent } from "./artifact-content";
import { CollaborationPanel, type CollaborationView, type UsageView } from "./collaboration-panel";

const MonacoDiffViewer = dynamic(() => import("./monaco-viewers").then((module) => module.MonacoDiffViewer), {
    ssr: false,
    loading: () => <div className="monaco-loading">正在加载差异编辑器…</div>
});

type AgentName = "planner" | "architect" | "builder" | "qa";
type AgentStatus = "queued" | "running" | "completed" | "failed" | "cancelled";
type RunStatus = "planning" | "awaiting_approval" | "planning_failed" | "queued" | "running" | "validating" | "repairing" | "completed" | "failed" | "cancelled";

interface AgentState {
    id?: string;
    name: AgentName;
    status: AgentStatus;
    artifactId?: string;
}

interface RunEventPayload {
    stepId?: string;
    agent?: AgentName;
    artifactId?: string;
    snapshotId?: string;
    message?: string;
    provider?: string;
    model?: string;
}

interface SnapshotView {
    id: string;
    versionNumber: number;
    summary: string;
    sourceType: "generation" | "iteration" | "repair" | "restore";
    restoredFromSnapshotId?: string | null;
    createdAt: string;
    isCurrent: boolean;
    files: GeneratedFile[];
    changes: Array<{
        path: string;
        status: "added" | "modified" | "removed";
        oldSize: number;
        newSize: number;
    }>;
}

interface ArtifactView {
    id: string;
    kind: string;
    agent: string;
    content: unknown;
    createdAt?: string;
}

interface ShareView {
    id: string;
    url: string;
    createdAt: string;
    revokedAt?: string | null;
}

interface InitialRunView {
    id: string;
    status: RunStatus;
    mode: "quick" | "team";
    provider: string;
    model: string;
    inputTokens?: number | null;
    outputTokens?: number | null;
    startedAt?: string | null;
    finishedAt?: string | null;
    steps: Array<{
        id: string;
        agent: AgentName | "repair";
        status: AgentStatus;
        artifactId?: string;
    }>;
}

const artifactLabels: Record<string, string> = {
    product_spec: "产品规格",
    app_plan: "应用架构",
    file_set: "生成文件",
    validation: "运行诊断",
    qa_report: "QA 报告",
    patch_set: "修复补丁"
};

const agentLabels: Record<AgentName, { title: string; detail: string }> = {
    planner: { title: "产品规划", detail: "将需求整理为结构化 ProductSpec" },
    architect: { title: "架构设计", detail: "确定组件、交互和文件计划" },
    builder: { title: "代码生成", detail: "生成符合协议的 React 文件" },
    qa: { title: "质量检查", detail: "根据产物和诊断验证结果" }
};

const activeRunStatuses = new Set<RunStatus>(["planning", "awaiting_approval", "queued", "running", "validating", "repairing"]);

const sourceTypeLabels: Record<SnapshotView["sourceType"], string> = {
    generation: "首次生成",
    iteration: "需求迭代",
    repair: "自动修复",
    restore: "历史恢复"
};

const changeStatusLabels = { added: "新增", modified: "修改", removed: "删除" } as const;

const runStatusLabels: Record<RunStatus, string> = {
    planning: "Mike 正在制定开发计划",
    awaiting_approval: "等待确认团队计划",
    planning_failed: "团队计划生成失败",
    queued: "准备运行",
    running: "Agent 团队运行中",
    validating: "正在验证生成应用",
    repairing: "正在自动修复",
    completed: "已完成",
    failed: "运行失败",
    cancelled: "运行已取消"
};

export function ProjectClient({ project, mode, initialFiles, initialSnapshots, initialArtifacts, initialRun, initialUsage, collaborationEnabled = false, initialCollaboration }: { project: { id: string; name: string; initialPrompt: string }; mode: "quick" | "team"; initialFiles: GeneratedFile[]; initialSnapshots: SnapshotView[]; initialArtifacts: ArtifactView[]; initialRun?: InitialRunView; initialUsage: UsageView; collaborationEnabled?: boolean; initialCollaboration?: CollaborationView }) {
    const started = useRef(false);
    const hasSnapshot = initialFiles.length > 0;
    const initialActiveRunId = initialRun && activeRunStatuses.has(initialRun.status) ? initialRun.id : undefined;
    const [runId, setRunId] = useState<string | undefined>(initialActiveRunId);
    const [runStatus, setRunStatus] = useState(initialRun ? runStatusLabels[initialRun.status] : hasSnapshot ? "已完成" : "准备运行");
    const [snapshotId, setSnapshotId] = useState<string>();
    const [error, setError] = useState("");
    const [files, setFiles] = useState(initialFiles);
    const [activeView, setActiveView] = useState<"preview" | "code" | "artifacts" | "changes">("preview");
    const [previewStatus, setPreviewStatus] = useState(hasSnapshot ? "正在加载预览" : "等待生成文件");
    const [snapshots, setSnapshots] = useState(initialSnapshots);
    const [selectedSnapshotId, setSelectedSnapshotId] = useState<string | undefined>(initialSnapshots.find((item) => item.isCurrent)?.id);
    const [iterationRequest, setIterationRequest] = useState("");
    const [artifacts, setArtifacts] = useState(initialArtifacts);
    const [selectedArtifactId, setSelectedArtifactId] = useState<string | undefined>(initialArtifacts[0]?.id);
    const [viewport, setViewport] = useState<"desktop" | "tablet" | "mobile">("desktop");
    const [previewRevision, setPreviewRevision] = useState(0);
    const [selectedChangePath, setSelectedChangePath] = useState<string>();
    const [selectedCodePath, setSelectedCodePath] = useState<string>();
    const [detailsOpen, setDetailsOpen] = useState(true);
    const [mobileWorkspaceView, setMobileWorkspaceView] = useState<"conversation" | "app">("conversation");
    const [textDiff, setTextDiff] = useState<{ diff: string; original: string; modified: string; truncated: boolean; reason?: string }>();
    const [diffLoading, setDiffLoading] = useState(false);
    const [exportingSnapshotId, setExportingSnapshotId] = useState<string>();
    const [exportMessage, setExportMessage] = useState("");
    const [shares, setShares] = useState<ShareView[]>([]);
    const [shareLoading, setShareLoading] = useState(false);
    const [shareMessage, setShareMessage] = useState("");
    const [usage, setUsage] = useState(initialUsage);
    const [runMeta, setRunMeta] = useState<{ provider?: string; model?: string; elapsedMs?: number; inputTokens?: number; outputTokens?: number }>(() => ({
        provider: initialRun?.provider,
        model: initialRun?.model,
        elapsedMs: initialRun?.startedAt && initialRun.finishedAt ? new Date(initialRun.finishedAt).getTime() - new Date(initialRun.startedAt).getTime() : undefined,
        inputTokens: initialRun?.inputTokens ?? undefined,
        outputTokens: initialRun?.outputTokens ?? undefined
    }));
    const [agents, setAgents] = useState<AgentState[]>(() =>
        initialRun?.steps.length
            ? initialRun.steps.filter((step) => step.agent !== "repair").map((step) => ({
                id: step.id,
                name: step.agent as AgentName,
                status: step.status,
                artifactId: step.artifactId
            }))
            : (mode === "team" ? ["planner", "architect", "builder", "qa"] : ["builder", "qa"]).map((name) => ({
                name: name as AgentName,
                status: initialArtifacts.some((artifact) => artifact.agent === name) ? "completed" : "queued"
            }))
    );

    const resetAgents = useCallback(() => {
        setAgents((mode === "team" ? ["planner", "architect", "builder", "qa"] : ["builder", "qa"]).map((name) => ({ name: name as AgentName, status: "queued" })));
    }, [mode]);

    const applyPersistedRun = useCallback((persistedRun: InitialRunView) => {
        setRunStatus(runStatusLabels[persistedRun.status]);
        setRunMeta({
            provider: persistedRun.provider,
            model: persistedRun.model,
            elapsedMs: persistedRun.startedAt && persistedRun.finishedAt ? new Date(persistedRun.finishedAt).getTime() - new Date(persistedRun.startedAt).getTime() : undefined,
            inputTokens: persistedRun.inputTokens ?? undefined,
            outputTokens: persistedRun.outputTokens ?? undefined
        });
        const persistedAgents = persistedRun.steps
            .filter((step) => step.agent !== "repair")
            .map((step) => ({
                id: step.id,
                name: step.agent as AgentName,
                status: step.status,
                artifactId: step.artifactId
            }));
        if (persistedAgents.length) setAgents(persistedAgents);
        setRunId(activeRunStatuses.has(persistedRun.status) ? persistedRun.id : undefined);
    }, []);

    const loadProjectState = useCallback(async () => {
        const response = await fetch(`/api/projects/${project.id}`);
        const body = await response.json() as { error?: string; snapshot?: { id: string; files?: GeneratedFile[] }; snapshots?: SnapshotView[]; artifacts?: ArtifactView[]; latestRun?: InitialRunView | null; usage?: UsageView };
        if (!response.ok) throw new Error(body.error ?? "无法读取项目状态");
        setFiles(body.snapshot?.files ?? []);
        setSnapshots(body.snapshots ?? []);
        setSelectedSnapshotId(body.snapshot?.id);
        setArtifacts(body.artifacts ?? []);
        setSelectedArtifactId(body.artifacts?.[0]?.id);
        if (body.usage) setUsage(body.usage);
        if (body.latestRun) applyPersistedRun(body.latestRun);
    }, [applyPersistedRun, project.id]);

    const startRun = useCallback(async (request?: string) => {
        setError("");
        setSnapshotId(undefined);
        setRunStatus("正在创建 Agent Run");
        resetAgents();
        const response = await fetch(`/api/projects/${project.id}/runs`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ mode, request })
        });
        const body = await response.json() as { runId?: string; error?: string };
        if (!response.ok || !body.runId) {
            await loadProjectState();
            throw new Error(body.error ?? "无法启动 Agent Run");
        }
        setRunId(body.runId);
        const cost = mode === "team" ? usage.teamRunCost : usage.quickRunCost;
        setUsage((current) => ({
            ...current,
            remainingCredits: Math.max(0, current.remainingCredits - cost),
            consumedCredits: current.consumedCredits + cost,
            workspaceBusy: true
        }));
    }, [loadProjectState, mode, project.id, resetAgents, usage.quickRunCost, usage.teamRunCost]);

    useEffect(() => {
        if (collaborationEnabled || hasSnapshot || runId || initialRun || started.current) return;
        started.current = true;
        fetch(`/api/projects/${project.id}`)
            .then(async (response) => {
                const body = await response.json() as { snapshot?: { files?: GeneratedFile[] } | null; latestRun?: InitialRunView | null };
                if (!response.ok) throw new Error("无法读取项目状态");
                if (body.snapshot?.files?.length) {
                    await loadProjectState();
                    if (body.latestRun) applyPersistedRun(body.latestRun);
                    else setRunStatus("已完成");
                    return;
                }
                if (body.latestRun && activeRunStatuses.has(body.latestRun.status)) {
                    applyPersistedRun(body.latestRun);
                    return;
                }
                await startRun();
            })
            .catch((reason: Error) => setError(reason.message));
    }, [applyPersistedRun, collaborationEnabled, hasSnapshot, initialRun, loadProjectState, project.id, runId, startRun]);

    useEffect(() => {
        if (!runId) return;
        const source = new EventSource(`/api/runs/${runId}/events`);
        const processedEventIds = new Set<string>();
        const acceptEvent = (event: MessageEvent) => {
            if (!event.lastEventId || !processedEventIds.has(event.lastEventId)) {
                if (event.lastEventId) processedEventIds.add(event.lastEventId);
                return true;
            }
            return false;
        };
        source.addEventListener("run.started", (event) => {
            if (!acceptEvent(event)) return;
            const payload = JSON.parse(event.data) as RunEventPayload;
            setRunMeta({ provider: payload.provider, model: payload.model });
            setRunStatus("Agent 团队运行中");
        });
        source.addEventListener("plan.created", () => setRunStatus("等待确认团队计划"));
        source.addEventListener("plan.failed", () => setRunStatus("团队计划生成失败"));
        const notifyCollaboration = () => window.dispatchEvent(new CustomEvent("atoms:collaboration-updated", { detail: { runId } }));
        source.addEventListener("collaboration.message", notifyCollaboration);
        source.addEventListener("collaboration.activity", notifyCollaboration);
        source.addEventListener("step.started", (event) => {
            if (!acceptEvent(event)) return;
            const payload = JSON.parse(event.data) as RunEventPayload;
            setAgents((current) => current.map((agent) => agent.name === payload.agent ? { ...agent, id: payload.stepId, status: "running" } : agent));
        });
        source.addEventListener("step.completed", (event) => {
            if (!acceptEvent(event)) return;
            const payload = JSON.parse(event.data) as RunEventPayload;
            setAgents((current) => current.map((agent) => agent.name === payload.agent ? { ...agent, artifactId: payload.artifactId, status: "completed" } : agent));
        });
        source.addEventListener("validation.requested", (event) => {
            if (!acceptEvent(event)) return;
            const payload = JSON.parse(event.data) as RunEventPayload & { files?: GeneratedFile[]; attempt?: number };
            if (payload.files) setFiles(payload.files);
            setRunStatus(payload.attempt ? `正在验证修复版本 ${payload.attempt}` : "正在验证生成应用");
        });
        source.addEventListener("repair.completed", (event) => {
            if (!acceptEvent(event)) return;
            const payload = JSON.parse(event.data) as RunEventPayload & { files?: GeneratedFile[] };
            if (payload.files) setFiles(payload.files);
            setRunStatus("Repair Agent 已生成补丁");
        });
        source.addEventListener("run.completed", (event) => {
            if (!acceptEvent(event)) return;
            const payload = JSON.parse(event.data) as RunEventPayload;
            setSnapshotId(payload.snapshotId);
            setRunStatus("运行完成");
            loadProjectState()
                .catch(() => setError("快照已创建，但文件加载失败"));
            setRunId(undefined);
            source.close();
        });
        source.addEventListener("run.failed", (event) => {
            if (!acceptEvent(event)) return;
            const payload = JSON.parse(event.data) as RunEventPayload;
            setError(payload.message ?? "Agent Run 失败");
            setRunStatus("运行失败");
            loadProjectState().catch(() => undefined);
            source.close();
        });
        source.addEventListener("run.cancelled", (event) => {
            if (!acceptEvent(event)) return;
            setRunStatus("运行已取消");
            loadProjectState().catch(() => undefined);
            setRunId(undefined);
            source.close();
        });
        source.onerror = () => {
            if (source.readyState === EventSource.CLOSED) return;
            setRunStatus("正在重新连接事件流");
        };
        return () => source.close();
    }, [loadProjectState, runId]);

    useEffect(() => {
        if (!selectedSnapshotId) return;
        let cancelled = false;
        fetch(`/api/projects/${project.id}/snapshots/${selectedSnapshotId}/shares`)
            .then(async (response) => {
                const body = await response.json() as { shares?: ShareView[]; error?: string };
                if (!response.ok) throw new Error(body.error ?? "无法读取分享状态");
                if (!cancelled) setShares(body.shares ?? []);
            })
            .catch((reason: Error) => {
                if (!cancelled) setShareMessage(reason.message);
            });
        return () => { cancelled = true; };
    }, [project.id, selectedSnapshotId]);

    const handlePreviewStatus = useCallback((status: string) => setPreviewStatus(status), []);
    const handleValidation = useCallback((result: { valid: boolean; stage: "compile"; diagnostics: Array<{ severity: "error"; message: string }> }) => {
        if (!runId) return;
        fetch(`/api/runs/${runId}/validation`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(result)
        }).catch(() => setError("无法提交 Sandpack 验证结果"));
    }, [runId]);
    const cancelRun = useCallback(() => {
        if (!runId) return;
        fetch(`/api/runs/${runId}/cancel`, { method: "POST" }).catch(() => setError("取消 Run 失败"));
    }, [runId]);
    const submitIteration = useCallback(() => {
        const request = iterationRequest.trim();
        if (!request || runId) return;
        setIterationRequest("");
        startRun(request).catch((reason: Error) => setError(reason.message));
    }, [iterationRequest, runId, startRun]);
    const selectSnapshot = useCallback((snapshot: SnapshotView) => {
        if (runId) return;
        setSelectedSnapshotId(snapshot.id);
        setFiles(snapshot.files);
        setSelectedChangePath(undefined);
        setTextDiff(undefined);
        setPreviewStatus(snapshot.isCurrent ? "当前版本" : `正在预览 v${snapshot.versionNumber}`);
    }, [runId]);
    const loadTextDiff = useCallback(async (path: string) => {
        if (!selectedSnapshotId) return;
        setSelectedChangePath(path);
        setDiffLoading(true);
        setTextDiff(undefined);
        try {
            const response = await fetch(`/api/projects/${project.id}/snapshots/${selectedSnapshotId}/diff?path=${encodeURIComponent(path)}`);
            const body = await response.json() as { diff?: string; original?: string; modified?: string; truncated?: boolean; reason?: string; error?: string };
            if (!response.ok) throw new Error(body.error ?? "无法读取文件差异");
            setTextDiff({ diff: body.diff ?? "", original: body.original ?? "", modified: body.modified ?? "", truncated: Boolean(body.truncated), reason: body.reason });
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "无法读取文件差异");
        } finally {
            setDiffLoading(false);
        }
    }, [project.id, selectedSnapshotId]);
    const restoreSnapshot = useCallback(async () => {
        if (!selectedSnapshotId || runId) return;
        const selected = snapshots.find((item) => item.id === selectedSnapshotId);
        if (!selected || selected.isCurrent) return;
        const response = await fetch(`/api/projects/${project.id}/snapshots/${selected.id}/restore`, { method: "POST" });
        if (!response.ok) {
            const body = await response.json() as { error?: string };
            throw new Error(body.error ?? "恢复失败");
        }
        await loadProjectState();
        setRunStatus(`已将 v${selected.versionNumber} 恢复为新版本`);
    }, [loadProjectState, project.id, runId, selectedSnapshotId, snapshots]);
    const exportSnapshot = useCallback(async () => {
        if (!selectedSnapshotId || exportingSnapshotId) return;
        const selected = snapshots.find((item) => item.id === selectedSnapshotId);
        if (!selected) return;
        setExportingSnapshotId(selected.id);
        setExportMessage("正在生成 ZIP…");
        try {
            const response = await fetch(`/api/projects/${project.id}/snapshots/${selected.id}/export`);
            if (!response.ok) {
                const body = await response.json() as { error?: string };
                throw new Error(body.error ?? "导出失败");
            }
            const url = URL.createObjectURL(await response.blob());
            const link = document.createElement("a");
            link.href = url;
            link.download = `atoms-demo-v${selected.versionNumber}.zip`;
            link.click();
            URL.revokeObjectURL(url);
            setExportMessage(`v${selected.versionNumber} 已导出`);
        } catch (reason) {
            const message = reason instanceof Error ? reason.message : "导出失败";
            setError(message);
            setExportMessage(message);
        } finally {
            setExportingSnapshotId(undefined);
        }
    }, [exportingSnapshotId, project.id, selectedSnapshotId, snapshots]);
    const createShare = useCallback(async () => {
        if (!selectedSnapshotId || shareLoading) return;
        setShareLoading(true);
        setShareMessage("正在创建公开链接…");
        try {
            const response = await fetch(`/api/projects/${project.id}/snapshots/${selectedSnapshotId}/shares`, { method: "POST" });
            const body = await response.json() as { share?: ShareView; error?: string };
            if (!response.ok || !body.share) throw new Error(body.error ?? "创建分享失败");
            setShares((current) => [body.share!, ...current.filter((item) => item.id !== body.share!.id)]);
            setShareMessage("公开链接已创建");
        } catch (reason) {
            const message = reason instanceof Error ? reason.message : "创建分享失败";
            setError(message);
            setShareMessage(message);
        } finally {
            setShareLoading(false);
        }
    }, [project.id, selectedSnapshotId, shareLoading]);
    const copyShare = useCallback(async (url: string) => {
        try {
            await navigator.clipboard.writeText(url);
            setShareMessage("公开链接已复制");
        } catch {
            setShareMessage("复制失败，请打开链接后从地址栏复制");
        }
    }, []);
    const revokeShare = useCallback(async (shareId: string) => {
        setShareLoading(true);
        try {
            const response = await fetch(`/api/projects/${project.id}/shares/${shareId}`, { method: "DELETE" });
            const body = await response.json() as { error?: string };
            if (!response.ok) throw new Error(body.error ?? "撤销分享失败");
            setShares((current) => current.map((item) => item.id === shareId ? { ...item, revokedAt: new Date().toISOString() } : item));
            setShareMessage("公开链接已撤销");
        } catch (reason) {
            const message = reason instanceof Error ? reason.message : "撤销分享失败";
            setError(message);
            setShareMessage(message);
        } finally {
            setShareLoading(false);
        }
    }, [project.id]);

    return (
        <main className={`workspace-shell mobile-view-${mobileWorkspaceView}`}>
            <header className="workspace-header">
                <Link className="brand" href="/"><span className="atom-mark" aria-hidden="true" />Atoms Demo</Link>
                <div><strong>{project.name}</strong><small>{mode === "team" ? "开发团队" : "工程师模式"}</small></div>
                <div className="workspace-header-controls">
                    <span className="run-state" role="status" aria-live="polite"><i className={error ? "failed" : ""} />{runStatus}</span>
                    {collaborationEnabled ? <><div className="mobile-workspace-switch" aria-label="手机工作区视图"><button className={mobileWorkspaceView === "conversation" ? "active" : ""} onClick={() => setMobileWorkspaceView("conversation")}>会话</button><button className={mobileWorkspaceView === "app" ? "active" : ""} onClick={() => setMobileWorkspaceView("app")}>应用</button></div><button className="details-toggle" aria-expanded={detailsOpen} onClick={() => setDetailsOpen((current) => !current)}>{detailsOpen ? "收起详情" : "项目详情"}</button></> : null}
                </div>
            </header>
            <section className={`workspace-grid${collaborationEnabled ? " collaboration-workspace" : ""}${!detailsOpen ? " details-collapsed" : ""}`}>
                {collaborationEnabled && initialCollaboration ? <CollaborationPanel
                    projectId={project.id}
                    initial={initialCollaboration}
                    mode={mode}
                    autoStart={!hasSnapshot && !initialRun}
                    activeRunId={runId}
                    onRunStarted={(nextRunId) => { setRunId(nextRunId); setRunStatus(mode === "team" ? "Mike 正在制定开发计划" : "Alex 正在实现需求"); }}
                    onCancelRun={cancelRun}
                    onOpenArtifact={(artifactId) => { setSelectedArtifactId(artifactId); setActiveView("artifacts"); }}
                    onOpenCode={(path) => { setSelectedCodePath(path); setActiveView("code"); }}
                    onOpenChanges={() => setActiveView("changes")}
                    onOpenPreview={() => setActiveView("preview")}
                /> : <aside className="agent-rail">
                    <span className="eyebrow">Agent Run</span>
                    <div className="agent-sequence">
                        {agents.map((agent, index) => (
                            <article className={`agent-step ${agent.status}`} key={agent.name}>
                                <span>{agent.status === "completed" ? "✓" : String(index + 1).padStart(2, "0")}</span>
                                <div><strong>{agentLabels[agent.name].title}</strong><p>{agentLabels[agent.name].detail}</p></div>
                            </article>
                        ))}
                    </div>
                    <div className="run-identity">
                        <span>RUN ID</span><code>{runId ?? "当前项目无活动 Run"}</code>
                        {runMeta.provider ? <><span>MODEL</span><code>{runMeta.provider} / {runMeta.model}</code></> : null}
                        {runMeta.elapsedMs !== undefined ? <><span>耗时</span><code>{(runMeta.elapsedMs / 1000).toFixed(1)} 秒</code></> : null}
                        {runMeta.inputTokens !== undefined || runMeta.outputTokens !== undefined ? <><span>TOKEN</span><code>{runMeta.inputTokens ?? "—"} 输入 / {runMeta.outputTokens ?? "—"} 输出</code></> : null}
                        {runId && !snapshotId && !error ? <button onClick={cancelRun}>取消运行</button> : null}
                    </div>
                </aside>}
                <section className="workspace-canvas">
                    {error ? <div className="workspace-error-banner" role="alert">{error}</div> : null}
                    <nav>
                        <button aria-pressed={activeView === "preview"} className={activeView === "preview" ? "active" : ""} onClick={() => setActiveView("preview")}>预览</button>
                        <button aria-pressed={activeView === "code"} className={activeView === "code" ? "active" : ""} onClick={() => setActiveView("code")}>代码</button>
                        <button aria-pressed={activeView === "changes"} className={activeView === "changes" ? "active" : ""} onClick={() => setActiveView("changes")}>变更</button>
                        <button aria-pressed={activeView === "artifacts"} className={activeView === "artifacts" ? "active" : ""} onClick={() => setActiveView("artifacts")}>产物</button>
                        {activeView === "preview" ? <div className="device-switch">
                            <button aria-pressed={viewport === "desktop"} className={viewport === "desktop" ? "active" : ""} onClick={() => setViewport("desktop")}>桌面</button>
                            <button aria-pressed={viewport === "tablet"} className={viewport === "tablet" ? "active" : ""} onClick={() => setViewport("tablet")}>平板</button>
                            <button aria-pressed={viewport === "mobile"} className={viewport === "mobile" ? "active" : ""} onClick={() => setViewport("mobile")}>手机</button>
                            <button onClick={() => setPreviewRevision((current) => current + 1)}>刷新</button>
                            {selectedSnapshotId ? <a href={`/projects/${project.id}/preview/${selectedSnapshotId}`} target="_blank" rel="noreferrer">新窗口</a> : null}
                        </div> : null}
                    </nav>
                    {activeView === "changes" ? (
                        <div className="snapshot-diff-view">
                            <div className="snapshot-change-list" aria-label="版本文件变更">
                                {(snapshots.find((item) => item.id === selectedSnapshotId)?.changes ?? []).map((change) => (
                                    <button className={selectedChangePath === change.path ? "active" : ""} key={change.path} onClick={() => loadTextDiff(change.path)}>
                                        <span className={`change-badge ${change.status}`}>{changeStatusLabels[change.status]}</span>
                                        <code>{change.path}</code>
                                    </button>
                                ))}
                                {(snapshots.find((item) => item.id === selectedSnapshotId)?.changes.length ?? 0) === 0 ? <p>该版本与父版本文件一致。</p> : null}
                            </div>
                            <div className="text-diff-panel">
                                {diffLoading ? <p>正在生成文本差异…</p> : textDiff ? (
                                    <>
                                        {textDiff.reason ? <p className="diff-note">{textDiff.reason}</p> : null}
                                        {textDiff.diff && selectedChangePath ? <MonacoDiffViewer path={selectedChangePath} original={textDiff.original} modified={textDiff.modified} /> : <p>此文件不提供文本差异。</p>}
                                    </>
                                ) : <p>选择一个变更文件，查看与父版本之间的文本差异。</p>}
                            </div>
                        </div>
                    ) : files.length && activeView !== "artifacts" ? (
                        <div className="sandpack-stage"><SandpackWorkspace key={`${previewRevision}:${files.map((file) => `${file.path}:${file.content}`).join("|")}`} files={files} view={activeView} viewport={viewport} selectedFilePath={selectedCodePath} onStatus={handlePreviewStatus} onValidation={runId ? handleValidation : undefined} /></div>
                    ) : activeView === "artifacts" && artifacts.length ? (
                        <div className="artifact-viewer">
                            <div className="artifact-index">
                                {artifacts.map((artifact) => <button className={selectedArtifactId === artifact.id ? "active" : ""} key={artifact.id} onClick={() => setSelectedArtifactId(artifact.id)}><span>{artifactLabels[artifact.kind] ?? artifact.kind}</span><small>{artifact.agent}{artifact.createdAt ? ` · ${new Date(artifact.createdAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}` : ""}</small></button>)}
                            </div>
                            <div className="artifact-content"><ArtifactContent kind={artifacts.find((artifact) => artifact.id === selectedArtifactId)?.kind ?? ""} content={artifacts.find((artifact) => artifact.id === selectedArtifactId)?.content ?? {}} /></div>
                        </div>
                    ) : <div className="empty-canvas">
                        <span>{snapshotId || hasSnapshot ? "SNAPSHOT READY" : "BUILD IN PROGRESS"}</span>
                        <h1>{activeView === "artifacts" ? "Agent 产物已经持久化。" : "Agent 正在把需求变成文件。"}</h1>
                        <p>{activeView === "artifacts" ? "运行完成后，可在这里查看产品规格、架构、诊断与修复证据。" : "每个步骤的结果都会持久化为可检查的 Artifact。"}</p>
                        {error ? <div className="workspace-error">{error}</div> : null}
                    </div>}
                    {!collaborationEnabled ? <div className="iteration-composer">
                        <label htmlFor="iteration-request" role="status" aria-live="polite">{files.length ? previewStatus : "等待首个预览"}</label>
                        <textarea id="iteration-request" value={iterationRequest} onChange={(event) => setIterationRequest(event.target.value)} placeholder="例如：添加统计区域，并将整体视觉改为温暖的杂志风格…" disabled={!files.length || Boolean(runId)} />
                        <small>剩余体验点 {usage.remainingCredits} / {usage.grantedCredits} · 本模式 {mode === "team" ? usage.teamRunCost : usage.quickRunCost} 点</small>
                        <button onClick={submitIteration} disabled={!iterationRequest.trim() || Boolean(runId) || !usage.runsEnabled || !usage.configurationValid || usage.systemBusy || usage.dailyBudgetExhausted || usage.remainingCredits < (mode === "team" ? usage.teamRunCost : usage.quickRunCost)}>开始迭代 ↗</button>
                    </div> : null}
                </section>
                <aside className="artifact-rail">
                    <span className="eyebrow">当前需求</span>
                    <p>{project.initialPrompt}</p>
                    <span className="eyebrow">运行产物</span>
                    {agents.map((agent) => (
                        <div className="artifact-row" key={agent.name}>
                            <span>{agentLabels[agent.name].title}</span>
                            <strong>{agent.artifactId ? "已保存" : agent.status === "running" ? "生成中" : "等待"}</strong>
                        </div>
                    ))}
                    <div className="version-heading"><span className="eyebrow">版本历史</span><strong>{snapshots.length}</strong></div>
                    <div className="version-list">
                        {snapshots.map((snapshot) => (
                            <button className={selectedSnapshotId === snapshot.id ? "active" : ""} key={snapshot.id} onClick={() => selectSnapshot(snapshot)}>
                                <span>v{snapshot.versionNumber}{snapshot.isCurrent ? " · 当前" : ""}</span>
                                <strong>{snapshot.summary}</strong>
                                <em>{sourceTypeLabels[snapshot.sourceType]} · {snapshot.changes.length} 个文件变化</em>
                                <small>{new Date(snapshot.createdAt).toLocaleString("zh-CN")}</small>
                            </button>
                        ))}
                    </div>
                    {snapshots.some((item) => item.id === selectedSnapshotId && !item.isCurrent) ? <button className="restore-version" onClick={() => restoreSnapshot().catch((reason: Error) => setError(reason.message))}>恢复为新版本</button> : null}
                    {selectedSnapshotId ? <button className="export-version" onClick={exportSnapshot} disabled={Boolean(exportingSnapshotId)}>{exportingSnapshotId ? "正在生成 ZIP…" : "导出所选版本 ZIP"}</button> : null}
                    {exportMessage ? <p className="delivery-status" role="status">{exportMessage}</p> : null}
                    {selectedSnapshotId ? <div className="share-controls">
                        {shares.some((item) => !item.revokedAt) ? <span>公开分享已启用</span> : <button onClick={createShare} disabled={shareLoading}>{shareLoading ? "处理中…" : "创建公开分享"}</button>}
                        {shares.filter((item) => !item.revokedAt).map((share) => <div className="share-row" key={share.id}>
                            <a href={share.url} target="_blank" rel="noreferrer">打开公开页</a>
                            <button onClick={() => copyShare(share.url)}>复制</button>
                            <button onClick={() => revokeShare(share.id)}>撤销</button>
                        </div>)}
                    </div> : null}
                    {shareMessage ? <p className="delivery-status" role="status">{shareMessage}</p> : null}
                </aside>
            </section>
        </main>
    );
}

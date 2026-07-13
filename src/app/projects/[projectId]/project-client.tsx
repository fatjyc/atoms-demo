"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { SandpackWorkspace, type GeneratedFile } from "./sandpack-workspace";

type AgentName = "planner" | "architect" | "builder" | "qa";
type AgentStatus = "queued" | "running" | "completed" | "failed";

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
    createdAt: string;
    isCurrent: boolean;
    files: GeneratedFile[];
}

interface ArtifactView {
    id: string;
    kind: string;
    agent: string;
    content: unknown;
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

export function ProjectClient({ project, mode, initialFiles, initialSnapshots, initialArtifacts }: { project: { id: string; name: string; initialPrompt: string }; mode: "quick" | "team"; initialFiles: GeneratedFile[]; initialSnapshots: SnapshotView[]; initialArtifacts: ArtifactView[] }) {
    const started = useRef(false);
    const hasSnapshot = initialFiles.length > 0;
    const [runId, setRunId] = useState<string>();
    const [runStatus, setRunStatus] = useState(hasSnapshot ? "已完成" : "准备运行");
    const [snapshotId, setSnapshotId] = useState<string>();
    const [error, setError] = useState("");
    const [files, setFiles] = useState(initialFiles);
    const [activeView, setActiveView] = useState<"preview" | "code" | "artifacts">("preview");
    const [previewStatus, setPreviewStatus] = useState(hasSnapshot ? "正在加载预览" : "等待生成文件");
    const [snapshots, setSnapshots] = useState(initialSnapshots);
    const [selectedSnapshotId, setSelectedSnapshotId] = useState<string | undefined>(initialSnapshots.find((item) => item.isCurrent)?.id);
    const [iterationRequest, setIterationRequest] = useState("");
    const [artifacts, setArtifacts] = useState(initialArtifacts);
    const [selectedArtifactId, setSelectedArtifactId] = useState<string | undefined>(initialArtifacts[0]?.id);
    const [viewport, setViewport] = useState<"desktop" | "tablet" | "mobile">("desktop");
    const [runMeta, setRunMeta] = useState<{ provider?: string; model?: string }>({});
    const [agents, setAgents] = useState<AgentState[]>(() =>
        (mode === "team" ? ["planner", "architect", "builder", "qa"] : ["builder", "qa"]).map((name) => ({
            name: name as AgentName,
            status: initialArtifacts.some((artifact) => artifact.agent === name) ? "completed" : "queued"
        }))
    );

    const resetAgents = useCallback(() => {
        setAgents((mode === "team" ? ["planner", "architect", "builder", "qa"] : ["builder", "qa"]).map((name) => ({ name: name as AgentName, status: "queued" })));
    }, [mode]);

    const loadProjectState = useCallback(async () => {
        const response = await fetch(`/api/projects/${project.id}`);
        const body = await response.json() as { snapshot?: { id: string; files?: GeneratedFile[] }; snapshots?: SnapshotView[]; artifacts?: ArtifactView[] };
        setFiles(body.snapshot?.files ?? []);
        setSnapshots(body.snapshots ?? []);
        setSelectedSnapshotId(body.snapshot?.id);
        setArtifacts(body.artifacts ?? []);
        setSelectedArtifactId(body.artifacts?.[0]?.id);
    }, [project.id]);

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
        if (!response.ok || !body.runId) throw new Error(body.error ?? "无法启动 Agent Run");
        setRunId(body.runId);
    }, [mode, project.id, resetAgents]);

    useEffect(() => {
        if (hasSnapshot || started.current) return;
        started.current = true;
        startRun()
            .catch((reason: Error) => setError(reason.message));
    }, [hasSnapshot, startRun]);

    useEffect(() => {
        if (!runId) return;
        const source = new EventSource(`/api/runs/${runId}/events`);
        source.addEventListener("run.started", (event) => {
            const payload = JSON.parse(event.data) as RunEventPayload;
            setRunMeta({ provider: payload.provider, model: payload.model });
            setRunStatus("Agent 团队运行中");
        });
        source.addEventListener("step.started", (event) => {
            const payload = JSON.parse(event.data) as RunEventPayload;
            setAgents((current) => current.map((agent) => agent.name === payload.agent ? { ...agent, id: payload.stepId, status: "running" } : agent));
        });
        source.addEventListener("step.completed", (event) => {
            const payload = JSON.parse(event.data) as RunEventPayload;
            setAgents((current) => current.map((agent) => agent.name === payload.agent ? { ...agent, artifactId: payload.artifactId, status: "completed" } : agent));
        });
        source.addEventListener("validation.requested", (event) => {
            const payload = JSON.parse(event.data) as RunEventPayload & { files?: GeneratedFile[]; attempt?: number };
            if (payload.files) setFiles(payload.files);
            setRunStatus(payload.attempt ? `正在验证修复版本 ${payload.attempt}` : "正在验证生成应用");
        });
        source.addEventListener("repair.completed", (event) => {
            const payload = JSON.parse(event.data) as RunEventPayload & { files?: GeneratedFile[] };
            if (payload.files) setFiles(payload.files);
            setRunStatus("Repair Agent 已生成补丁");
        });
        source.addEventListener("run.completed", (event) => {
            const payload = JSON.parse(event.data) as RunEventPayload;
            setSnapshotId(payload.snapshotId);
            setRunStatus("运行完成");
            loadProjectState()
                .catch(() => setError("快照已创建，但文件加载失败"));
            setRunId(undefined);
            source.close();
        });
        source.addEventListener("run.failed", (event) => {
            const payload = JSON.parse(event.data) as RunEventPayload;
            setError(payload.message ?? "Agent Run 失败");
            setRunStatus("运行失败");
            source.close();
        });
        source.addEventListener("run.cancelled", () => {
            setRunStatus("运行已取消");
            source.close();
        });
        source.onerror = () => {
            if (source.readyState === EventSource.CLOSED) return;
            setRunStatus("正在重新连接事件流");
        };
        return () => source.close();
    }, [loadProjectState, runId]);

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
        setPreviewStatus(snapshot.isCurrent ? "当前版本" : `正在预览 v${snapshot.versionNumber}`);
    }, [runId]);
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

    return (
        <main className="workspace-shell">
            <header className="workspace-header">
                <Link className="brand" href="/"><span className="atom-mark" aria-hidden="true" />Atoms Demo</Link>
                <div><strong>{project.name}</strong><small>{mode === "team" ? "团队模式" : "快速模式"}</small></div>
                <span className="run-state"><i className={error ? "failed" : ""} />{runStatus}</span>
            </header>
            <section className="workspace-grid">
                <aside className="agent-rail">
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
                        {runId && !snapshotId && !error ? <button onClick={cancelRun}>取消运行</button> : null}
                    </div>
                </aside>
                <section className="workspace-canvas">
                    <nav>
                        <button className={activeView === "preview" ? "active" : ""} onClick={() => setActiveView("preview")}>预览</button>
                        <button className={activeView === "code" ? "active" : ""} onClick={() => setActiveView("code")}>代码</button>
                        <button className={activeView === "artifacts" ? "active" : ""} onClick={() => setActiveView("artifacts")}>产物</button>
                        {activeView === "preview" ? <div className="device-switch">
                            <button className={viewport === "desktop" ? "active" : ""} onClick={() => setViewport("desktop")}>桌面</button>
                            <button className={viewport === "tablet" ? "active" : ""} onClick={() => setViewport("tablet")}>平板</button>
                            <button className={viewport === "mobile" ? "active" : ""} onClick={() => setViewport("mobile")}>手机</button>
                        </div> : null}
                    </nav>
                    {files.length && activeView !== "artifacts" ? (
                        <div className="sandpack-stage"><SandpackWorkspace key={files.map((file) => `${file.path}:${file.content}`).join("|")} files={files} view={activeView} viewport={viewport} onStatus={handlePreviewStatus} onValidation={runId ? handleValidation : undefined} /></div>
                    ) : activeView === "artifacts" && artifacts.length ? (
                        <div className="artifact-viewer">
                            <div className="artifact-index">
                                {artifacts.map((artifact) => <button className={selectedArtifactId === artifact.id ? "active" : ""} key={artifact.id} onClick={() => setSelectedArtifactId(artifact.id)}><span>{artifactLabels[artifact.kind] ?? artifact.kind}</span><small>{artifact.agent}</small></button>)}
                            </div>
                            <pre>{JSON.stringify(artifacts.find((artifact) => artifact.id === selectedArtifactId)?.content ?? {}, null, 2)}</pre>
                        </div>
                    ) : <div className="empty-canvas">
                        <span>{snapshotId || hasSnapshot ? "SNAPSHOT READY" : "BUILD IN PROGRESS"}</span>
                        <h1>{activeView === "artifacts" ? "Agent 产物已经持久化。" : "Agent 正在把需求变成文件。"}</h1>
                        <p>{activeView === "artifacts" ? "右侧展示当前步骤状态，下一步将提供完整结构化内容查看器。" : "每个步骤的结果都会持久化为可检查的 Artifact。"}</p>
                        {error ? <div className="workspace-error">{error}</div> : null}
                    </div>}
                    <div className="iteration-composer">
                        <label htmlFor="iteration-request">{files.length ? previewStatus : "等待首个预览"}</label>
                        <textarea id="iteration-request" value={iterationRequest} onChange={(event) => setIterationRequest(event.target.value)} placeholder="例如：添加统计区域，并将整体视觉改为温暖的杂志风格…" disabled={!files.length || Boolean(runId)} />
                        <button onClick={submitIteration} disabled={!iterationRequest.trim() || Boolean(runId)}>开始迭代 ↗</button>
                    </div>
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
                                <small>{new Date(snapshot.createdAt).toLocaleString("zh-CN")}</small>
                            </button>
                        ))}
                    </div>
                    {snapshots.some((item) => item.id === selectedSnapshotId && !item.isCurrent) ? <button className="restore-version" onClick={() => restoreSnapshot().catch((reason: Error) => setError(reason.message))}>恢复为新版本</button> : null}
                </aside>
            </section>
        </main>
    );
}

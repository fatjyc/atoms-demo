"use client";

import { useState } from "react";
import { SandpackWorkspace, type GeneratedFile } from "@/app/projects/[projectId]/sandpack-workspace";

export function PublicShareClient({ projectName, snapshot }: { projectName: string; snapshot: { versionNumber: number; summary: string; sourceType: string; files: GeneratedFile[] } }) {
    const [viewport, setViewport] = useState<"desktop" | "tablet" | "mobile">("desktop");
    const [revision, setRevision] = useState(0);
    const [status, setStatus] = useState("正在加载公开预览");
    return (
        <main className="standalone-preview public-share-preview">
            <header>
                <div><strong>{projectName}</strong><small>公开快照 v{snapshot.versionNumber} · {snapshot.summary}</small></div>
                <span role="status" aria-live="polite">{status}</span>
                <nav aria-label="公开预览工具">
                    <button aria-pressed={viewport === "desktop"} className={viewport === "desktop" ? "active" : ""} onClick={() => setViewport("desktop")}>桌面</button>
                    <button aria-pressed={viewport === "tablet"} className={viewport === "tablet" ? "active" : ""} onClick={() => setViewport("tablet")}>平板</button>
                    <button aria-pressed={viewport === "mobile"} className={viewport === "mobile" ? "active" : ""} onClick={() => setViewport("mobile")}>手机</button>
                    <button onClick={() => setRevision((current) => current + 1)}>刷新</button>
                </nav>
            </header>
            <section><SandpackWorkspace key={revision} files={snapshot.files} view="preview" viewport={viewport} onStatus={setStatus} /></section>
        </main>
    );
}

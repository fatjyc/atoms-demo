"use client";

import { useState } from "react";
import { SandpackWorkspace, type GeneratedFile } from "../../sandpack-workspace";

export function StandalonePreviewClient({ projectName, versionNumber, files }: { projectName: string; versionNumber: number; files: GeneratedFile[] }) {
    const [viewport, setViewport] = useState<"desktop" | "tablet" | "mobile">("desktop");
    const [revision, setRevision] = useState(0);
    const [status, setStatus] = useState("正在加载预览");

    return (
        <main className="standalone-preview">
            <header>
                <div><strong>{projectName}</strong><small>版本 v{versionNumber}</small></div>
                <span role="status" aria-live="polite">{status}</span>
                <nav aria-label="预览工具">
                    <button aria-pressed={viewport === "desktop"} className={viewport === "desktop" ? "active" : ""} onClick={() => setViewport("desktop")}>桌面</button>
                    <button aria-pressed={viewport === "tablet"} className={viewport === "tablet" ? "active" : ""} onClick={() => setViewport("tablet")}>平板</button>
                    <button aria-pressed={viewport === "mobile"} className={viewport === "mobile" ? "active" : ""} onClick={() => setViewport("mobile")}>手机</button>
                    <button onClick={() => setRevision((current) => current + 1)}>刷新</button>
                </nav>
            </header>
            <section>
                <SandpackWorkspace key={revision} files={files} view="preview" viewport={viewport} onStatus={setStatus} />
            </section>
        </main>
    );
}

"use client";

import { SandpackLayout, SandpackPreview, SandpackProvider, useSandpack } from "@codesandbox/sandpack-react";
import dynamic from "next/dynamic";
import { useEffect, useRef } from "react";

const MonacoCodeWorkspace = dynamic(() => import("./monaco-viewers").then((module) => module.MonacoCodeWorkspace), {
    ssr: false,
    loading: () => <div className="monaco-loading">正在加载代码编辑器…</div>
});

export interface GeneratedFile {
    path: string;
    content: string;
}

function DiagnosticsObserver({ onStatus, onValidation }: { onStatus: (status: string) => void; onValidation?: (result: { valid: boolean; stage: "compile"; diagnostics: Array<{ severity: "error"; message: string }> }) => void }) {
    const { sandpack, listen } = useSandpack();
    const submitted = useRef(false);

    useEffect(() => listen((message) => {
        if (message.type !== "done" || message.compilatonError !== false) return;
        onStatus("预览已就绪");
        if (!submitted.current && onValidation) {
            submitted.current = true;
            onValidation({ valid: true, stage: "compile", diagnostics: [] });
        }
    }), [listen, onStatus, onValidation]);

    useEffect(() => {
        if (sandpack.error) {
            onStatus(`编译错误：${sandpack.error.message}`);
            if (!submitted.current && onValidation) {
                submitted.current = true;
                onValidation({ valid: false, stage: "compile", diagnostics: [{ severity: "error", message: sandpack.error.message }] });
            }
        } else if (sandpack.status === "done") {
            onStatus("预览已就绪");
            if (!submitted.current && onValidation) {
                submitted.current = true;
                onValidation({ valid: true, stage: "compile", diagnostics: [] });
            }
        } else if (sandpack.status === "running") onStatus("正在编译预览");
    }, [onStatus, onValidation, sandpack.error, sandpack.status]);
    return null;
}

export function SandpackWorkspace({ files, view, viewport, selectedFilePath, onStatus, onValidation }: { files: GeneratedFile[]; view: "preview" | "code"; viewport: "desktop" | "tablet" | "mobile"; selectedFilePath?: string; onStatus: (status: string) => void; onValidation?: (result: { valid: boolean; stage: "compile"; diagnostics: Array<{ severity: "error"; message: string }> }) => void }) {
    const sandpackFiles = Object.fromEntries(files.map((file) => [file.path, { code: file.content, readOnly: true }]));
    return (
        <SandpackProvider
            template="react-ts"
            files={sandpackFiles}
            options={{ activeFile: files.some((file) => file.path === "/App.tsx") ? "/App.tsx" : files[0]?.path, visibleFiles: files.map((file) => file.path), recompileMode: "delayed", recompileDelay: 400 }}
            customSetup={{ dependencies: {} }}
        >
            <DiagnosticsObserver onStatus={onStatus} onValidation={onValidation} />
            <div className={`sandpack-viewport ${view === "preview" ? viewport : "desktop"}`}>
                {view === "preview" ? (
                    <SandpackLayout className="atoms-sandpack">
                        <SandpackPreview showOpenInCodeSandbox={false} showRefreshButton />
                    </SandpackLayout>
                ) : (
                    <MonacoCodeWorkspace key={selectedFilePath ?? "default"} files={files} initialPath={selectedFilePath} />
                )}
            </div>
        </SandpackProvider>
    );
}

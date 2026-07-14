"use client";

import { SandpackCodeEditor, SandpackLayout, SandpackPreview, SandpackProvider, useSandpack } from "@codesandbox/sandpack-react";
import { useEffect, useRef } from "react";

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

function CodeWorkspace({ files }: { files: GeneratedFile[] }) {
    const { sandpack } = useSandpack();
    return (
        <div className="generated-code-workspace">
            <aside className="generated-file-list" aria-label="生成文件列表">
                {files.map((file) => (
                    <button
                        type="button"
                        className={sandpack.activeFile === file.path ? "active" : ""}
                        key={file.path}
                        onClick={() => sandpack.setActiveFile(file.path)}
                    >
                        {file.path}
                    </button>
                ))}
            </aside>
            <SandpackLayout className="atoms-sandpack atoms-code-editor">
                <SandpackCodeEditor showLineNumbers wrapContent readOnly />
            </SandpackLayout>
        </div>
    );
}

export function SandpackWorkspace({ files, view, viewport, onStatus, onValidation }: { files: GeneratedFile[]; view: "preview" | "code"; viewport: "desktop" | "tablet" | "mobile"; onStatus: (status: string) => void; onValidation?: (result: { valid: boolean; stage: "compile"; diagnostics: Array<{ severity: "error"; message: string }> }) => void }) {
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
                    <CodeWorkspace files={files} />
                )}
            </div>
        </SandpackProvider>
    );
}

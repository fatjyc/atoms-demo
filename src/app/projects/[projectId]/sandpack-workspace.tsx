"use client";

import { SandpackCodeEditor, SandpackLayout, SandpackPreview, SandpackProvider, useSandpack } from "@codesandbox/sandpack-react";
import { useEffect, useRef } from "react";

export interface GeneratedFile {
    path: string;
    content: string;
}

function DiagnosticsObserver({ onStatus, onValidation }: { onStatus: (status: string) => void; onValidation?: (result: { valid: boolean; stage: "compile"; diagnostics: Array<{ severity: "error"; message: string }> }) => void }) {
    const { sandpack } = useSandpack();
    const submitted = useRef(false);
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

export function SandpackWorkspace({ files, view, viewport, onStatus, onValidation }: { files: GeneratedFile[]; view: "preview" | "code"; viewport: "desktop" | "tablet" | "mobile"; onStatus: (status: string) => void; onValidation?: (result: { valid: boolean; stage: "compile"; diagnostics: Array<{ severity: "error"; message: string }> }) => void }) {
    const sandpackFiles = Object.fromEntries(files.map((file) => [file.path, { code: file.content, readOnly: true }]));
    return (
        <SandpackProvider
            template="react-ts"
            files={sandpackFiles}
            options={{ activeFile: files[0]?.path ?? "/App.tsx", visibleFiles: files.map((file) => file.path), recompileMode: "delayed", recompileDelay: 400 }}
            customSetup={{ dependencies: {} }}
        >
            <DiagnosticsObserver onStatus={onStatus} onValidation={onValidation} />
            <div className={`sandpack-viewport ${view === "preview" ? viewport : "desktop"}`}>
                <SandpackLayout className="atoms-sandpack">
                    {view === "preview" ? (
                        <SandpackPreview showOpenInCodeSandbox={false} showRefreshButton />
                    ) : (
                        <SandpackCodeEditor showTabs showLineNumbers wrapContent readOnly />
                    )}
                </SandpackLayout>
            </div>
        </SandpackProvider>
    );
}

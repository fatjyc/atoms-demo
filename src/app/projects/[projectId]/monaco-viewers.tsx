"use client";

import Editor, { DiffEditor, loader, type BeforeMount } from "@monaco-editor/react";
import * as monaco from "monaco-editor";
import { useState } from "react";
import type { GeneratedFile } from "./sandpack-workspace";

loader.config({ monaco });

if (typeof self !== "undefined") {
    self.MonacoEnvironment = {
        getWorker: (_, label) => {
            if (label === "json") return new Worker(new URL("monaco-editor/esm/vs/language/json/json.worker.js", import.meta.url));
            if (label === "css" || label === "scss" || label === "less") return new Worker(new URL("monaco-editor/esm/vs/language/css/css.worker.js", import.meta.url));
            if (label === "html" || label === "handlebars" || label === "razor") return new Worker(new URL("monaco-editor/esm/vs/language/html/html.worker.js", import.meta.url));
            if (label === "typescript" || label === "javascript") return new Worker(new URL("monaco-editor/esm/vs/language/typescript/ts.worker.js", import.meta.url));
            return new Worker(new URL("monaco-editor/esm/vs/editor/editor.worker.js", import.meta.url));
        }
    };
}

const configureMonaco: BeforeMount = (instance) => {
    instance.languages.typescript.typescriptDefaults.setDiagnosticsOptions({
        noSemanticValidation: true,
        noSyntaxValidation: true
    });
    instance.languages.typescript.javascriptDefaults.setDiagnosticsOptions({
        noSemanticValidation: true,
        noSyntaxValidation: true
    });
    instance.editor.defineTheme("atoms-light", {
        base: "vs",
        inherit: true,
        rules: [
            { token: "keyword", foreground: "7157D9" },
            { token: "string", foreground: "2E6FCE" },
            { token: "number", foreground: "A45B2A" },
            { token: "comment", foreground: "77827A", fontStyle: "italic" },
            { token: "type.identifier", foreground: "186C72" }
        ],
        colors: {
            "editor.background": "#FBFBF7",
            "editor.foreground": "#263027",
            "editorLineNumber.foreground": "#A7AEA8",
            "editorLineNumber.activeForeground": "#4D5850",
            "editor.selectionBackground": "#DDE8FF",
            "editor.inactiveSelectionBackground": "#E9EEF8",
            "editor.lineHighlightBackground": "#F3F4EF",
            "editorIndentGuide.background1": "#E5E8E2",
            "editorIndentGuide.activeBackground1": "#C5CBC4",
            "editorGutter.background": "#FBFBF7",
            "editorOverviewRuler.border": "#00000000",
            "minimap.background": "#F5F6F1",
            "diffEditor.insertedTextBackground": "#B7E4C055",
            "diffEditor.removedTextBackground": "#F1B8AE55",
            "diffEditor.insertedLineBackground": "#EAF7EC",
            "diffEditor.removedLineBackground": "#FCECE8"
        }
    });
};

function languageForPath(path: string) {
    if (path.endsWith(".tsx")) return "typescript";
    if (path.endsWith(".ts")) return "typescript";
    if (path.endsWith(".jsx")) return "javascript";
    if (path.endsWith(".js")) return "javascript";
    if (path.endsWith(".css")) return "css";
    if (path.endsWith(".json")) return "json";
    if (path.endsWith(".html")) return "html";
    if (path.endsWith(".md")) return "markdown";
    return "plaintext";
}

const sharedOptions = {
    readOnly: true,
    domReadOnly: true,
    automaticLayout: true,
    contextmenu: false,
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
    fontSize: 13,
    lineHeight: 22,
    lineNumbersMinChars: 3,
    minimap: { enabled: true, maxColumn: 72, renderCharacters: false, scale: 1 },
    overviewRulerBorder: false,
    padding: { top: 16, bottom: 16 },
    renderWhitespace: "selection" as const,
    scrollBeyondLastLine: false,
    smoothScrolling: true,
    wordWrap: "off" as const
};

export function MonacoCodeWorkspace({ files, initialPath }: { files: GeneratedFile[]; initialPath?: string }) {
    const [selectedPath, setSelectedPath] = useState(initialPath && files.some((file) => file.path === initialPath) ? initialPath : files.some((file) => file.path === "/App.tsx") ? "/App.tsx" : files[0]?.path ?? "");

    const selectedFile = files.find((file) => file.path === selectedPath) ?? files[0];

    return (
        <div className="generated-code-workspace">
            <aside className="generated-file-list" aria-label="生成文件列表">
                <span>FILES / {files.length}</span>
                {files.map((file) => (
                    <button
                        type="button"
                        className={selectedFile?.path === file.path ? "active" : ""}
                        key={file.path}
                        onClick={() => setSelectedPath(file.path)}
                    >
                        {file.path}
                    </button>
                ))}
            </aside>
            <section className="monaco-editor-shell" aria-label={`只读源码 ${selectedFile?.path ?? ""}`}>
                <header><code>{selectedFile?.path}</code><span>{languageForPath(selectedFile?.path ?? "")} · 只读</span></header>
                <div className="monaco-code-editor" data-testid="monaco-code-editor">
                    {selectedFile ? <Editor
                        beforeMount={configureMonaco}
                        language={languageForPath(selectedFile.path)}
                        path={`snapshot:${selectedFile.path}`}
                        value={selectedFile.content}
                        theme="atoms-light"
                        options={sharedOptions}
                        loading={<div className="monaco-loading">正在加载代码编辑器…</div>}
                    /> : null}
                </div>
            </section>
        </div>
    );
}

export function MonacoDiffViewer({ path, original, modified }: { path: string; original: string; modified: string }) {
    const language = languageForPath(path);
    return (
        <div className="monaco-diff-editor" data-testid="monaco-diff-editor">
            <DiffEditor
                beforeMount={configureMonaco}
                original={original}
                modified={modified}
                originalLanguage={language}
                modifiedLanguage={language}
                originalModelPath={`snapshot-parent:${path}`}
                modifiedModelPath={`snapshot-current:${path}`}
                theme="atoms-light"
                options={{
                    ...sharedOptions,
                    diffAlgorithm: "advanced",
                    enableSplitViewResizing: true,
                    renderIndicators: true,
                    renderSideBySide: true,
                    renderSideBySideInlineBreakpoint: 760,
                    useInlineViewWhenSpaceIsLimited: true
                }}
                loading={<div className="monaco-loading">正在加载差异编辑器…</div>}
            />
        </div>
    );
}

import { describe, expect, test } from "vitest";
import { FileProtocolError, parseStoredFiles, validateGeneratedFileSet, validatePatchSetAgainstFiles } from "../src/server/agents/file-protocol";

const validFileSet = {
    files: [
        {
            path: "/App.tsx",
            content: 'import { useState } from "react";\nexport default function App(){const [done,setDone]=useState(false);return <button onClick={()=>setDone(!done)}>{done ? "完成" : "待办"}</button>}'
        },
        { path: "/styles.css", content: "button{padding:12px}" }
    ],
    entryFile: "/App.tsx",
    changedFiles: ["/App.tsx", "/styles.css"],
    implementationSummary: "有效应用"
};

describe("生成文件协议", () => {
    test("接受路径规范且具有真实交互的文件集", () => {
        expect(validateGeneratedFileSet(validFileSet)).toBe(validFileSet);
        expect(parseStoredFiles(JSON.stringify(validFileSet.files))).toEqual(validFileSet.files);
    });

    test.each([
        ["路径穿越", { ...validFileSet, files: [{ path: "/src/../secret.ts", content: "export {}" }, ...validFileSet.files] }],
        ["不支持文件", { ...validFileSet, files: [...validFileSet.files, { path: "/asset.png", content: "binary" }] }],
        ["缺少入口", { ...validFileSet, files: validFileSet.files.filter((file) => file.path !== "/App.tsx") }],
        ["禁用依赖", { ...validFileSet, files: [{ path: "/App.tsx", content: 'import x from "lodash"; export default function App(){return <button onClick={()=>x()}>测试</button>}' }] }],
        ["没有交互", { ...validFileSet, files: [{ path: "/App.tsx", content: "export default function App(){return <main>静态页面</main>}" }] }]
    ])("拒绝%s", (_name, fileSet) => {
        expect(() => validateGeneratedFileSet(fileSet)).toThrow(FileProtocolError);
    });

    test("拒绝单文件和总文件内容过大", () => {
        expect(() => validateGeneratedFileSet({
            ...validFileSet,
            files: [{ path: "/App.tsx", content: `${validFileSet.files[0]!.content}${"x".repeat(80_000)}` }]
        })).toThrow(/文件内容过大/);
    });

    test("PatchSet 必须符合路径和操作语义", () => {
        expect(validatePatchSetAgainstFiles({
            changes: [{ path: "/App.tsx", operation: "replace", content: validFileSet.files[0]!.content }]
        }, validFileSet.files)).toBeTruthy();
        expect(() => validatePatchSetAgainstFiles({
            changes: [{ path: "/../escape.ts", operation: "create", content: "export {}" }]
        }, validFileSet.files)).toThrow(FileProtocolError);
        expect(() => validatePatchSetAgainstFiles({
            changes: [{ path: "/App.tsx", operation: "create", content: "export {}" }]
        }, validFileSet.files)).toThrow(/已经存在/);
        expect(() => validatePatchSetAgainstFiles({
            changes: [{ path: "/styles.css", operation: "replace" }]
        }, validFileSet.files)).toThrow(/必须提供文件内容/);
    });
});

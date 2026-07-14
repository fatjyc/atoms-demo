import path from "node:path";

export interface GeneratedFileRecord {
    path: string;
    content: string;
}

interface FileSetRecord {
    files: GeneratedFileRecord[];
    entryFile: string;
    changedFiles: string[];
}

interface PatchSetRecord {
    changes: Array<{
        path: string;
        operation: "replace" | "create" | "delete";
        content?: string | null;
    }>;
}

const allowedExtensions = new Set([".ts", ".tsx", ".js", ".jsx", ".css", ".json"]);
const allowedExternalImports = new Set(["react", "react-dom", "react/jsx-runtime"]);
const maxFileCount = 24;
const maxFileSize = 80_000;
const maxTotalSize = 240_000;
const requiredEntryFile = "/App.tsx";

export class FileProtocolError extends Error {
    constructor(readonly issues: string[]) {
        super(issues.join("；"));
        this.name = "FileProtocolError";
    }
}

function validatePath(filePath: string): string | undefined {
    if (!filePath.startsWith("/") || filePath.includes("\\") || filePath.includes("\0")) return "文件路径必须是以 / 开头的虚拟路径";
    const normalized = path.posix.normalize(filePath);
    if (normalized !== filePath || normalized.includes("..")) return `文件路径不规范：${filePath}`;
    if (!allowedExtensions.has(path.posix.extname(filePath))) return `不支持的文件类型：${filePath}`;
    return undefined;
}

function externalImports(content: string): string[] {
    const imports = new Set<string>();
    const patterns = [/(?:from\s*|import\s*)["']([^"']+)["']/g, /import\s*\(\s*["']([^"']+)["']\s*\)/g];
    for (const pattern of patterns) {
        for (const match of content.matchAll(pattern)) {
            const specifier = match[1];
            if (specifier && !specifier.startsWith(".") && !specifier.startsWith("/")) imports.add(specifier);
        }
    }
    return [...imports];
}

export function validateGeneratedFiles(files: GeneratedFileRecord[]): GeneratedFileRecord[] {
    const issues: string[] = [];
    if (files.length === 0) issues.push("生成结果至少需要一个文件");
    if (files.length > maxFileCount) issues.push(`生成文件不能超过 ${maxFileCount} 个`);

    const paths = new Set<string>();
    let totalSize = 0;
    for (const file of files) {
        const pathIssue = validatePath(file.path);
        if (pathIssue) issues.push(pathIssue);
        if (paths.has(file.path)) issues.push(`文件路径重复：${file.path}`);
        paths.add(file.path);

        const size = Buffer.byteLength(file.content, "utf8");
        totalSize += size;
        if (size > maxFileSize) issues.push(`文件内容过大：${file.path}`);
        if (file.content.includes("```")) issues.push(`文件内容不能包含 Markdown 代码围栏：${file.path}`);

        for (const dependency of externalImports(file.content)) {
            if (!allowedExternalImports.has(dependency)) issues.push(`不支持的外部依赖：${dependency}`);
        }
    }
    if (totalSize > maxTotalSize) issues.push(`生成文件总大小不能超过 ${maxTotalSize} 字节`);
    if (!paths.has(requiredEntryFile)) issues.push(`缺少必需入口文件：${requiredEntryFile}`);

    if (issues.length) throw new FileProtocolError(issues);
    return files;
}

export function validateGeneratedFileSet<T extends FileSetRecord>(fileSet: T): T {
    validateGeneratedFiles(fileSet.files);
    if (fileSet.entryFile !== requiredEntryFile) throw new FileProtocolError([`入口文件必须是 ${requiredEntryFile}`]);

    const invalidChangedFiles = fileSet.changedFiles.map(validatePath).filter((issue): issue is string => Boolean(issue));
    if (invalidChangedFiles.length) throw new FileProtocolError(invalidChangedFiles);

    const source = fileSet.files.map((file) => file.content).join("\n");
    const hasState = /\buse(?:State|Reducer)\s*\(/.test(source);
    const hasInteraction = /\bon(?:Click|Change|Submit|Input|KeyDown)\s*=/.test(source);
    if (!hasState || !hasInteraction) {
        throw new FileProtocolError(["生成应用必须包含状态管理和能够改变可见状态的用户交互"]);
    }
    return fileSet;
}

export function validatePatchSetAgainstFiles<T extends PatchSetRecord>(patchSet: T, files: GeneratedFileRecord[]): T {
    const issues: string[] = [];
    const existingPaths = new Set(files.map((file) => file.path));
    const changedPaths = new Set<string>();

    for (const change of patchSet.changes) {
        const pathIssue = validatePath(change.path);
        if (pathIssue) issues.push(pathIssue);
        if (changedPaths.has(change.path)) issues.push(`PatchSet 重复修改文件：${change.path}`);
        changedPaths.add(change.path);

        if (change.operation === "create" && existingPaths.has(change.path)) issues.push(`create 操作的文件已经存在：${change.path}`);
        if ((change.operation === "replace" || change.operation === "delete") && !existingPaths.has(change.path)) {
            issues.push(`${change.operation} 操作的文件不存在：${change.path}`);
        }
        if ((change.operation === "create" || change.operation === "replace") && typeof change.content !== "string") {
            issues.push(`${change.operation} 操作必须提供文件内容：${change.path}`);
        }
        if (change.operation === "delete" && change.content !== undefined && change.content !== null) {
            issues.push(`delete 操作不能提供文件内容：${change.path}`);
        }
    }

    if (issues.length) throw new FileProtocolError(issues);
    return patchSet;
}

export function parseStoredFiles(filesJson: string): GeneratedFileRecord[] {
    const parsed = JSON.parse(filesJson) as GeneratedFileRecord[];
    return validateGeneratedFiles(parsed);
}

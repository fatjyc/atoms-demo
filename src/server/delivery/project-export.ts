import { ZipArchive } from "archiver";
import { PassThrough, Readable } from "node:stream";
import type { Project, Snapshot } from "@/server/db/schema";
import { parseStoredFiles } from "@/server/agents/file-protocol";

export interface ExportEntry {
    path: string;
    content: string;
}

const managedFiles = new Set(["package.json", "index.html", "main.tsx", "vite.config.ts", "tsconfig.json", "README.md"]);

function packageName(project: Project) {
    const normalized = project.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    return normalized ? normalized.slice(0, 50) : "atoms-generated-app";
}

export function createExportEntries(project: Project, snapshot: Snapshot): ExportEntry[] {
    const generatedFiles = parseStoredFiles(snapshot.filesJson)
        .map((file) => ({ path: file.path.slice(1), content: file.content }))
        .filter((file) => !managedFiles.has(file.path));
    const metadata: ExportEntry[] = [
        {
            path: "package.json",
            content: `${JSON.stringify({
                name: packageName(project),
                private: true,
                version: "1.0.0",
                type: "module",
                scripts: { dev: "vite", build: "tsc --noEmit && vite build", preview: "vite preview" },
                dependencies: { react: "^19.1.0", "react-dom": "^19.1.0" },
                devDependencies: { "@types/react": "^19.1.0", "@types/react-dom": "^19.1.0", "@vitejs/plugin-react": "^4.5.0", typescript: "^5.8.0", vite: "^6.3.0" }
            }, null, 2)}\n`
        },
        {
            path: "index.html",
            content: "<!doctype html>\n<html lang=\"zh-CN\">\n<head><meta charset=\"UTF-8\" /><meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\" /><title>Atoms Generated App</title></head>\n<body><div id=\"root\"></div><script type=\"module\" src=\"/main.tsx\"></script></body>\n</html>\n"
        },
        {
            path: "main.tsx",
            content: "import { StrictMode } from \"react\";\nimport { createRoot } from \"react-dom/client\";\nimport App from \"./App\";\n\ncreateRoot(document.getElementById(\"root\")!).render(<StrictMode><App /></StrictMode>);\n"
        },
        {
            path: "vite.config.ts",
            content: "import { defineConfig } from \"vite\";\nimport react from \"@vitejs/plugin-react\";\n\nexport default defineConfig({ plugins: [react()] });\n"
        },
        {
            path: "tsconfig.json",
            content: `${JSON.stringify({ compilerOptions: { target: "ES2022", useDefineForClassFields: true, lib: ["ES2022", "DOM", "DOM.Iterable"], allowJs: true, skipLibCheck: true, esModuleInterop: true, allowSyntheticDefaultImports: true, strict: true, forceConsistentCasingInFileNames: true, module: "ESNext", moduleResolution: "Bundler", resolveJsonModule: true, isolatedModules: true, noEmit: true, jsx: "react-jsx" }, include: ["**/*.ts", "**/*.tsx"] }, null, 2)}\n`
        },
        {
            path: "README.md",
            content: `# ${project.name}\n\n此项目由 Atoms Demo 的不可变快照 v${snapshot.versionNumber} 导出。\n\n## 本地运行\n\n1. 安装 Node.js 20 或更高版本。\n2. 执行 \`npm install\`。\n3. 执行 \`npm run dev\` 启动开发服务器。\n4. 执行 \`npm run build\` 验证生产构建。\n\n## 快照信息\n\n- 版本：v${snapshot.versionNumber}\n- 来源：${snapshot.sourceType}\n- 摘要：${snapshot.summary}\n- 导出时间：${new Date().toISOString()}\n`
        }
    ];
    return [...generatedFiles, ...metadata].sort((a, b) => a.path.localeCompare(b.path));
}

export function createProjectZipStream(project: Project, snapshot: Snapshot): ReadableStream<Uint8Array> {
    const output = new PassThrough();
    const archive = new ZipArchive({ zlib: { level: 9 } });
    archive.on("error", (error) => output.destroy(error));
    archive.pipe(output);
    for (const entry of createExportEntries(project, snapshot)) archive.append(entry.content, { name: entry.path });
    void archive.finalize();
    return Readable.toWeb(output) as ReadableStream<Uint8Array>;
}

export function exportFilename(snapshot: Snapshot) {
    return `atoms-demo-v${snapshot.versionNumber}.zip`;
}

import { describe, expect, test } from "vitest";
import unzipper from "unzipper";
import type { Project, Snapshot } from "../src/server/db/schema";
import { createExportEntries, createProjectZipStream, exportFilename } from "../src/server/delivery/project-export";

const project: Project = {
    id: "project-1",
    workspaceId: "workspace-1",
    name: "阅读 管理应用",
    initialPrompt: "创建一个支持搜索和完成状态的阅读管理应用",
    currentSnapshotId: "snapshot-1",
    createdAt: new Date(),
    updatedAt: new Date()
};

const snapshot: Snapshot = {
    id: "snapshot-1",
    projectId: project.id,
    runId: "run-1",
    parentSnapshotId: null,
    sourceType: "generation",
    restoredFromSnapshotId: null,
    versionNumber: 1,
    summary: "首次生成",
    filesJson: JSON.stringify([
        { path: "/App.tsx", content: "export default function App() { return <main>阅读应用</main>; }" },
        { path: "/styles.css", content: "body { margin: 0; }" }
    ]),
    createdAt: new Date()
};

describe("Snapshot ZIP 导出", () => {
    test("包含规范化源码、项目元数据和中文 README", async () => {
        const entries = createExportEntries(project, snapshot);
        expect(entries.map((entry) => entry.path)).toEqual(expect.arrayContaining([
            "App.tsx", "styles.css", "package.json", "index.html", "main.tsx", "vite.config.ts", "tsconfig.json", "README.md"
        ]));
        expect(entries.find((entry) => entry.path === "README.md")?.content).toContain("本地运行");

        const buffer = Buffer.from(await new Response(createProjectZipStream(project, snapshot)).arrayBuffer());
        const zip = await unzipper.Open.buffer(buffer);
        expect(zip.files.map((file) => file.path)).toEqual(expect.arrayContaining(entries.map((entry) => entry.path)));
        expect((await zip.files.find((file) => file.path === "App.tsx")!.buffer()).toString()).toContain("阅读应用");
        expect(exportFilename(snapshot)).toBe("atoms-demo-v1.zip");
    });

    test("拒绝存储中的路径穿越文件", () => {
        const unsafe = { ...snapshot, filesJson: JSON.stringify([{ path: "/src/../secret.ts", content: "export {}" }, { path: "/App.tsx", content: "export default function App() { return null; }" }]) };
        expect(() => createExportEntries(project, unsafe)).toThrow("文件路径不规范");
    });
});

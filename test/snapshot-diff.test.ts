import { describe, expect, test } from "vitest";
import type { Snapshot } from "../src/server/db/schema";
import { classifySnapshotChanges, createSnapshotTextDiff } from "../src/server/agents/snapshot-diff";

function snapshot(versionNumber: number, files: Array<{ path: string; content: string }>, parentSnapshotId: string | null = null): Snapshot {
    return {
        id: `snapshot-${versionNumber}`,
        projectId: "project-1",
        runId: `run-${versionNumber}`,
        parentSnapshotId,
        sourceType: versionNumber === 1 ? "generation" : "iteration",
        restoredFromSnapshotId: null,
        versionNumber,
        summary: `版本 ${versionNumber}`,
        filesJson: JSON.stringify(files),
        createdAt: new Date()
    };
}

describe("Snapshot 文件差异", () => {
    test("分类新增、修改和删除文件", () => {
        const parent = snapshot(1, [
            { path: "/App.tsx", content: "export default function App() { return '旧版'; }" },
            { path: "/removed.ts", content: "export const removed = true;" }
        ]);
        const current = snapshot(2, [
            { path: "/App.tsx", content: "export default function App() { return '新版'; }" },
            { path: "/added.ts", content: "export const added = true;" }
        ], parent.id);

        expect(classifySnapshotChanges(current, parent).map(({ path, status }) => ({ path, status }))).toEqual([
            { path: "/App.tsx", status: "modified" },
            { path: "/added.ts", status: "added" },
            { path: "/removed.ts", status: "removed" }
        ]);
    });

    test("生成受限的统一文本 Diff", () => {
        const parent = snapshot(1, [{ path: "/App.tsx", content: "const title = '旧版';\n" }]);
        const current = snapshot(2, [{ path: "/App.tsx", content: "const title = '新版';\n" }], parent.id);
        const result = createSnapshotTextDiff(current, parent, "/App.tsx");

        expect(result.change.status).toBe("modified");
        expect(result.diff).toContain("-const title = '旧版';");
        expect(result.diff).toContain("+const title = '新版';");
        expect(result.original).toBe("const title = '旧版';\n");
        expect(result.modified).toBe("const title = '新版';\n");
        expect(result.truncated).toBe(false);
    });

    test("超大文件不返回完整文本差异", () => {
        const parent = snapshot(1, [{ path: "/App.tsx", content: "a".repeat(60_000) }]);
        const current = snapshot(2, [{ path: "/App.tsx", content: "b".repeat(60_000) }], parent.id);
        const result = createSnapshotTextDiff(current, parent, "/App.tsx");

        expect(result.diff).toBe("");
        expect(result.truncated).toBe(true);
        expect(result.reason).toContain("过大");
    });
});

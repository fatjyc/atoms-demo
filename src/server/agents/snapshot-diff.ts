import { createTwoFilesPatch } from "diff";
import type { Snapshot } from "@/server/db/schema";
import { parseStoredFiles } from "./file-protocol";

const MAX_DIFF_INPUT_BYTES = 100_000;
const MAX_DIFF_OUTPUT_CHARS = 200_000;

export type SnapshotChangeStatus = "added" | "modified" | "removed";

export interface SnapshotFileChange {
    path: string;
    status: SnapshotChangeStatus;
    oldSize: number;
    newSize: number;
}

function fileMap(snapshot?: Snapshot) {
    return new Map((snapshot ? parseStoredFiles(snapshot.filesJson) : []).map((file) => [file.path, file.content]));
}

export function classifySnapshotChanges(snapshot: Snapshot, parent?: Snapshot): SnapshotFileChange[] {
    const currentFiles = fileMap(snapshot);
    const parentFiles = fileMap(parent);
    const paths = new Set([...currentFiles.keys(), ...parentFiles.keys()]);

    return [...paths].sort().flatMap((path) => {
        const current = currentFiles.get(path);
        const previous = parentFiles.get(path);
        if (current === previous) return [];
        return [{
            path,
            status: previous === undefined ? "added" : current === undefined ? "removed" : "modified",
            oldSize: previous?.length ?? 0,
            newSize: current?.length ?? 0
        }];
    });
}

export function createSnapshotTextDiff(snapshot: Snapshot, parent: Snapshot | undefined, path: string) {
    const change = classifySnapshotChanges(snapshot, parent).find((item) => item.path === path);
    if (!change) throw new Error("文件在该版本中没有变化");

    const current = fileMap(snapshot).get(path) ?? "";
    const previous = fileMap(parent).get(path) ?? "";
    const inputBytes = Buffer.byteLength(current) + Buffer.byteLength(previous);
    if (inputBytes > MAX_DIFF_INPUT_BYTES) {
        return { change, diff: "", original: "", modified: "", truncated: true, reason: "文件内容过大，已省略文本差异" };
    }

    const patch = createTwoFilesPatch(
        change.status === "added" ? "/dev/null" : `a${path}`,
        change.status === "removed" ? "/dev/null" : `b${path}`,
        previous,
        current,
        "父版本",
        `v${snapshot.versionNumber}`,
        { context: 4 }
    );
    const truncated = patch.length > MAX_DIFF_OUTPUT_CHARS;
    return {
        change,
        diff: truncated ? `${patch.slice(0, MAX_DIFF_OUTPUT_CHARS)}\n... 差异内容已截断 ...\n` : patch,
        original: previous,
        modified: current,
        truncated,
        reason: truncated ? "差异内容超过展示上限" : undefined
    };
}

import { describe, expect, test } from "vitest";
import { fileSetSchema, patchSetSchema } from "../src/server/agents/schemas";
import { MockProvider } from "../src/server/agents/providers/mock";

describe("Mock Provider 场景", () => {
    const provider = new MockProvider();

    test("默认和迭代请求生成可交互文件", async () => {
        const result = await provider.generateObject({
            task: "builder",
            schema: fileSetSchema,
            system: "测试",
            prompt: "创建任务应用",
            context: { currentFiles: [{ path: "/App.tsx", content: "旧版本" }] }
        });

        expect(result.data.files.find((file) => file.path === "/App.tsx")?.content).toContain("useState");
        expect(result.data.implementationSummary).toContain("真实状态交互");
    });

    test("修复场景先生成错误，再返回最小修复", async () => {
        const generated = await provider.generateObject({
            task: "builder",
            schema: fileSetSchema,
            system: "测试",
            prompt: "[mock:repair] 创建任务应用"
        });
        expect(generated.data.files[0]?.content).toContain('./missing');

        const repair = await provider.generateObject({
            task: "repair",
            schema: patchSetSchema,
            system: "测试",
            prompt: "[mock:repair] 创建任务应用",
            context: { fileSet: generated.data }
        });
        expect(repair.data.changes[0]?.content).not.toContain('./missing');
    });

    test("修复耗尽场景保留错误文件", async () => {
        const generated = await provider.generateObject({
            task: "builder",
            schema: fileSetSchema,
            system: "测试",
            prompt: "[mock:repair-exhausted] 创建任务应用"
        });
        const repair = await provider.generateObject({
            task: "repair",
            schema: patchSetSchema,
            system: "测试",
            prompt: "[mock:repair-exhausted] 创建任务应用",
            context: { fileSet: generated.data }
        });

        expect(repair.data.changes[0]?.content).toContain('./missing');
        expect(repair.data.summary).toContain("修复次数上限");
    });

    test("慢速场景可用于取消运行测试", async () => {
        const startedAt = Date.now();
        await provider.generateObject({
            task: "builder",
            schema: fileSetSchema,
            system: "测试",
            prompt: "[mock:slow] 创建任务应用"
        });
        expect(Date.now() - startedAt).toBeGreaterThanOrEqual(1_800);
    });

    test("无效场景稳定触发 Schema 校验错误", async () => {
        await expect(provider.generateObject({
            task: "builder",
            schema: fileSetSchema,
            system: "测试",
            prompt: "[mock:invalid] 创建任务应用"
        })).rejects.toThrow();
    });
});

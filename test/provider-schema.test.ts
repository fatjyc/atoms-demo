import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { zodTextFormat } from "openai/helpers/zod";
import { describe, expect, test } from "vitest";
import { patchSetSchema, qaReportSchema } from "../src/server/agents/schemas";

describe("真实 Provider 结构化输出 Schema", () => {
    test("OpenAI 可以转换 QA 与 Patch Schema", () => {
        expect(() => zodTextFormat(qaReportSchema, "atoms_demo_qa_test")).not.toThrow();
        expect(() => zodTextFormat(patchSetSchema, "atoms_demo_patch_test")).not.toThrow();
    });

    test("Anthropic 可以转换 QA 与 Patch Schema", () => {
        expect(() => zodOutputFormat(qaReportSchema)).not.toThrow();
        expect(() => zodOutputFormat(patchSetSchema)).not.toThrow();
    });
});

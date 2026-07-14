import { describe, expect, test } from "vitest";
import { z } from "zod";
import { FileProtocolError } from "../src/server/agents/file-protocol";
import { publicAgentError } from "../src/server/agents/public-error";

describe("公开 Agent 错误", () => {
    test("不会把 Provider 凭据或原始异常返回给用户", () => {
        const error = new Error("Authorization failed for provider-secret-example");
        expect(publicAgentError(error, "模型服务暂时不可用，请稍后重试")).toBe("模型服务暂时不可用，请稍后重试");
    });

    test("保留安全的协议和 Schema 错误", () => {
        expect(publicAgentError(new FileProtocolError(["文件路径不规范"]), "失败")).toBe("文件路径不规范");
        const result = z.object({ value: z.string() }).safeParse({ value: 1 });
        if (result.success) throw new Error("测试数据应当无效");
        expect(publicAgentError(result.error, "失败")).toBe("模型输出未通过结构校验");
    });
});

import { describe, expect, test } from "vitest";
import { sanitizeCollaborationText } from "../src/server/agents/collaboration-safety";

describe("协作活动安全投影", () => {
    test("隐藏常见密钥、Token、Cookie 和密码格式", () => {
        const source = "api_key=secret-value Bearer abc.def.ghi cookie=session-value password:demo-pass sk-example123456";
        const sanitized = sanitizeCollaborationText(source);
        expect(sanitized).not.toContain("secret-value");
        expect(sanitized).not.toContain("abc.def.ghi");
        expect(sanitized).not.toContain("session-value");
        expect(sanitized).not.toContain("demo-pass");
        expect(sanitized).not.toContain("sk-example123456");
        expect(sanitized).toContain("已隐藏敏感信息");
    });
});

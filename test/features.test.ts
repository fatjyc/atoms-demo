import { describe, expect, test } from "vitest";
import { isAgentCollaborationEnabled } from "../src/server/features";

describe("开发协作功能开关", () => {
    test("默认关闭且只接受明确启用值", () => {
        expect(isAgentCollaborationEnabled(undefined)).toBe(false);
        expect(isAgentCollaborationEnabled("false")).toBe(false);
        expect(isAgentCollaborationEnabled("true")).toBe(true);
        expect(isAgentCollaborationEnabled("1")).toBe(true);
    });
});

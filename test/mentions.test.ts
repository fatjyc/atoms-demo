import { describe, expect, test } from "vitest";
import { mentionErrorMessage, parseAgentMentions } from "../src/server/agents/mentions";

describe("Agent 提及", () => {
    test("解析支持的开发角色并去重", () => {
        expect(parseAgentMentions("@Alex 请实现，完成后交给 @Quinn，@alex 继续修复")).toEqual({
            roles: ["engineer", "quality"],
            unsupported: [],
            unknown: []
        });
    });

    test("为暂缓和未知角色返回中文范围提示", () => {
        expect(mentionErrorMessage("请 @David 分析数据")).toContain("暂不在开发型 Demo 范围内");
        expect(mentionErrorMessage("请 @Nobody 处理")).toContain("当前可用成员");
    });
});

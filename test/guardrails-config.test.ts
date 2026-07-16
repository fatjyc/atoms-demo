import { afterEach, describe, expect, test } from "vitest";
import {
    getGuardrailConfig,
    matchesRegistrationEmailPattern,
    normalizeRegistrationEmail,
    parseRegistrationAllowlist,
    parseRegistrationEmailPatterns,
    publicRegistrationMode
} from "../src/server/guardrails/config";

const originalEnvironment = { ...process.env };

afterEach(() => {
    process.env = { ...originalEnvironment };
});

describe("公开 Demo Guardrail 配置", () => {
    test("白名单按逗号或换行解析并规范化邮箱", () => {
        expect([...parseRegistrationAllowlist(" Reviewer@Example.com,hr@example.com\nowner@example.com ")]).toEqual([
            "reviewer@example.com",
            "hr@example.com",
            "owner@example.com"
        ]);
        expect(normalizeRegistrationEmail("  USER@Example.COM ")).toBe("user@example.com");
    });

    test("allowlist 空列表与未知注册模式均失败关闭", () => {
        expect(getGuardrailConfig({ NODE_ENV: "test", REGISTRATION_MODE: "allowlist" } as NodeJS.ProcessEnv)).toMatchObject({
            registrationMode: "allowlist",
            registrationValid: false
        });
        expect(publicRegistrationMode({ NODE_ENV: "test", REGISTRATION_MODE: "unexpected" } as NodeJS.ProcessEnv)).toBe("closed");
    });

    test("邮箱规则只接受固定前缀和固定域名", () => {
        expect(parseRegistrationEmailPatterns(" test*@example.com, *@example.com, test*example.com ")).toEqual(["test*@example.com"]);
        expect(matchesRegistrationEmailPattern("test@example.com", "test*@example.com")).toBe(true);
        expect(matchesRegistrationEmailPattern("test-reviewer@example.com", "test*@example.com")).toBe(true);
        expect(matchesRegistrationEmailPattern("reviewer@example.com", "test*@example.com")).toBe(false);
        expect(matchesRegistrationEmailPattern("test@other.example", "test*@example.com")).toBe(false);
    });

    test("合法白名单不向公开配置投影邮箱", () => {
        const config = getGuardrailConfig({
            REGISTRATION_MODE: "allowlist",
            REGISTRATION_ALLOWED_EMAILS: "reviewer@example.com",
            NODE_ENV: "test"
        } as NodeJS.ProcessEnv);
        expect(config.registrationValid).toBe(true);
        expect(config.registrationAllowedEmails.has("reviewer@example.com")).toBe(true);
        expect(publicRegistrationMode({
            REGISTRATION_MODE: "allowlist",
            REGISTRATION_ALLOWED_EMAILS: "reviewer@example.com",
            NODE_ENV: "test"
        } as NodeJS.ProcessEnv)).toBe("allowlist");
    });

    test("精确白名单允许规范化邮箱并拒绝其他邮箱", async () => {
        process.env.REGISTRATION_MODE = "allowlist";
        process.env.REGISTRATION_ALLOWED_EMAILS = " Reviewer@Example.com ";
        const { assertRegistrationAllowed } = await import("../src/server/guardrails/registration");
        expect(() => assertRegistrationAllowed("reviewer@example.com")).not.toThrow();
        expect(() => assertRegistrationAllowed("other@example.com")).toThrow("该邮箱暂未获得体验资格");
        process.env.REGISTRATION_MODE = "closed";
        expect(() => assertRegistrationAllowed("reviewer@example.com")).toThrow("当前暂不开放新注册");
    });

    test("allowlist 支持受控邮箱前缀规则", async () => {
        process.env.REGISTRATION_MODE = "allowlist";
        process.env.REGISTRATION_ALLOWED_EMAILS = "";
        process.env.REGISTRATION_ALLOWED_EMAIL_PATTERNS = "test*@example.com";
        const { assertRegistrationAllowed } = await import("../src/server/guardrails/registration");
        expect(() => assertRegistrationAllowed("test@example.com")).not.toThrow();
        expect(() => assertRegistrationAllowed("test-reviewer@example.com")).not.toThrow();
        expect(() => assertRegistrationAllowed("reviewer@example.com")).toThrow("该邮箱暂未获得体验资格");
    });

    test("无效邮箱规则会让 allowlist 失败关闭", () => {
        const config = getGuardrailConfig({
            REGISTRATION_MODE: "allowlist",
            REGISTRATION_ALLOWED_EMAIL_PATTERNS: "*@example.com",
            NODE_ENV: "test"
        } as NodeJS.ProcessEnv);
        expect(config.registrationValid).toBe(false);
        expect(config.errors).toContain("REGISTRATION_ALLOWED_EMAIL_PATTERNS 仅支持 prefix*@example.com 格式");
    });

    test("无效额度、并发或布尔配置会关闭 Run 准入", () => {
        const config = getGuardrailConfig({
            NODE_ENV: "test",
            DEMO_CREDITS_PER_WORKSPACE: "0",
            MAX_ACTIVE_RUNS_GLOBAL: "many",
            RUNS_ENABLED: "yes"
        } as NodeJS.ProcessEnv);
        expect(config.runConfigValid).toBe(false);
        expect(config.runsEnabled).toBe(false);
        expect(config.errors).toEqual(expect.arrayContaining([
            "DEMO_CREDITS_PER_WORKSPACE 必须是正整数",
            "MAX_ACTIVE_RUNS_GLOBAL 必须是正整数",
            "RUNS_ENABLED 必须是 true 或 false"
        ]));
    });

    test("生产环境缺少来源摘要 Secret 时限速失败关闭", () => {
        const config = getGuardrailConfig({ NODE_ENV: "production" } as NodeJS.ProcessEnv);
        expect(config.rateLimitConfigValid).toBe(false);
        expect(config.errors).toContain("生产环境必须配置 RATE_LIMIT_HASH_SECRET");
    });
});

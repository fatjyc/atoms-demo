export type RegistrationMode = "open" | "allowlist" | "closed";
export type RateLimitAction = "register" | "login" | "run";

export interface GuardrailConfig {
    registrationMode: RegistrationMode;
    registrationAllowedEmails: ReadonlySet<string>;
    registrationAllowedEmailPatterns: readonly string[];
    registrationValid: boolean;
    runsEnabled: boolean;
    runConfigValid: boolean;
    defaultCredits: number;
    quickRunCost: number;
    teamRunCost: number;
    maxActiveRunsPerWorkspace: number;
    maxActiveRunsGlobal: number;
    maxDailyRunCredits: number;
    rateLimits: Record<RateLimitAction, { limit: number; windowSeconds: number }>;
    rateLimitHashSecret: string;
    rateLimitConfigValid: boolean;
    trustProxyHeaders: boolean;
    errors: readonly string[];
}

export function normalizeRegistrationEmail(email: string): string {
    return email.trim().toLowerCase();
}

export function parseRegistrationAllowlist(value: string | undefined): ReadonlySet<string> {
    return new Set((value ?? "")
        .split(/[,\n]/)
        .map(normalizeRegistrationEmail)
        .filter(Boolean));
}

function registrationPatternValues(value: string | undefined): string[] {
    return (value ?? "")
        .split(/[,\n]/)
        .map(normalizeRegistrationEmail)
        .filter(Boolean);
}

export function isRegistrationEmailPattern(value: string): boolean {
    return /^[a-z0-9.!#$%&'+/=?^_`{|}~-]+\*@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(normalizeRegistrationEmail(value));
}

export function parseRegistrationEmailPatterns(value: string | undefined): readonly string[] {
    return registrationPatternValues(value).filter(isRegistrationEmailPattern);
}

export function matchesRegistrationEmailPattern(email: string, pattern: string): boolean {
    const normalizedEmail = normalizeRegistrationEmail(email);
    const normalizedPattern = normalizeRegistrationEmail(pattern);
    const wildcardIndex = normalizedPattern.indexOf("*");
    if (wildcardIndex < 1 || !isRegistrationEmailPattern(normalizedPattern)) return false;
    return normalizedEmail.startsWith(normalizedPattern.slice(0, wildcardIndex))
        && normalizedEmail.endsWith(normalizedPattern.slice(wildcardIndex + 1));
}

function positiveInteger(value: string | undefined, fallback: number, name: string, errors: string[]): number {
    if (value === undefined || value.trim() === "") return fallback;
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed <= 0) {
        errors.push(`${name} 必须是正整数`);
        return fallback;
    }
    return parsed;
}

function booleanValue(value: string | undefined, fallback: boolean, name: string, errors: string[]): boolean {
    if (value === undefined || value.trim() === "") return fallback;
    if (value === "true") return true;
    if (value === "false") return false;
    errors.push(`${name} 必须是 true 或 false`);
    return false;
}

export function getGuardrailConfig(env: NodeJS.ProcessEnv = process.env): GuardrailConfig {
    const errors: string[] = [];
    const rawMode = env.REGISTRATION_MODE?.trim() || "open";
    const registrationMode = (["open", "allowlist", "closed"] as const).includes(rawMode as RegistrationMode)
        ? rawMode as RegistrationMode
        : "closed";
    if (registrationMode !== rawMode) errors.push("REGISTRATION_MODE 配置无效");

    const registrationAllowedEmails = parseRegistrationAllowlist(env.REGISTRATION_ALLOWED_EMAILS);
    const rawRegistrationPatterns = registrationPatternValues(env.REGISTRATION_ALLOWED_EMAIL_PATTERNS);
    const registrationAllowedEmailPatterns = parseRegistrationEmailPatterns(env.REGISTRATION_ALLOWED_EMAIL_PATTERNS);
    const registrationPatternsValid = rawRegistrationPatterns.length === registrationAllowedEmailPatterns.length;
    if (!registrationPatternsValid) errors.push("REGISTRATION_ALLOWED_EMAIL_PATTERNS 仅支持 prefix*@example.com 格式");
    const registrationValid = registrationMode !== "allowlist"
        || (registrationPatternsValid && (registrationAllowedEmails.size > 0 || registrationAllowedEmailPatterns.length > 0));
    if (registrationMode === "allowlist" && registrationAllowedEmails.size === 0 && registrationAllowedEmailPatterns.length === 0) {
        errors.push("allowlist 模式必须配置至少一个邮箱或邮箱规则");
    }

    const runErrorsBefore = errors.length;
    const runsEnabled = booleanValue(env.RUNS_ENABLED, true, "RUNS_ENABLED", errors);
    const defaultCredits = positiveInteger(env.DEMO_CREDITS_PER_WORKSPACE, 3, "DEMO_CREDITS_PER_WORKSPACE", errors);
    const quickRunCost = positiveInteger(env.DEMO_QUICK_RUN_COST, 1, "DEMO_QUICK_RUN_COST", errors);
    const teamRunCost = positiveInteger(env.DEMO_TEAM_RUN_COST, 2, "DEMO_TEAM_RUN_COST", errors);
    const maxActiveRunsPerWorkspace = positiveInteger(env.MAX_ACTIVE_RUNS_PER_WORKSPACE, 1, "MAX_ACTIVE_RUNS_PER_WORKSPACE", errors);
    const maxActiveRunsGlobal = positiveInteger(env.MAX_ACTIVE_RUNS_GLOBAL, 2, "MAX_ACTIVE_RUNS_GLOBAL", errors);
    const maxDailyRunCredits = positiveInteger(env.MAX_DAILY_RUN_CREDITS, 30, "MAX_DAILY_RUN_CREDITS", errors);
    const runConfigValid = errors.length === runErrorsBefore;

    const rateErrorsBefore = errors.length;
    const rateLimits = {
        register: {
            limit: positiveInteger(env.REGISTRATION_RATE_LIMIT, 3, "REGISTRATION_RATE_LIMIT", errors),
            windowSeconds: positiveInteger(env.REGISTRATION_RATE_WINDOW_SECONDS, 3600, "REGISTRATION_RATE_WINDOW_SECONDS", errors)
        },
        login: {
            limit: positiveInteger(env.LOGIN_RATE_LIMIT, 10, "LOGIN_RATE_LIMIT", errors),
            windowSeconds: positiveInteger(env.LOGIN_RATE_WINDOW_SECONDS, 600, "LOGIN_RATE_WINDOW_SECONDS", errors)
        },
        run: {
            limit: positiveInteger(env.RUN_RATE_LIMIT, 5, "RUN_RATE_LIMIT", errors),
            windowSeconds: positiveInteger(env.RUN_RATE_WINDOW_SECONDS, 600, "RUN_RATE_WINDOW_SECONDS", errors)
        }
    } satisfies GuardrailConfig["rateLimits"];
    const rateLimitHashSecret = env.RATE_LIMIT_HASH_SECRET?.trim()
        || (env.NODE_ENV === "production" ? "" : "atoms-demo-development-rate-limit-secret");
    if (!rateLimitHashSecret) errors.push("生产环境必须配置 RATE_LIMIT_HASH_SECRET");
    const trustProxyHeaders = booleanValue(env.TRUST_PROXY_HEADERS, env.NODE_ENV === "production", "TRUST_PROXY_HEADERS", errors);
    const rateLimitConfigValid = errors.length === rateErrorsBefore;

    return {
        registrationMode,
        registrationAllowedEmails,
        registrationAllowedEmailPatterns,
        registrationValid,
        runsEnabled,
        runConfigValid,
        defaultCredits,
        quickRunCost,
        teamRunCost,
        maxActiveRunsPerWorkspace,
        maxActiveRunsGlobal,
        maxDailyRunCredits,
        rateLimits,
        rateLimitHashSecret,
        rateLimitConfigValid,
        trustProxyHeaders,
        errors
    };
}

export function publicRegistrationMode(env: NodeJS.ProcessEnv = process.env): RegistrationMode {
    const config = getGuardrailConfig(env);
    return config.registrationValid ? config.registrationMode : "closed";
}

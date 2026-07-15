import { createHmac } from "node:crypto";
import { and, eq, lt } from "drizzle-orm";
import { db } from "@/server/db/client";
import { rateLimitBuckets } from "@/server/db/schema";
import { getGuardrailConfig, type RateLimitAction } from "./config";
import { GuardrailError } from "./errors";

let cleanupCounter = 0;

export function requestSource(request: Request, trustProxyHeaders: boolean): string {
    if (!trustProxyHeaders) return "unknown";
    const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    return forwarded && forwarded.length <= 128 ? forwarded : "unknown";
}

export function sourceDigest(source: string, secret: string): string {
    return createHmac("sha256", secret).update(source).digest("hex");
}

export function consumeRateLimit(action: RateLimitAction, request: Request, now = new Date()) {
    const config = getGuardrailConfig();
    if (!config.rateLimitConfigValid) {
        console.error("Guardrail rate limit configuration is invalid");
        throw new GuardrailError("guardrail_configuration_invalid", "安全配置暂不可用，请联系维护者", 503);
    }
    const rule = config.rateLimits[action];
    const windowMs = rule.windowSeconds * 1000;
    const windowStartedAt = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
    const expiresAt = new Date(windowStartedAt.getTime() + windowMs);
    const sourceHash = sourceDigest(requestSource(request, config.trustProxyHeaders), config.rateLimitHashSecret);

    const result = db.transaction((tx) => {
        const existing = tx.select().from(rateLimitBuckets).where(and(
            eq(rateLimitBuckets.action, action),
            eq(rateLimitBuckets.sourceHash, sourceHash),
            eq(rateLimitBuckets.windowStartedAt, windowStartedAt)
        )).get();
        if (existing && existing.requestCount >= rule.limit) {
            return { allowed: false, remaining: 0 };
        }
        if (existing) {
            tx.update(rateLimitBuckets).set({ requestCount: existing.requestCount + 1, updatedAt: now }).where(and(
                eq(rateLimitBuckets.action, action),
                eq(rateLimitBuckets.sourceHash, sourceHash),
                eq(rateLimitBuckets.windowStartedAt, windowStartedAt)
            )).run();
            return { allowed: true, remaining: Math.max(0, rule.limit - existing.requestCount - 1) };
        }
        tx.insert(rateLimitBuckets).values({
            action,
            sourceHash,
            windowStartedAt,
            requestCount: 1,
            expiresAt,
            updatedAt: now
        }).run();
        return { allowed: true, remaining: Math.max(0, rule.limit - 1) };
    });

    cleanupCounter += 1;
    if (cleanupCounter % 100 === 0) db.delete(rateLimitBuckets).where(lt(rateLimitBuckets.expiresAt, now)).run();
    if (!result.allowed) {
        throw new GuardrailError("rate_limited", "请求过于频繁，请稍后再试", 429, Math.ceil((expiresAt.getTime() - now.getTime()) / 1000));
    }
    return { remaining: result.remaining, resetAt: expiresAt };
}

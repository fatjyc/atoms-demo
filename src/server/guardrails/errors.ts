import { NextResponse } from "next/server";

export type GuardrailErrorCode =
    | "registration_closed"
    | "registration_not_allowed"
    | "guardrail_configuration_invalid"
    | "rate_limited"
    | "runs_paused"
    | "credits_exhausted"
    | "workspace_busy"
    | "system_busy"
    | "daily_budget_exhausted";

export class GuardrailError extends Error {
    constructor(
        readonly code: GuardrailErrorCode,
        message: string,
        readonly status: number,
        readonly retryAfterSeconds?: number
    ) {
        super(message);
        this.name = "GuardrailError";
    }
}

export function guardrailErrorResponse(error: GuardrailError, extra: Record<string, unknown> = {}) {
    const headers = error.retryAfterSeconds
        ? { "Retry-After": String(Math.max(1, Math.ceil(error.retryAfterSeconds))) }
        : undefined;
    return NextResponse.json({ error: error.message, code: error.code, ...extra }, { status: error.status, headers });
}

export function isGuardrailError(error: unknown): error is GuardrailError {
    return error instanceof GuardrailError;
}

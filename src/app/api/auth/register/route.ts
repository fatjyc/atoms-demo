import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createSession, createUserWithWorkspace, findUserByEmail, sessionMaxAgeSeconds } from "@/server/auth/repository";
import { hashPassword } from "@/server/auth/password";
import { isSessionCookieSecure, sessionCookieName } from "@/server/workspace-session";
import { guardrailErrorResponse, isGuardrailError } from "@/server/guardrails/errors";
import { consumeRateLimit } from "@/server/guardrails/rate-limit";
import { assertRegistrationAllowed } from "@/server/guardrails/registration";
import { registerSchema } from "@/shared/schemas/auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
    const parsed = registerSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "输入无效" }, { status: 400 });
    try {
        consumeRateLimit("register", request);
        assertRegistrationAllowed(parsed.data.email);
    } catch (error) {
        if (isGuardrailError(error)) return guardrailErrorResponse(error);
        throw error;
    }
    if (findUserByEmail(parsed.data.email)) return NextResponse.json({ error: "该邮箱已经注册" }, { status: 409 });

    let result;
    try {
        result = createUserWithWorkspace({
            email: parsed.data.email,
            displayName: parsed.data.displayName,
            passwordHash: await hashPassword(parsed.data.password)
        });
    } catch (error) {
        if (error instanceof Error && error.message.includes("UNIQUE constraint failed: users.email")) {
            return NextResponse.json({ error: "该邮箱已经注册" }, { status: 409 });
        }
        throw error;
    }
    const session = createSession(result.user.id);
    (await cookies()).set(sessionCookieName, session.token, {
        httpOnly: true,
        sameSite: "lax",
        secure: isSessionCookieSecure(),
        maxAge: sessionMaxAgeSeconds,
        path: "/"
    });
    return NextResponse.json({ user: { id: result.user.id, email: result.user.email, displayName: result.user.displayName }, workspace: result.workspace }, { status: 201 });
}

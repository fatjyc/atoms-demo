import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createSession, findUserByEmail, sessionMaxAgeSeconds } from "@/server/auth/repository";
import { verifyPassword } from "@/server/auth/password";
import { isSessionCookieSecure, sessionCookieName } from "@/server/workspace-session";
import { guardrailErrorResponse, isGuardrailError } from "@/server/guardrails/errors";
import { consumeRateLimit } from "@/server/guardrails/rate-limit";
import { loginSchema } from "@/shared/schemas/auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
    const parsed = loginSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "输入无效" }, { status: 400 });
    try {
        consumeRateLimit("login", request);
    } catch (error) {
        if (isGuardrailError(error)) return guardrailErrorResponse(error);
        throw error;
    }
    const user = findUserByEmail(parsed.data.email);
    if (!user || !(await verifyPassword(parsed.data.password, user.passwordHash))) {
        return NextResponse.json({ error: "邮箱或密码错误" }, { status: 401 });
    }
    const session = createSession(user.id);
    (await cookies()).set(sessionCookieName, session.token, {
        httpOnly: true,
        sameSite: "lax",
        secure: isSessionCookieSecure(),
        maxAge: sessionMaxAgeSeconds,
        path: "/"
    });
    return NextResponse.json({ user: { id: user.id, email: user.email, displayName: user.displayName } });
}

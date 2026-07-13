import { cookies } from "next/headers";
import { findSessionContext } from "@/server/auth/repository";

export const sessionCookieName = "atoms_demo_session";

export function isSessionCookieSecure(): boolean {
    return process.env.NODE_ENV === "production" && process.env.COOKIE_SECURE !== "false";
}

export async function getCurrentSession() {
    const token = (await cookies()).get(sessionCookieName)?.value;
    return token ? findSessionContext(token) : undefined;
}

export async function getWorkspaceId(): Promise<string | undefined> {
    return (await getCurrentSession())?.workspace.id;
}

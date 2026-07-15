export async function register() {
    if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.SKIP_DB_MIGRATIONS === "true") return;
    const { recoverGraphRunsOnce } = await import("@/server/agents/graph-runtime");
    await recoverGraphRunsOnce();
}

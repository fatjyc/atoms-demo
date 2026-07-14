export function resolveProviderBaseUrl(...candidates: Array<string | undefined>) {
    const value = candidates.map((candidate) => candidate?.trim()).find(Boolean);
    if (!value) return undefined;

    let parsed: URL;
    try {
        parsed = new URL(value);
    } catch {
        throw new Error("模型 BASE_URL 必须是有效的 HTTP(S) 地址");
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error("模型 BASE_URL 只支持 HTTP 或 HTTPS");
    }
    return value.replace(/\/+$/, "");
}

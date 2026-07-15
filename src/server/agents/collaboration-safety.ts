const sensitivePatterns = [
    /\bsk-[a-z0-9_-]{8,}\b/gi,
    /\b(?:api[_-]?key|token|secret|password)\s*[:=]\s*[^\s,;]+/gi,
    /\bBearer\s+[a-z0-9._~+\/-]+=*/gi,
    /\b(?:session|cookie)\s*[:=]\s*[^\s,;]+/gi
];

export function sanitizeCollaborationText(value: string) {
    return sensitivePatterns.reduce((current, pattern) => current.replace(pattern, "[已隐藏敏感信息]"), value).slice(0, 4000);
}

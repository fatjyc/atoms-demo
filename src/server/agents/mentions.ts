import type { DevelopmentAgentRole } from "@/shared/agent-collaboration";

const supportedAgentNames: Record<string, DevelopmentAgentRole> = {
    mike: "leader",
    emma: "product",
    bob: "architect",
    alex: "engineer",
    quinn: "quality"
};

const deferredAgentNames = new Set(["david", "iris", "sarah", "seo", "researcher"]);

export function parseAgentMentions(content: string) {
    const tokens = [...content.matchAll(/@([a-z][a-z0-9_-]*)/gi)].map((match) => match[1]!.toLowerCase());
    const roles = [...new Set(tokens.flatMap((token) => supportedAgentNames[token] ? [supportedAgentNames[token]] : []))];
    const unsupported = [...new Set(tokens.filter((token) => deferredAgentNames.has(token)))];
    const unknown = [...new Set(tokens.filter((token) => !supportedAgentNames[token] && !deferredAgentNames.has(token)))];
    return { roles, unsupported, unknown };
}

export function mentionErrorMessage(content: string) {
    const parsed = parseAgentMentions(content);
    if (parsed.unsupported.length) {
        return `@${parsed.unsupported.join("、@")} 暂不在开发型 Demo 范围内。你可以 @Mike 拆解开发任务，或 @Alex 直接实现功能。`;
    }
    if (parsed.unknown.length) return `无法识别 @${parsed.unknown.join("、@")}。当前可用成员：@Mike、@Emma、@Bob、@Alex、@Quinn。`;
    return undefined;
}

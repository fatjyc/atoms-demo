export function isAgentCollaborationEnabled(value = process.env.AGENT_COLLABORATION_ENABLED) {
    return value === "true" || value === "1";
}

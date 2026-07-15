export const developmentAgentRoles = ["leader", "product", "architect", "engineer", "quality"] as const;
export type DevelopmentAgentRole = (typeof developmentAgentRoles)[number];

export const agentTaskStatuses = ["draft", "queued", "running", "completed", "failed", "cancelled", "blocked"] as const;
export type AgentTaskStatus = (typeof agentTaskStatuses)[number];

export const collaborationMessageTypes = ["text", "plan", "summary", "status"] as const;
export type CollaborationMessageType = (typeof collaborationMessageTypes)[number];

export const collaborationMessageStatuses = ["active", "queued_for_next_run", "superseded"] as const;
export type CollaborationMessageStatus = (typeof collaborationMessageStatuses)[number];

export const teamPlanStatuses = ["draft", "awaiting_approval", "approved", "superseded", "cancelled"] as const;
export type TeamPlanStatus = (typeof teamPlanStatuses)[number];

export const agentActivityTypes = [
    "task.created",
    "task.assigned",
    "task.started",
    "artifact.saved",
    "file.changed",
    "validation.completed",
    "repair.started",
    "repair.completed",
    "task.handoff",
    "task.blocked",
    "run.summary"
] as const;
export type AgentActivityType = (typeof agentActivityTypes)[number];

export const developmentAgents: Record<DevelopmentAgentRole, {
    name: string;
    title: string;
    responsibility: string;
    allowedArtifacts: string[];
}> = {
    leader: {
        name: "Mike",
        title: "团队负责人",
        responsibility: "理解目标、制定计划、协调任务并汇总结果。",
        allowedArtifacts: []
    },
    product: {
        name: "Emma",
        title: "产品经理",
        responsibility: "澄清用户、目标、功能范围和验收标准。",
        allowedArtifacts: ["product_spec"]
    },
    architect: {
        name: "Bob",
        title: "系统架构师",
        responsibility: "设计应用结构、组件边界、交互和文件计划。",
        allowedArtifacts: ["app_plan"]
    },
    engineer: {
        name: "Alex",
        title: "软件工程师",
        responsibility: "实现应用、迭代功能并修复经过验证的问题。",
        allowedArtifacts: ["file_set", "patch_set"]
    },
    quality: {
        name: "Quinn",
        title: "质量工程师",
        responsibility: "基于真实诊断检查实现并守住发布质量门禁。",
        allowedArtifacts: ["validation", "qa_report"]
    }
};

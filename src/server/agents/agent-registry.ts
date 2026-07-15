import type { z } from "zod";
import { teamPlanSchema } from "@/shared/schemas/collaboration";
import type { DevelopmentAgentRole } from "@/shared/agent-collaboration";
import {
    appPlanSchema,
    fileSetSchema,
    patchSetSchema,
    productSpecSchema,
    qaReportSchema,
    runSummarySchema
} from "./schemas";
import type { AgentTask } from "./providers/types";
import { teamLeaderPlanningInstruction } from "./team-plan";

export const agentDefinitionKeys = [
    "leader_plan",
    "leader_summary",
    "product_spec",
    "architecture",
    "engineering",
    "repair",
    "quality",
    "engineer_summary"
] as const;

export type AgentDefinitionKey = (typeof agentDefinitionKeys)[number];
export type AgentArtifactKind = "product_spec" | "app_plan" | "file_set" | "validation" | "qa_report" | "patch_set";

export interface AgentDefinition<T = unknown> {
    key: AgentDefinitionKey;
    role: DevelopmentAgentRole;
    task: AgentTask;
    system: string;
    schema: z.ZodType<T>;
    buildContext: (input: unknown) => unknown;
    readableArtifacts: readonly AgentArtifactKind[];
    writableArtifacts: readonly AgentArtifactKind[];
}

const summaryInstruction = "根据真实任务终态、结构化产物、Validation 和 Snapshot 生成面向用户的简洁中文汇报。不得宣称未完成的工作已经完成。";
const explicitContext = (input: unknown) => input;

export const agentRegistry: Record<AgentDefinitionKey, AgentDefinition> = {
    leader_plan: {
        key: "leader_plan",
        role: "leader",
        task: "team_leader",
        system: teamLeaderPlanningInstruction,
        schema: teamPlanSchema,
        buildContext: explicitContext,
        readableArtifacts: [],
        writableArtifacts: []
    },
    leader_summary: {
        key: "leader_summary",
        role: "leader",
        task: "run_summary",
        system: `你是开发团队负责人 Mike。${summaryInstruction}`,
        schema: runSummarySchema,
        buildContext: explicitContext,
        readableArtifacts: ["product_spec", "app_plan", "validation", "qa_report"],
        writableArtifacts: []
    },
    product_spec: {
        key: "product_spec",
        role: "product",
        task: "planner",
        system: "你是产品经理 Emma。将用户需求整理为小而完整的产品规格，不生成代码。",
        schema: productSpecSchema,
        buildContext: explicitContext,
        readableArtifacts: ["product_spec"],
        writableArtifacts: ["product_spec"]
    },
    architecture: {
        key: "architecture",
        role: "architect",
        task: "architect",
        system: "你是系统架构师 Bob。根据产品规格设计精简的前端 React 应用结构、交互和文件计划。",
        schema: appPlanSchema,
        buildContext: explicitContext,
        readableArtifacts: ["product_spec", "app_plan"],
        writableArtifacts: ["app_plan"]
    },
    engineering: {
        key: "engineering",
        role: "engineer",
        task: "builder",
        system: "你是软件工程师 Alex。生成符合文件协议、可以在 Sandpack 中运行的 React TypeScript 文件。必须提供 /App.tsx，只使用白名单依赖并实现真实可见交互。存在当前文件时只修改完成迭代或 Bug 修复所需的最小文件集合。",
        schema: fileSetSchema,
        buildContext: explicitContext,
        readableArtifacts: ["product_spec", "app_plan", "file_set", "patch_set"],
        writableArtifacts: ["file_set"]
    },
    repair: {
        key: "repair",
        role: "engineer",
        task: "repair",
        system: "你是软件工程师 Alex。根据真实诊断对文件进行最小修改，不重构无关代码。",
        schema: patchSetSchema,
        buildContext: explicitContext,
        readableArtifacts: ["file_set", "validation", "qa_report", "patch_set"],
        writableArtifacts: ["patch_set"]
    },
    quality: {
        key: "quality",
        role: "quality",
        task: "qa",
        system: "你是质量工程师 Quinn。根据产品目标、候选文件和真实 Sandpack 诊断决定通过、修复或拒绝。",
        schema: qaReportSchema,
        buildContext: explicitContext,
        readableArtifacts: ["product_spec", "app_plan", "file_set", "validation", "patch_set", "qa_report"],
        writableArtifacts: ["qa_report"]
    },
    engineer_summary: {
        key: "engineer_summary",
        role: "engineer",
        task: "run_summary",
        system: `你是软件工程师 Alex。${summaryInstruction}`,
        schema: runSummarySchema,
        buildContext: explicitContext,
        readableArtifacts: ["file_set", "validation", "qa_report", "patch_set"],
        writableArtifacts: []
    }
};

export function getAgentDefinition<T = unknown>(key: AgentDefinitionKey): AgentDefinition<T> {
    const definition = agentRegistry[key];
    if (!definition) throw new Error(`未知 Agent 定义：${key}`);
    return definition as AgentDefinition<T>;
}

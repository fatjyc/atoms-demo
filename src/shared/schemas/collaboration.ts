import { z } from "zod";
import {
    agentActivityTypes,
    agentTaskStatuses,
    collaborationMessageStatuses,
    collaborationMessageTypes,
    developmentAgentRoles,
    teamPlanStatuses
} from "@/shared/agent-collaboration";

export const developmentAgentRoleSchema = z.enum(developmentAgentRoles);
export const agentTaskStatusSchema = z.enum(agentTaskStatuses);
export const collaborationMessageTypeSchema = z.enum(collaborationMessageTypes);
export const collaborationMessageStatusSchema = z.enum(collaborationMessageStatuses);
export const teamPlanStatusSchema = z.enum(teamPlanStatuses);
export const agentActivityTypeSchema = z.enum(agentActivityTypes);

export const teamPlanTaskSchema = z.object({
    key: z.string().trim().min(1).max(48),
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().min(1).max(1000),
    role: developmentAgentRoleSchema,
    dependsOn: z.array(z.string().trim().min(1).max(48)).max(7),
    expectedArtifact: z.enum(["product_spec", "app_plan", "file_set", "validation", "qa_report", "patch_set"]).nullable(),
    completionCriteria: z.array(z.string().trim().min(1).max(300)).min(1).max(8)
});

export const teamPlanSchema = z.object({
    goal: z.string().trim().min(1).max(1200),
    summary: z.string().trim().min(1).max(1200),
    tasks: z.array(teamPlanTaskSchema).min(2).max(8),
    skippedRoles: z.array(z.object({ role: developmentAgentRoleSchema, reason: z.string().trim().min(1).max(300) })).max(5)
});

export const projectMessageInputSchema = z.object({
    content: z.string().trim().min(6, "请更具体地描述开发需求").max(4000, "消息不能超过 4000 个字符"),
    mode: z.enum(["quick", "team"]),
    idempotencyKey: z.string().trim().min(8).max(120)
});

export const collaborationActivityPayloadSchema = z.object({
    artifactId: z.string().uuid().optional(),
    snapshotId: z.string().uuid().optional(),
    files: z.array(z.object({
        path: z.string().min(1).max(240),
        operation: z.enum(["added", "modified", "removed"])
    })).max(24).optional(),
    diagnostics: z.array(z.object({
        severity: z.enum(["error", "warning"]),
        message: z.string().min(1).max(1000),
        file: z.string().max(240).optional()
    })).max(50).optional(),
    attempt: z.number().int().min(0).max(2).optional()
}).strict();

export type TeamPlan = z.infer<typeof teamPlanSchema>;
export type TeamPlanTask = z.infer<typeof teamPlanTaskSchema>;
export type ProjectMessageInput = z.infer<typeof projectMessageInputSchema>;

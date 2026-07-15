import { z } from "zod";

export const productSpecSchema = z.object({
    name: z.string().min(1),
    oneLineSummary: z.string().min(1),
    targetUser: z.string().min(1),
    primaryGoal: z.string().min(1),
    primaryFlow: z.array(z.string().min(1)).min(1),
    features: z.array(
        z.object({
            id: z.string().min(1),
            title: z.string().min(1),
            description: z.string().min(1),
            priority: z.enum(["must", "should"])
        })
    ),
    visualDirection: z.object({
        mood: z.string(),
        typography: z.string(),
        colorIntent: z.string()
    }),
    nonGoals: z.array(z.string()),
    acceptanceCriteria: z.array(z.string()).min(1)
});

export const appPlanSchema = z.object({
    routePlan: z.array(z.object({ path: z.string(), purpose: z.string() })),
    componentPlan: z.array(
        z.object({
            name: z.string(),
            responsibility: z.string(),
            state: z.array(z.string())
        })
    ),
    interactionPlan: z.array(z.object({ trigger: z.string(), result: z.string() })),
    filePlan: z.array(z.object({ path: z.string(), purpose: z.string() })),
    dataStrategy: z.enum(["in-memory-seed", "local-storage"]),
    risks: z.array(z.string())
});

export const fileSetSchema = z.object({
    files: z.array(z.object({ path: z.string().min(1), content: z.string() })).min(1).max(24),
    entryFile: z.string().min(1),
    changedFiles: z.array(z.string()),
    implementationSummary: z.string().min(1)
});

export const qaReportSchema = z.object({
    verdict: z.enum(["approve", "repair", "reject"]),
    summary: z.string(),
    issues: z.array(
        z.object({
            category: z.enum(["contract", "compile", "runtime", "requirement"]),
            severity: z.enum(["blocking", "non-blocking"]),
            file: z.string().nullable().describe("相关文件路径；没有明确文件时为 null"),
            diagnosis: z.string(),
            expectedFix: z.string()
        })
    )
});

export const validationResultSchema = z.object({
    valid: z.boolean(),
    stage: z.enum(["contract", "compile", "runtime"]),
    diagnostics: z.array(
        z.object({
            file: z.string().optional(),
            line: z.number().optional(),
            column: z.number().optional(),
            severity: z.enum(["error", "warning"]),
            message: z.string()
        })
    )
});

export const patchSetSchema = z.object({
    changes: z.array(
        z.object({
            path: z.string(),
            operation: z.enum(["replace", "create", "delete"]),
            content: z.string().nullable().describe("create/replace 的完整文件内容；delete 时为 null")
        })
    ).max(24),
    summary: z.string()
});

export const runSummarySchema = z.object({
    status: z.enum(["completed", "failed", "cancelled"]),
    headline: z.string().min(1).max(160),
    summary: z.string().min(1).max(2000),
    completedItems: z.array(z.string().min(1).max(300)).max(12),
    validationSummary: z.string().min(1).max(800),
    unfinishedItems: z.array(z.string().min(1).max(300)).max(12),
    nextSteps: z.array(z.string().min(1).max(300)).max(8)
});

export type ProductSpec = z.infer<typeof productSpecSchema>;
export type AppPlan = z.infer<typeof appPlanSchema>;
export type FileSet = z.infer<typeof fileSetSchema>;
export type QAReport = z.infer<typeof qaReportSchema>;
export type PatchSet = z.infer<typeof patchSetSchema>;
export type ValidationResult = z.infer<typeof validationResultSchema>;
export type RunSummary = z.infer<typeof runSummarySchema>;

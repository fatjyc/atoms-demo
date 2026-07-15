import { z } from "zod";

export const createProjectSchema = z.object({
    prompt: z.string().trim().min(12, "请更具体地描述想生成的应用").max(4000, "需求不能超过 4000 个字符"),
    mode: z.enum(["quick", "team"]),
    startRun: z.boolean().optional().default(false)
});

export type CreateProjectInput = z.infer<typeof createProjectSchema>;

export const createRunSchema = z.object({
    mode: z.enum(["quick", "team"]),
    request: z.string().trim().min(6).max(4000).optional()
});

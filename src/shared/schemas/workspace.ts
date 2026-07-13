import { z } from "zod";

export const createWorkspaceSchema = z.object({
    displayName: z.string().trim().min(1, "请输入名称").max(40, "名称不能超过 40 个字符")
});

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;

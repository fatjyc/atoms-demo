import { z } from "zod";

const email = z.string().trim().toLowerCase().email("请输入有效邮箱").max(254);
const password = z.string().min(8, "密码至少需要 8 个字符").max(128, "密码不能超过 128 个字符");

export const registerSchema = z.object({
    displayName: z.string().trim().min(1, "请输入名称").max(40),
    email,
    password
});

export const loginSchema = z.object({ email, password });

import { z } from "zod";

const email = z.string().trim().toLowerCase().min(1, "请输入邮箱").email("请输入有效邮箱").max(254, "邮箱不能超过 254 个字符");
const password = z.string().min(8, "密码至少需要 8 个字符").max(128, "密码不能超过 128 个字符");

export const authFieldSchemas = {
    displayName: z.string().trim().min(1, "请输入名称").max(40, "名称不能超过 40 个字符"),
    email,
    password
};

export const registerSchema = z.object({
    displayName: authFieldSchemas.displayName,
    email,
    password
});

export const loginSchema = z.object({ email, password });

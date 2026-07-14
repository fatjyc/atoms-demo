import { ZodError } from "zod";
import { FileProtocolError } from "./file-protocol";

export function publicAgentError(error: unknown, fallback: string) {
    if (error instanceof FileProtocolError) return error.message;
    if (error instanceof ZodError) return "模型输出未通过结构校验";
    if (error instanceof Error && /未返回符合 Schema|找不到 Builder FileSet/.test(error.message)) return error.message;
    return fallback;
}

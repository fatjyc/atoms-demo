import type { ModelProvider, GenerateObjectRequest, ModelResult } from "./types";

const titleFromPrompt = (prompt: string) => prompt.replace(/[。！？.!?]/g, " ").trim().split(/\s+/).slice(0, 8).join(" ");

function mockValue(task: GenerateObjectRequest<unknown>["task"], prompt: string, context: unknown): unknown {
    const title = titleFromPrompt(prompt) || "新应用";
    if (task === "planner") {
        return {
            name: title,
            oneLineSummary: `面向目标用户的 ${title}`,
            targetUser: "希望快速完成核心任务的个人用户",
            primaryGoal: "通过一个清晰的主要流程完成需求",
            primaryFlow: ["查看概览", "操作核心列表", "获得即时反馈"],
            features: [
                { id: "overview", title: "概览", description: "展示关键状态和下一步行动", priority: "must" },
                { id: "workflow", title: "核心流程", description: "允许用户完成主要交互", priority: "must" }
            ],
            visualDirection: { mood: "克制、清晰、有编辑感", typography: "衬线标题搭配无衬线正文", colorIntent: "中性底色和单一强调色" },
            nonGoals: ["复杂权限", "服务端集成"],
            acceptanceCriteria: ["页面可以运行", "至少包含一个改变状态的交互", "移动端布局可用"]
        };
    }
    if (task === "architect") {
        return {
            routePlan: [{ path: "/", purpose: "完成主要用户流程" }],
            componentPlan: [
                { name: "App", responsibility: "组合页面和管理状态", state: ["items", "filter"] },
                { name: "ItemList", responsibility: "展示并操作项目", state: [] }
            ],
            interactionPlan: [{ trigger: "用户点击项目操作", result: "项目状态更新并即时反馈" }],
            filePlan: [
                { path: "/App.tsx", purpose: "应用入口" },
                { path: "/styles.css", purpose: "视觉样式" }
            ],
            dataStrategy: "local-storage",
            risks: ["模型生成代码必须遵守依赖白名单"]
        };
    }
    if (task === "builder") {
        return {
            files: [
                {
                    path: "/App.tsx",
                    content: `import { useState } from "react";\nimport "./styles.css";\n\nexport default function App() {\n  const [complete, setComplete] = useState(false);\n  return <main><span>ATOMS DEMO GENERATED</span><h1>${title}</h1><p>${prompt}</p><button onClick={() => setComplete(!complete)}>{complete ? "已完成" : "标记完成"}</button></main>;\n}`
                },
                {
                    path: "/styles.css",
                    content: `body{margin:0;background:#f1efe8;color:#18201c;font-family:system-ui}main{max-width:760px;margin:auto;padding:72px 24px}span{font:12px monospace;letter-spacing:.16em}h1{font:56px Georgia;margin:24px 0}p{line-height:1.7}button{border:0;border-radius:999px;background:#18201c;color:white;padding:12px 18px;cursor:pointer}`
                }
            ],
            entryFile: "/App.tsx",
            changedFiles: ["/App.tsx", "/styles.css"],
            implementationSummary: "生成一个包含真实状态交互的 React 应用"
        };
    }
    if (task === "qa") {
        const validation = (context as { validation?: { valid?: boolean; diagnostics?: Array<{ message: string }> } } | undefined)?.validation;
        if (validation?.valid === false) {
            return {
                verdict: "repair",
                summary: "Sandpack 返回阻塞错误，需要修复生成文件",
                issues: (validation.diagnostics ?? []).map((item) => ({
                    category: "compile",
                    severity: "blocking",
                    diagnosis: item.message,
                    expectedFix: "根据编译诊断修改相关文件"
                }))
            };
        }
        return { verdict: "approve", summary: "文件协议和核心交互满足当前验收标准", issues: [] };
    }
    const fileSet = (context as { fileSet?: { files?: Array<{ path: string; content: string }> } } | undefined)?.fileSet;
    return {
        changes: (fileSet?.files ?? []).map((file) => ({ path: file.path, operation: "replace", content: file.content.replace(/from\s+["']\.\/missing["']/, 'from "react"') })),
        summary: "根据编译诊断生成最小文件替换"
    };
}

export class MockProvider implements ModelProvider {
    readonly name = "mock" as const;
    readonly model = "atoms-demo-mock-v1";

    async generateObject<T>(request: GenerateObjectRequest<T>): Promise<ModelResult<T>> {
        await new Promise((resolve) => setTimeout(resolve, 350));
        return {
            data: request.schema.parse(mockValue(request.task, request.prompt, request.context)),
            provider: this.name,
            model: this.model
        };
    }
}

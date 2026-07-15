import type { ModelProvider, GenerateObjectRequest, ModelResult } from "./types";

const titleFromPrompt = (prompt: string) => prompt.replace(/[。！？.!?]/g, " ").trim().split(/\s+/).slice(0, 8).join(" ");

type MockScenario = "default" | "compact-team" | "plan-failed" | "handoff-failed" | "summary-failed" | "repair" | "repair-second" | "repair-exhausted" | "slow-repair" | "invalid-patch" | "slow" | "invalid";

function mockScenario(prompt: string): MockScenario {
    if (prompt.includes("[mock:plan-failed]")) return "plan-failed";
    if (prompt.includes("[mock:handoff-failed]")) return "handoff-failed";
    if (prompt.includes("[mock:summary-failed]")) return "summary-failed";
    if (prompt.includes("[mock:compact-team]")) return "compact-team";
    if (prompt.includes("[mock:invalid]")) return "invalid";
    if (prompt.includes("[mock:invalid-patch]")) return "invalid-patch";
    if (prompt.includes("[mock:repair-exhausted]")) return "repair-exhausted";
    if (prompt.includes("[mock:repair-second]")) return "repair-second";
    if (prompt.includes("[mock:slow-repair]")) return "slow-repair";
    if (prompt.includes("[mock:repair]")) return "repair";
    if (prompt.includes("[mock:slow]")) return "slow";
    return "default";
}

function mockValue(task: GenerateObjectRequest<unknown>["task"], prompt: string, context: unknown): unknown {
    const title = titleFromPrompt(prompt) || "新应用";
    const scenario = mockScenario(prompt);
    if (scenario === "invalid" || (scenario === "plan-failed" && task === "team_leader") || (scenario === "handoff-failed" && task === "builder") || (scenario === "summary-failed" && task === "run_summary")) return {};
    if (task === "team_leader") {
        const simple = scenario === "compact-team" || /样式|颜色|文案|bug|修复/i.test(prompt);
        return {
            goal: title,
            summary: simple ? "由 Alex 完成局部修改，Quinn 验证后由 Mike 汇报。" : "由 Emma 澄清产品目标，Bob 设计结构，Alex 实现，Quinn 验证后由 Mike 汇报。",
            skippedRoles: simple ? [
                { role: "product", reason: "需求边界明确，无需重新定义产品范围" },
                { role: "architect", reason: "局部修改不改变现有应用结构" }
            ] : [],
            tasks: simple ? [
                { key: "engineer", title: "实现修改", description: prompt, role: "engineer", dependsOn: [], expectedArtifact: "file_set", completionCriteria: ["只修改完成需求所需的文件"] },
                { key: "quality", title: "验证修改", description: "检查文件协议、编译诊断和需求结果", role: "quality", dependsOn: ["engineer"], expectedArtifact: "qa_report", completionCriteria: ["Validation 和核心验收通过"] },
                { key: "summary", title: "汇报结果", description: "向用户说明完成内容和验证结果", role: "leader", dependsOn: ["quality"], expectedArtifact: null, completionCriteria: ["提供清晰完成汇报"] }
            ] : [
                { key: "product", title: "整理产品目标", description: "明确用户、核心流程和验收标准", role: "product", dependsOn: [], expectedArtifact: "product_spec", completionCriteria: ["ProductSpec 完整可执行"] },
                { key: "architecture", title: "设计应用结构", description: "确定组件、交互和文件计划", role: "architect", dependsOn: ["product"], expectedArtifact: "app_plan", completionCriteria: ["AppPlan 覆盖核心流程"] },
                { key: "engineer", title: "实现应用", description: prompt, role: "engineer", dependsOn: ["architecture"], expectedArtifact: "file_set", completionCriteria: ["生成文件满足协议并包含真实交互"] },
                { key: "quality", title: "质量检查", description: "检查真实编译诊断和验收标准", role: "quality", dependsOn: ["engineer"], expectedArtifact: "qa_report", completionCriteria: ["Validation 和核心验收通过"] },
                { key: "summary", title: "汇报结果", description: "向用户说明完成内容和验证结果", role: "leader", dependsOn: ["quality"], expectedArtifact: null, completionCriteria: ["提供清晰完成汇报"] }
            ]
        };
    }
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
        const brokenImport = ["repair", "repair-second", "repair-exhausted", "slow-repair", "invalid-patch"].includes(scenario) ? 'import "./missing";\n' : "";
        return {
            files: [
                {
                    path: "/App.tsx",
                    content: `${brokenImport}import { useState } from "react";\nimport "./styles.css";\n\nexport default function App() {\n  const [complete, setComplete] = useState(false);\n  return <main><span>ATOMS DEMO GENERATED</span><h1>${title}</h1><p>${prompt}</p><button onClick={() => setComplete(!complete)}>{complete ? "已完成" : "标记完成"}</button></main>;\n}`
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
                    file: null,
                    diagnosis: item.message,
                    expectedFix: "根据编译诊断修改相关文件"
                }))
            };
        }
        return { verdict: "approve", summary: "文件协议和核心交互满足当前验收标准", issues: [] };
    }
    if (task === "run_summary") {
        const status = (context as { status?: "completed" | "failed" | "cancelled" } | undefined)?.status ?? "completed";
        return {
            status,
            headline: status === "completed" ? "开发任务已完成" : status === "cancelled" ? "本次运行已取消" : "本次运行未完成",
            summary: status === "completed" ? "团队已经完成实现并通过当前质量门禁。" : "团队已保留当前任务、产物和验证证据。",
            completedItems: status === "completed" ? ["完成受约束 React 应用实现", "保存结构化产物和版本"] : [],
            validationSummary: status === "completed" ? "真实 Sandpack Validation 与 Quinn 质量检查通过。" : "请查看保留的诊断与任务状态。",
            unfinishedItems: status === "completed" ? [] : ["仍有任务未进入成功终态"],
            nextSteps: status === "completed" ? ["预览应用并继续迭代"] : ["根据诊断调整需求后重试"]
        };
    }
    const fileSet = (context as { fileSet?: { files?: Array<{ path: string; content: string }> } } | undefined)?.fileSet;
    const attempt = (context as { attempt?: number } | undefined)?.attempt ?? 1;
    if (scenario === "invalid-patch") {
        return { changes: [{ path: "/../escape.ts", operation: "create", content: "export {}" }], summary: "返回无效补丁以验证安全边界" };
    }
    return {
        changes: (fileSet?.files ?? []).map((file) => ({
            path: file.path,
            operation: "replace",
            content: scenario === "repair-exhausted" || (scenario === "repair-second" && attempt === 1) ? file.content : file.content.replace('import "./missing";\n', "")
        })),
        summary: scenario === "repair-exhausted" ? "保留错误以验证修复次数上限" : "根据编译诊断生成最小文件替换"
    };
}

export class MockProvider implements ModelProvider {
    readonly name = "mock" as const;
    readonly model: string;

    constructor(model = "atoms-demo-mock-v1") {
        this.model = model;
    }

    async generateObject<T>(request: GenerateObjectRequest<T>): Promise<ModelResult<T>> {
        const scenario = mockScenario(request.prompt);
        const delay = scenario === "slow" || scenario === "slow-repair" ? 2_000 : 350;
        await new Promise((resolve) => setTimeout(resolve, delay));
        return {
            data: request.schema.parse(mockValue(request.task, request.prompt, request.context)),
            provider: this.name,
            model: this.model
        };
    }
}

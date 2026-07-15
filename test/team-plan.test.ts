import { describe, expect, test } from "vitest";
import { MockProvider } from "../src/server/agents/providers/mock";
import { teamPlanSchema } from "../src/shared/schemas/collaboration";
import { sortTeamPlanTasks, teamLeaderPlanningInstruction, validateTeamPlan } from "../src/server/agents/team-plan";

const validPlan = {
    goal: "完成阅读应用",
    summary: "先实现，再验证和汇报。",
    skippedRoles: [
        { role: "product" as const, reason: "需求明确" },
        { role: "architect" as const, reason: "结构简单" }
    ],
    tasks: [
        { key: "build", title: "实现", description: "实现应用", role: "engineer" as const, dependsOn: [], expectedArtifact: "file_set" as const, completionCriteria: ["文件有效"] },
        { key: "quality", title: "验证", description: "验证应用", role: "quality" as const, dependsOn: ["build"], expectedArtifact: "qa_report" as const, completionCriteria: ["验证通过"] },
        { key: "summary", title: "汇报", description: "汇报结果", role: "leader" as const, dependsOn: ["quality"], expectedArtifact: null, completionCriteria: ["说明结果"] }
    ]
};

describe("开发团队计划", () => {
    test("接受有界、无环且包含质量门禁的计划", () => {
        expect(validateTeamPlan(validPlan)).toEqual(validPlan);
        expect(sortTeamPlanTasks({ ...validPlan, tasks: [...validPlan.tasks].reverse() }).map((task) => task.key)).toEqual(["build", "quality", "summary"]);
    });

    test("拒绝循环依赖、未知依赖和缺少质量门禁", () => {
        expect(() => validateTeamPlan({
            ...validPlan,
            tasks: validPlan.tasks.map((task, index) => index === 0 ? { ...task, dependsOn: ["summary"] } : task)
        })).toThrow("循环依赖");
        expect(() => validateTeamPlan({
            ...validPlan,
            tasks: validPlan.tasks.map((task, index) => index === 0 ? { ...task, dependsOn: ["missing"] } : task)
        })).toThrow("不存在的依赖");
        expect(() => validateTeamPlan({ ...validPlan, tasks: validPlan.tasks.filter((task) => task.role !== "quality") })).toThrow();
    });

    test("Mock 团队负责人会为完整需求和局部修改生成不同计划", async () => {
        const provider = new MockProvider();
        const full = await provider.generateObject({ task: "team_leader", schema: teamPlanSchema, system: teamLeaderPlanningInstruction, prompt: "创建一个阅读管理应用" });
        const simple = await provider.generateObject({ task: "team_leader", schema: teamPlanSchema, system: teamLeaderPlanningInstruction, prompt: "修复按钮颜色 bug" });
        expect(validateTeamPlan(full.data).tasks.map((task) => task.role)).toEqual(["product", "architect", "engineer", "quality", "leader"]);
        expect(validateTeamPlan(simple.data).tasks.map((task) => task.role)).toEqual(["engineer", "quality", "leader"]);
    });
});

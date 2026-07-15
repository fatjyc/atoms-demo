import { teamPlanSchema, type TeamPlan } from "@/shared/schemas/collaboration";

export const MAX_TEAM_TASKS = 8;
export const MAX_HANDOFF_DEPTH = 4;

export const teamLeaderPlanningInstruction = `你是开发团队负责人 Mike。你的职责是把用户的开发目标整理为最小可行执行计划，并把任务委派给合适的专业成员。

可用角色：
- product：Emma，负责产品目标、用户流程和验收标准。
- architect：Bob，负责组件、交互、文件与技术结构。
- engineer：Alex，负责生成或修改受约束的 React TypeScript 文件。
- quality：Quinn，负责基于真实 Validation 和验收标准做质量检查。
- leader：Mike，只负责计划和最终汇报。

计划必须满足：
- 2 至 8 个任务，依赖图无环，最大交接深度 4。
- 必须包含 engineer、quality 和最终 leader 汇报任务。
- 简单样式、明确 Bug 或局部迭代可以跳过 product、architect，但必须解释原因。
- 不得创建数据分析、深度研究、SEO、广告、任意终端或后端执行任务。
- quality 必须依赖 engineer；最终 leader 汇报必须依赖 quality。
- 每个任务只产出该角色允许的结构化 Artifact。`;

export function validateTeamPlan(input: unknown): TeamPlan {
    const plan = teamPlanSchema.parse(input);
    if (plan.tasks.length > MAX_TEAM_TASKS) throw new Error(`团队计划最多允许 ${MAX_TEAM_TASKS} 个任务`);

    const tasks = new Map<string, TeamPlan["tasks"][number]>();
    for (const task of plan.tasks) {
        if (tasks.has(task.key)) throw new Error(`任务标识重复：${task.key}`);
        tasks.set(task.key, task);
    }
    for (const task of plan.tasks) {
        for (const dependency of task.dependsOn) {
            if (dependency === task.key) throw new Error(`任务不能依赖自身：${task.key}`);
            if (!tasks.has(dependency)) throw new Error(`任务 ${task.key} 引用了不存在的依赖：${dependency}`);
        }
    }

    const depthCache = new Map<string, number>();
    const visiting = new Set<string>();
    const depth = (key: string): number => {
        const cached = depthCache.get(key);
        if (cached !== undefined) return cached;
        if (visiting.has(key)) throw new Error("团队计划不能包含循环依赖");
        visiting.add(key);
        const task = tasks.get(key)!;
        const value = task.dependsOn.length ? 1 + Math.max(...task.dependsOn.map(depth)) : 0;
        visiting.delete(key);
        depthCache.set(key, value);
        return value;
    };
    const maxDepth = Math.max(...plan.tasks.map((task) => depth(task.key)));
    if (maxDepth > MAX_HANDOFF_DEPTH) throw new Error(`团队计划最大交接深度不能超过 ${MAX_HANDOFF_DEPTH}`);

    const engineerTasks = plan.tasks.filter((task) => task.role === "engineer");
    const qualityTasks = plan.tasks.filter((task) => task.role === "quality");
    const summaryTasks = plan.tasks.filter((task) => task.role === "leader");
    if (!engineerTasks.length) throw new Error("团队计划必须包含工程师任务");
    if (qualityTasks.length !== 1) throw new Error("团队计划必须包含且只能包含一个质量任务");
    if (summaryTasks.length !== 1) throw new Error("团队计划必须包含且只能包含一个负责人汇报任务");

    const quality = qualityTasks[0]!;
    if (!engineerTasks.some((task) => quality.dependsOn.includes(task.key))) throw new Error("质量任务必须依赖工程师任务");
    const summary = summaryTasks[0]!;
    if (!summary.dependsOn.includes(quality.key)) throw new Error("负责人汇报必须依赖质量任务");

    return plan;
}

export function sortTeamPlanTasks(plan: TeamPlan) {
    const validated = validateTeamPlan(plan);
    const remaining = new Map(validated.tasks.map((task) => [task.key, task]));
    const completed = new Set<string>();
    const ordered: TeamPlan["tasks"] = [];
    while (remaining.size) {
        const ready = [...remaining.values()].filter((task) => task.dependsOn.every((dependency) => completed.has(dependency)));
        if (!ready.length) throw new Error("团队计划不能包含循环依赖");
        for (const task of ready) {
            ordered.push(task);
            completed.add(task.key);
            remaining.delete(task.key);
        }
    }
    return ordered;
}

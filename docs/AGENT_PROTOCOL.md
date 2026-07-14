# Agent 协议

## 设计原则

Agent 是对持久化产物执行类型化转换的处理单元。只有角色名称并不足以构成 Agent：每个步骤都必须具备经过校验的输入、经过校验的输出、明确的状态转换规则和有次数限制的失败策略。

## 通用运行上下文

```ts
type RunMode = "quick" | "team";
type RunStatus =
    | "queued"
    | "running"
    | "validating"
    | "repairing"
    | "completed"
    | "failed"
    | "cancelled";

interface RunContext {
    workspaceId: string;
    projectId: string;
    runId: string;
    mode: RunMode;
    userRequest: string;
    currentSnapshotId?: string;
}
```

## Planner Agent

### 输入

- 用户原始需求
- 迭代场景中的现有 `ProductSpec`
- 存在已有版本时的当前应用摘要

### 输出：`ProductSpec`

```ts
interface ProductSpec {
    name: string;
    oneLineSummary: string;
    targetUser: string;
    primaryGoal: string;
    primaryFlow: string[];
    features: Array<{
        id: string;
        title: string;
        description: string;
        priority: "must" | "should";
    }>;
    visualDirection: {
        mood: string;
        typography: string;
        colorIntent: string;
    };
    nonGoals: string[];
    acceptanceCriteria: string[];
}
```

### 规则

- 优先完成一个完整的主要流程，不堆叠大量浅层功能。
- 对超出生成应用协议的需求进行拒绝或缩减。
- 不生成代码。

## Architect Agent

### 输入

- 通过校验的 `ProductSpec`
- 支持的运行环境协议
- 依赖白名单

### 输出：`AppPlan`

```ts
interface AppPlan {
    routePlan: Array<{ path: string; purpose: string }>;
    componentPlan: Array<{
        name: string;
        responsibility: string;
        state: string[];
    }>;
    interactionPlan: Array<{
        trigger: string;
        result: string;
    }>;
    filePlan: Array<{
        path: string;
        purpose: string;
    }>;
    dataStrategy: "in-memory-seed" | "local-storage";
    risks: string[];
}
```

### 规则

- 文件规划必须足够精简，以保证生成可靠性。
- 生成应用仅包含前端代码。
- 优先使用浏览器原生能力和经过允许的依赖。

## Builder Agent

### 输入

- `ProductSpec`
- `AppPlan`
- 运行环境协议
- 迭代场景中的现有文件
- 当前修改需求

### 输出：`FileSet`

```ts
interface GeneratedFile {
    path: string;
    content: string;
}

interface FileSet {
    files: GeneratedFile[];
    entryFile: string;
    changedFiles: string[];
    implementationSummary: string;
}
```

### 规则

- 只能输出支持的虚拟文件系统路径。
- 文件内容内部不得包含 Markdown 代码围栏。
- 不得导入白名单之外的依赖。
- 首次生成的应用必须包含至少一个改变状态的交互。
- 迭代时应修改尽可能少的文件。

## Validator

Validator 是确定性的应用代码，不是 LLM Agent。

### 输入

- `FileSet`
- 编译器诊断
- 预览运行时诊断

### 输出：`ValidationResult`

```ts
interface ValidationResult {
    valid: boolean;
    stage: "contract" | "compile" | "runtime";
    diagnostics: Array<{
        file?: string;
        line?: number;
        column?: number;
        severity: "error" | "warning";
        message: string;
    }>;
}
```

## QA Agent

### 输入

- `ProductSpec` 中的验收标准
- `AppPlan`
- `FileSet`
- `ValidationResult`

### 输出：`QAReport`

```ts
interface QAReport {
    verdict: "approve" | "repair" | "reject";
    summary: string;
    issues: Array<{
        category: "contract" | "compile" | "runtime" | "requirement";
        severity: "blocking" | "non-blocking";
        file?: string;
        diagnosis: string;
        expectedFix: string;
    }>;
}
```

### 规则

- 编译和运行诊断优先于推测性的质量评价。
- 只有阻塞问题才会触发自动修复。
- 纯视觉偏好属于非阻塞问题，除非违反 `ProductSpec`。

## Repair Agent

### 输入

- 当前 `FileSet`
- `ValidationResult`
- `QAReport`
- 当前修复次数

### 输出：`PatchSet`

```ts
interface PatchSet {
    changes: Array<{
        path: string;
        operation: "replace" | "create" | "delete";
        content?: string;
    }>;
    summary: string;
}
```

### 规则

- 只进行解决阻塞诊断所需的最小修改。
- 不重新设计无关部分。
- 每次运行最多进行两次自动修复。

## 状态机

```text
queued
  -> planning（仅团队模式）
  -> architecting（仅团队模式）
  -> building
  -> validating
      -> completed
      -> qa_review
          -> repairing -> validating
          -> failed

任意活动状态 -> cancelled
任意未处理异常 -> failed
```

## 流式事件

```ts
type RunEvent =
    | { type: "run.started"; runId: string }
    | { type: "step.started"; stepId: string; agent: string }
    | { type: "step.completed"; stepId: string; artifactId: string }
    | { type: "validation.completed"; result: ValidationResult }
    | { type: "repair.started"; attempt: number }
    | { type: "snapshot.created"; snapshotId: string }
    | { type: "run.completed"; snapshotId: string }
    | { type: "run.failed"; message: string }
    | { type: "run.cancelled" };
```

## 隐私与可解释性

- 持久化 Agent 摘要、结构化产物、诊断信息和文件变更。
- 不请求或展示模型的私有思维链。
- 用户可见的解释应指向导致该决策的产物或诊断依据。

## 版本与交付约束

- 每次迭代 Run 必须记录启动时的父 Snapshot，并把当前产品上下文和文件传给生成流程。
- 成功生成、迭代、修复或恢复只能创建新的不可变 Snapshot。
- ZIP 导出和公开分享必须引用明确的 Snapshot，不能引用可变化的项目头指针。
- 公开分享不得包含用户需求、Agent Artifact、账号、Workspace、其他版本或 Provider 配置。

## Why

当前 Demo 已经为 Mike、Emma、Bob、Alex 和 Quinn 提供独立模型调用、结构化产物与任务记录，但核心执行仍集中在单个 Orchestrator 的条件分支中，Mike 最终汇报也仍由模板生成，因此更接近“多角色工作流”而不是真正可恢复、可配置、可追踪的多 Agent 运行时。随着协作体验已经成为产品核心，需要用标准图运行时明确 Agent 边界，并为人工确认、外部 Validation、进程重启恢复和可选 Trace 提供统一基础。

## What Changes

- 引入 LangGraph JS，将开发团队模式和工程师模式统一迁移为持久化状态图。
- 将 Mike、Emma、Bob、Alex 和 Quinn 定义为独立 Agent，分别拥有角色 Prompt、输出 Schema、上下文构造器、允许产物和 Provider 配置。
- 使用 SQLite Checkpoint 保存图节点位置、暂停、恢复与重试状态，同时保留现有业务 SQLite 表作为 Run、消息、任务、Artifact、Activity 和 Snapshot 的事实来源。
- 将团队计划确认、计划调整和 Sandpack Validation 建模为可恢复的 Graph Interrupt/Resume 信号。
- 将 Mike 最终汇报升级为真实 Agent 调用，并在模型失败时保留确定性降级汇报。
- 支持全局默认 Provider/模型及按稳定角色键覆盖 Provider/模型，不要求不同 Agent 强制使用不同模型。
- 增加默认关闭、环境变量显式启用的 LangSmith Trace 适配器，并对输入、输出和标签执行敏感信息过滤。
- 保留现有 HTTP API、SSE、旧项目投影和 `run_steps` 兼容层；提供单运行时回滚开关，但禁止同一 Run 双重执行。

## Capabilities

### New Capabilities

- `langgraph-agent-runtime`: 定义两种模式的持久化 LangGraph、人工确认、外部 Validation、取消、恢复和明确终态。
- `role-isolated-agent-execution`: 定义独立 Agent 注册、角色上下文、结构化输出、允许产物和按角色 Provider/模型覆盖。
- `agent-runtime-tracing`: 定义默认关闭的 LangSmith Trace、节点与调用关联、敏感信息过滤和无外部依赖降级行为。

### Modified Capabilities

无。当前相关能力仍位于未归档变更中，本变更通过新的运行时能力扩展现有开发协作实现。

## Impact

- 新增 `@langchain/langgraph`、`@langchain/core`、`@langchain/langgraph-checkpoint-sqlite` 和 `langsmith` 依赖。
- 重构 Agent Orchestrator、团队规划、Validation/Repair、Provider 解析和 API 启动/恢复入口。
- SQLite 将新增 LangGraph Checkpoint 表，但现有业务表、迁移和公开投影保持兼容。
- 部署环境增加角色级模型配置、运行时选择和可选 LangSmith 配置。
- 需要扩展单元、集成、E2E、Docker 数据卷重建、进程重启恢复和真实 Provider Smoke Test。

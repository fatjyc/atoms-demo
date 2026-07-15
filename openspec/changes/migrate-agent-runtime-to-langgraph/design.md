## Context

当前服务端已经把项目、Run、Step、Artifact、Snapshot、会话、计划、Agent 任务和活动持久化到 SQLite，并通过 SSE 向项目页投影执行过程。Emma、Bob、Alex 和 Quinn 会产生独立 Provider 调用，但调用选择、局部状态和流程推进仍集中在 `orchestrator.ts` 与 `validation-service.ts`；Mike 规划使用模型，终态汇报则由模板生成。计划确认和浏览器 Validation 由不同 API 继续流程，进程重启后只能依靠业务状态推断，而没有标准的工作流 Checkpoint。

部署仍是单实例、SQLite、有限 CPU/内存和受控模型额度。生成文件是不可信输入，现有文件协议、Sandpack 隔离、Validation、Repair 上限、工作区授权和公开分享边界不能因引入框架而放宽。所有项目文档、用户文案和错误反馈继续使用中文。

## Goals / Non-Goals

**Goals:**

- 用 LangGraph 明确表达团队模式和工程师模式的节点、条件边、暂停、恢复、取消和终态。
- 让每个开发 Agent 成为独立、可测试、可配置的定义，而不是 Orchestrator 中的角色分支。
- 复用现有业务数据库、Artifact、Activity、SSE、Snapshot 和授权边界。
- 使用 SQLite Checkpoint 支持计划确认、Validation 等待和进程重启恢复，且不重复 Provider 调用。
- 支持角色级 Provider/模型覆盖，并记录每个节点的可靠调用元数据。
- 为 LangSmith 提供默认关闭、安全过滤、失败不阻塞产品运行的 Trace 接口。

**Non-Goals:**

- 不允许 Agent 自由创建新 Agent、无限递归追加任务或执行任意 Shell。
- 不要求 Agent 并行执行；首版继续按有界依赖图串行调度。
- 不用 LangGraph Checkpoint 取代业务表或公开 API。
- 不迁移到分布式队列、Redis、Postgres 或独立 Worker 服务。
- 不在本变更扩展数据分析、深度研究、SEO、广告或后端代码执行 Agent。

## Decisions

### 业务状态与 Graph Checkpoint 分层

现有 SQLite 业务表继续作为 Run、消息、计划、任务、Artifact、Activity、Validation 和 Snapshot 的唯一事实来源。LangGraph State 只保存恢复流程所需的稳定标识和控制信号，包括 `runId`、`projectId`、`workspaceId`、`sourceMessageId`、`planId`、当前任务、Artifact ID、Validation 结果引用、修复次数和终态原因。

使用 `@langchain/langgraph-checkpoint-sqlite` 在同一数据库文件中维护框架 Checkpoint 表，并通过独立 `better-sqlite3` 连接启用 WAL 与 busy timeout。大文件和完整 Artifact 不复制到 Checkpoint；节点按 ID 从业务 Repository 读取权威内容。

备选方案是只使用 MemorySaver。该方案无法满足容器重启和数据卷重建后的恢复要求。另一方案是把全部业务数据放入 Graph State，会造成 Checkpoint 膨胀、权限投影重复和版本语义不清。

### 两种模式使用同一运行时

开发团队图包含：初始化、Mike 规划、计划持久化、等待确认、任务物化、依赖调度、Emma、Bob、Alex、等待 Validation、Quinn、Repair、Mike 汇报和终态持久化。工程师图复用同一 State 与节点，只创建 Alex、等待 Validation、Quinn、Repair 和 Alex 汇报路径。

图使用 `runId` 作为 LangGraph `thread_id`。同一 Run 只能由一个运行时执行；`AGENT_RUNTIME=langgraph|legacy` 用于应急回滚，默认 `langgraph`，不会进行影子双跑。

备选方案是只迁移团队模式。该方案会长期保留两套调度、取消和恢复语义，使测试与维护成本更高。

### 人工确认和外部验证使用 Interrupt/Resume

Mike 计划节点写入业务计划和消息后进入 `awaiting_approval` Interrupt。确认接口先原子批准业务计划，再以 `plan_approved` 信号恢复图；调整接口追加用户消息并以 `plan_adjusted` 信号恢复到 Mike 规划节点，旧计划仍按现有规则标记为已替代。

Alex 保存候选 FileSet 并把 Run 设为 `validating` 后进入 Validation Interrupt。Sandpack 提交真实诊断时先幂等保存 Validation，再以 `validation_received` 信号恢复 Quinn。取消接口写入权威取消状态，并在图暂停时发送 `cancelled` 信号；每个节点在 Provider 调用和副作用前重新读取 Run 状态。

### Agent Registry 明确角色边界

新增稳定的 Agent Registry。每个 `AgentDefinition` 包含角色键、展示身份、Provider 任务类型、System Prompt、Zod 输出 Schema、上下文构造器、允许读取/写入的 Artifact 和终态摘要策略。Graph 节点通过统一 `executeAgent` 调用定义，不再包含角色专用模型分支。

模型仍输出受约束结构化对象，不引入无限 ReAct 工具循环。节点可以调用经过白名单的服务端能力，例如读取允许 Artifact、保存结构化产物、校验文件协议和记录活动；Provider 不能直接伪造工具执行结果。

Mike 最终汇报改为 `run_summary` 结构化调用，消费计划、任务终态、Validation、Snapshot 和未完成项。若调用失败，服务端使用确定性中文模板完成终态，且记录降级原因。

### Provider 配置采用全局默认与角色覆盖

现有 `AI_PROVIDER` 和厂商模型配置继续作为默认值。角色可使用 `AGENT_LEADER_PROVIDER/MODEL`、`AGENT_PRODUCT_PROVIDER/MODEL`、`AGENT_ARCHITECT_PROVIDER/MODEL`、`AGENT_ENGINEER_PROVIDER/MODEL` 和 `AGENT_QUALITY_PROVIDER/MODEL` 覆盖。API Key 与 Base URL 继续使用现有厂商级配置，未配置覆盖时完全回退到全局默认。

Run 记录启动时的默认配置；每个 Agent Task 记录实际 Provider、模型、耗时和可靠 Token。预算仍按整个 Run 聚合，不因角色覆盖而绕过调用次数和 Token 上限。

### LangSmith 通过可选 Trace Sink 接入

定义 `AgentTraceSink`，默认实现为 No-op。仅当 `LANGSMITH_TRACING=true` 且凭据完整时创建 LangSmith 实现。Graph、节点、Provider、Interrupt 和 Resume 使用 `runId`、`taskId`、角色、模式和版本作为关联标签。

Trace 输入输出必须经过白名单投影：允许目标摘要、结构化 Schema 名称、Artifact 类型、文件数量、诊断数量、Provider 元数据和终态；禁止密钥、Cookie、完整私有日志、模型私有推理、未授权路径和公开分享令牌。Trace 上传失败只记录清洗后的服务端警告，不改变 Run 状态。

### 兼容现有 API 与投影

创建项目、提交消息、确认/调整计划、提交 Validation 和取消的 HTTP 路径与响应结构保持稳定，内部从 `executeRun`/`executeTeamPlanning` 切换到 `startGraphRun`/`resumeGraphRun`。现有 `run_steps` 暂时作为兼容投影，由节点同步状态；旧项目无需 Graph Checkpoint 仍通过当前精简投影读取。

业务事件仍先提交数据库再发送 SSE。可增加内部 Graph 节点元数据，但公开客户端只接收现有白名单消息、任务和活动事件。

### 单实例恢复策略

数据库初始化完成后执行一次进程级恢复扫描。`planning`、`running` 和 `repairing` Run 从最新 Checkpoint 恢复；`awaiting_approval` 和 `validating` 保持暂停；无 Checkpoint 的旧活动 Run 使用业务状态安全失败并给出可重试提示，不猜测已完成的 Provider 调用。

恢复器使用模块级单例和 Run 级互斥避免同一进程重复启动。现有唯一活动 Run 索引和 Checkpoint `thread_id` 共同限制同项目并发。

## Risks / Trade-offs

- [业务状态与 Checkpoint 可能不一致] → 节点先提交业务事务，再写可恢复控制状态；恢复时以业务数据库为权威并执行幂等校验。
- [Next.js 请求结束后后台图执行可能被进程终止] → 使用 SQLite Checkpoint 和启动恢复扫描；所有 Provider 与持久化步骤使用幂等键。
- [同一 SQLite 文件多连接产生锁竞争] → 启用 WAL、busy timeout、短事务和串行 Provider 调度，并在 Docker 重建测试中验证。
- [LangGraph 迁移引入行为回归] → 保留 `AGENT_RUNTIME=legacy` 单运行时回滚开关和现有业务投影，不删除旧数据结构。
- [LangSmith 泄露用户内容] → 默认关闭、显式启用、白名单投影和负向敏感信息测试。
- [角色模型覆盖增加成本不可预测性] → 继续强制 Run 级调用和 Token 预算，并在任务卡展示实际可靠元数据。
- [真实 Mike 汇报失败影响成功交付] → 使用确定性降级汇报，Snapshot 和质量结论不依赖总结模型成功。

## Migration Plan

1. 增加依赖、环境变量、Agent Registry、角色 Provider Resolver、Trace Sink 和 Graph State，不切换生产入口。
2. 实现团队图与工程师图，并用 Mock Provider 完成节点、Interrupt、Resume、Repair 和恢复测试。
3. 将现有计划、任务、Artifact、Validation、Activity 与 Snapshot Repository 接入节点，保持 API 和 SSE 兼容。
4. 通过 `AGENT_RUNTIME=langgraph` 切换本地和测试环境，执行完整 E2E、进程重启和 SQLite 数据卷重建。
5. 使用真实 Provider 分别完成工程师模式和团队模式 Smoke，并验证角色级模型覆盖与预算。
6. 部署时默认 LangGraph、LangSmith 关闭；出现阻断问题时只切换 `AGENT_RUNTIME=legacy` 并重启，不回滚业务数据或 Checkpoint 表。

## Open Questions

无。首版采用单实例、串行任务图、同库 SQLite Checkpoint、两种模式统一迁移、角色可覆盖模型和默认关闭 Trace。

## 1. 基线、依赖与切换边界

- [x] 1.1 在当前候选上执行 Typecheck、Lint、单元测试、生产构建和核心 E2E，记录迁移前基线。
- [x] 1.2 安装并锁定 `@langchain/langgraph`、`@langchain/core`、`@langchain/langgraph-checkpoint-sqlite` 和 `langsmith` 兼容版本。
- [x] 1.3 增加 `AGENT_RUNTIME=langgraph|legacy` 配置解析，默认使用 LangGraph，并拒绝无效值。
- [x] 1.4 保证同一 Run 只选择一个运行时，禁止 legacy 与 LangGraph 影子双跑。
- [x] 1.5 为旧运行时保留应急回滚入口，并增加运行时选择单元测试。
- [x] 1.6 更新 `.env.example` 和中文配置说明，LangSmith 默认保持关闭。

## 2. 独立 Agent 契约与注册表

- [x] 2.1 定义 `AgentDefinition`、`AgentExecutionContext`、`AgentExecutionResult` 和稳定角色映射。
- [x] 2.2 将 Mike 规划 Prompt 与 TeamPlan Schema 注册为独立 leader Agent 定义。
- [x] 2.3 将 Emma 产品 Prompt、ProductSpec Schema 和允许 Artifact 注册为 product Agent 定义。
- [x] 2.4 将 Bob 架构 Prompt、AppPlan Schema 和允许 Artifact 注册为 architect Agent 定义。
- [x] 2.5 将 Alex 生成/迭代 Prompt、FileSet/PatchSet Schema 和文件权限注册为 engineer Agent 定义。
- [x] 2.6 将 Quinn QA Prompt、QAReport Schema 和 Validation 权限注册为 quality Agent 定义。
- [x] 2.7 增加 Mike 与 Alex 的结构化最终汇报 Schema 和 Agent 定义。
- [x] 2.8 实现 Agent Registry 查询与角色白名单校验，未知角色必须明确失败。
- [x] 2.9 为每个 Agent 的 Prompt、Schema、允许 Artifact 和任务类型增加单元测试。

## 3. 角色级 Provider 与统一执行器

- [x] 3.1 实现全局默认 Provider/模型与五个稳定角色的 Provider/模型覆盖解析。
- [x] 3.2 保持现有厂商 API Key、Base URL 和 Provider 构造兼容，角色未覆盖时回退全局默认。
- [x] 3.3 实现统一 `executeAgent`，负责 Provider 调用、Zod 校验、错误分类和可靠用量记录。
- [x] 3.4 将角色调用的实际 Provider、模型、耗时和可靠 Token 写入对应 Agent Task。
- [x] 3.5 保证角色覆盖调用继续计入同一 Run 的调用次数和 Token 预算。
- [x] 3.6 在预算耗尽时阻止后续 Provider 调用，并生成任务受阻和负责人汇报证据。
- [x] 3.7 为单角色覆盖、跨厂商覆盖、无效配置、回退和聚合预算增加测试。

## 4. LangSmith Trace 安全适配器

- [x] 4.1 定义 `AgentTraceSink` 生命周期接口，覆盖 Graph、节点、Provider、Interrupt、Resume 和终态。
- [x] 4.2 实现默认 No-op Trace Sink，验证未启用时不产生任何 LangSmith 网络请求。
- [x] 4.3 实现 LangSmith Trace Sink，并使用 `runId`、`taskId`、角色、模式、计划版本和模型作为标签。
- [x] 4.4 实现 Trace Payload 白名单投影，移除密钥、Cookie、分享令牌、私有推理、敏感日志和未授权路径。
- [x] 4.5 保证 Trace 初始化、上传和结束失败只记录清洗后的警告，不改变 Run 或任务状态。
- [x] 4.6 实现测试 Trace Sink，用于断言节点顺序、父子关系、Interrupt 和 Resume。
- [x] 4.7 为默认关闭、成功追踪、敏感信息过滤和 Trace 故障增加测试。

## 5. Graph State 与 SQLite Checkpoint

- [x] 5.1 定义最小 `DevelopmentGraphState`，只保存稳定 ID、控制信号、修复次数和终态引用。
- [x] 5.2 定义 `GraphResumeSignal`，覆盖计划确认、计划调整、Validation 和取消。
- [x] 5.3 初始化 SQLite Checkpoint Saver，复用 `DATABASE_PATH` 并配置 WAL 与 busy timeout。
- [x] 5.4 验证 Checkpoint 表只在运行时初始化，Docker 构建阶段不访问或迁移生产数据库。
- [x] 5.5 实现以 `runId` 为 `thread_id` 的 Graph 配置与调用封装。
- [x] 5.6 实现业务状态与 Checkpoint 的幂等一致性检查，业务数据库始终作为权威来源。
- [x] 5.7 限制 Graph State 不保存完整文件、完整 Artifact 或敏感上下文。
- [x] 5.8 为 Checkpoint 创建、覆盖、恢复、重复 Resume 和同库并发写入增加测试。

## 6. 通用 Graph 节点与副作用适配

- [x] 6.1 实现 Graph 初始化节点，读取 Run、项目、源消息、父 Snapshot 和取消状态。
- [x] 6.2 实现 Agent 任务开始节点，构造最小 HandoffContext 并写入真实 Activity。
- [x] 6.3 实现结构化 Artifact 保存节点，并同步现有 Run Step 与 Agent Task 状态。
- [x] 6.4 实现候选 FileSet 协议校验、文件变化活动和 Validation 请求节点。
- [x] 6.5 实现 Agent 任务失败、依赖受阻和 Run 失败节点。
- [x] 6.6 实现成功 Snapshot、版本变化、最终任务和 Run 终态节点。
- [x] 6.7 实现服务端生成 Activity 的白名单约束，Provider 不能直接伪造工具执行记录。
- [x] 6.8 为节点重复执行增加幂等测试，确保不重复 Artifact、消息、Activity 或 Snapshot。

## 7. 开发团队 LangGraph

- [x] 7.1 实现 Mike 规划节点，生成、校验并持久化有界 TeamPlan。
- [x] 7.2 在计划持久化后进入 `awaiting_approval` Interrupt，确认前不得执行专业 Agent。
- [x] 7.3 实现 `plan_approved` Resume，原子批准计划并物化任务与依赖。
- [x] 7.4 实现 `plan_adjusted` Resume，替代旧计划并循环回 Mike 规划节点。
- [x] 7.5 实现基于业务任务依赖选择下一个可执行 Agent 的串行调度节点。
- [x] 7.6 接入 Emma 节点并保存 ProductSpec 与显式交接。
- [x] 7.7 接入 Bob 节点并消费 ProductSpec、计划和允许的当前项目上下文。
- [x] 7.8 接入 Alex 节点并消费产品、架构、当前文件和迭代目标。
- [x] 7.9 在 Alex 完成候选 FileSet 后进入等待真实 Validation 的 Interrupt。
- [x] 7.10 接入 Quinn 节点并消费真实诊断、验收标准和候选文件。
- [x] 7.11 实现最多两次 Alex Repair 循环，并保留每次 PatchSet 与诊断证据。
- [x] 7.12 实现 Mike 真实最终汇报节点，关联计划、任务、Validation、Snapshot 和未完成项。
- [x] 7.13 实现 Mike 汇报 Provider 失败时的确定性中文降级汇报。
- [x] 7.14 为完整团队、精简计划、计划失败、调整计划、交接失败、Repair 和总结降级增加 Graph 测试。

## 8. 工程师模式 LangGraph

- [x] 8.1 实现工程师模式图入口，创建 Alex 和 Quinn 任务而不执行团队规划。
- [x] 8.2 接入 Alex 首次生成、局部迭代和 Bug 修复上下文。
- [x] 8.3 复用 Validation Interrupt、Quinn 质量门禁和最多两次 Repair 循环。
- [x] 8.4 实现 Alex 结构化最终汇报和失败时确定性降级文案。
- [x] 8.5 验证工程师模式不会调用 Mike、Emma 或 Bob Provider。
- [x] 8.6 为首次生成、迭代、取消、验证失败、修复成功和修复耗尽增加 Graph 测试。

## 9. API Resume、取消与恢复

- [x] 9.1 实现 `startGraphRun`，替换新项目、迭代和旧 runs API 中的直接 Orchestrator 启动。
- [x] 9.2 实现 `resumeGraphRun`，验证 Resume Signal 与当前 Run/Checkpoint 状态匹配。
- [x] 9.3 将计划确认 API 改为批准业务计划后发送 `plan_approved` 信号。
- [x] 9.4 将计划调整 API 改为追加消息后发送 `plan_adjusted` 信号。
- [x] 9.5 将 Validation API 改为幂等保存诊断后发送 `validation_received` 信号。
- [x] 9.6 将取消 API 改为写入权威取消状态并恢复暂停 Graph 完成收尾。
- [x] 9.7 保持现有 HTTP 状态码、响应字段、工作区授权和并发幂等语义。
- [x] 9.8 保持数据库先提交、SSE 后发送和客户端终态权威刷新语义。
- [x] 9.9 为重复确认、重复 Validation、错误 Resume、跨工作区请求和活动 Run 排队增加集成测试。

## 10. 进程重启、兼容与回滚

- [x] 10.1 实现数据库初始化后的单次 Graph 恢复扫描和进程级启动保护。
- [x] 10.2 恢复 `planning`、`running` 和 `repairing` Run，保持 `awaiting_approval` 与 `validating` 暂停。
- [x] 10.3 为恢复执行增加 Run 级互斥，阻止同一进程重复启动同一 Graph。
- [x] 10.4 对没有 Checkpoint 的旧活动 Run 安全失败并提供可重试提示，不猜测 Provider 结果。
- [x] 10.5 保留 `run_steps` 状态投影、旧项目精简时间线和现有 Artifact/Snapshot 读取。
- [x] 10.6 验证公开分享不暴露 Graph State、Checkpoint、Prompt、Trace ID 或私有 Agent 上下文。
- [x] 10.7 验证切换 `AGENT_RUNTIME=legacy` 后可以读取全部 LangGraph 期间产生的业务数据。
- [x] 10.8 为进程重启、容器重建、重复恢复、旧项目和回滚开关增加测试。

## 11. 端到端验收与交付

- [x] 11.1 扩展 Mock Provider 和测试 Trace Sink，覆盖两种图、暂停恢复、角色覆盖和总结失败。
- [x] 11.2 更新工程师模式 E2E，验证独立 Alex/Quinn 调用、Validation Interrupt、版本和再次迭代。
- [x] 11.3 更新团队模式 E2E，验证 Mike 计划、确认/调整、专业交接、质量门禁和真实总结调用。
- [x] 11.4 增加活动 Run 消息排队、取消、刷新、退出登录和重新登录恢复 E2E。
- [x] 11.5 增加 390px 手机端计划确认、Agent 状态、Validation 后恢复和取消 E2E。
- [x] 11.6 执行完整 Typecheck、Lint、单元/集成测试、生产构建和全量 E2E。
- [x] 11.7 在 Docker Compose 全新启动、保留数据卷重建和运行中容器重启后验证 Graph 恢复。
- [x] 11.8 使用真实 Provider 完成一次工程师模式和一次开发团队模式 Smoke，不泄露凭据。
- [x] 11.9 验证角色级模型覆盖、Run 预算和可靠 Token 元数据在真实 Provider 下正确。
- [ ] 11.10 在测试环境显式开启 LangSmith，验证完整 Trace 和敏感信息过滤；公开环境继续默认关闭。
- [x] 11.11 更新中文 README、架构、部署、测试、真实模型 Smoke、演示脚本和已知限制。
- [ ] 11.12 在用户本地验收通过后再部署公开环境，不在开发过程中自动部署。

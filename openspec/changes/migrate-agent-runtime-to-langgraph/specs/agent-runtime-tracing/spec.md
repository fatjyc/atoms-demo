## ADDED Requirements

### Requirement: Trace 默认关闭且可选启用
系统 MUST（必须）在未显式配置 LangSmith 时使用 No-op Trace，并且 Agent Graph 的创建、运行、恢复和终态不得依赖外部 Trace 服务。

#### Scenario: 未配置 LangSmith
- **WHEN** 本地或公开环境未启用 LangSmith Trace
- **THEN** 全部 Agent 功能、Checkpoint、SSE 和最终交付正常工作，且不向 LangSmith 发送网络请求

### Requirement: Graph 与 Agent 调用可关联追踪
启用 Trace 后，系统 MUST（必须）为 Graph Run、节点、Provider 调用、Interrupt 和 Resume 建立父子关联，并使用 `runId`、`taskId`、角色、模式、计划版本和模型作为稳定标签。

#### Scenario: 团队 Run 完成
- **WHEN** 启用 Trace 的团队 Run 完成计划、专业任务、Validation 和汇报
- **THEN** LangSmith 中可以从单个 Graph Trace 定位每个 Agent 调用、暂停恢复和终态，而不依赖客户端日志拼接

### Requirement: Trace 数据白名单过滤
系统 MUST（必须）在上传前对白名单字段进行投影，严禁上传 API Key、Cookie、公开分享令牌、模型私有推理、完整敏感日志、未授权路径或超出 Agent 权限的 Artifact。

#### Scenario: 上下文包含敏感字段
- **WHEN** Agent 上下文或 Provider 错误中包含密钥格式、Cookie 或私有日志
- **THEN** Trace 只保留清洗后的目标摘要、Schema、数量、可靠用量和公开错误分类

### Requirement: Trace 故障不改变产品状态
LangSmith 初始化、上传或结束 Span 失败 MUST NOT（严禁）改变 Agent Task、Run、Artifact、Snapshot 或用户可见成功结果。

#### Scenario: LangSmith 网络不可用
- **WHEN** 已启用 Trace 但 LangSmith 请求超时或失败
- **THEN** 系统记录清洗后的服务端警告并继续 Graph，用户无需重试开发 Run

### Requirement: Mock 与真实 Provider 使用同一 Trace 接口
Trace Sink MUST（必须）能够追踪 Mock、OpenAI 和 Anthropic 调用的统一元数据，同时只在 Provider 返回可靠 Token 时记录 Token。

#### Scenario: Mock 回归测试启用内存 Trace
- **WHEN** 测试使用 Mock Provider 和测试 Trace Sink 执行 Graph
- **THEN** 测试能够断言节点顺序、角色、暂停恢复和父子关联，且不访问 LangSmith 网络

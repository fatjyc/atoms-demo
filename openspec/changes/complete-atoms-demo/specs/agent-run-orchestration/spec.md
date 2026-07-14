## ADDED Requirements

### Requirement: 支持的智能体模式
系统 MUST（必须）支持快速模式和团队模式。快速模式执行 Builder 与 QA 职责，团队模式按照确定顺序执行 Planner、Architect、Builder 和 QA 职责。

#### Scenario: 启动团队模式 Run
- **WHEN** 用户以团队模式创建项目
- **THEN** 系统按执行顺序创建并持久化 Planner、Architect、Builder 和 QA Step

#### Scenario: 启动快速模式 Run
- **WHEN** 用户以快速模式创建项目
- **THEN** 系统省略规划和架构 Step，同时保留代码生成与验证流程

### Requirement: Run 状态与产物持久化
系统 MUST（必须）在向客户端显示完成前，持久化每个 Run、Step 状态转换、公开事件、结构化智能体产物、Provider、模型、时间信息和终态错误。

#### Scenario: Run 过程中刷新浏览器
- **WHEN** 用户在活动 Run 期间刷新页面
- **THEN** 客户端从持久化状态和事件恢复进度，不重新启动或伪造 Run

### Requirement: 可恢复的事件传递
系统 MUST（必须）通过带有单调递增序号的 SSE 传递 Run 事件，并能够从客户端最后确认的序号后重放事件。

#### Scenario: 事件流重新连接
- **WHEN** 浏览器的 SSE 连接中断后恢复
- **THEN** 客户端收到遗漏事件，且不会丢失已完成 Step 或重复执行终态副作用

### Requirement: 明确的 Run 控制与终态
系统 MUST（必须）支持取消运行，并保证每个 Run 最终只进入 completed、failed 或 cancelled 其中一个终态。

#### Scenario: 用户取消活动 Run
- **WHEN** 项目所有者在 Run 进入终态前请求取消
- **THEN** 系统持久化取消状态，在下一个安全执行边界前停止，发送取消事件，且不为未完成输出创建成功快照

#### Scenario: Provider 输出持续无效
- **WHEN** Provider 输出经过受限重试后仍未通过 Schema 校验
- **THEN** 系统将当前 Step 和 Run 标记为失败，展示可理解的错误，但不展示模型私有思维链

### Requirement: 可检查的智能体产物
系统 MUST（必须）以结构化、用户可理解的方式展示已完成的 ProductSpec、AppPlan、FileSet、QAReport、Validation 和 PatchSet。

#### Scenario: 用户查看产品规划产物
- **WHEN** 用户选择 ProductSpec Artifact
- **THEN** 界面展示目标、用户、功能、验收标准和视觉方向，无需用户直接理解原始 JSON

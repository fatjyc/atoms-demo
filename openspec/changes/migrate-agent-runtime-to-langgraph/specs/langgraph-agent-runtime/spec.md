## ADDED Requirements

### Requirement: 持久化开发 Agent 状态图
系统 MUST（必须）使用 LangGraph 为每个 Run 创建以 `runId` 为稳定线程标识的持久化状态图，并将节点位置、暂停、恢复和重试状态保存到 SQLite Checkpoint。

#### Scenario: 进程重启后恢复运行节点
- **WHEN** Run 在 Agent 节点执行边界完成持久化后进程重启
- **THEN** 系统从最新 Checkpoint 和权威业务状态恢复后续节点，不重复已提交的 Provider 调用或 Artifact

### Requirement: 两种模式使用统一图运行时
系统 MUST（必须）让开发团队模式和工程师模式使用相同 Graph State、Checkpoint、取消、预算和终态机制，同时通过不同拓扑表达参与角色差异。

#### Scenario: 工程师模式使用精简图
- **WHEN** 用户在工程师模式提交开发请求
- **THEN** 图只调度 Alex、外部 Validation、Quinn 和必要 Repair/汇报节点，不执行 Mike 规划、Emma 或 Bob

#### Scenario: 团队模式使用完整计划图
- **WHEN** 用户在开发团队模式提交请求
- **THEN** 图先执行 Mike 规划并在确认后按计划依赖调度所需专业 Agent、质量门禁和 Mike 汇报

### Requirement: 团队计划可暂停确认和调整
团队图 MUST（必须）在计划持久化后进入可恢复 Interrupt，且在收到明确确认前不得启动专业 Agent；调整信号必须生成新计划版本并继续等待确认。

#### Scenario: 用户确认计划
- **WHEN** 用户确认当前等待批准的计划
- **THEN** 系统原子批准业务计划并以恢复信号继续同一 `runId` 的 Graph，不创建重复任务

#### Scenario: 用户调整计划
- **WHEN** 用户在计划确认前补充约束并要求调整
- **THEN** Graph 返回 Mike 规划节点，旧计划标记为已替代，新计划持久化后再次暂停

### Requirement: 外部 Validation 可暂停和恢复
系统 MUST（必须）在 Alex 保存候选 FileSet 后暂停 Graph 等待真实 Sandpack Validation，并且 Quinn 只能消费已幂等持久化的诊断恢复执行。

#### Scenario: 浏览器提交验证结果
- **WHEN** 活动 Run 收到合法且尚未处理的 Validation
- **THEN** 系统保存诊断并恢复对应 Graph 进入 Quinn 节点，不接受重复请求再次推进

### Requirement: 有界修复、取消和明确终态
Graph MUST（必须）继续执行现有 Provider 调用、Token、依赖深度和最多两次 Repair 上限，并保证成功、失败或取消进入唯一明确终态。

#### Scenario: 修复次数耗尽
- **WHEN** Quinn 要求修复且 Run 已达到两次 Repair 上限
- **THEN** Graph 不再调用 Alex，保留全部诊断与补丁证据并进入失败终态

#### Scenario: 暂停期间取消
- **WHEN** 用户在等待计划确认或 Validation 时取消 Run
- **THEN** 系统写入取消状态、恢复 Graph 完成取消收尾，并禁止后续 Provider 调用

### Requirement: 业务数据库保持事实来源
LangGraph Checkpoint MUST NOT（严禁）取代现有 Run、消息、计划、任务、Artifact、Activity、Validation 和 Snapshot 业务记录，所有客户端投影和授权判断必须继续来自业务数据库。

#### Scenario: 读取旧项目
- **WHEN** 用户打开没有 LangGraph Checkpoint 的历史项目
- **THEN** 系统继续通过现有业务记录展示项目、版本和精简协作时间线，不要求回填 Checkpoint

## ADDED Requirements

### Requirement: Workspace 体验点账户
系统 MUST 为每个 Workspace 维护可审计的体验点账户，并按照运行模式配置的点数成本准入新 Run。

#### Scenario: 新 Workspace 初始化额度
- **WHEN** 系统创建新 Workspace
- **THEN** 系统以配置的默认点数初始化额度账户

#### Scenario: 既有 Workspace 惰性初始化
- **WHEN** Migration 前已存在的 Workspace 首次请求创建受限 Run
- **THEN** 系统在同一事务中只初始化一次默认额度账户

#### Scenario: 快速模式消费
- **WHEN** Workspace 剩余点数足够且快速模式 Run 通过其他准入检查
- **THEN** 系统原子预留配置的快速模式点数并创建 Run

#### Scenario: 团队模式消费
- **WHEN** Workspace 剩余点数足够且团队模式 Run 通过其他准入检查
- **THEN** 系统原子预留配置的团队模式点数并创建规划 Run

#### Scenario: 体验点不足
- **WHEN** Workspace 剩余点数小于所选模式成本
- **THEN** 系统返回 `403` 与稳定错误代码，不创建 Run、不调用 Provider 且不产生负数余额

### Requirement: Run 准入原子性与入口一致性
所有能够创建新 Run 的服务端入口 MUST 通过同一个事务化 Admission 服务执行额度、并发、每日预算和运行开关检查。

#### Scenario: 并发重复提交
- **WHEN** 两个请求同时尝试使用同一 Workspace 的最后一点额度
- **THEN** 最多一个请求成功创建并预留 Run，另一个请求获得明确拒绝且不重复扣点

#### Scenario: 不同 API 入口
- **WHEN** 用户通过首次项目生成、会话消息、显式 Runs API 或排队消息触发新 Run
- **THEN** 每个入口执行相同的 Admission 规则且不能绕过额度账本

#### Scenario: 原 Run 的继续执行
- **WHEN** Run 从计划审批、Validation、Repair 或 Checkpoint Resume 继续
- **THEN** 系统不得再次扣除体验点

#### Scenario: Run 创建前失败
- **WHEN** 额度已经预留但 Run 和 Run Steps 未能成功写入
- **THEN** 同一事务整体回滚，不留下扣点或部分 Run 数据

### Requirement: Workspace 与全站并发边界
系统 MUST 限制单个 Workspace 和全站的活动 Run 数量，活动状态定义 MUST 与业务 Run 的活动唯一性规则保持一致。

#### Scenario: Workspace 已有活动 Run
- **WHEN** Workspace 的活动 Run 数量达到配置上限后从另一个项目请求新 Run
- **THEN** 系统返回 `429` 与可理解的“当前已有任务运行中”提示，不创建或扣点

#### Scenario: 全站达到并发上限
- **WHEN** 全站活动 Run 数量达到配置上限
- **THEN** 系统拒绝新的 Run 准入并提示稍后重试，已有 Run 继续执行

#### Scenario: 活动 Run 结束后重试
- **WHEN** 先前占用并发名额的 Run 进入完成、失败或取消终态
- **THEN** 后续符合其他条件的请求可以获得释放的并发名额

### Requirement: 全站每日体验预算
系统 MUST 按 UTC 自然日限制全站成功预留的体验点总量，使每日最坏模型成本具有明确上界。

#### Scenario: 每日预算内创建 Run
- **WHEN** 新 Run 成本不会使 UTC 当日预留点数超过配置上限
- **THEN** 系统允许继续执行其他准入检查并原子记录当日消费

#### Scenario: 每日预算耗尽
- **WHEN** 新 Run 成本会使 UTC 当日预留点数超过配置上限
- **THEN** 系统返回 `429` 与次日恢复提示，不创建 Run、不扣除 Workspace 点数

#### Scenario: UTC 日期切换
- **WHEN** UTC 日期进入下一自然日
- **THEN** 系统使用新的每日预算窗口，历史账本保持不变

### Requirement: 新 Run 运维开关
系统 MUST 提供只影响新 Run 的运维开关，并在关闭时保留只读体验和已有 Run 的安全收敛能力。

#### Scenario: 暂停新 Run
- **WHEN** `RUNS_ENABLED=false` 且用户尝试创建新 Run
- **THEN** 系统返回 `503` 与维护提示，不预留体验点、不创建 Run

#### Scenario: 已有 Run 收敛
- **WHEN** 运维人员在 Run 执行期间关闭新 Run
- **THEN** 已有 Run 仍可完成、失败、取消或从 Checkpoint 恢复到终态

#### Scenario: 暂停期间查看历史
- **WHEN** 新 Run 已暂停但用户访问项目、Artifact、Snapshot、Diff、导出或分享
- **THEN** 系统继续提供相应的已授权只读或交付能力

### Requirement: Run 来源限速
系统 MUST 在执行额度和 Provider 操作前限制同一来源在固定窗口内创建 Run 的请求次数。

#### Scenario: Run 请求达到来源限制
- **WHEN** 同一来源在 Run 窗口内达到配置上限后再次请求创建 Run
- **THEN** 系统返回 `429` 与 `Retry-After`，且不预留体验点、不创建 Run

#### Scenario: 幂等重试
- **WHEN** 客户端使用相同幂等键重试已经成功创建的 Run 请求
- **THEN** 系统返回原有 Run 或既有业务结果，不因限速或重试重复扣点

### Requirement: 用量状态和拒绝原因可见
系统 MUST 向已认证用户返回其 Workspace 的剩余体验点、模式成本和当前是否允许创建新 Run，并以稳定错误代码区分拒绝原因。

#### Scenario: 查看自身额度
- **WHEN** 已认证用户加载工作台
- **THEN** 系统返回该 Workspace 的剩余点数及快速、团队模式成本，但不返回其他 Workspace 或全站精确消费量

#### Scenario: 前端显示额度不足
- **WHEN** 用户选择的模式成本高于剩余额度
- **THEN** 界面直接说明所需点数和剩余点数，并阻止无意义提交

#### Scenario: 服务端拒绝覆盖前端状态
- **WHEN** 前端状态过期而服务端因并发、预算、限速或开关拒绝请求
- **THEN** 界面保留用户输入并展示服务端返回的具体中文恢复建议

### Requirement: 单次 Provider 预算继续兜底
系统 MUST 在体验点准入之后继续限制每个 Run 的 Provider 调用次数和 Token 使用量，且达到上限时安全结束 Run 并保留诊断证据。

#### Scenario: Provider 调用次数耗尽
- **WHEN** Run 达到配置的最大 Provider 调用次数
- **THEN** 系统阻止后续模型调用并将 Run 收敛为明确终态

#### Scenario: Token 预算耗尽
- **WHEN** 已记录 Token 达到配置的单 Run 上限
- **THEN** 系统阻止后续模型调用，并在 Activity 或错误投影中说明预算耗尽而不泄露密钥

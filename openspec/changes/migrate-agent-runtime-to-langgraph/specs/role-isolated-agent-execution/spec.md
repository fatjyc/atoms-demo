## ADDED Requirements

### Requirement: 独立 Agent 定义
系统 MUST（必须）为 Mike、Emma、Bob、Alex 和 Quinn 注册独立 Agent 定义，每个定义包含稳定角色、职责 Prompt、输出 Schema、上下文构造器、允许 Artifact 和 Provider 任务类型。

#### Scenario: 执行产品任务
- **WHEN** Graph 调度 Emma 的产品任务
- **THEN** 系统只使用 Emma 的定义构造调用，输出 ProductSpec，且不能写入 Bob、Alex 或 Quinn 专属产物

### Requirement: 最小显式交接上下文
每个 Agent MUST（必须）只接收用户目标、当前计划、依赖任务摘要、角色允许的结构化 Artifact、必要文件和真实诊断，不得默认注入完整会话或未授权数据。

#### Scenario: Bob 接收 Emma 产物
- **WHEN** Bob 的任务依赖 Emma 且产品任务已完成
- **THEN** Bob 获得 ProductSpec、计划目标和依赖摘要，但不获得无关私有日志或未授权文件

### Requirement: 统一受约束执行器
Graph 节点 MUST（必须）通过统一 Agent 执行器调用 Provider、执行 Zod 结构化校验、记录预算和元数据，并由服务端根据真实副作用保存活动；Provider 不得直接声明工具动作已经完成。

#### Scenario: Agent 返回无效结构
- **WHEN** Provider 输出不符合该 Agent 的 Zod Schema
- **THEN** 执行器记录失败元数据，节点进入受控失败路径，且不保存伪造 Artifact

### Requirement: 角色级 Provider 和模型覆盖
系统 MUST（必须）支持全局默认 Provider/模型，并允许 leader、product、architect、engineer 和 quality 分别覆盖 Provider 与模型；未配置或部分配置时必须回退到全局默认。

#### Scenario: 仅覆盖 Alex 模型
- **WHEN** 部署只配置工程师角色模型覆盖
- **THEN** Alex 使用覆盖模型，其他 Agent 继续使用全局默认，并分别记录实际 Provider 与模型

### Requirement: Run 级预算跨角色生效
角色覆盖 MUST NOT（严禁）绕过单次 Run 的 Provider 调用次数和可靠 Token 预算，全部 Agent 调用必须计入同一 Run 聚合。

#### Scenario: 多角色累计超过预算
- **WHEN** 前序 Agent 调用已经使 Run 达到 Token 上限
- **THEN** 后续 Agent 在 Provider 调用前被阻止，任务与 Run 进入明确失败或受阻状态

### Requirement: 负责人真实汇报与降级
团队模式成功、失败或取消后，Mike MUST（必须）基于任务终态、Artifact、Validation、Snapshot 和未完成项生成结构化最终汇报；模型调用失败时系统必须发布明确标记的确定性降级汇报。

#### Scenario: Mike 汇报成功
- **WHEN** 质量门禁完成且总结 Provider 返回合法结构
- **THEN** 项目会话保存 Mike 的真实 Agent 汇报，并关联 Run、Snapshot 和验证结论

#### Scenario: Mike 汇报调用失败
- **WHEN** 总结 Provider 不可用或返回无效结构
- **THEN** Run 保持原有业务终态，系统发布不夸大结果的模板汇报并记录降级原因

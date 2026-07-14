## ADDED Requirements

### Requirement: 基于运行环境的验证
系统 MUST（必须）根据隔离编译器或运行环境诊断判断生成应用是否有效，不能只依赖智能体自行声明成功。

#### Scenario: 编译器报告成功
- **WHEN** 隔离预览在没有阻塞诊断的情况下进入就绪状态
- **THEN** 系统持久化成功的 Validation Artifact，并允许 QA 完成 Run

#### Scenario: 编译器报告失败
- **WHEN** 隔离预览报告阻塞性诊断
- **THEN** 系统持久化诊断信息，并将其传递给 QA 和修复流程

### Requirement: 结构化 QA 决策
QA MUST（必须）生成通过 Schema 校验的报告，包含是否通过、阻塞问题和用户可理解的摘要，并且判断必须基于当前产品规格、文件和运行诊断。

#### Scenario: QA 拒绝生成结果
- **WHEN** 存在阻塞性编译错误或验收问题
- **THEN** QAReport 标识这些问题，且 Run 在修复成功前不得创建成功快照

### Requirement: 次数受限的自动修复
系统 MUST（必须）对同一个生成版本最多允许两次自动修复，并且每次应用 Patch 后都必须重新验证。

#### Scenario: 第一次修复成功
- **WHEN** 第一次 PatchSet 解决全部阻塞诊断
- **THEN** 系统持久化 Patch 和 Validation Artifact，并使用新的不可变 Snapshot 完成 Run

#### Scenario: 修复次数耗尽
- **WHEN** 达到最大修复次数后仍存在阻塞诊断
- **THEN** 系统将 Run 结束为失败，保留所有诊断与 Patch，且不再启动自动修复循环

### Requirement: 安全应用补丁
系统 MUST（必须）在替换活动候选 FileSet 前，验证 PatchSet 路径、操作、结果文件限制和受支持项目结构。

#### Scenario: 修复修改不支持的路径
- **WHEN** PatchSet 目标路径超出生成项目协议
- **THEN** 系统拒绝该 Patch，并记录明确的修复失败

### Requirement: 可理解的修复证据
界面 MUST（必须）展示诊断信息、修复次数、受影响文件、修复原因和最终结果，且不要求用户打开开发者工具。

#### Scenario: 评审者检查自动修复
- **WHEN** 用户选择 Repair Artifact
- **THEN** 界面说明什么失败、修改了什么以及重新验证是否通过

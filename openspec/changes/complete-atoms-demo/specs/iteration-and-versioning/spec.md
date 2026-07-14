## ADDED Requirements

### Requirement: 带上下文的对话式迭代
系统 MUST（必须）允许项目所有者针对当前 Snapshot 提出修改要求，并向生成流程提供相关产品上下文和当前文件。

#### Scenario: 用户提交迭代需求
- **WHEN** 当前不存在其他活动 Run，且所有者提交有效修改要求
- **THEN** 系统创建关联当前项目和当前 Snapshot 的新 Run

### Requirement: 不可变的成功快照
每次成功的首次生成、迭代或恢复 MUST（必须）创建新的不可变 Snapshot，包含版本号、父版本引用、来源 Run、摘要、文件和创建时间。

#### Scenario: 迭代成功完成
- **WHEN** 一次迭代通过 Validation 和 QA
- **THEN** 系统创建新的头部 Snapshot，且不修改之前的 Snapshot

### Requirement: 历史版本预览
用户 MUST（必须）能够预览和检查任意保留的 Snapshot，且不会改变项目当前头版本。

#### Scenario: 用户选择旧版本
- **WHEN** 所有者选择一个非当前 Snapshot
- **THEN** 系统加载该版本的预览和源码，同时保持当前 Snapshot 不变

### Requirement: 安全恢复版本
恢复历史 Snapshot 时 MUST（必须）复制所选版本并创建新的头部 Snapshot，不得覆盖或删除历史记录。

#### Scenario: 用户恢复版本二
- **WHEN** 所有者确认恢复版本二
- **THEN** 系统使用版本二的文件创建下一个版本，并记录恢复来源

### Requirement: 变更可见性
系统 MUST（必须）展示 Snapshot 与父 Snapshot 之间的摘要和文件级新增、修改、删除状态，并为发生变化的文本文件提供受大小限制的 Diff。

#### Scenario: 用户查看迭代差异
- **WHEN** 用户选择一个存在父版本的 Snapshot
- **THEN** 界面列出发生变化的文件，并展示所选文件修改前后的差异

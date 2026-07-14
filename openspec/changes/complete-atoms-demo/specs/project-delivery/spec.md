## ADDED Requirements

### Requirement: 可下载的项目压缩包
项目所有者 MUST（必须）能够将所选有效 Snapshot 下载为 ZIP。压缩包必须包含规范化源码，以及独立安装和运行该 React 项目所需的元数据。

#### Scenario: 所有者导出当前版本
- **WHEN** 所有者请求导出当前有效 Snapshot
- **THEN** 系统下载包含源码、生成的项目元数据和简明 README 的 ZIP

#### Scenario: 遇到不安全的压缩包路径
- **WHEN** 某个已存储文件无法安全规范化到压缩包中
- **THEN** 导出失败，且不生成不完整或存在路径穿越风险的压缩包

### Requirement: 绑定快照的公开分享
项目所有者 MUST（必须）能够创建绑定某个不可变 Snapshot、Token 不可猜测的公开只读链接。

#### Scenario: 访客打开有效分享链接
- **WHEN** 未登录访客打开有效且未撤销的分享 Token
- **THEN** 系统展示共享 Snapshot 的应用预览和允许公开的元数据，且不暴露项目私有信息

### Requirement: 分享隐私边界
公开分享 MUST NOT（严禁）暴露账号信息、私有 Prompt、智能体产物、其他 Snapshot、工作区标识、模型凭据或仅所有者可用的操作。

#### Scenario: 访客探测私有接口
- **WHEN** 未登录访客尝试使用 Share Token 访问项目所有者接口
- **THEN** 系统拒绝访问，且不返回任何私有资源数据

### Requirement: 撤销公开分享
项目所有者 MUST（必须）能够撤销公开分享，撤销后 Token 不再解析为共享内容。

#### Scenario: 所有者撤销分享
- **WHEN** 所有者撤销有效 Share Token
- **THEN** 后续对该公开链接的请求返回内容不可用

### Requirement: 交付操作授权
系统 MUST（必须）只允许 Snapshot 所属项目的工作区创建压缩包、创建分享、查看分享状态或撤销分享。

#### Scenario: 非所有者请求导出
- **WHEN** 其他已登录工作区请求导出该 Snapshot
- **THEN** 系统拒绝请求，且不暴露 Snapshot 是否存在

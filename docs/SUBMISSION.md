# Atoms Demo 提交说明

## 在线体验

- 在线地址：待部署
- 代码仓库：待填写

## 项目简介

Atoms Demo 是一个透明、可自我修复的 Agent 应用生成平台。用户描述产品需求后，系统通过 Planner、Architect、Builder 和 QA Agent 生成结构化规格、多文件 React 应用和可运行预览。

与普通一次性代码生成不同，Atoms Demo 会将 Sandpack 的真实编译诊断反馈给 QA Agent；发生阻塞错误时，Repair Agent 会生成最小文件补丁，并在最多两次修复后重新验证。

## 推荐测试流程

1. 使用邮箱和密码注册账号。
2. 进入个人 Workspace 并选择团队模式。
3. 输入：`创建一个个人阅读管理应用，包含搜索、状态筛选和每周阅读进度。`
4. 查看四个 Agent 的实时执行过程。
5. 在预览中操作生成应用，并查看代码和结构化产物。
6. 输入：`添加紧凑的统计区域，并允许我直接将一本书标记为已完成。`
7. 查看第二个版本，切换到旧版本并恢复为新版本。

## 技术亮点

- OpenAI、Anthropic、Mock 三种可配置 `ModelProvider`
- Zod 驱动的 Agent 输入输出协议
- 持久化状态机和可重放 SSE 事件流
- Sandpack 多文件 React 隔离运行环境
- 真实编译诊断驱动的 QA/Repair 闭环
- SQLite + Drizzle 全环境统一持久化
- scrypt 密码哈希、服务端 Session 与用户级 Workspace 隔离
- 不可变 Snapshot 和安全版本恢复
- Docker Compose 一键部署与数据卷持久化

## 已知限制

- 只生成前端 React + TypeScript 应用。
- SQLite 适合单实例 Demo，不支持多实例并发写入。
- Sandpack 诊断能力不等同于完整容器测试环境。
- 用户系统暂不包含邮箱验证、找回密码和 OAuth。
- 在线演示需要部署者提前配置模型 API Key，评审者无需配置。

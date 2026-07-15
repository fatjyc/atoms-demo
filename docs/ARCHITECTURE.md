# Atoms Demo 系统架构

## 架构目标

Atoms Demo 的核心不是“展示一段模型输出”，而是让每次生成都具备可追踪状态、可验证文件、可恢复版本和可安全交付结果。数据库是唯一可信状态源，SSE 只负责传递已持久化事件。

## 系统分层

```text
浏览器
  ├─ 注册 / 项目首页
  ├─ 持续协作会话与 Agent 工作台
  ├─ Sandpack 隔离预览
  ├─ Snapshot Diff / 导出 / 分享
  └─ 公开只读分享页
        │
Next.js Node Runtime
  ├─ Workspace 鉴权 API
  ├─ LangGraph 团队图 / 工程师图
  ├─ Agent Registry / 统一执行器 / HandoffContext
  ├─ Validation / QA / Repair
  ├─ 可选 LangSmith Trace Sink
  ├─ Snapshot / Diff / ZIP / Share 服务
  └─ SSE 事件流
        │
SQLite + Drizzle
  ├─ 用户与 Session
  ├─ 项目会话、消息、计划、任务、依赖、Activity
  ├─ 项目、Run、Step、Artifact、Event
  ├─ Snapshot 版本链
  └─ Snapshot Share
SQLite LangGraph Checkpoint
  └─ 节点位置、Interrupt、Resume 与重试控制状态
```

## 主要技术决策

| 关注点 | 当前方案 | 取舍 |
| --- | --- | --- |
| 宿主应用 | Next.js + React + TypeScript | 单仓库覆盖界面、API、SSE 和模型调用 |
| 状态来源 | SQLite + Drizzle | 适合单实例 Demo，部署简单且可持久化 |
| Agent 输出 | Zod 结构化对象 | 失败可明确终止，避免把任意文本当作应用状态 |
| Agent 运行时 | LangGraph JS + SQLite Checkpoint | 两种模式共享暂停、恢复、取消和重启语义 |
| Agent 边界 | 稳定 Registry + 角色级 Provider | Prompt、Schema、上下文和产物权限独立可测 |
| Trace | 默认 No-op，可选 LangSmith | 白名单投影，Trace 故障不影响业务终态 |
| 实时更新 | 持久化事件 + SSE | 支持序号重放和刷新恢复 |
| 生成运行环境 | Sandpack React/Vite | 安全、快速，但不执行生成的服务端代码 |
| 版本模型 | 不可变 Snapshot | 历史预览、恢复、导出和分享语义稳定 |
| 自动化 | Vitest + Playwright | Mock Provider 保证确定性，真实模型单独 Smoke |

## Agent 编排

工程师模式内部兼容旧值 `quick`，图只创建 Alex、Validation、Quinn、Repair 和 Alex 汇报节点。开发团队图由 Mike 先生成最多 8 项、最大依赖深度 4 的 `TeamPlan`；计划写入业务库后触发 Interrupt，用户确认后才物化 Step，并按依赖串行执行 Emma、Bob、Alex、Quinn 和 Mike 真实模型汇报。简单修改可以跳过产品与架构角色，但必须保留质量门禁和负责人汇报。

```text
planning -> awaiting_approval -> running
queued
  -> running
  -> validating
      -> completed
      -> repairing -> validating（最多两次）
      -> failed

任意活动状态 -> cancelled
```

`runId` 同时作为 LangGraph `thread_id`。Graph State 只保存稳定 ID、恢复信号、修复次数和终态引用，不保存完整文件、完整 Artifact、Cookie、密钥或私有日志。现有业务表仍是客户端投影和授权的唯一事实来源；Checkpoint 只负责流程控制。

启动时恢复扫描只继续 `planning`、`queued`、`running` 和 `repairing` Run；`awaiting_approval` 与 `validating` 保持暂停。旧活动 Run 若没有 Checkpoint，会安全失败并提示重新发起，不猜测已经发生的 Provider 副作用。

每个专业任务启动前构造最小 `HandoffContext`，只包含用户目标、确认计划、允许共享的前序 Artifact、当前 Snapshot 文件和真实诊断。Provider 不能直接伪造 Activity；服务端根据真实保存、文件变化、验证和交接动作生成白名单事件。Run 与任务记录 Provider、模型、耗时和 Provider 确认返回的 Token；缺少可靠用量时不展示估算。

## 生成文件协议

- 路径必须以 `/` 开头并通过 POSIX 规范化，禁止 `..`、反斜杠和空字符。
- 支持 `.ts`、`.tsx`、`.js`、`.jsx`、`.css`、`.json` 文本文件。
- 最多 24 个文件，单文件最多 80 KB，总计最多 240 KB。
- 必须包含 `/App.tsx`。
- 外部依赖仅允许 React 相关白名单。
- 首次生成必须包含状态管理和可见状态变化交互。

协议在 Builder、Repair、Snapshot 读取、预览、导出和分享前复用。宿主服务端不执行生成代码。

## 验证与修复

1. Builder 生成并保存 FileSet。
2. 浏览器 Sandpack 返回编译诊断。
3. 服务端事务认领 QA Step，防止重复 Validation。
4. QA 根据 ProductSpec、FileSet 和真实诊断输出 QAReport。
5. 阻塞问题触发 Repair，PatchSet 先校验操作、路径和最终文件集。
6. 修复后重新验证，最多两次；耗尽后保留全部证据且不创建 Snapshot。

## Snapshot 版本链

Snapshot 保存：

- `version_number`：项目内单调递增版本号。
- `parent_snapshot_id`：创建时的头部版本。
- `run_id`：来源 Run。
- `source_type`：`generation`、`iteration`、`repair`、`restore`。
- `restored_from_snapshot_id`：恢复时被复制的历史版本。
- `summary`、`files_json`、`created_at`。

历史预览只改变浏览器选中状态，不修改项目头版本。恢复会复制所选文件并创建新的头 Snapshot。服务端按父版本计算新增、修改、删除，并限制文本 Diff 输入和输出规模。

## 导出与分享

ZIP 始终从不可变 Snapshot 生成，包含规范化源码、Vite 项目元数据和中文 README。公开分享使用 256 位随机 Token，只返回项目名称、指定 Snapshot 元数据和文件，不暴露 Prompt、账号、Workspace、Artifact、其他版本或模型配置。撤销和删除项目会立即使公开内容不可用。

## 数据表

- `users`、`sessions`、`workspaces`
- `projects`
- `runs`、`run_steps`、`run_events`
- `project_conversations`、`project_messages`
- `team_plans`、`agent_tasks`、`agent_task_dependencies`、`agent_activities`
- `artifacts`
- `snapshots`
- `snapshot_shares`
- LangGraph 自维护的 `checkpoints`、`checkpoint_writes` 等控制表

关键约束包括邮箱唯一、会话消息/Activity 稳定序号、Run 内 Step/Event 序号唯一、项目版本号唯一、同一项目仅一个活动 Run 或待确认计划、同一 Snapshot 仅一个有效分享。

## 安全边界

- 密码使用 `scrypt` 与随机 Salt；Session Token 数据库只存 SHA-256 哈希。
- Cookie 使用 HttpOnly、SameSite=Lax；公开 HTTPS 使用 Secure。
- 所有私有资源按当前 Workspace 所有权查询，跨工作区统一返回不泄露存在性的响应。
- Provider 原始异常经过公开错误映射，避免密钥或供应商内部信息进入 UI。
- 全局响应设置 `nosniff`、Referrer Policy 和受限 Permissions Policy。
- Sandpack iframe 与宿主保持隔离，生成代码不能访问宿主 Cookie、数据库、密钥或父 DOM。

## 部署模型

Docker 镜像使用多阶段构建和 Next.js Standalone 输出，运行阶段使用非 Root `nextjs` 用户。Compose 将 `/app/data` 挂载到命名卷，并通过 `/api/health` 执行健康检查。SQLite 只允许单应用实例写入；需要水平扩展时应迁移 PostgreSQL。

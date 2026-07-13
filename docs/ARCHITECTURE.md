# 架构基线

本文档记录当前已经确认的技术架构。最终云主机可以在上线阶段确定，不阻塞工程实现。

## 已确认决策

- 数据库：SQLite 全环境统一使用。
- ORM：Drizzle ORM。
- 部署：Docker Compose。
- 持久化：Docker 命名数据卷挂载 `/app/data`。
- 运行方式：单应用实例，未来需要水平扩展时再迁移 PostgreSQL。
- 模型架构：统一 `ModelProvider` 接口。
- 模型实现：OpenAI Provider、Anthropic Provider 和 Mock Provider。
- Provider 选择：通过服务端环境变量配置，Agent 协议不依赖厂商 SDK 类型。
- 生成应用范围：前端 React + TypeScript 多文件应用。
- 生成应用运行环境：Sandpack React/Vite Sandbox。
- 验证闭环：Sandpack 诊断信息回传 QA 与 Repair Agent。
- 宿主应用：Next.js + TypeScript。
- 样式系统：Tailwind CSS + CSS Variables。
- 用户系统：邮箱密码注册登录，服务端 Session + HttpOnly Cookie。
- 密码存储：Node.js `scrypt` + 独立随机 Salt。

## 技术栈

| 关注点 | 已确认方案 |
| --- | --- |
| 全栈框架 | Next.js + TypeScript |
| UI | React、Tailwind CSS、少量无障碍基础组件 |
| 数据校验 | Zod |
| 模型接入 | ModelProvider + OpenAI、Anthropic、Mock 实现 |
| 实时事件 | 基于持久化事件的 Server-Sent Events |
| 生成应用运行环境 | Sandpack React/Vite Sandbox |
| 数据持久化 | SQLite + Drizzle ORM |
| 部署 | Docker Compose + SQLite 持久化数据卷 |
| 测试 | Vitest + Playwright |

## 选择理由

- Next.js 可以在一个 TypeScript 仓库中完成 UI、API、事件流和服务端模型调用。
- Docker Compose 提供可复现的常驻 Node 环境，适合长时间 Agent 任务、SSE 和自动修复循环。
- Sandpack 可以运行生成的前端代码，同时避免开放任意服务端执行能力。
- SQLite 不依赖外部数据库服务，适合本次单实例挑战 Demo，并可通过数据卷可靠持久化。
- Drizzle ORM 类型清晰、迁移轻量，也为未来迁移 PostgreSQL 保留空间。
- SSE 符合单向 Agent 事件流需求，比 WebSocket 更容易实现和恢复。
- Zod 将模型输出转换为明确的应用协议。

## 运行边界

### 可信宿主应用

- 存储项目和 Agent 产物。
- 调用配置的模型 Provider。
- 验证 Schema 和状态转换规则。
- 应用文件补丁。
- 永远不执行任意生成的服务端代码。

### 不可信生成应用

- 运行在 Sandpack 浏览器环境中。
- 只接收生成的前端文件。
- 无法访问模型密钥、数据库凭证、宿主 Cookie 和父页面 DOM。
- 只能使用依赖白名单中的包。

## SQLite 运行约束

- 数据库文件统一保存在 `/app/data/atoms-demo.db`。
- 开发环境和部署环境使用同一种数据库，避免环境差异。
- 启动时执行 `PRAGMA journal_mode = WAL`。
- 启动时执行 `PRAGMA foreign_keys = ON`。
- 配置 `busy_timeout`，避免短时间写锁直接导致请求失败。
- Agent 状态转换、Artifact 写入和事件写入使用事务。
- JSON Agent 产物以文本形式保存，并在应用层通过 Zod 校验。
- 应用以单实例方式运行，不允许多个容器同时写入同一个 SQLite 文件。

## 持久化模型

### `users`

- `id`
- `email`
- `password_hash`
- `display_name`
- `created_at`

### `sessions`

- `id`
- `user_id`
- `token_hash`
- `expires_at`
- `created_at`

### `workspaces`

- `id`
- `user_id`
- `display_name`
- `created_at`

### `projects`

- `id`
- `workspace_id`
- `name`
- `initial_prompt`
- `current_snapshot_id`
- `created_at`
- `updated_at`

### `runs`

- `id`
- `project_id`
- `mode`
- `request`
- `status`
- `model`
- `started_at`
- `finished_at`

### `run_steps`

- `id`
- `run_id`
- `agent`
- `sequence`
- `status`
- `started_at`
- `finished_at`
- `error_message`

### `artifacts`

- `id`
- `run_step_id`
- `kind`
- `content_json`
- `created_at`

### `snapshots`

- `id`
- `project_id`
- `run_id`
- `parent_snapshot_id`
- `version_number`
- `summary`
- `files_json`
- `created_at`

### `run_events`

- `id`
- `run_id`
- `sequence`
- `event_type`
- `payload_json`
- `created_at`

## 事件传递

1. Agent 编排服务首先持久化运行事件。
2. SSE 接口读取客户端最后一个序号之后的事件。
3. 浏览器根据事件更新 Agent 任务栏和产物面板。
4. 客户端重连时从最后一个已接收事件继续。
5. 数据库始终是状态来源，事件流本身不是状态存储。

## 自动修复循环

```text
生成 FileSet
    -> 文件协议校验
    -> Sandpack 编译与运行结果
    -> QAReport
    -> 存在阻塞问题时生成 PatchSet
    -> 重新验证
```

当验证成功、已修复两次、用户取消运行，或 Agent 持续生成无法校验的输出时，循环结束。

## 模型可靠性

- 除代码文件外，所有 Agent 产物都使用结构化 JSON。
- 所有响应通过校验后才能成为持久化应用状态。
- 结构化输出不合法时，携带校验反馈重试一次。
- Agent Prompt 在源码中进行版本管理。
- 测试和离线 UI 开发使用确定性的 Mock Provider。
- 控制生成文件规模，并严格限制依赖范围。

## 模型 Provider 配置

```text
AI_PROVIDER=openai | anthropic | mock
OPENAI_API_KEY=
OPENAI_MODEL=
ANTHROPIC_API_KEY=
ANTHROPIC_MODEL=
```

- 编排层只依赖 `ModelProvider` 接口。
- Provider 负责将统一请求转换为各厂商 SDK 调用。
- Provider 返回统一的文本、结构化数据、Token 使用量和错误类型。
- Prompt、Zod Schema、Agent 状态机和持久化模型不引用厂商专用类型。
- 生产环境一次运行只选择一个 Provider，首版不在同一次流程中混用多个模型厂商。

## 安全边界

- 模型密钥只存在于服务端环境变量中。
- 除非功能明确需要，否则不向 Agent Prompt 注入任何密钥。
- 生成应用不能调用需要宿主身份的 API。
- 对生成文件路径进行规范化，并限制在虚拟项目根目录内。
- 安全转义 HTML 和 Markdown 产物。
- Session Token 只通过 HttpOnly、SameSite Cookie 传递，数据库只保存 Token 哈希。
- 公开 HTTPS 部署启用 Secure Cookie；本地 HTTP 开发可通过 `COOKIE_SECURE=false` 显式关闭。
- 所有 Workspace、项目、Run、Artifact 和 Snapshot 接口都通过当前用户归属关系隔离。

## Docker Compose 部署方案

```yaml
services:
  app:
    build: .
    ports:
      - "3000:3000"
    env_file:
      - .env
    volumes:
      - atoms-demo-data:/app/data
    restart: unless-stopped

volumes:
  atoms-demo-data:
```

部署约束：

- Docker 镜像包含生产构建和数据库迁移脚本。
- 容器启动时先执行待处理迁移，再启动应用服务。
- SQLite 数据库通过命名数据卷持久化，重新创建容器不会丢失数据。
- 部署环境必须支持 Docker Compose、持久化磁盘和公开端口或反向代理。
- HTTPS 由宿主平台或独立反向代理提供。
- 长时间模型调用必须尽早产生事件，避免用户误认为任务卡死。
- 公开评审流程不能要求评审者配置 API Key。
- 使用速率限制和单次运行预算保护在线 Demo。

## 已知取舍

- 生成应用仅支持前端，以避免任意服务端代码执行。
- Sandpack 的诊断能力弱于完整容器，但更安全、更快，也更适合本次挑战。
- 首版用户系统不包含邮箱验证、密码找回和 OAuth，以控制挑战范围。
- SSE 足以支持 Agent 运行事件，但不用于多人实时协作编辑。
- SQLite 适合单实例 Demo，但不支持多实例并发写入；未来需要水平扩展时迁移 PostgreSQL。

## 待确认事项

- Docker Compose 最终运行在哪一台云主机或容器平台。

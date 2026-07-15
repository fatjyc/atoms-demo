# Atoms Demo

Atoms Demo 是一个透明、可介入、可验证的开发型 AI Agent 工作台。用户在持续项目会话中描述需求，由 Mike 负责人协调 Emma 产品经理、Bob 架构师、Alex 工程师和 Quinn 质量工程师，生成可运行 React 应用，并以不可变 Snapshot 支持迭代、Diff、恢复、ZIP 导出和公开分享。

## 已实现能力

- 邮箱密码注册、登录、退出、30 天服务端 Session 与个人 Workspace 隔离。
- 公开 Demo 支持受邀邮箱白名单、账号体验点、来源限速、全站并发与每日预算，以及可立即暂停注册或新 Run 的止损开关。
- 工程师模式：Alex 直接实现、Quinn 验证；开发团队模式：Mike 先规划，用户确认后按依赖委派专业成员。
- 两种模式统一运行在持久化 LangGraph 上，计划确认、浏览器 Validation、取消和进程重启都通过 SQLite Checkpoint 恢复。
- Mike、Emma、Bob、Alex、Quinn 使用独立 Agent 定义、结构化 Schema、Artifact 权限和可选角色级 Provider/模型。
- 持久项目会话、`@Agent` 提及、计划调整、运行期间消息排队、任务卡、交接与负责人总结。
- SQLite + Drizzle 持久化会话、消息、计划、任务、Activity、Run、Artifact、Snapshot 和 Share。
- 单调递增 SSE 事件、断线重放、刷新恢复、取消和明确终态。
- 单项目活动 Run 唯一、最多 8 个团队任务、最大 4 层交接、最多两次修复，以及 Provider 调用与可靠 Token 预算。
- 受约束的 React + TypeScript 文件协议、依赖白名单和 Sandpack 隔离预览。
- ProductSpec、AppPlan、FileSet、Validation、QAReport 与 PatchSet 中文结构化视图。
- 最多两次自动修复，并保留成功或耗尽时的完整诊断证据。
- 带父 Snapshot 上下文的迭代、版本来源、历史预览、文件分类 Diff 和安全恢复。
- 绑定不可变 Snapshot 的 ZIP 导出与可撤销公开只读分享。
- 1440、1024、768、390 像素响应式和基础键盘可访问性。

## 技术栈

| 领域 | 方案 |
| --- | --- |
| 全栈框架 | Next.js 16、React 19、TypeScript |
| 数据与迁移 | SQLite、Drizzle ORM |
| Agent 输出 | Zod 结构化 Schema |
| Agent 运行时 | LangGraph JS + SQLite Checkpoint |
| 模型 Provider | OpenAI、Anthropic、确定性 Mock |
| 可选追踪 | LangSmith（默认关闭、白名单过滤） |
| 实时进度 | 持久化事件 + Server-Sent Events |
| 生成应用运行 | Sandpack React/Vite Sandbox |
| 测试 | Vitest、Playwright |
| 部署 | Next.js Standalone、Docker Compose、命名数据卷 |

## 环境要求

- Node.js 24+
- pnpm 11+
- 可选：Docker 29+ 与 Docker Compose 5+

## 本地启动

```bash
pnpm install
cp .env.example .env.local
pnpm db:migrate
pnpm dev
```

访问 [http://localhost:3000](http://localhost:3000)。默认数据库位于 `./data/atoms-demo.db`。

## 模型配置

默认使用 Mock Provider，无需 API Key，适合稳定演示和自动化测试。

```dotenv
AI_PROVIDER=mock
AGENT_COLLABORATION_ENABLED=true
AGENT_RUNTIME=langgraph
DATABASE_PATH=./data/atoms-demo.db
COOKIE_SECURE=false
```

`AGENT_RUNTIME=legacy` 只用于应急回滚；同一 Run 不会同时执行两套运行时。可以使用 `AGENT_LEADER_PROVIDER/MODEL`、`AGENT_PRODUCT_PROVIDER/MODEL`、`AGENT_ARCHITECT_PROVIDER/MODEL`、`AGENT_ENGINEER_PROVIDER/MODEL`、`AGENT_QUALITY_PROVIDER/MODEL` 覆盖单个角色，留空时回退全局配置。

LangSmith 默认关闭。仅在测试环境显式设置 `LANGSMITH_TRACING=true`、`LANGSMITH_API_KEY` 和可选 `LANGSMITH_PROJECT` 后启用；Trace 只上传运行标识、角色、节点、模型、数量和清洗后的错误分类。

使用真实模型时二选一：

```dotenv
AI_PROVIDER=openai
OPENAI_API_KEY=<部署时注入>
OPENAI_MODEL=<可用的结构化输出模型>
OPENAI_BASE_URL=<可选的 OpenAI 兼容网关地址>
```

```dotenv
AI_PROVIDER=anthropic
ANTHROPIC_API_KEY=<部署时注入>
ANTHROPIC_MODEL=<可用的结构化输出模型>
ANTHROPIC_BASE_URL=<可选的 Anthropic 兼容网关地址>
```

如果多个 Provider 共用同一代理，可配置 `AI_BASE_URL`；同时兼容通用变量名 `BASE_URL`。厂商专用变量优先级更高，全部留空时使用 SDK 官方默认地址。

密钥只存在于服务端环境变量中，不会写入数据库、日志、公开分享或生成应用。

## 质量门禁

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm test:e2e
```

E2E 会创建独立 SQLite 数据库并使用 Mock Provider，覆盖工程师/团队协作、计划调整确认、任务交接、排队迭代、取消、重新登录、交互预览、Diff、恢复、修复、导出、分享、响应式、授权和并发提交。

## Docker Compose

```bash
cp .env.example .env
docker compose up --build
```

Compose 将数据库挂载到命名卷 `atoms-demo-data`，容器健康检查访问 `/api/health`。公开 HTTPS 部署必须设置 `COOKIE_SECURE=true`，并按 `docs/DEPLOYMENT.md` 配置注册白名单和防滥用预算。

镜像构建、自动迁移、非 Root 运行、健康检查，以及保留命名卷后的容器重建持久化均已完成验证。

```bash
# 保留数据卷停止
docker compose down

# 明确删除全部持久化数据
docker compose down --volumes
```

详细验证流程见 [部署说明](./docs/DEPLOYMENT.md)。

## 三分钟演示

1. 注册账号，选择“开发团队”。
2. 输入：`创建一个个人阅读管理应用，包含搜索、状态筛选和每周阅读进度。`
3. 查看 Mike 的计划，补充约束后生成 v2 计划并确认执行。
4. 观察 Emma → Bob → Alex → Quinn → Mike 的任务交接与真实 Activity。
5. 在预览中操作生成应用，再发送后续修改并查看 v2 Diff。
6. 展示代码、结构化产物、版本恢复、ZIP 和公开分享。

完整讲解见 [演示脚本](./docs/DEMO_SCRIPT.md)。

## 安全边界

- 生成文件只允许受支持的文本路径、扩展名、数量、大小和依赖。
- 宿主服务端永远不执行生成的任意服务端代码。
- 生成应用运行在 Sandpack 隔离边界，不能访问宿主 Cookie、数据库、密钥或父页面 DOM。
- 私有 API 按 Workspace 所有权授权；公开 API 只返回指定不可变 Snapshot 的最小投影。
- Session Token 在数据库中仅保存 SHA-256 哈希；Cookie 使用 HttpOnly 与 SameSite=Lax。

## 文档

- [产品范围](./docs/PRODUCT_SPEC.md)
- [系统架构](./docs/ARCHITECTURE.md)
- [Agent 协议](./docs/AGENT_PROTOCOL.md)
- [测试说明](./docs/TESTING.md)
- [部署说明](./docs/DEPLOYMENT.md)
- [演示脚本](./docs/DEMO_SCRIPT.md)
- [已知限制](./docs/KNOWN_LIMITATIONS.md)
- [提交说明](./docs/SUBMISSION.md)

## 已知限制

- 仅生成前端 React + TypeScript 应用，不提供服务端代码、数据库或任意 npm 环境。
- SQLite 按单实例部署设计，不支持多个应用容器同时写同一数据库文件。
- LangGraph Checkpoint 与业务表位于同一 SQLite 文件，但业务表始终是 Run、任务、Artifact、Validation 和 Snapshot 的事实来源。
- Sandpack 诊断不等同于完整容器构建，但成功 Snapshot、导出和分享均经过同一文件协议校验。
- 当前没有邮箱验证、找回密码、OAuth、组织协作和计费。
- 真实 Provider 的稳定性、速率限制和费用取决于部署者配置。
- 当前只启用开发角色，不包含数据分析、深度研究、SEO、广告或任意自定义 Agent。

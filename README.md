# Atoms Demo

Atoms Demo 是一个透明、可验证、可自我修复的 AI Agent 应用生成平台。用户描述产品需求后，系统通过 Planner、Architect、Builder、QA 与 Repair Agent 生成结构化产物、多文件 React 应用和可交互预览，并以不可变 Snapshot 支持迭代、差异检查、恢复、ZIP 导出和公开分享。

在线 Demo：https://atoms.43-167-6-245.sslip.io

## 已实现能力

- 邮箱密码注册、登录、退出、30 天服务端 Session 与个人 Workspace 隔离。
- 快速模式：Builder → Validator → QA；团队模式：Planner → Architect → Builder → Validator → QA。
- SQLite + Drizzle 持久化 Run、Step、Artifact、事件、Validation、Snapshot 和 Share。
- 单调递增 SSE 事件、断线重放、刷新恢复、取消和明确终态。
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
| 模型 Provider | OpenAI、Anthropic、确定性 Mock |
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
DATABASE_PATH=./data/atoms-demo.db
COOKIE_SECURE=false
```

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

E2E 会创建独立 SQLite 数据库并使用 Mock Provider，覆盖注册、团队生成、交互预览、迭代、Diff、恢复、修复、导出、分享、重新登录、响应式、授权和重复提交。

## Docker Compose

```bash
cp .env.example .env
docker compose up --build
```

Compose 将数据库挂载到命名卷 `atoms-demo-data`，容器健康检查访问 `/api/health`。公开 HTTPS 部署必须设置 `COOKIE_SECURE=true`。

镜像构建、自动迁移、非 Root 运行、健康检查，以及保留命名卷后的容器重建持久化均已完成验证。

```bash
# 保留数据卷停止
docker compose down

# 明确删除全部持久化数据
docker compose down --volumes
```

详细验证流程见 [部署说明](./docs/DEPLOYMENT.md)。

## 三分钟演示

1. 注册账号，选择团队模式。
2. 输入：`创建一个个人阅读管理应用，包含搜索、状态筛选和每周阅读进度。`
3. 查看四个 Agent 状态与 ProductSpec、AppPlan、FileSet、QAReport。
4. 在预览中点击按钮，切换代码、设备和独立预览。
5. 输入：`添加紧凑的统计区域，并允许我直接将一本书标记为已完成。`
6. 查看 v2 与父版本 Diff，预览 v1，再恢复为新的头版本。
7. 导出所选 Snapshot ZIP，或创建、复制、打开并撤销公开分享。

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
- Sandpack 诊断不等同于完整容器构建，但成功 Snapshot、导出和分享均经过同一文件协议校验。
- 当前没有邮箱验证、找回密码、OAuth、组织协作和计费。
- 真实 Provider 的稳定性、速率限制和费用取决于部署者配置。

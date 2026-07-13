# Atoms Demo

Atoms Demo 是一个透明、可自我修复的 Agent 应用生成平台。用户输入自然语言需求后，Planner、Architect、Builder 和 QA Agent 会生成结构化产物、React 代码和可运行预览，并在发生错误时尝试自动修复。

项目目前按照 [TODO.md](./TODO.md) 分阶段实现，产品和架构文档位于 `docs/`。

## 当前进度

- Next.js + TypeScript + Tailwind CSS 工程基础
- SQLite 全环境持久化
- Drizzle Schema 和数据库迁移
- 邮箱密码注册登录、服务端 Session 与 HttpOnly Cookie
- 每位用户独立的 Workspace 和项目访问边界
- 项目创建、项目列表和重新打开
- Docker Compose 与持久化数据卷配置
- OpenAI、Anthropic 和 Mock Provider
- Planner → Architect → Builder → QA Agent 状态机
- SSE 实时事件和断线重放
- Sandpack 多文件 React 预览与代码查看
- 基于真实编译诊断的最多两轮自动修复
- 对话式迭代、不可变版本历史和安全恢复
- 桌面、平板和手机预览模式
- 结构化 Agent Artifact 查看器

## 环境要求

- Node.js 24+
- pnpm 11+
- 可选：Docker 和 Docker Compose

## 本地开发

```bash
pnpm install
cp .env.example .env.local
pnpm db:migrate
pnpm dev
```

打开 [http://localhost:3000](http://localhost:3000)。

本地数据库默认保存在：

```text
./data/atoms-demo.db
```

## 模型配置

默认使用 Mock Provider，因此当前阶段不需要 API Key。

```dotenv
AI_PROVIDER=mock

# OpenAI
OPENAI_API_KEY=
OPENAI_MODEL=

# Anthropic
ANTHROPIC_API_KEY=
ANTHROPIC_MODEL=

# 本地 HTTP 使用 false；公开 HTTPS 部署必须设置为 true
COOKIE_SECURE=false
```

后续可以通过 `AI_PROVIDER=openai` 或 `AI_PROVIDER=anthropic` 切换模型供应商。

## 数据库

开发、测试和部署统一使用 SQLite + Drizzle ORM。

```bash
# 根据 Schema 生成迁移
pnpm db:generate

# 执行迁移
pnpm db:migrate

# 打开 Drizzle Studio
pnpm db:studio
```

数据库连接启动时会启用：

- WAL 日志模式
- 外键约束
- 5 秒写锁等待时间

生产环境首次访问数据库时会自动执行待处理迁移。

## Docker Compose

```bash
cp .env.example .env
docker compose up --build
```

Compose 将 SQLite 文件保存在名为 `atoms-demo-data` 的 Docker Volume 中，重新创建应用容器不会丢失数据。

本地通过 HTTP 访问时保留 `COOKIE_SECURE=false`；部署到公开 HTTPS 地址时必须改为 `COOKIE_SECURE=true`。

```bash
# 停止服务，保留数据
docker compose down

# 停止服务并删除数据卷
docker compose down --volumes
```

## 质量检查

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

## 核心文档

- [执行清单](./TODO.md)
- [产品规格](./docs/PRODUCT_SPEC.md)
- [Agent 协议](./docs/AGENT_PROTOCOL.md)
- [架构基线](./docs/ARCHITECTURE.md)

## 当前架构边界

- 生成应用只支持前端 React + TypeScript。
- 生成代码运行在 Sandpack 隔离环境中。
- 宿主应用不执行任意生成的服务端代码。
- SQLite 按单实例部署设计；需要多实例时再迁移 PostgreSQL。
- OpenAI、Anthropic 和 Mock Provider 共享统一 `ModelProvider` 接口。

## 三分钟演示流程

1. 使用邮箱和密码注册并进入个人 Workspace。
2. 使用示例需求创建团队模式项目。
3. 查看四个 Agent 的实时状态和结构化产物。
4. 在 Sandpack 中操作生成的应用，并切换代码和设备预览。
5. 输入修改需求创建第二个版本。
6. 选择旧版本进行预览，再恢复为新的头部版本，最后退出并重新登录验证持久化。

## 已知限制

- 生成应用仅支持前端 React + TypeScript。
- SQLite 只支持单应用实例部署。
- 用户系统暂不包含邮箱验证、找回密码和 OAuth，Session 默认有效期为 30 天。
- 正式 OpenAI 和 Anthropic 调用需要部署者配置 API Key 和模型名称。
- 视觉运行时诊断以 Sandpack 可提供的信息为准，不等同于完整容器测试环境。

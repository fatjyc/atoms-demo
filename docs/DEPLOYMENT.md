# 部署说明

## Docker Compose

```bash
cp .env.example .env
docker compose up --build -d
docker compose ps
curl --fail http://127.0.0.1:3000/api/health
```

宿主机 `3000` 已被本地开发服务占用时，可使用 `HOST_PORT=3200 docker compose up --build -d`；容器内部仍监听 `3000`。

应用使用 Next.js Standalone 输出，容器内以非 Root `nextjs` 用户运行。数据库位于 `/app/data/atoms-demo.db`，由 `atoms-demo-data` 命名卷持久化。首次访问数据库时自动执行 Drizzle Migration。

## GitHub Actions 镜像发布

推送 `main` 后，`.github/workflows/container-image.yml` 会构建 `linux/amd64` 镜像并发布到：

```text
ghcr.io/fatjyc/atoms-demo:latest
ghcr.io/fatjyc/atoms-demo:sha-<commit>
```

服务器不需要安装 Node.js 或执行镜像构建，只需配置 `APP_IMAGE` 并拉取：

```bash
docker compose pull app
docker compose up -d --no-build --force-recreate app
```

仓库和 GHCR Package 保持私有时，服务器需要使用仅具备 `read:packages` 权限的 Token 登录 `ghcr.io`。不要把个人全权限 Token 写入 `.env` 或仓库。

## 持久化验收

1. 启动 Compose 并注册测试账号。
2. 创建项目并完成至少一个 Snapshot。
3. 确认项目会话、计划、任务和 Activity 已出现。
4. 执行 `docker compose up --build -d --force-recreate app`，不要删除命名卷。
5. 等待健康检查通过。
6. 重新登录并确认会话、任务、Activity、Run、Artifact、Snapshot 和 Share 仍然存在。

只有明确需要清空数据时才执行：

```bash
docker compose down --volumes
```

## 生产环境变量

```dotenv
DATABASE_PATH=/app/data/atoms-demo.db
COOKIE_SECURE=true
PUBLIC_APP_URL=https://你的公开域名
AI_PROVIDER=mock|openai|anthropic
AGENT_COLLABORATION_ENABLED=true
AGENT_RUNTIME=langgraph
MAX_PROVIDER_CALLS_PER_RUN=8
MAX_PROVIDER_TOKENS_PER_RUN=50000
AI_BASE_URL=https://可选的统一模型网关
LANGSMITH_TRACING=false
REGISTRATION_MODE=allowlist
REGISTRATION_ALLOWED_EMAILS=受邀邮箱一,受邀邮箱二
REGISTRATION_ALLOWED_EMAIL_PATTERNS=test*@example.com
RUNS_ENABLED=true
DEMO_CREDITS_PER_WORKSPACE=3
DEMO_QUICK_RUN_COST=1
DEMO_TEAM_RUN_COST=2
MAX_ACTIVE_RUNS_PER_WORKSPACE=1
MAX_ACTIVE_RUNS_GLOBAL=2
MAX_DAILY_RUN_CREDITS=30
REGISTRATION_RATE_LIMIT=30
REGISTRATION_RATE_WINDOW_SECONDS=3600
LOGIN_RATE_LIMIT=10
LOGIN_RATE_WINDOW_SECONDS=600
RUN_RATE_LIMIT=5
RUN_RATE_WINDOW_SECONDS=600
RATE_LIMIT_HASH_SECRET=部署时生成的随机长字符串
TRUST_PROXY_HEADERS=true
```

`AGENT_RUNTIME` 默认使用 `langgraph`。出现运行时阻断问题时可以临时切换为 `legacy` 并重启，业务 Run、任务、Artifact 和 Snapshot 数据无需回滚；禁止对同一 Run 做双跑。LangGraph Checkpoint 使用同一个 `DATABASE_PATH`，因此必须与业务数据库一起保留数据卷。

五个稳定角色支持独立覆盖：`AGENT_LEADER_*`、`AGENT_PRODUCT_*`、`AGENT_ARCHITECT_*`、`AGENT_ENGINEER_*`、`AGENT_QUALITY_*`。只覆盖某一角色时，其他角色继续回退 `AI_PROVIDER` 和厂商默认模型，全部调用仍共享 Run 级预算。

LangSmith 默认关闭。测试环境需要同时提供 `LANGSMITH_TRACING=true` 和 `LANGSMITH_API_KEY` 才会启用；公开环境建议保持关闭。Trace 上传失败不会改变 Run 状态。

选择 OpenAI 或 Anthropic 时必须填写对应 API Key 和模型名称。可使用 `OPENAI_BASE_URL` 或 `ANTHROPIC_BASE_URL` 配置厂商专用网关，也可使用共享的 `AI_BASE_URL` 或兼容别名 `BASE_URL`。优先级为厂商专用变量、`AI_BASE_URL`、`BASE_URL`、SDK 官方默认地址。公开评审地址不应要求访问者提供密钥。

`PUBLIC_APP_URL` 用于在反向代理后生成正确的公开分享地址。应用默认使用 `mock`，无需模型密钥。选择 `openai` 或 `anthropic` 后，Provider 会在创建 Run 时校验对应密钥和模型配置；不支持的 `AI_PROVIDER` 会返回明确错误。密钥只通过服务端环境变量注入，不写入镜像、数据库或仓库。

## 公开 Demo 防滥用

`REGISTRATION_MODE` 支持以下值：

- `open`：允许任意符合格式的邮箱注册，仍执行来源限速。
- `allowlist`：允许 `REGISTRATION_ALLOWED_EMAILS` 中的精确邮箱，以及 `REGISTRATION_ALLOWED_EMAIL_PATTERNS` 中的受控前缀规则，生产环境推荐使用。
- `closed`：关闭新注册，既有账号仍可登录。

白名单使用逗号或换行分隔，服务端会统一去除首尾空格并转为小写。邮箱规则只接受 `prefix*@example.com` 格式，要求固定非空前缀和固定域名，不接受任意正则表达式或 `*@example.com`。白名单和规则均为空、规则无效、注册模式无效或安全数字配置不合法时，相应高成本入口会失败关闭，不会自动回退为开放模式。

每个 Workspace 默认获得 3 个体验点，工程师模式消耗 1 点，开发团队模式消耗 2 点。点数不会自动恢复；计划审批、Validation、Repair 和 Checkpoint Resume 属于原 Run，不重复扣点。需要补充额度时应先备份数据库并由维护者审计调整，当前版本不提供公开管理入口。

`MAX_ACTIVE_RUNS_PER_WORKSPACE` 防止同一账号通过多个项目并行运行，`MAX_ACTIVE_RUNS_GLOBAL` 保护单机 CPU 与内存，`MAX_DAILY_RUN_CREDITS` 将 UTC 自然日的最坏费用限定在明确范围。命中限制时只拒绝新 Run，历史项目、Snapshot、预览、导出和分享继续可用。

`RUNS_ENABLED=false` 会立即暂停新 Run，但允许已有 Run 完成、取消或从 Checkpoint 收敛。出现异常费用或资源压力时，先关闭新 Run，再根据情况将 `REGISTRATION_MODE` 切换为 `closed`。

来源限速只持久化使用 `RATE_LIMIT_HASH_SECRET` 生成的 HMAC 摘要，不保存原始 IP。生产 Secret 必须是随机长字符串且不得提交到仓库。应用仅接受本机 Caddy/Nginx 反向代理流量时设置 `TRUST_PROXY_HEADERS=true`；若应用端口直接暴露公网则必须保持 `false`，避免伪造转发头。

公开前按照 `docs/PUBLIC_RELEASE_CHECKLIST.md` 完成备份、白名单、预算、代理和止损演练。

## 反向代理与 HTTPS

- 由云平台或 Caddy/Nginx 提供 HTTPS。
- 保持 SSE 长连接，不启用会缓冲 `text/event-stream` 的代理配置。
- 将单次请求和容器内存设置为可承受结构化模型输出与 ZIP 的范围。
- 仅运行一个应用实例写入 SQLite；多实例部署前迁移 PostgreSQL。

当前服务器部署使用 `deploy/Caddyfile`，由 Caddy 将 HTTPS 请求反向代理到只监听 `127.0.0.1:3000` 的应用容器。Docker 日志限制为单文件 10 MB、最多保留 3 个文件。

应用容器限制为 1.5 CPU、2 GB 内存和 256 个 PID。协作模式按依赖串行调用 Provider，SQLite 只运行单应用实例；公开环境可使用 Mock Provider控制费用，真实模型只用于受控 Smoke Test。

## 当前验证状态

- 本地 Next.js 生产构建：通过。
- LangGraph 本地 Mock 流程：工程师/团队计划暂停恢复、计划调整、Repair、取消和缺失 Checkpoint 安全失败均已通过 Vitest。
- Docker 镜像构建：通过，使用 Node.js 24 多阶段构建和 Next.js Standalone 输出。
- 自动迁移与健康检查：通过；全新命名卷首次访问 `/api/health` 后创建数据库并应用全部 Drizzle Migration。
- 非 Root 运行：通过；运行容器用户为 `nextjs`，UID/GID 为 `1001/1001`。
- Compose 持久化：通过；创建用户、项目、Run、Artifact、Snapshot 和 Share 后强制重建应用容器，六类记录计数保持一致，公开分享继续可访问。
- 验证环境：Docker Server 29.2.1、Docker Compose 5.0.1、`node:24-bookworm-slim`，执行日期 2026-07-14。
- 公网验收：注册、团队模式生成、自动 Validation/QA、交互预览、Snapshot、匿名分享和容器重建均通过。

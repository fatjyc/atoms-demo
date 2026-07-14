# 部署说明

## Docker Compose

```bash
cp .env.example .env
docker compose up --build -d
docker compose ps
curl --fail http://127.0.0.1:3000/api/health
```

应用使用 Next.js Standalone 输出，容器内以非 Root `nextjs` 用户运行。数据库位于 `/app/data/atoms-demo.db`，由 `atoms-demo-data` 命名卷持久化。首次访问数据库时自动执行 Drizzle Migration。

## 持久化验收

1. 启动 Compose 并注册测试账号。
2. 创建项目并完成至少一个 Snapshot。
3. 执行 `docker compose up --build -d --force-recreate app`，不要删除命名卷。
4. 等待健康检查通过。
5. 重新登录并确认项目、Run、Artifact、Snapshot 和 Share 仍然存在。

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
AI_BASE_URL=https://可选的统一模型网关
```

选择 OpenAI 或 Anthropic 时必须填写对应 API Key 和模型名称。可使用 `OPENAI_BASE_URL` 或 `ANTHROPIC_BASE_URL` 配置厂商专用网关，也可使用共享的 `AI_BASE_URL` 或兼容别名 `BASE_URL`。优先级为厂商专用变量、`AI_BASE_URL`、`BASE_URL`、SDK 官方默认地址。公开评审地址不应要求访问者提供密钥。

`PUBLIC_APP_URL` 用于在反向代理后生成正确的公开分享地址。应用默认使用 `mock`，无需模型密钥。选择 `openai` 或 `anthropic` 后，Provider 会在创建 Run 时校验对应密钥和模型配置；不支持的 `AI_PROVIDER` 会返回明确错误。密钥只通过服务端环境变量注入，不写入镜像、数据库或仓库。

## 反向代理与 HTTPS

- 由云平台或 Caddy/Nginx 提供 HTTPS。
- 保持 SSE 长连接，不启用会缓冲 `text/event-stream` 的代理配置。
- 将单次请求和容器内存设置为可承受结构化模型输出与 ZIP 的范围。
- 仅运行一个应用实例写入 SQLite；多实例部署前迁移 PostgreSQL。

当前服务器部署使用 `deploy/Caddyfile`，由 Caddy 将 HTTPS 请求反向代理到只监听 `127.0.0.1:3000` 的应用容器。Docker 日志限制为单文件 10 MB、最多保留 3 个文件。

应用容器限制为 1.5 CPU、2 GB 内存和 256 个 PID。公开环境使用 Mock Provider，不产生外部模型费用；真实模型只用于受控 Smoke Test。

## 当前验证状态

- 本地 Next.js 生产构建：通过。
- Docker 镜像构建：通过，使用 Node.js 24 多阶段构建和 Next.js Standalone 输出。
- 自动迁移与健康检查：通过；全新命名卷首次访问 `/api/health` 后创建数据库并应用全部 Drizzle Migration。
- 非 Root 运行：通过；运行容器用户为 `nextjs`，UID/GID 为 `1001/1001`。
- Compose 持久化：通过；创建用户、项目、Run、Artifact、Snapshot 和 Share 后强制重建应用容器，六类记录计数保持一致，公开分享继续可访问。
- 验证环境：Docker Server 29.2.1、Docker Compose 5.0.1、`node:24-bookworm-slim`，执行日期 2026-07-14。
- 公开 HTTPS：https://atoms.43-167-6-245.sslip.io
- 公网验收：注册、团队模式生成、自动 Validation/QA、交互预览、Snapshot、匿名分享和容器重建均通过。

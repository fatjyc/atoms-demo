# 质量基线与发布门禁

记录日期：2026-07-14

## 初始基线

实施前 TypeScript、ESLint、Vitest 和 Next.js 生产构建均通过；当时有 5 个 Vitest 测试，没有独立浏览器数据库生命周期和完整端到端流程。

## 当前发布候选

| 检查项 | 命令 | 最近结果 |
| --- | --- | --- |
| TypeScript | `pnpm typecheck` | 通过 |
| ESLint | `pnpm lint` | 通过 |
| 单元与集成 | `pnpm test` | 通过，9 个文件、39 个测试 |
| 生产构建 | `pnpm build` | 通过 |
| 浏览器 E2E | `pnpm test:e2e` | 通过，22 个流程 |
| 导出项目构建 | 临时全新目录执行 `npm install && npm run build` | 通过 |
| 响应式 | 1440、1024、768、390 CSS 像素 | 自动化通过，真实浏览器抽检通过 |
| Docker 镜像 | `docker compose build app` | 通过，多阶段 Standalone 镜像 |
| 容器健康与权限 | `/api/health`、容器 `id` | 通过，健康状态正常，非 Root UID 1001 |
| Compose 持久化 | 保留命名卷并 `--force-recreate` | 通过，用户、项目、Run、Artifact、Snapshot、Share 均保留 |
| 公开 HTTPS | `https://atoms.43-167-6-245.sslip.io` | 通过，TLS、健康检查和公网核心流程正常 |
| 真实模型 Smoke | OpenAI / gpt-5.4 / 快速模式 | 通过，Builder、Validation、QA、Snapshot 和真实交互完成 |

## 浏览器覆盖

- 注册、重复邮箱、错误登录、退出、Session 恢复与过期。
- 团队模式生成、Step 状态、预览真实交互、取消和刷新恢复。
- 结构化 Artifact、Validation、Repair 成功和修复耗尽。
- 迭代、Diff、历史预览、恢复、退出和重新登录。
- ZIP 下载、公开分享创建/复制/访问/撤销和项目删除失效。
- 跨工作区授权、错误 Token、私有数据投影、Cookie、响应头和预览隔离。
- Run、Validation、恢复、分享和删除的重复提交保护。

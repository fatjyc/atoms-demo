# 质量基线与发布门禁

记录日期：2026-07-14

## 初始基线

实施前 TypeScript、ESLint、Vitest 和 Next.js 生产构建均通过；当时有 5 个 Vitest 测试，没有独立浏览器数据库生命周期和完整端到端流程。

## 当前发布候选

| 检查项 | 命令 | 最近结果 |
| --- | --- | --- |
| TypeScript | `pnpm typecheck` | 通过 |
| ESLint | `pnpm lint` | 通过 |
| 单元与集成 | `pnpm test` | 通过，21 个文件、90 个测试 |
| 生产构建 | `pnpm build` | 通过 |
| 浏览器 E2E | `pnpm test:e2e` | 通过，29 个常规流程；白名单和关闭注册另有 2 个专项流程 |
| 导出项目构建 | 临时全新目录执行 `npm install && npm run build` | 通过 |
| 响应式 | 1440、1024、768、390 CSS 像素 | 自动化通过，真实浏览器抽检通过 |
| Docker 镜像 | `docker compose build app` | 通过，多阶段 Standalone 镜像 |
| 容器健康与权限 | `/api/health`、容器 `id` | 通过，健康状态正常，非 Root UID 1001 |
| Compose 持久化 | 保留命名卷并 `--force-recreate` | 通过，用户、项目、Run、Artifact、Snapshot、Share 均保留 |
| 公开 HTTPS | 线上环境验收 | 通过，TLS、健康检查和公网核心流程正常 |
| 真实模型 Smoke | OpenAI / gpt-5.4 / 快速模式 | 通过，Builder、Validation、QA、Snapshot 和真实交互完成 |

## 开发协作工作台变更基线

记录日期：2026-07-14

在开始 `enhance-development-agent-collaboration` 前重新执行发布基线：

- `pnpm typecheck`：通过。
- `pnpm lint`：通过。
- `pnpm test`：通过，9 个文件、39 个测试。
- Next.js Webpack 生产构建：通过。
- 核心浏览器集：认证、预览控制、响应式可访问性和版本流程通过；团队核心流程在 Next.js 冷编译时暴露默认 5 秒 `expect.poll` 等待不足，页面仍停留在“正在创建 Agent Run”，属于测试等待边界而非 Run 终态错误。
- 基线加固：核心团队流程的 Run 创建/验证轮询使用显式 30 秒超时，覆盖开发服务器冷编译成本。

## 浏览器覆盖

- 注册、重复邮箱、错误登录、退出、Session 恢复与过期。
- 团队模式生成、Step 状态、预览真实交互、取消和刷新恢复。
- 结构化 Artifact、Validation、Repair 成功和修复耗尽。
- 迭代、Diff、历史预览、恢复、退出和重新登录。
- ZIP 下载、公开分享创建/复制/访问/撤销和项目删除失效。
- 跨工作区授权、错误 Token、私有数据投影、Cookie、响应头和预览隔离。
- Run、Validation、恢复、分享和删除的重复提交保护。

## LangGraph 迁移基线

记录日期：2026-07-15

开始 `migrate-agent-runtime-to-langgraph` 前，Typecheck、Lint 和 Vitest（17 个文件、61 个测试）通过。生产构建最初因构建进程访问磁盘 SQLite 出现锁竞争，现已改为 `SKIP_DB_MIGRATIONS=true` 时使用内存数据库。

当前迁移候选已验证：

- `pnpm typecheck`：通过。
- `pnpm lint`：通过。
- `pnpm test`：通过，19 个文件、76 个测试。
- LangGraph 定向 Vitest：完整/精简团队、计划确认与调整、失败交接、Validation Resume、Repair 成功与耗尽、取消、总结降级、并发 Checkpoint、迭代和恢复扫描通过。
- `pnpm build`：通过，构建阶段未访问磁盘业务数据库或 Checkpoint。
- `pnpm test:e2e`：通过，28 条浏览器流程；包含团队/工程师协作、计划调整、Validation、Repair、排队取消、重新登录、390px 手机端、Artifact、版本与公开分享。

## 公开 Demo 防滥用基线

记录日期：2026-07-15

- 新增 `open`、`allowlist`、`closed` 注册模式，支持精确邮箱和受控 `prefix*@example.com` 规则；白名单为空或规则配置无效时失败关闭。
- 新增 Workspace 体验点账户、不可变用量账本和来源限速桶，并验证空库与现有本地数据库 Migration。
- 所有生产 Run 创建入口统一经过事务化 Admission，覆盖额度、Workspace/全站并发、UTC 每日预算、来源限速和运行开关。
- `pnpm typecheck`：通过。
- `pnpm lint`：通过。
- `pnpm test`：通过，21 个文件、90 个测试。
- `pnpm build`：通过，Next.js Standalone 生产输出正常。
- `pnpm test:e2e`：通过，29 个常规浏览器流程；防滥用流程覆盖输入错误、额度展示与扣点。
- 白名单专项 Playwright：受邀邮箱注册成功，未受邀邮箱明确拒绝；关闭注册专项验证保留登录入口。
- 本地浏览器抽检：首页和项目协作区展示剩余额度与模式成本，非法需求输入直接显示中文错误。
- 真实模型 Smoke 沿用 LangGraph 迁移阶段结果；本次实现未再次产生真实模型费用，公开部署前需按检查清单执行受控 Smoke。

Docker 隔离验收已覆盖全新数据卷、Validation 暂停期间容器重启、Resume 完成、保留卷强制重建和 legacy 回读；隔离容器与测试卷已清理。迁移后 OpenAI 工程师/团队 Smoke、角色覆盖和可靠 Token 元数据均通过。

尚未作为本变更完成项：LangSmith 测试环境实网上传，以及用户在本地界面完成最终验收后再决定公开部署。

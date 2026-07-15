# 测试说明

## 命令

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm test:e2e
```

## 单元与集成测试

Vitest 使用临时 SQLite 数据库并执行真实 Drizzle Migration，覆盖：

- Schema 与核心数据表。
- 工程师/开发团队任务图、计划校验、专业交接、受阻任务和负责人总结。
- LangGraph Checkpoint、计划确认/调整 Interrupt、Validation Resume、Repair、取消和恢复扫描。
- Agent Registry、角色级模型覆盖、统一执行器、Trace 白名单和默认 No-op。
- 会话消息幂等、活动 Run 排队、提及路由、旧项目投影和工作区隔离。
- SSE 断点重放、稳定序号、敏感内容过滤和终态一致性。
- Provider 调用次数、可靠 Token 预算与任务级模型/耗时元数据。
- 文件协议、路径穿越、依赖白名单、文件大小和交互要求。
- Validation、QA、PatchSet、两次修复上限和并发认领。
- Snapshot 来源、父版本、恢复来源和版本号。
- 文件分类、文本 Diff 上限和 ZIP 内容。
- 公开错误映射，确保原始 Provider 异常不泄露。

## 浏览器测试

Playwright 配置会在 Web Server 启动前删除 E2E 数据库及 WAL 文件，然后执行全部迁移。测试统一使用确定性 Mock Provider，不消耗模型额度。

核心浏览器规格位于 `test/e2e/`，包括账号、授权、工程师持续迭代、团队计划调整确认、五角色交接、排队消息、取消与重新登录恢复、手机会话/应用切换、预览、Artifact、修复、版本、导出、分享、安全和并发提交。

## 真实模型测试

真实 Provider 不进入确定性 CI。配置凭据后，按照 [真实模型 Smoke 说明](./REAL_MODEL_SMOKE.md) 单独执行并记录 Provider、模型、Run ID 和结果，不记录密钥或私有推理。

LangSmith 验证也不进入默认 CI。仅在隔离测试环境显式启用，确认 Graph、节点、Provider、Interrupt 和 Resume 的父子关联，并执行密钥、Cookie、分享令牌和本地路径负向过滤检查。

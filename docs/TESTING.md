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
- 快速/团队 Step 顺序、事务事件、Token 聚合、取消和失败终态。
- 文件协议、路径穿越、依赖白名单、文件大小和交互要求。
- Validation、QA、PatchSet、两次修复上限和并发认领。
- Snapshot 来源、父版本、恢复来源和版本号。
- 文件分类、文本 Diff 上限和 ZIP 内容。
- 公开错误映射，确保原始 Provider 异常不泄露。

## 浏览器测试

Playwright 配置会在 Web Server 启动前删除 E2E 数据库及 WAL 文件，然后执行全部迁移。测试统一使用确定性 Mock Provider，不消耗模型额度。

核心浏览器规格位于 `test/e2e/`，包括账号、授权、团队生成、预览、Artifact、修复、版本、导出、分享、响应式、安全和重复提交。

## 真实模型测试

真实 Provider 不进入确定性 CI。配置凭据后，按照 [真实模型 Smoke 说明](./REAL_MODEL_SMOKE.md) 单独执行并记录 Provider、模型、Run ID 和结果，不记录密钥或私有推理。

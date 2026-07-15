# 真实模型 Smoke Generation

## 目标

证明 OpenAI 或 Anthropic Provider 能分别完成一次工程师模式和一次开发团队模式端到端流程，同时不记录凭据和私有推理。

## 执行前配置

```dotenv
AI_PROVIDER=openai
AGENT_RUNTIME=langgraph
OPENAI_API_KEY=仅保存在部署环境
OPENAI_MODEL=实际模型名称
OPENAI_BASE_URL=可选的兼容网关地址
```

或：

```dotenv
AI_PROVIDER=anthropic
AGENT_RUNTIME=langgraph
ANTHROPIC_API_KEY=仅保存在部署环境
ANTHROPIC_MODEL=实际模型名称
ANTHROPIC_BASE_URL=可选的兼容网关地址
```

## 测试需求

工程师模式：

`创建一个个人阅读管理应用，包含搜索、阅读状态筛选和每周进度摘要，并提供至少一个可以改变可见状态的操作。`

开发团队模式：

`创建一个移动端友好的阅读计划应用，包含书目搜索、状态筛选、每周统计和持久化，并由团队先给出可审阅计划。`

## 2026-07-14 最终记录

以下记录完成于 LangGraph 迁移前，证明 Provider 与结构化生成链路可用。迁移后仍需按同一需求重新完成工程师模式、团队模式和至少一个角色模型覆盖 Smoke，不能把旧 Run 当作新运行时验收结果。

共同配置：公开 HTTPS 部署、OpenAI、`gpt-5.4`；Base URL 由服务器环境变量配置，文档不记录具体地址、API Key、完整请求 Header 或模型私有推理。

### 工程师模式

- Run ID：`34467334-e3fd-4876-a86b-88889ba624d2`
- 终态：`completed`
- Snapshot：`9ba4de63-c974-4cc7-a452-045232d97064`
- 输入 Token：7427
- 输出 Token：3263
- 流程：Alex 实现 → Validation → Quinn 质量门禁 → Snapshot

### 开发团队模式

- Run ID：`8f89ebbf-9712-4a2e-8a15-2df635f7babc`
- 计划版本：v1
- 终态：`completed`
- Snapshot：`fb52ef9a-e565-4dfd-ab14-145ae3afbd2c`
- 输入 Token：23309
- 输出 Token：9539
- 任务结果：Emma、Bob、Alex、Quinn、Mike 五个任务全部 `completed`
- 流程：Mike 规划 → 用户确认 → Emma 产品 → Bob 架构 → Alex 实现 → Quinn 质量门禁 → Mike 汇报

## 兼容性发现

首次团队模式预检成功完成 Planner、Architect 和 Builder，但 QA Schema 中的 optional 字段不符合 OpenAI Structured Outputs 的“全部字段必须 required”约束。项目将 QA 文件路径和 Patch 内容调整为必填 nullable 字段，并增加 OpenAI/Anthropic Schema 转换测试。修复后快速模式端到端成功。

真实 Smoke 完成后，公开 Demo 默认恢复为 Mock Provider，避免评审期间产生不可控模型费用；服务器仍保留真实 Provider 配置，可按需再次启用。

## 2026-07-15 LangGraph 迁移后记录

执行方式：`SMOKE_ROLE_OVERRIDE=true node --env-file=.env --import tsx scripts/langgraph-real-smoke.ts`。脚本使用临时 SQLite，结束后自动删除，不写入本地或公开环境业务数据；Alex 显式配置角色覆盖并使用当前可用模型。

### 工程师模式

- Run ID：`9245b0f1-bb17-4ca6-ae84-bcfccfccc332`
- Provider / 模型：OpenAI / `gpt-5.4`
- 终态：`completed`
- 输入 Token：3111
- 输出 Token：2168
- 任务：Alex 与 Quinn 均完成，并记录实际 Provider、模型和可靠 Token

### 开发团队模式

- Run ID：`29c84952-6aea-4a0a-9d30-0b567ad3cc81`
- Provider / 模型：OpenAI / `gpt-5.4`
- 终态：`completed`
- 输入 Token：15092
- 输出 Token：10476
- 任务：Emma、Bob、Alex、Quinn、Mike 均完成，并记录实际 Provider、模型和可靠 Token

当前环境没有 LangSmith API Key，因此没有执行 LangSmith 实网上传；No-op、内存 Trace、敏感信息过滤和 Trace 故障降级已由本地测试覆盖。

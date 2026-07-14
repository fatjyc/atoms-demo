# 真实模型 Smoke Generation

## 目标

证明 OpenAI 或 Anthropic Provider 至少能完成一次受支持生成模式的端到端流程，同时不记录凭据和私有推理。

## 执行前配置

```dotenv
AI_PROVIDER=openai
OPENAI_API_KEY=仅保存在部署环境
OPENAI_MODEL=实际模型名称
OPENAI_BASE_URL=可选的兼容网关地址
```

或：

```dotenv
AI_PROVIDER=anthropic
ANTHROPIC_API_KEY=仅保存在部署环境
ANTHROPIC_MODEL=实际模型名称
ANTHROPIC_BASE_URL=可选的兼容网关地址
```

## 测试需求

`创建一个个人阅读管理应用，包含搜索、阅读状态筛选和每周进度摘要，并提供至少一个可以改变可见状态的操作。`

## 记录模板

- 执行时间：2026-07-14 16:23（Asia/Shanghai）
- 环境：公开 HTTPS 部署，快速模式
- Provider：OpenAI
- 模型：gpt-5.4
- Base URL：已通过服务器环境变量配置，文档不记录具体地址
- Run ID：`92d72897-6c71-47db-80eb-943f79f8fde8`
- 终态：`completed`
- Snapshot：`f2510e5e-86ee-497e-99c0-be04df154a7a`，v1，首次生成
- 输入 Token：3841
- 输出 Token：3432
- 流程：Builder → Sandpack Validation → QA → Snapshot
- 交互验证：在生成的阅读管理应用中添加“设计中的设计 / 原研哉”，书架从 4 本变为 5 本
- 备注：不粘贴 API Key、完整请求 Header 或模型私有推理

## 兼容性发现

首次团队模式预检成功完成 Planner、Architect 和 Builder，但 QA Schema 中的 optional 字段不符合 OpenAI Structured Outputs 的“全部字段必须 required”约束。项目将 QA 文件路径和 Patch 内容调整为必填 nullable 字段，并增加 OpenAI/Anthropic Schema 转换测试。修复后快速模式端到端成功。

真实 Smoke 完成后，公开 Demo 默认恢复为 Mock Provider，避免评审期间产生不可控模型费用；服务器仍保留真实 Provider 配置，可按需再次启用。

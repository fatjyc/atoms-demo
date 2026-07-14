# 真实模型 Smoke Generation

## 目标

证明 OpenAI 或 Anthropic Provider 至少能完成一次 Planner → Architect → Builder → Validation → QA → Snapshot 的端到端流程，同时不记录凭据和私有推理。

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

- 执行时间：待执行
- 环境：待填写
- Provider：待填写
- 模型：待填写
- Run ID：待填写
- 终态：待填写
- Snapshot 版本：待填写
- 输入 Token：待填写
- 输出 Token：待填写
- 备注：不粘贴 API Key、完整请求 Header 或模型私有推理

## 当前状态

当前机器未配置 OpenAI 或 Anthropic API Key，因此尚未执行真实模型 Smoke。Mock Provider 的完整自动化流程已通过，但不能替代本项证明。

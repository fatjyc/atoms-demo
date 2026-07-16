# 公开发布检查清单

本清单用于公开 Atoms Demo 前的最终验收。文档不记录线上访问域名、真实邮箱、Token 或密钥。

## 1. 数据与回滚

- [ ] 停止写入或确认当前没有关键 Run 正在迁移，并备份 SQLite 主文件及 WAL/SHM 文件。
- [ ] 记录当前容器镜像 Digest 和 Git Commit，确认可以回滚到上一镜像。
- [ ] 使用数据库副本执行全部 Drizzle Migration，确认用户、项目、Run、Snapshot 和 Checkpoint 数量合理。
- [ ] 确认 Compose 使用命名数据卷，更新容器时不执行 `docker compose down --volumes`。

## 2. 注册与账号

- [ ] 设置 `REGISTRATION_MODE=allowlist`。
- [ ] 在 `REGISTRATION_ALLOWED_EMAILS` 中填写受邀评审和维护者的精确邮箱；需要批量测试账号时，使用 `REGISTRATION_ALLOWED_EMAIL_PATTERNS=prefix*@example.com`，不要使用空前缀通配规则。
- [ ] 验证白名单邮箱可注册，大小写和首尾空格会正确规范化。
- [ ] 验证非白名单邮箱被明确拒绝，响应与页面不泄露完整白名单。
- [ ] 验证切换为 `REGISTRATION_MODE=closed` 后新注册关闭，但既有账号仍可登录。

## 3. 费用与资源边界

- [ ] 根据真实模型 Smoke 的平均成本确认 Workspace 初始体验点、两种模式成本和每日总预算。
- [ ] 生产建议从 `3` 点/Workspace、工程师 `1` 点、开发团队 `2` 点、每日 `30` 点开始。
- [ ] 设置单 Workspace 活动 Run 为 `1`，全站活动 Run 不超过服务器可承受数量，当前单机建议为 `2`。
- [ ] 将单 Run Provider 调用和 Token 上限设置为保守值，建议从 `8` 次和 `50000` Token 开始。
- [ ] 在模型服务商项目层设置独立预算和费用告警，避免应用配置失效时产生无界费用。

## 4. 来源限速与代理

- [ ] 生成随机长字符串作为 `RATE_LIMIT_HASH_SECRET`，只保存在服务器 `.env`。
- [ ] 验证注册、登录和 Run 创建命中限制时返回 `429` 与 `Retry-After`。
- [ ] 确认应用容器仅绑定宿主机回环地址，不直接暴露应用端口。
- [ ] 确认 Caddy/Nginx 覆盖或安全维护客户端来源转发头，然后设置 `TRUST_PROXY_HEADERS=true`。
- [ ] 使用伪造的客户端转发头测试，确认公网请求不能绕过或拆分限速桶。

## 5. 功能与止损演练

- [ ] 使用维护者账号分别完成一次工程师模式和开发团队模式，确认扣点、计划审批和 Validation 正常。
- [ ] 验证同一 Workspace 从不同项目并行启动时仅允许配置数量的 Run。
- [ ] 验证全站并发和 UTC 每日预算耗尽后，不再创建 Run 或扣除体验点。
- [ ] 设置 `RUNS_ENABLED=false` 并重启容器，确认新 Run 暂停，已有 Run 和历史只读功能不受影响。
- [ ] 恢复 `RUNS_ENABLED=true`，确认无需数据库回滚即可继续体验。

## 6. 隐私与交付

- [ ] 检查应用响应、浏览器状态、日志和 Trace，不包含白名单、原始 IP、来源摘要、API Key 或其他 Workspace 用量。
- [ ] 确认 LangSmith 默认关闭；若受控启用，只上传白名单字段和清洗后的错误分类。
- [ ] 确认仓库文档不写死线上访问域名，服务器 `.env`、数据库和备份不进入 Git。
- [ ] 完成 Typecheck、Lint、Vitest、生产构建、核心 E2E 与受控真实模型 Smoke 后再公开仓库。

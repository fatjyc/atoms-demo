# 已知限制

- 生成应用限定为前端 React + TypeScript，不执行任意服务端代码。
- 依赖白名单目前只包含 React 相关包，不支持任意 npm 依赖。
- Sandpack 编译诊断不等同于完整容器构建或真实浏览器兼容矩阵。
- SQLite 只适合单应用实例；多实例写入需要迁移 PostgreSQL。
- LangGraph Checkpoint 与业务表共用 SQLite 文件；当前只验证单进程串行调度，不支持多 Worker 抢占同一 Run。
- 分享 Token 当前保存在数据库中以便所有者刷新后继续复制；数据库本身必须作为敏感资产保护。
- 没有邮箱验证、找回密码、OAuth、组织协作、计费和速率限制后台。
- 没有 GitHub 同步、在线手动代码编辑和自定义域名托管。
- 当前只提供 Mike、Emma、Bob、Alex、Quinn 五个开发角色，不包含数据分析、深度研究、SEO、广告或用户自定义 Agent。
- 多 Agent 按依赖串行执行，不支持真正并行模型调用或多用户实时共同编辑。
- LangSmith Trace 默认关闭；启用后只用于可观测性，不是业务恢复或审计事实来源。
- 运行中的新目标会排队到下一次迭代，不会热插入当前候选 FileSet。
- 团队计划最多 8 个任务、最大 4 层交接；公开 Demo 单次 Run 默认最多 8 次 Provider 调用和 50000 个可靠 Token。
- 真实 Provider 的输出质量、延迟、费用和速率限制取决于部署配置。
- 公开 HTTPS 和 OpenAI 真实模型证明完成于 LangGraph 迁移前；新运行时的真实 Provider、角色覆盖、LangSmith 和容器重启 Smoke 仍需在本地验收后补跑。GitHub 仓库由维护者在最终提交前手动切换为公开。

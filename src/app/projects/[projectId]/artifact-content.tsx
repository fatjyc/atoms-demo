type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord {
    return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {};
}

function asArray(value: unknown): unknown[] {
    return Array.isArray(value) ? value : [];
}

function text(value: unknown): string {
    return typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value) : "—";
}

function TextList({ items }: { items: unknown[] }) {
    if (!items.length) return <p className="artifact-empty">暂无内容</p>;
    return <ul>{items.map((item, index) => <li key={`${text(item)}-${index}`}>{text(item)}</li>)}</ul>;
}

function ProductSpecContent({ content }: { content: JsonRecord }) {
    const visual = asRecord(content.visualDirection);
    return <div className="artifact-document">
        <header><span>产品规格</span><h2>{text(content.name)}</h2><p>{text(content.oneLineSummary)}</p></header>
        <div className="artifact-facts"><div><small>目标用户</small><strong>{text(content.targetUser)}</strong></div><div><small>主要目标</small><strong>{text(content.primaryGoal)}</strong></div></div>
        <section><h3>核心流程</h3><TextList items={asArray(content.primaryFlow)} /></section>
        <section><h3>功能范围</h3><div className="artifact-cards">{asArray(content.features).map((item, index) => { const feature = asRecord(item); return <article key={`${text(feature.id)}-${index}`}><small>{text(feature.priority)}</small><strong>{text(feature.title)}</strong><p>{text(feature.description)}</p></article>; })}</div></section>
        <section><h3>验收标准</h3><TextList items={asArray(content.acceptanceCriteria)} /></section>
        <section><h3>视觉方向</h3><div className="artifact-facts"><div><small>气质</small><strong>{text(visual.mood)}</strong></div><div><small>字体</small><strong>{text(visual.typography)}</strong></div><div><small>色彩</small><strong>{text(visual.colorIntent)}</strong></div></div></section>
    </div>;
}

function AppPlanContent({ content }: { content: JsonRecord }) {
    return <div className="artifact-document">
        <header><span>应用架构</span><h2>页面、组件与交互计划</h2><p>数据策略：{text(content.dataStrategy)}</p></header>
        <section><h3>页面规划</h3><div className="artifact-cards">{asArray(content.routePlan).map((item, index) => { const route = asRecord(item); return <article key={`${text(route.path)}-${index}`}><strong>{text(route.path)}</strong><p>{text(route.purpose)}</p></article>; })}</div></section>
        <section><h3>组件规划</h3><div className="artifact-cards">{asArray(content.componentPlan).map((item, index) => { const component = asRecord(item); return <article key={`${text(component.name)}-${index}`}><strong>{text(component.name)}</strong><p>{text(component.responsibility)}</p><small>状态：{asArray(component.state).map(text).join("、") || "无"}</small></article>; })}</div></section>
        <section><h3>交互计划</h3><div className="artifact-cards">{asArray(content.interactionPlan).map((item, index) => { const interaction = asRecord(item); return <article key={index}><strong>{text(interaction.trigger)}</strong><p>{text(interaction.result)}</p></article>; })}</div></section>
        <section><h3>文件规划</h3><div className="artifact-file-summary">{asArray(content.filePlan).map((item, index) => { const file = asRecord(item); return <div key={`${text(file.path)}-${index}`}><code>{text(file.path)}</code><span>{text(file.purpose)}</span></div>; })}</div></section>
        <section><h3>风险</h3><TextList items={asArray(content.risks)} /></section>
    </div>;
}

function FileSetContent({ content }: { content: JsonRecord }) {
    const changed = new Set(asArray(content.changedFiles).map(text));
    return <div className="artifact-document">
        <header><span>生成文件</span><h2>{text(content.implementationSummary)}</h2><p>入口文件：{text(content.entryFile)}</p></header>
        <section><h3>文件清单</h3><div className="artifact-file-summary">{asArray(content.files).map((item, index) => { const file = asRecord(item); const fileContent = typeof file.content === "string" ? file.content : ""; return <div key={`${text(file.path)}-${index}`}><code>{text(file.path)}</code><span>{changed.has(text(file.path)) ? "本次变更" : "保留"} · {new Blob([fileContent]).size} 字节</span></div>; })}</div></section>
    </div>;
}

function ValidationContent({ content }: { content: JsonRecord }) {
    const valid = content.valid === true;
    return <div className="artifact-document">
        <header><span>运行诊断</span><h2>{valid ? "编译验证通过" : "发现阻塞问题"}</h2><p>阶段：{text(content.stage)}</p></header>
        <section><h3>诊断信息</h3><div className="artifact-issues">{asArray(content.diagnostics).length ? asArray(content.diagnostics).map((item, index) => { const issue = asRecord(item); return <article className={text(issue.severity)} key={index}><small>{text(issue.file)} {issue.line ? `:${text(issue.line)}` : ""}</small><strong>{text(issue.message)}</strong></article>; }) : <p className="artifact-empty">没有编译或运行错误</p>}</div></section>
    </div>;
}

function QaContent({ content }: { content: JsonRecord }) {
    return <div className="artifact-document">
        <header><span>QA 报告</span><h2>{text(content.verdict)}</h2><p>{text(content.summary)}</p></header>
        <section><h3>问题清单</h3><div className="artifact-issues">{asArray(content.issues).length ? asArray(content.issues).map((item, index) => { const issue = asRecord(item); return <article className={text(issue.severity)} key={index}><small>{text(issue.category)} · {text(issue.severity)}</small><strong>{text(issue.diagnosis)}</strong><p>建议修复：{text(issue.expectedFix)}</p></article>; }) : <p className="artifact-empty">QA 未发现阻塞问题</p>}</div></section>
    </div>;
}

function PatchContent({ content }: { content: JsonRecord }) {
    return <div className="artifact-document">
        <header><span>修复补丁</span><h2>{text(content.summary)}</h2><p>Repair Agent 只修改解决阻塞诊断所需的文件。</p></header>
        <section><h3>文件操作</h3><div className="artifact-file-summary">{asArray(content.changes).map((item, index) => { const change = asRecord(item); return <div key={`${text(change.path)}-${index}`}><code>{text(change.path)}</code><span>{text(change.operation)}</span></div>; })}</div></section>
    </div>;
}

export function ArtifactContent({ kind, content }: { kind: string; content: unknown }) {
    const record = asRecord(content);
    if (kind === "product_spec") return <ProductSpecContent content={record} />;
    if (kind === "app_plan") return <AppPlanContent content={record} />;
    if (kind === "file_set") return <FileSetContent content={record} />;
    if (kind === "validation") return <ValidationContent content={record} />;
    if (kind === "qa_report") return <QaContent content={record} />;
    if (kind === "patch_set") return <PatchContent content={record} />;
    return <pre>{JSON.stringify(content, null, 2)}</pre>;
}

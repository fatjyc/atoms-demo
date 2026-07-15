"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { authFieldSchemas } from "@/shared/schemas/auth";

type Workspace = { id: string; displayName: string };
type User = { id: string; email: string; displayName: string };
type Project = { id: string; name: string; initialPrompt: string; updatedAt: string };

interface BootstrapData {
    user: User | null;
    workspace: Workspace | null;
    projects: Project[];
    registration: { mode: "open" | "allowlist" | "closed" };
    usage?: {
        remainingCredits: number;
        grantedCredits: number;
        consumedCredits: number;
        quickRunCost: number;
        teamRunCost: number;
        runsEnabled: boolean;
        configurationValid: boolean;
        workspaceBusy: boolean;
        systemBusy: boolean;
        dailyBudgetExhausted: boolean;
    };
}

const examples = [
    "创建一个个人阅读管理应用，包含搜索、状态筛选和每周阅读进度。",
    "设计一个帮助自由职业者管理现金流和待收款项的财务工作台。",
    "制作一个独立咖啡店发现工具，可以收藏店铺并记录想尝试的咖啡。"
];

function fieldError(schema: { safeParse: (value: string) => { success: boolean; error?: { issues: { message: string }[] } } }, value: string) {
    const result = schema.safeParse(value);
    return result.success ? "" : result.error?.issues[0]?.message ?? "输入不合法";
}

class RequestError extends Error {
    constructor(message: string, readonly status: number) {
        super(message);
    }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
    const response = await fetch(url, {
        ...init,
        headers: { "content-type": "application/json", ...init?.headers }
    });
    const body = (await response.json()) as T & { error?: string };
    if (!response.ok) throw new RequestError(body.error ?? "请求失败", response.status);
    return body;
}

export function HomeClient() {
    const router = useRouter();
    const [data, setData] = useState<BootstrapData | null>(null);
    const [authMode, setAuthMode] = useState<"login" | "register">("register");
    const [displayName, setDisplayName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [authTouched, setAuthTouched] = useState({ displayName: false, email: false, password: false });
    const [prompt, setPrompt] = useState("");
    const [promptTouched, setPromptTouched] = useState(false);
    const [mode, setMode] = useState<"quick" | "team">("team");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [deletingProjectId, setDeletingProjectId] = useState<string>();

    const displayNameError = fieldError(authFieldSchemas.displayName, displayName);
    const emailError = fieldError(authFieldSchemas.email, email);
    const passwordError = fieldError(authFieldSchemas.password, password);
    const authIsValid = !emailError && !passwordError && (authMode === "login" || !displayNameError);

    const loadBootstrap = useCallback(() => {
        setError("");
        requestJson<BootstrapData>("/api/bootstrap").then(setData).catch((reason: Error) => setError(reason.message));
    }, []);

    useEffect(() => {
        requestJson<BootstrapData>("/api/bootstrap").then(setData).catch((reason: Error) => setError(reason.message));
    }, []);

    async function authenticate(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setAuthTouched({ displayName: authMode === "register", email: true, password: true });
        if (!authIsValid) return;
        setBusy(true);
        setError("");
        try {
            await requestJson<{ user: User; workspace?: Workspace }>(`/api/auth/${authMode}`, {
                method: "POST",
                body: JSON.stringify(authMode === "register" ? { displayName, email, password } : { email, password })
            });
            const refreshed = await requestJson<BootstrapData>("/api/bootstrap");
            setData(refreshed);
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "认证失败");
        } finally {
            setBusy(false);
        }
    }

    async function logout() {
        await requestJson<{ loggedOut: boolean }>("/api/auth/logout", { method: "POST" });
        setData((current) => ({ user: null, workspace: null, projects: [], registration: current?.registration ?? { mode: "open" } }));
        setPassword("");
    }

    async function submitProject(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setPromptTouched(true);
        if (prompt.trim().length < 12) return;
        setBusy(true);
        setError("");
        try {
            const result = await requestJson<{ project: Project }>("/api/projects", {
                method: "POST",
                body: JSON.stringify({ prompt, mode, startRun: true })
            });
            router.push(`/projects/${result.project.id}?mode=${mode}`);
        } catch (reason) {
            if (reason instanceof RequestError && reason.status === 401) {
                setData((current) => ({ user: null, workspace: null, projects: [], registration: current?.registration ?? { mode: "open" } }));
                setError("登录已过期，请重新登录");
                setBusy(false);
                return;
            }
            setError(reason instanceof Error ? reason.message : "项目创建失败");
            void requestJson<BootstrapData>("/api/bootstrap").then(setData).catch(() => undefined);
            setBusy(false);
        }
    }

    async function deleteProject(project: Project) {
        if (!window.confirm(`确认删除“${project.name}”？项目、运行记录和版本历史将无法恢复。`)) return;
        setDeletingProjectId(project.id);
        setError("");
        try {
            await requestJson<{ deleted: boolean }>(`/api/projects/${project.id}`, { method: "DELETE" });
            setData((current) => current ? { ...current, projects: current.projects.filter((item) => item.id !== project.id) } : current);
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "项目删除失败");
        } finally {
            setDeletingProjectId(undefined);
        }
    }

    if (!data) {
        if (error) {
            return (
                <main className="home-shell grid min-h-screen place-items-center px-5">
                    <section className="bootstrap-error" role="alert">
                        <span className="eyebrow">连接失败</span>
                        <h1>无法打开工作室。</h1>
                        <p>{error}</p>
                        <button type="button" onClick={loadBootstrap}>重新连接</button>
                    </section>
                </main>
            );
        }
        return <main className="home-shell grid min-h-screen place-items-center font-mono text-xs tracking-[0.16em]">正在打开工作室…</main>;
    }

    if (!data.user || !data.workspace) {
        const registrationNotice = data.registration.mode === "allowlist"
            ? "当前仅限受邀邮箱注册。请使用维护者加入白名单的邮箱。"
            : data.registration.mode === "closed"
                ? "当前暂不开放新注册，已有账号仍可正常登录。"
                : "注册后，你的项目、Agent Run 和版本历史会保存在个人工作空间中。";
        return (
            <main className="home-shell grid min-h-screen place-items-center px-5 py-12">
                <section className="auth-shell">
                <div className="auth-brand"><span className="atom-mark" aria-hidden="true" />Atoms Demo</div>
                <form className="onboarding-panel" onSubmit={authenticate}>
                    <span className="eyebrow">ATOMS DEMO / 用户系统</span>
                    <h1>{authMode === "register" ? <>创建账号。<br />开始构建。</> : <>欢迎回来。<br />继续构建。</>}</h1>
                    <p>{authMode === "register" ? registrationNotice : "登录后继续访问你的项目和完整版本历史。"}</p>
                    <div className="auth-switch" aria-label="登录或注册">
                        <button type="button" aria-pressed={authMode === "register"} className={authMode === "register" ? "active" : ""} onClick={() => { setAuthMode("register"); setAuthTouched({ displayName: false, email: false, password: false }); setError(""); }}>注册</button>
                        <button type="button" aria-pressed={authMode === "login"} className={authMode === "login" ? "active" : ""} onClick={() => { setAuthMode("login"); setAuthTouched({ displayName: false, email: false, password: false }); setError(""); }}>登录</button>
                    </div>
                    {authMode === "register" ? <><label htmlFor="display-name">你的名称</label><input className={`auth-input${authTouched.displayName && displayNameError ? " invalid" : ""}`} id="display-name" value={displayName} onChange={(event) => { setDisplayName(event.target.value); setAuthTouched((current) => ({ ...current, displayName: true })); }} onBlur={() => setAuthTouched((current) => ({ ...current, displayName: true }))} placeholder="例如：Jiong" aria-invalid={authTouched.displayName && Boolean(displayNameError)} aria-describedby={authTouched.displayName && displayNameError ? "display-name-error" : undefined} autoFocus />{authTouched.displayName && displayNameError ? <p className="field-error" id="display-name-error" role="alert">{displayNameError}</p> : null}</> : null}
                    <label htmlFor="email">邮箱</label>
                    <input className={`auth-input${authTouched.email && emailError ? " invalid" : ""}`} id="email" type="email" value={email} onChange={(event) => { setEmail(event.target.value); setAuthTouched((current) => ({ ...current, email: true })); }} onBlur={() => setAuthTouched((current) => ({ ...current, email: true }))} placeholder="you@example.com" aria-invalid={authTouched.email && Boolean(emailError)} aria-describedby={authTouched.email && emailError ? "email-error" : undefined} autoFocus={authMode === "login"} />
                    {authTouched.email && emailError ? <p className="field-error" id="email-error" role="alert">{emailError}</p> : null}
                    <label htmlFor="password">密码</label>
                    <input className={`auth-input${authTouched.password && passwordError ? " invalid" : ""}`} id="password" type="password" value={password} onChange={(event) => { setPassword(event.target.value); setAuthTouched((current) => ({ ...current, password: true })); }} onBlur={() => setAuthTouched((current) => ({ ...current, password: true }))} placeholder="至少 8 个字符" aria-invalid={authTouched.password && Boolean(passwordError)} aria-describedby={authTouched.password && passwordError ? "password-error" : undefined} />
                    {authTouched.password && passwordError ? <p className="field-error" id="password-error" role="alert">{passwordError}</p> : null}
                    <button className="auth-submit" disabled={busy || !authIsValid || (authMode === "register" && data.registration.mode === "closed")}>{busy ? "处理中" : authMode === "register" ? "创建账号并进入 →" : "登录工作室 →"}</button>
                    {error ? <p className="form-error" role="alert">{error}</p> : null}
                </form>
                <aside className="auth-notes" aria-label="产品能力">
                    <span>01</span><p>多个专业 Agent 协作完成产品规划、架构、构建与验证。</p>
                    <span>02</span><p>每次运行、产物和版本均持久化在你的个人工作空间。</p>
                    <span>03</span><p>真实编译诊断会驱动 QA 与有限次数的自动修复。</p>
                </aside>
                </section>
            </main>
        );
    }

    const usage = data.usage;
    const selectedRunCost = mode === "team" ? usage?.teamRunCost ?? 0 : usage?.quickRunCost ?? 0;
    const usageBlockedReason = !usage?.configurationValid
        ? "生成服务安全配置暂不可用，请联系维护者。"
        : !usage.runsEnabled
            ? "生成服务正在维护，已有项目和预览仍可访问。"
            : usage.workspaceBusy
                ? "当前工作空间已有任务运行中，请等待完成。"
                : usage.systemBusy
                    ? "当前体验人数较多，请稍后再试。"
                    : usage.dailyBudgetExhausted
                        ? "今日公开体验额度已用完，请明天再试。"
                        : usage.remainingCredits < selectedRunCost
                            ? `${mode === "team" ? "开发团队" : "工程师"}模式需要 ${selectedRunCost} 点，当前剩余 ${usage.remainingCredits} 点。`
                            : "";
    const promptError = promptTouched && prompt.trim().length < 12 ? "请至少输入 12 个字符，更具体地描述想生成的应用。" : "";

    return (
        <main className="home-shell">
            <header className="home-header">
                <Link className="brand" href="/"><span className="atom-mark" aria-hidden="true" />Atoms Demo</Link>
                <p><i />Agent 系统待命</p>
                <button className="account-button" onClick={() => logout().catch((reason: Error) => setError(reason.message))}>{data.user.displayName} · 退出</button>
            </header>
            <section className="home-layout">
                <div className="home-hero">
                    <span className="eyebrow">AGENT 应用工作室 / 01</span>
                    <h1>描述产品。<br /><em>看它成为现实。</em></h1>
                    <p className="hero-copy">Planner、Architect、Builder 和 QA 将需求转化为经过验证、可以继续迭代的 React 应用。</p>
                    <form className="prompt-panel" onSubmit={submitProject}>
                        <label htmlFor="project-prompt">你想构建什么？</label>
                        <textarea id="project-prompt" value={prompt} onChange={(event) => { setPrompt(event.target.value); setPromptTouched(true); }} onBlur={() => setPromptTouched(true)} placeholder="描述目标用户、核心流程和希望呈现的视觉感受…" rows={5} aria-invalid={Boolean(promptError)} aria-describedby={promptError ? "project-prompt-error" : undefined} />
                        {promptError ? <p className="field-error" id="project-prompt-error" role="alert">{promptError}</p> : null}
                        {usage ? <div className="usage-strip" aria-label="Demo 体验额度"><span>剩余体验点</span><strong>{usage.remainingCredits} / {usage.grantedCredits}</strong><small>工程师 {usage.quickRunCost} 点 · 开发团队 {usage.teamRunCost} 点</small></div> : null}
                        <div className="prompt-options">
                            <div className="mode-switch" aria-label="Agent 模式">
                                <button aria-pressed={mode === "quick"} className={mode === "quick" ? "active" : ""} onClick={() => setMode("quick")} type="button">工程师模式</button>
                                <button aria-pressed={mode === "team"} className={mode === "team" ? "active" : ""} onClick={() => setMode("team")} type="button">开发团队</button>
                            </div>
                            <button className="submit-project" disabled={busy || prompt.trim().length < 12 || Boolean(usageBlockedReason)}>{busy ? "正在创建" : mode === "team" ? "组建开发团队 ↗" : "交给 Alex 构建 ↗"}</button>
                        </div>
                        {usageBlockedReason ? <p className="form-warning" role="status">{usageBlockedReason}</p> : null}
                        {error ? <p className="form-error" role="alert">{error}</p> : null}
                    </form>
                    <div className="examples">
                        <span>示例需求</span>
                        {examples.map((example) => <button type="button" key={example} onClick={() => setPrompt(example)}>{example}</button>)}
                    </div>
                </div>
                <aside className="recent-projects">
                    <div className="aside-heading"><span>最近项目</span><strong>{data.projects.length.toString().padStart(2, "0")}</strong></div>
                    {data.projects.length ? data.projects.map((project, index) => (
                        <article className="recent-project-item" key={project.id}>
                            <button className="recent-project-open" onClick={() => window.location.assign(`/projects/${project.id}`)}>
                                <span>{String(index + 1).padStart(2, "0")}</span>
                                <strong>{project.name}</strong>
                                <small>{project.initialPrompt}</small>
                            </button>
                            <button
                                className="recent-project-delete"
                                type="button"
                                disabled={deletingProjectId === project.id}
                                aria-label={`删除项目 ${project.name}`}
                                onClick={() => deleteProject(project)}
                            >
                                {deletingProjectId === project.id ? "删除中" : "删除"}
                            </button>
                        </article>
                    )) : <div className="no-projects"><span>还没有项目</span><p>第一个完成的 Agent Run 会出现在这里。</p></div>}
                </aside>
            </section>
        </main>
    );
}

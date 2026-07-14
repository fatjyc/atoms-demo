import Link from "next/link";

export default function ProjectNotFound() {
    return (
        <main className="project-not-found">
            <span className="eyebrow">项目不可用</span>
            <h1>这个项目不存在，或你没有访问权限。</h1>
            <p>请返回工作室检查项目是否已删除，或使用正确的账号重新登录。</p>
            <Link href="/">返回工作室</Link>
        </main>
    );
}

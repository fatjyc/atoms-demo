import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
    title: "Atoms Demo — Agent 应用生成平台",
    description: "通过透明、可修复的多 Agent 协作，将自然语言需求转化为可运行的 React 应用。",
    icons: { icon: "/atoms-demo-mark.svg" }
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
    return (
        <html lang="zh-CN">
            <body>{children}</body>
        </html>
    );
}

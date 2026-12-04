import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Teams 会议纪要",
  description: "本地转写 + 大模型总结的 Teams 会议纪要工具",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <header className="topbar">
          <div className="container topbar-inner">
            <a className="brand" href="/">
              <span className="brand-mark">M</span>
              <span>Teams 会议纪要</span>
              <span className="brand-badge">local</span>
            </a>
            <nav className="nav">
              <a href="/">会议</a>
              <a href="/settings/">设置</a>
            </nav>
          </div>
        </header>
        <main className="container">{children}</main>
      </body>
    </html>
  );
}

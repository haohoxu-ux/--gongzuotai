import { Suspense } from "react";
import type { Metadata } from "next";
import "./globals.css";
import "./cockpit.css";
import localFont from "next/font/local";
const geist = localFont({ src: "../node_modules/next/dist/next-devtools/server/font/geist-latin.woff2", weight:"100 900", display:"swap", variable:"--font-numbers", adjustFontFallback:false });
import { Header } from "@/components/header";

export const metadata: Metadata = {
  title: "学识教育 · 星舰驾驶舱",
  description: "学识教育本机视频排期与作品复盘",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="zh-CN" className={geist.variable}><body><a className="skip-link" href="#main">跳到主要内容</a><Suspense><Header /></Suspense>{children}</body></html>;
}


import { loadDouyin } from "@/lib/douyin-store";
import { Suspense } from "react";
import { Overview } from "@/components/overview";

export default async function Home() {
  return <Suspense fallback={<main id="main" className="shell"><p>正在加载团队总览…</p></main>}><Overview {...await loadDouyin()} /></Suspense>;
}


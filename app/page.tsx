import { loadDouyin } from "@/lib/douyin-store";
import { Suspense } from "react";
import { Cockpit } from "@/components/cockpit";

export default async function Home() {
  return <Suspense fallback={<main id="main" className="shell"><p>正在加载驾驶舱…</p></main>}><Cockpit {...await loadDouyin()} /></Suspense>;
}


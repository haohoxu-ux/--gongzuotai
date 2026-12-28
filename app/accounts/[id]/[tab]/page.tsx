import { loadDouyin } from "@/lib/douyin-store";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { accounts } from "@/lib/accounts";
import { Cockpit } from "@/components/cockpit";
import { AccountPage } from "@/components/account-page";

export default async function AccountRoute({ params, searchParams }: { searchParams: Promise<{demo?: string; legacy?: string}>; params: Promise<{ id: string; tab: string }> }) {
  const { id, tab } = await params;
  const account = accounts.find((item) => item.id === id);
  if (!account || (tab !== "review" && tab !== "publish" && tab !== "inbox")) notFound();
  const query = await searchParams;
  if (query.demo === undefined && query.legacy === undefined)
    return <Cockpit {...await loadDouyin()} initialId={id} section={tab} />;
  return <Suspense fallback={<main id="main" className="shell"><p>正在加载账号…</p></main>}><AccountPage {...(id === "sun-douyin" ? await loadDouyin() : {targetId: "", douyin:null})} account={account} tab={tab} /></Suspense>;
}


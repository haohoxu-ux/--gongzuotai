"use client";
import {slotLabel} from "@/lib/accounts";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowUpRight, CalendarClock, ChartNoAxesCombined, LayoutGrid, MessageCircle, Orbit, PenLine, Search, UsersRound, X } from "lucide-react";
import { accounts } from "@/lib/accounts";
import { Avatar, Empty, PlatformBadge } from "./common";

export const tabs = [
  { id: "review", name: "作品复盘", Icon: ChartNoAxesCombined },
  { id: "publish", name: "发布计划", Icon: CalendarClock },
  { id: "inbox", name: "私信与线索", Icon: MessageCircle },
] as const;

export function Header() {
  const path = usePathname();
  const params = useSearchParams();
  const legacy = params.has("demo") || params.has("legacy");
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<string>("review");
  const matches = accounts.filter(item => (item.name + slotLabel(item).replaceAll(" ","") + item.business).includes(query.trim().replace(/\s/g, "")));
  const open = useCallback(() => {
    setQuery("");
    setTab(tabs.find(item => path.endsWith("/" + item.id))?.id ?? "review");
    dialog.current?.showModal();
    search.current?.focus();
  }, [path]);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (dialog.current && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        open();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [open]);

  function leave(event: {preventDefault: () => void}) {
    if (!window.dispatchEvent(new Event("desk:leave", {cancelable: true}))) event.preventDefault();
    else dialog.current?.close();
  }

  if (path === "/content" && params.has("account")) return <header className="flight-width subnav">
    <Link href={"/?account=" + params.get("account")} onNavigate={leave}><Orbit size={20}/> 返回驾驶舱</Link>
    <span className="muted">本机文案工作区</span>
  </header>;
  if (path === "/team" || path === "/" || (path.startsWith("/accounts/") && !legacy)) return null;
  return <header className="topbar">
    <div className="topbar-inner">
      <Link className="brand" href={path === "/content" ? "/?account=" + (params.get("account") ?? "sun-douyin") : "/"} onNavigate={leave}><span className="brand-mark"><Orbit size={23} /></span>学识教育 · 星舰驾驶舱</Link>
      <nav className="main-nav" aria-label="主导航">
        <Link href="/" onNavigate={leave} aria-current={path === "/" ? "page" : undefined}><LayoutGrid size={16} />驾驶舱</Link>
        <button type="button" onClick={open} aria-haspopup="dialog" aria-keyshortcuts="Control+k Meta+k" aria-current={path.startsWith("/accounts/") ? "location" : undefined}><UsersRound size={17} />账号中心<kbd>Ctrl K</kbd></button>
        <Link href="/content" aria-current={path === "/content" ? "page" : undefined}><PenLine size={16} />写文案</Link>
      </nav>
      <span className="demo-label"><span />{path === "/" ? "本机工作台" : path.startsWith("/accounts/sun-douyin/") ? "本机数据" : "模拟数据"}</span>
    </div>
    <dialog className="picker" ref={dialog} aria-label="账号中心" onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
      <div>
        <div className="panel-head"><h2>账号中心</h2><button className="icon-button" aria-label="关闭" onClick={() => dialog.current?.close()}><X size={18}/></button></div>
        <label className="search-box"><Search size={18}/><input type="search" aria-label="查找账号" placeholder="输入老师、平台或业务" ref={search} value={query} onChange={e => setQuery(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) dialog.current?.querySelector("a")?.click(); }} /></label>
        <div className="view-switch">{tabs.map(({id, name, Icon}) => <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}><Icon size={16}/>{name}</button>)}</div>
        <div className="account-list">{matches.map(item => <Link className="account-row" key={item.id} href={"/accounts/" + item.id + "/" + tab + (path === "/demo" ? "?legacy=1" : "")} onNavigate={leave}>
          <Avatar account={item} size="avatar-sm"/><strong>{item.name}</strong><PlatformBadge platform={item.platform}/>{slotLabel(item)}
          <small className="muted">{item.business}</small><ArrowUpRight size={16}/>
        </Link>)}</div>
        {!matches.length && <Empty title="未找到账号" detail="请换一个老师或平台试试" />}
      </div>
    </dialog>
  </header>;
}

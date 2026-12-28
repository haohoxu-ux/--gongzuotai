"use client";
import {slotLabel} from "@/lib/accounts";
import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, CalendarClock, ExternalLink, MessageCircle, PenLine, CalendarDays, UserCheck, Mail, ContactRound } from "lucide-react";
import { accounts, dailyActivity, metricsFor, postsInRange, rangeDates, hasSnapshot, type Account, type Post } from "@/lib/accounts";
import { Avatar, changeQuery, DateControls, Empty, PlatformBadge, Status, Metric, formatCount, shortDate } from "./common";
import type { DouyinData } from "@/lib/douyin-snapshot";
import { DouyinReview, DouyinSchedule } from "./douyin-data";
import { PostReview } from "./post-review";

import { tabs } from "./header";

function PublishPlan({account, posts, query}: {account: Account; posts: Post[]; query: string}) {
  return <div className="operations">
    <section className="panel records-panel">
      <h2><CalendarClock size={19}/>待发布 <span className="count small">{account.sample ? account.pending : "—"}</span></h2>
      {account.pending ? <ul className="records-list">{Array.from({length: account.pending}, (_, index) => {
        const title = index === 0 ? "升学规划内容" : "家长常见问题";
        return <li key={title}><div><strong>{title}</strong><p>模拟任务 · 未排期</p></div>
          <Link className="button secondary" href={"/content?account=" + account.id + "&brief=" + encodeURIComponent(title)}><PenLine size={15}/>去写稿</Link></li>;
      })}</ul> : <Empty title={account.sample ? "当前没有待发布任务" : "暂未同步发布计划"} detail={account.sample ? "可以先去准备一份新稿件。" : "账号授权后才能读取发布任务。"} />}
      <Link className="button primary preview-link" href={"/content?account=" + account.id}>新建文案 <ArrowRight size={16}/></Link>
    </section>
    <section className="panel records-panel">
      <h2><CalendarDays size={19}/>区间内已发布 <span className="count small">{account.sample ? posts.length : "—"}</span></h2>
      {posts.length ? <ul className="records-list">{posts.slice().reverse().map(post => <li key={post.id}>
        <time>{shortDate(post.date)}</time>
        <Link href={"/accounts/" + account.id + "/review" + query + (query ? "&" : "?") + "post=" + post.id}>{post.title}
          <small>{hasSnapshot(post) ? formatCount(post.views) + (account.platform === "小红书" ? " 阅读" : " 播放") : "待同步"}</small><ArrowRight size={16}/></Link>
      </li>)}</ul> : <Empty title="暂无发布记录" detail="请检查日期范围或账号授权状态。"/>}
    </section>
  </div>;
}

function Inbox({account, range}: {account: Account; range: ReturnType<typeof rangeDates>}) {
  const [kind, setKind] = useState<"messages" | "added">("messages");
  const metrics = metricsFor([account.id], range);
  const rows = dailyActivity.filter(row => row.accountId === account.id && row.date >= range.from && row.date <= range.to);
  const maximum = Math.max(1, ...rows.map(row => row[kind]));
  return <div className="operations">
    <section className="panel records-panel">
      <h2><MessageCircle size={18}/>私信与线索</h2>
      <div className="inbox-metrics">
        <Metric icon={Mail} label="区间新增私信" value={account.sample ? metrics.messages : "—"}/>
        <Metric icon={UserCheck} label="区间已确认添加" value={account.sample ? metrics.added : "—"}/>
        <Metric icon={MessageCircle} label="当前未回复" value={account.sample ? metrics.unreplied : "—"} tone="warn-text"/>
        <Metric icon={ContactRound} label="当前待核实加微信" value={account.sample ? metrics.verify : "—"} tone="warn-text"/>
      </div>
      <p className="small muted">仅显示模拟统计，未接入私信原文。</p>
    </section>
    <section className="panel records-panel">
      <div className="panel-head"><h2>每日记录</h2>
        <div className="view-switch">
          <button aria-pressed={kind === "messages"} onClick={() => setKind("messages")}>新增私信</button>
          <button aria-pressed={kind === "added"} onClick={() => setKind("added")}>已确认添加</button>
        </div>
      </div>
      {rows.length ? <ul className="records-list bars" aria-label={kind === "added" ? "每日确认添加" : "每日新增私信"}>{rows.map(row => <li key={row.date}>
        <time>{shortDate(row.date)}</time><span><i style={{width: (row[kind] / maximum * 100) + "%"}} /></span><strong>{row[kind]}</strong>
      </li>)}</ul> : <Empty title="暂无每日记录" detail="请检查日期范围或账号授权状态。"/>}
    </section>
  </div>;
}

export function AccountPage({ account, tab, douyin, targetId }: { targetId: string; douyin: DouyinData | null; account: Account; tab: (typeof tabs)[number]["id"] }) {
  const params = useSearchParams();
  const router = useRouter();
  const pilot = account.id === "sun-douyin";
  const demo = pilot && !douyin && params.get("demo") === "1";
  const waiting = pilot && !douyin && !demo;
  const path = "/accounts/" + account.id + "/" + tab;
  const range = rangeDates(params.get("period") || "7", params.get("from") || "", params.get("to") || "");
  const posts = douyin || waiting ? [] : postsInRange(account.id, range);
  const selected = posts.find((item) => item.id === params.get("post")) ?? posts.findLast(hasSnapshot) ?? posts.at(-1);
  const metrics = metricsFor([account.id], range);
  const scope = changeQuery(params, { post: undefined });
  const query = scope.size ? "?" + scope.toString() : "";
  const pick = (post: Post) => window.history.replaceState(null, "", path + "?" + changeQuery(params, { post: post.id }).toString());
  const filter = (updates: Record<string, string>) => {
    const search = changeQuery(params, { ...updates, post: undefined });
    window.history.replaceState(null, "", path + (search.size ? "?" + search.toString() : ""));
  };

  return <main id="main" className={"shell" + (tab === "review" ? " orbit-shell" : "")}>
    <Link href={"/demo" + (pilot ? "?" + changeQuery(scope, {demo: undefined, legacy: undefined}) : query)} className="back-link" scroll={false}><ArrowLeft size={16} />返回团队总览</Link>
    <div className="page-head account-head">
      <div className="account-heading"><Avatar account={account} size="avatar-lg" /><div><h1>{account.name}</h1><p><PlatformBadge platform={account.platform} />{slotLabel(account)} <span>·</span> {account.business} <Status value={douyin ? "已导入" : account.status} /></p></div></div>
      <label className="account-switch"><span className="small muted">切换账号</span>
        <select aria-label="切换账号" value={account.id} onChange={(event) => router.push("/accounts/" + event.target.value + "/" + tab + query)}>
          {accounts.map((item) => <option key={item.id} value={item.id}>{item.name} · {slotLabel(item)}</option>)}
        </select>
      </label>
    </div>
    {(account.status === "授权过期" || account.status === "拉取失败" || account.status === "待授权") &&
      <div className="notice account-connection">
        <p role="status">{waiting ? "孙老师 · " + (targetId ? "抖音号 " + targetId : "新抖音账号") + " · 待登录核对" : douyin ? "创作者中心快照 · 未启用自动监控与代发" : account.status === "待授权" ? (account.sample ? "账号待授权，当前显示演示样本。" : "账号待授权，暂无已同步数据。") : account.status + "，当前可查看已保存的模拟快照。"}</p>
        {demo && <Link href={path}>退出演示</Link>}
        {douyin?.profile.profileUrl && <a href={douyin.profile.profileUrl} target="_blank" rel="noreferrer">打开抖音主页 <ExternalLink size={14} /></a>}
      </div>}
    <div className="account-toolbar">
      <nav className="tabs" aria-label="账号功能">
        {tabs.map(({ id, name, Icon }) => <Link href={"/accounts/" + account.id + "/" + id + query} key={id} aria-current={tab === id ? "page" : undefined}><Icon size={16} />{name}</Link>)}
      </nav>
      {!douyin && !waiting && <div className="filter-bar account-filters"><DateControls params={params} change={filter} /></div>}
    </div>
    {waiting ? <section className="panel review-empty">
      <h2>抖音接入</h2>
      <Empty title="尚未绑定账号" detail="请用目标抖音号登录创作者中心。后台数据待核对，自动监控与代发权限尚未开通。"/>
      <div className="dy-actions">
        <a className="button primary" href="https://creator.douyin.com/" target="_blank" rel="noreferrer">打开抖音创作者中心 <ExternalLink size={15}/></a>
        <Link className="button secondary" href={path + "?" + changeQuery(scope, {demo:"1"})}>查看演示样本</Link>
      </div>
    </section> : douyin ? tab === "review" ? <DouyinReview data={douyin}/> :
      tab === "publish" ? <DouyinSchedule data={douyin}/> :
      <section className="panel review-empty"><Empty title="私信与线索未接入" detail="本次只导入账号汇总和作品数据。"/></section> : tab === "review" ? <PostReview account={account} posts={posts} selected={selected} select={pick} range={range} messages={metrics.messages} added={metrics.added} /> :
      tab === "publish" ? <PublishPlan account={account} posts={posts} query={query}/> : <Inbox account={account} range={range}/>}
  </main>;
}


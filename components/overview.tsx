"use client";
import {slotLabel,teacherAccounts} from "@/lib/accounts";
import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, ChevronLeft, ChevronRight, CheckCheck, Mail, Send, SlidersHorizontal, X, CalendarClock, CircleAlert, ContactRound, List, MessageCircle, Orbit, Search, TimerReset } from "lucide-react";
import { accounts, hasSnapshot, postsInRange, metricsFor, platforms, rangeDates, statuses, syncedAt, teacherFor, teachers, type Account } from "@/lib/accounts";
import { Avatar, changeQuery, DateControls, Empty, formatCount, Metric, PlatformBadge, Status } from "./common";
import type { DouyinData } from "@/lib/douyin-snapshot";
import { ProfileStats } from "./douyin-data";
import { SolarSystem, teacherOrbit } from "./solar-system";
import { orbitCover, teacherPortrait, postCover } from "@/lib/orbit-art";
const businessOptions = [...new Set(accounts.map((account) => account.business))];
const teacherTracks = teachers.map(({ id, name, color }) => ({ id, label: name, color }));
const pilotAccount = accounts.find((account) => account.id === "sun-douyin")!;
const metricRows = [
  { key: "published", icon: Send, label: "已发布", tone: "" },
  { key: "pending", icon: CalendarClock, label: "待发布", tone: "" },
  { key: "messages", icon: MessageCircle, label: "新增私信", tone: "" },
  { key: "unreplied", icon: Mail, label: "未回复", tone: "warn-text" },
  { key: "verify", icon: ContactRound, label: "待核实加微信", tone: "warn-text" },
  { key: "added", icon: CheckCheck, label: "已确认添加", tone: "accent-text" },
] as const;
type MetricKey = (typeof metricRows)[number]["key"];
const urgent = (account: Account) => account.status === "授权过期" || account.status === "拉取失败";
const getTab = (key: string) => key === "pending" ? "publish" : ["messages", "unreplied", "verify", "added"].includes(key) ? "inbox" : "review";

function Name({ account }: { account: Account }) {
  return <><strong>{account.name}</strong><span><PlatformBadge platform={account.platform} />{slotLabel(account)} <span className="name-separator">/</span> {account.business}</span></>;
}

function AccountOrbit({ visible, selected, preview, enter, teacher, filter }: {
  teacher: string; filter: (id: string) => void;
  visible: Account[]; selected: Account | undefined; preview: (id: string) => void; enter: (id: string) => void;
}) {
  return <SolarSystem label="团队账号太阳系" hub={<Orbit size={31} />} hubLabel="团队账号" groups={teacherTracks} groupId={teacher} toggleGroup={filter} select={enter} preview={preview}
    planets={visible.map((account) => ({
      id: account.id, orbit: teacherOrbit(teachers.findIndex((teacher) => teacher.id === account.teacherId), teacherAccounts(account.teacherId).findIndex(a=>a.id===account.id),teacherAccounts(account.teacherId).length), title: account.name,
      label: [account.name, slotLabel(account), account.status].join("，"),
      caption: <><PlatformBadge platform={account.platform} />{slotLabel(account)}</>,
      color: teacherFor(account.teacherId).color, selected: selected?.id === account.id, alert: urgent(account),
      size: 50,
      face: <Image alt="" src={orbitCover(teacherPortrait[account.teacherId])} width={64} height={64} unoptimized draggable={false} />,
    }))} />;
}

export function Overview({douyin, targetId}: {targetId: string; douyin: DouyinData | null}) {
  const params = useSearchParams();
  const router = useRouter();
  const [more, setMore] = useState(() => !!(params.get("status") || params.get("business")));
  const [previewId, setPreviewId] = useState("");
  const view = params.get("view") === "list" ? "list" : "orbit";
  const selectedMetric = params.get("metric") || "";
  const query = (params.get("q") || "").toLowerCase().trim();
  const dateRange = rangeDates(params.get("period") || "7", params.get("from") || "", params.get("to") || "");
  const roster: Account[] = accounts.map(item => item.id === pilotAccount.id
    ? {...item, status: douyin ? "已导入" : item.status, sample: false, pending: 0, unreplied: 0, verify: 0} : item);
  const scoped = roster.filter((account) => (!params.get("platform") || account.platform === params.get("platform")) &&
    (!params.get("teacher") || account.teacherId === params.get("teacher")) &&
    (!params.get("business") || account.business === params.get("business")) &&
    (!params.get("status") || account.status === params.get("status")) &&
    (!query || [account.name, account.platform, teacherFor(account.teacherId).name, account.business, account.id === pilotAccount.id ? targetId : "", ...(account.id === douyin?.profile.accountId ? [douyin.profile.nickname, douyin.profile.douyinId] : [])].some((field) => field.toLowerCase().includes(query))));
  const filtered = scoped.filter((account) => {
    if (selectedMetric === "issues") return urgent(account);
    if (!metricRows.some((row) => row.key === selectedMetric)) return true;
    if (account.id === pilotAccount.id) return false;
    return metricsFor([account.id], dateRange)[selectedMetric as MetricKey] > 0;
  });
  const sort = params.get("sort");
  const visible = [...filtered].sort((a, b) => sort === "name" ? a.name.localeCompare(b.name, "zh-CN") :
    sort === "attention" ? Number(urgent(b)) - Number(urgent(a)) || b.unreplied - a.unreplied : 0);
  const selected = visible.find((item) => item.id === previewId) ?? visible[0];
  const samples = scoped.filter(item => item.sample);
  const metrics = metricsFor(samples.map(item => item.id), dateRange);
  const real = selected?.id === douyin?.profile.accountId ? douyin : null;
  const recent = selected?.sample ? postsInRange(selected.id, dateRange).slice(-3).reverse() : [];
  const covered = samples.length > 0;
  const hasFilters = ["q", "teacher", "platform", "business", "status", "metric"].some(key => params.get(key));
  const clearFilters = () => change({ q: "", teacher: "", platform: "", business: "", status: "", metric: "" });
  const issues = scoped.filter(urgent).length;

  useEffect(() => {
    const stored = Number(sessionStorage.getItem("overview-scroll") || 0);
    sessionStorage.removeItem("overview-scroll");
    if (stored) requestAnimationFrame(() => window.scrollTo(0, stored));
  }, []);

  function change(updates: Record<string, string>) {
    const search = changeQuery(params, updates).toString();
    window.history.replaceState(null, "", search ? "/demo?" + search : "/demo");
  }

  function remember() {
    sessionStorage.setItem("overview-scroll", String(window.scrollY));
  }

  function accountLink(id: string, tab = getTab(selectedMetric)) {
    const search = params.toString();
    return "/accounts/" + id + "/" + tab + ("?legacy=1" + (search ? "&" + search : ""));
  }

  return <main id="main" className="shell orbit-shell">
    <div className="page-head home-head">
      <div><h1>团队总览</h1><p className="sync"><TimerReset size={14}/>团队指标与待办仅统计演示账号 · {syncedAt} · 北京时间</p></div>
      <div className="filter-bar" aria-label="总览筛选">
        <DateControls params={params} change={change} />
        <select aria-label="平台筛选" value={params.get("platform") || ""} onChange={(event) => change({ platform: event.target.value })}><option value="">全部平台</option>{platforms.map((name) => <option key={name}>{name}</option>)}</select>
        <select aria-label="老师筛选" value={params.get("teacher") || ""} onChange={(event) => change({ teacher: event.target.value })}><option value="">全部老师</option>{teachers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
        <button className="button secondary filter-button" aria-expanded={more} onClick={() => setMore(!more)}><SlidersHorizontal size={16}/>更多筛选{(params.get("status") || params.get("business")) && " · 已选"}</button>
      </div>
    </div>
    {more && <div className="filter-bar advanced">
      <select aria-label="业务筛选" value={params.get("business") || ""} onChange={(event) => change({ business: event.target.value })}><option value="">全部业务</option>{businessOptions.map((business) => <option key={business}>{business}</option>)}</select>
      <select aria-label="状态筛选" value={params.get("status") || ""} onChange={(event) => change({ status: event.target.value })}><option value="">全部状态</option>{statuses.map((status) => <option key={status}>{status}</option>)}</select>
      <button className="muted" onClick={clearFilters}>重置筛选</button>
    </div>}
    <div className="dashboard-grid overview-grid">
      <section className="panel summary-panel" aria-label="团队指标">

        <div className="metric-group">{metricRows.map((row) => <Metric key={row.key} label={row.label} pressed={selectedMetric === row.key} icon={row.icon} value={covered ? formatCount(metrics[row.key]) : "—"} tone={row.tone}
          onClick={() => change({ metric: selectedMetric === row.key ? "" : row.key })} />)}</div>
      </section>

      <section className="panel accounts-panel" id="accounts">
        <div className="panel-head">
          <h2>账号{view === "orbit" ? "星系" : "列表"} <span className="small count">{visible.length}</span></h2>
          <label className="search-box"><Search size={16} /><input aria-label="搜索账号" type="search" placeholder="搜索账号或老师" value={params.get("q") || ""} onChange={(event) => change({ q: event.target.value })} /></label>
          <div className="view-switch" aria-label="账号显示方式">
            <button type="button" aria-pressed={view === "orbit"} onClick={() => change({ view: "" })}><Orbit size={16} />太阳系</button>
            <button type="button" aria-pressed={view === "list"} onClick={() => change({ view: "list" })}><List size={17} />列表</button>
          </div>
        </div>
        {(hasFilters || view === "list") && <div className="account-controls">
          {view === "list" && <select className="sort-select" aria-label="账号排序" value={sort || ""} onChange={(event) => change({ sort: event.target.value })}>
            <option value="">默认排序</option><option value="name">账号名称</option><option value="attention">待处理优先</option>
          </select>}
          {hasFilters && <div className="active-filter">
            {selectedMetric && <span>{metricRows.find(row => row.key === selectedMetric)?.label || "账号异常"}</span>}
            <button type="button" onClick={clearFilters}><X size={14}/>清除筛选</button></div>}
        </div>}
        {visible.length === 0 ? <Empty title="没有符合条件的账号" detail="试试调整日期、搜索词或筛选条件。" /> : <>
          {view === "orbit" && <AccountOrbit teacher={params.get("teacher") || ""} filter={teacher => change({ teacher })} visible={visible} selected={selected} preview={setPreviewId} enter={(id) => { remember(); router.push(accountLink(id)); }} />}
          {view === "list" && <div className="account-list" data-testid="account-list">
            {visible.map((account) => <Link key={account.id} className="account-row" href={accountLink(account.id)} onClick={remember}
              onFocus={() => setPreviewId(account.id)} onMouseEnter={() => setPreviewId(account.id)}>
              <Avatar account={account} size="avatar-sm" />
              <div className="row-name"><Name account={account} /></div>
              <Status value={account.status} /><ArrowRight className="row-arrow" size={17} />
            </Link>)}
          </div>}
        </>}
      </section>

      <aside className="panel preview-panel" data-testid="account-preview">
        <div className="panel-head"><h2>账号预览</h2>
          {selected && visible.length > 1 && <div className="solar-control-buttons">
            {[-1, 1].map(direction => <button key={direction} className="icon-button" aria-label={direction < 0 ? "上一个账号" : "下一个账号"} onClick={() => setPreviewId(visible[(visible.indexOf(selected) + direction + visible.length) % visible.length].id)}>
              {direction < 0 ? <ChevronLeft size={17}/> : <ChevronRight size={17}/>}</button>)}
          </div>}
        </div>
        {selected ? <div className="profile-detail" key={selected.id}>
          <div className="preview-profile">
            <Avatar account={selected} size="avatar-lg"/>
            <div><h3>{selected.name} · {slotLabel(selected)}</h3><p><PlatformBadge platform={selected.platform} />{selected.id === pilotAccount.id && targetId ? "抖音号 " + targetId : selected.business}</p></div>
            <Status value={selected.status} />
          </div>
          {real ? <div className="dy-summary"><ProfileStats data={real}/><p className="muted small">{real.report ? <>{real.report.works.length} 条已发布 · <Link href={accountLink(selected.id,"publish")}>{real.report.scheduled?.length ?? "—"} 条定时</Link></> : "作品明细待导入"} · 未自动同步</p></div> : <>
          <div className="quick-stats">
            {([["待发布",selected.pending,"publish"],["未回复",selected.unreplied,"inbox"],["待核实",selected.verify,"inbox"]] as const).map(([name,num,tab]) =>
              <Link key={name} href={accountLink(selected.id,tab)} onClick={remember}><strong>{selected.sample ? num : "—"}</strong>{name}</Link>)}
          </div>
          <div className="recent"><h4>最近作品 <small>{selected.sample ? "演示样本" : "待同步"}</small></h4>
            {recent.length ? recent.map(post => <Link key={post.id} onClick={remember} href={"/accounts/" + selected.id + "/review?" + changeQuery(params, {post:post.id})}>
              <Image alt="" src={postCover(post)} width={36} height={40} unoptimized/>
              <span>{post.title}<small>{post.date.slice(5)} · {hasSnapshot(post) ? formatCount(post.views) + (selected.platform === "小红书" ? " 阅读" : " 播放") : "待同步"}</small></span>
              <ArrowRight size={14}/></Link>) : <p className="muted">{selected.sample ? "这段时间没有发布作品。" : "账号授权后才能同步作品数据。"}</p>}
          </div>
          </>}
          <Link className="button primary preview-link" href={accountLink(selected.id)} onClick={remember}>{getTab(selectedMetric) === "publish" ? "查看发布计划" : getTab(selectedMetric) === "inbox" ? "查看私信与线索" : "进入作品复盘"} <ArrowRight size={17} /></Link>
        </div> : <Empty title="暂无账号可预览" detail="调整上方筛选条件。" />}
      </aside>
    </div>

    <section className="panel tasks-panel">
      <div className="panel-head"><h2>待办事项<span className="count small">演示</span></h2><span className="small muted">{syncedAt.slice(5, 10)}</span></div>
      <div className="tasks-grid">
        {[
          { key: "unreplied", count: metrics.unreplied, name: "未回复会话", Icon: MessageCircle, tone: "warn-text" },
          { key: "pending", count: metrics.pending, name: "待发布任务", Icon: CalendarClock, tone: "" },
          { key: "verify", count: metrics.verify, name: "待核实线索", Icon: ContactRound, tone: "accent-text" },
          { key: "issues", count: issues, name: "授权或同步异常", Icon: CircleAlert, tone: "error-text" },
        ].map(({ key, count, name, Icon, tone }) => <button key={key} type="button" className="task-card" aria-pressed={selectedMetric === key} onClick={() => {
            change({ metric: selectedMetric === key ? "" : key });
            document.getElementById("accounts")?.scrollIntoView({ block: "nearest" });
          }}>
          <Icon className={tone} size={19} /><span><strong className={tone}>{covered || key === "issues" ? count : "—"}</strong> {name}</span><ArrowRight size={16} />
        </button>)}
      </div>
    </section>
    <section className="panel tasks-panel pilot-panel" id="douyin-pilot" aria-labelledby="douyin-pilot-title">
      <div>
        <h2 id="douyin-pilot-title">抖音接入试点 <Status value={douyin ? "已导入" : pilotAccount.status} /></h2>
        <p className="small muted">{douyin ? "孙老师 · " + douyin.profile.nickname + " · 本次数据已导入，未启用自动同步或代发。" : "孙老师 · " + (targetId ? "抖音号 " + targetId : "新账号") + " · 等待登录核对，尚未启用自动同步与代发。"}</p>
      </div>
      <Link className="button secondary" href="/accounts/sun-douyin/review">查看接入状态 <ArrowRight size={15} /></Link>
    </section>
  </main>;
}


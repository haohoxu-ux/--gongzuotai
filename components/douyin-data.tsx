"use client";

import { useState } from "react";
import Link from "next/link";
import { CalendarClock, ChartNoAxesCombined, ExternalLink, Heart, List, Orbit, UsersRound, Video } from "lucide-react";
import type { DouyinData, Report } from "@/lib/douyin-snapshot";
import { formatCount, localTime, Metric, Empty } from "./common";
import { SolarSystem, workOrbit } from "./solar-system";

const count = (n?: number | null) => n == null ? "—" : formatCount(n);
const rate = (n?: number | null) => n == null ? "—" : n + "%";
const short = (title: string) => title.split("#")[0].trim() || title;
const centerLink = <a className="button secondary" href="https://creator.douyin.com/" target="_blank" rel="noreferrer">抖音创作者中心 <ExternalLink size={15}/></a>;

export function ProfileStats({data}: {data: DouyinData}) {
  const {profile} = data;
  return <>
    <div className="panel-head"><h2>{profile.nickname}</h2><span className="small muted">抖音号 {profile.douyinId}</span></div>
    <div className="metric-group dy-stats">
      <Metric icon={Video} label="作品记录" value={count(profile.works)}/>
      <Metric icon={UsersRound} label={profile.fanIndex != null ? "粉丝指数" : "粉丝"} value={count(profile.fanIndex ?? profile.followers)}/>
      <Metric icon={Heart} label="获赞" value={count(profile.likes)}/>
      <Metric icon={ChartNoAxesCombined} label="关注" value={count(profile.following)}/>
    </div>
    <p className="small muted">{profile.source === "creator-center" ? "创作者中心" : "公开主页"} · {localTime(data.report?.capturedAt ?? profile.capturedAt)} 导入 · 北京时间</p>
  </>;
}

export function DouyinSchedule({data}: {data: DouyinData}) {
  const entries = data.report?.scheduled;
  return <section className="panel dy-schedule">
    <div className="panel-head"><h2><CalendarClock size={18}/>定时发布 <span className="count small">{count(entries?.length)}</span></h2>{centerLink}</div>
    <p className="muted">抖音后台已有排期 · 北京时间 · 仅展示导入时的记录</p>
    {entries?.length ? entries.map((entry,i) => <article key={i}>
      <time dateTime={entry.date + "T" + entry.time + ":00+08:00"}>{entry.date} <strong>{entry.time}</strong></time>
      <div><h3>{short(entry.title)}</h3><p className="small muted">{entry.title.slice(short(entry.title).length)}</p></div>
    </article>) : <Empty title="暂无已导入的定时记录" detail="请在创作者中心查看当前排期。"/>}
    <Link className="button secondary" href="/content?account=sun-douyin">准备新文案</Link>
  </section>;
}

function Week({weekly}: {weekly: NonNullable<Report["weekly"]>}) {
  const values = [weekly.views, weekly.visits, weekly.likes, weekly.shares, weekly.comments, weekly.netFans];
  return <section className="panel dy-week">
    <div className="panel-head"><h2>近 7 日表现</h2><span className="small muted">{weekly.from} 至 {weekly.to} · 较前 7 日</span></div>
    <div className="metric-group">
      {["播放量","主页访问","作品点赞","作品分享","作品评论","净增粉丝"].map((label,i) => {
        const delta = weekly.changes[i];
        return <div className="metric" key={label}>
          <span>{label}</span><strong>{count(values[i])}</strong>
          <small className={delta > 0 ? "accent-text" : delta < 0 ? "warn-text" : "muted"}>{delta > 0 ? "+" : ""}{delta || "持平"}</small>
        </div>;
      })}
    </div>
  </section>;
}

export function WorkStats({report}: {report: Pick<Report,"works"|"nickname">}) {
  const [selection, setSelection] = useState(0);
  const [orbit, setOrbit] = useState(true);
  const [sort,setSort] = useState("latest");
  const [keyword,setKeyword] = useState("");
  const filtered = report.works.filter(w => w.title.includes(keyword.trim())).sort((a,b) =>
    sort === "latest" ? (b.date + (b.time ?? "")).localeCompare(a.date + (a.time ?? "")) : (b.views ?? -1) - (a.views ?? -1));
  const shown = orbit ? filtered.slice(0,9) : filtered;
  const missing = report.works.filter(w => w.views == null).length;
  const peak = Math.max(1, ...shown.map(w => w.views ?? 0));
  const selected = shown[selection] ?? shown[0];
  return <div className="dashboard-grid">
    <section className="panel solar-review-panel">
      <div className="panel-head"><h2>已发布作品 <span className="count small">{report.works.length}</span></h2>
        <div className="view-switch">
          <button aria-pressed={orbit} onClick={()=>{setSelection(0);setOrbit(true);}}><Orbit size={16}/>太阳系</button>
          <button aria-pressed={!orbit} onClick={()=>setOrbit(false)}><List size={16}/>列表</button>
        </div>
      </div>
      <div className="account-controls">
        <input aria-label="搜索已导入作品" type="search" placeholder="搜索作品或话题" value={keyword} onChange={e=>{setKeyword(e.target.value);setSelection(0);}}/>
        <select aria-label="作品排序" value={sort} onChange={e=>{setSort(e.target.value);setSelection(0);}}>
          <option value="latest">最新发布</option><option value="views">播放量最高</option>
        </select>
      </div>
      <p className="muted small dy-caption">{orbit ? "星球按播放量缩放，最多展示 9 条，切换列表查看全部" : "匹配 " + filtered.length + " 条 · 右侧为导入时的播放量"}{missing > 0 && <><br/>后台未显示 {missing} 条作品的播放量，横线表示暂无数据。</>}</p>
      {!selected ? <Empty title="没有匹配的作品" detail="换个关键词试试。"/> : orbit ?
        <SolarSystem label="作品太阳系" hub={<Video size={25}/>} hubLabel={report.nickname}
          select={id=>setSelection(Number(id))}
          planets={shown.map((w,i)=>({
            id:String(i), orbit:workOrbit(i), title:short(w.title), label:"作品星球：" + w.title,
            selected:w === selected, caption:count(w.views), color:["#367aa1","#594fa9","#156c6d"][i%3],
            size:40 + Math.sqrt((w.views ?? 0)/peak)*20, face:<b className="dy-number">{String(i+1).padStart(2,"0")}</b>,
          }))}/> :
        <div className="dy-list">{shown.map((w,i)=><button key={i} aria-pressed={w === selected} onClick={()=>setSelection(i)}>
          <time>{w.date.slice(5)}</time><span>{short(w.title)}</span><strong>{count(w.views)}</strong>
        </button>)}</div>}
    </section>
    <aside className="panel work-panel" aria-live="polite"><h2>作品详情</h2>
      {selected && <div className="dy-detail">
        <h3>{short(selected.title)}</h3><p className="small muted">{selected.date} {selected.time} 发布</p>
        <dl className="detail-rows work-metrics">{[
          ["播放",count(selected.views)],["点赞",count(selected.likes)],["评论",count(selected.comments)],
          ["分享",count(selected.shares)],["收藏",count(selected.saves)],["吸粉量",count(selected.gained)],
          ...("completion" in selected ? [["完播率",rate(selected.completion)],["2 秒跳出率",rate(selected.skip2s)]] : []),
          ...("coverRate" in selected ? [["弹幕",count(selected.bulletComments)],["封面点击率",rate(selected.coverRate)],["平均播放占比",rate(selected.averageRatio)]] : []),
          ...("swipeRate" in selected ? [["划走率",rate(selected.swipeRate)],["文案展开率",rate(selected.expandRate)],["平均浏览图片数",count(selected.averageImages)]] : []),
        ].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        <p className="small muted">{selected.title.slice(short(selected.title).length)}</p>
      </div>}
    </aside>
  </div>;
}

export function DouyinReview({data}: {data: DouyinData}) {
  const {report} = data;
  return <div className="dy-review">
    <div className="dy-head">
      <section className="panel" aria-label="抖音账号资料"><ProfileStats data={data}/></section>
      {report?.weekly && <Week weekly={report.weekly}/>}
    </div>
    <div className="panel-head dy-scope">
      <span>{report ? "本次导入 " + report.works.length + " 条已发布作品" : "作品明细待导入"}
        {report?.scheduled && <Link href="/accounts/sun-douyin/publish"> · 查看 {report.scheduled.length} 条定时记录 →</Link>}</span>
      {centerLink}
    </div>
    {!!report?.restricted?.length && <details className="panel dy-restricted">
      <summary>不适宜公开 · {report.restricted.length} 条（抖音后台标记，单独列出）</summary>
      {report.restricted.map((entry,i) => <p key={i}>{entry.date} {entry.time}　{entry.title}</p>)}
    </details>}
    {report?.works.length ? <WorkStats report={report}/> : <Empty title="暂无作品明细" detail="请在创作者中心核对作品数据。"/>}
  </div>;
}

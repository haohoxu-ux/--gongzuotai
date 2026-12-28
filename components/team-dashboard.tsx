"use client";
import {MonitorPanel} from "./monitor-panel";
import {WeeklyDashboard} from "./weekly-dashboard";
import Link from "next/link";
import {useEffect,useState,useCallback,useRef} from "react";
import {ArrowLeft,ArrowUpRight,RefreshCw,MessageCircle,Mail,Activity,X} from "lucide-react";
import {accounts,slotLabel,teacherAccounts,teacherFor,type Account} from "@/lib/accounts";
import type {TeamRow} from "@/lib/team-data";
import {Avatar,localTime} from "./common";
import {BrandIcon} from "./planet";
import {ReportImport} from "./import-report";

function InboxCount({account,row,refresh}:{account:Account;row:TeamRow;refresh:()=>void}){
  const modal=useRef<HTMLDialogElement>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const [owner,setOwner]=useState(row);
  async function save(e:React.FormEvent<HTMLFormElement>){
    e.preventDefault();setBusy(true);setError("");
    const unread=Number(new FormData(e.currentTarget).get("unread"));
    try{
      const res=await fetch("/api/local/"+account.id+"?inbox-count",{method:"POST",headers:{"x-orbit":"desktop","Content-Type":"application/json"},
        body:JSON.stringify({unread,handle:owner.handle,revision:owner.revision})});
      if(!res.ok)throw Error((await res.json()).error);
      modal.current?.close();refresh();
    }catch(e){setError((e as Error).message||"未能保存，请重新核对。")}
    finally{setBusy(false)}
  }
  return <>
    <button onClick={()=>{setOwner(row);setError("");modal.current?.querySelector("form")?.reset();modal.current?.showModal()}}>记录私信</button>
    <dialog ref={modal} className="compose" aria-label="记录私信">
      <div className="flight-heading"><h2>记录未读私信</h2><button aria-label="关闭" onClick={()=>modal.current?.close()}><X/></button></div>
      <div className="compose-owner">{account.name} · {slotLabel(account)} · {owner.handle}</div>
      <form onSubmit={save}>
        <label>当前未读私信数<input required name="unread" type="number" min="0" max="99999999" placeholder="已全部读完请填 0"/></label>
        <p className="flight-note">只记录这个账号当前的未读总数和时间，不保存聊天内容。</p>
        {error&&<p role="alert" className="error-text">{error}</p>}
        <button className="light-action" disabled={busy}>保存记录</button>
      </form>
    </dialog>
  </>;
}

const comments=(row?:TeamRow)=>!!(row?.stats?.comments||row?.latest?.comments);
const attention=(row?:TeamRow)=>!!row?.badge?.value||comments(row);
const count=(n?:number|null)=>n==null?"—":n.toLocaleString("zh-CN");
export function TeamDashboard({initial}:{initial:string}){
  const [tab,setTab]=useState("monitor");
  const [slot,setSlot]=useState(initial);
  const [review,setReview]=useState<{slot:string;day:string}>();
  return <div className="cockpit"><main className="flight-width team-page" id="main">
    <div className="team-nav">
      <Link href={"/?account="+slot}><ArrowLeft size={17}/>返回驾驶舱</Link>
      <div className="week-tabs">
        <button aria-pressed={tab==="monitor"} onClick={()=>setTab("monitor")}>数据监控</button>
        <button aria-pressed={tab==="weekly"} onClick={()=>{setReview(undefined);setTab("weekly")}}>每周统计</button>
        <button aria-pressed={tab==="accounts"} onClick={()=>setTab("accounts")}>账号概览</button>
      </div>
    </div>
    {tab==="monitor"?<MonitorPanel slot={slot} switchTo={setSlot} open={(day)=>{setReview({slot,day});setTab("weekly")}}/>:tab==="weekly"?<WeeklyDashboard review={review}/>:<AccountSummary/>}
  </main></div>;
}

function AccountSummary(){
  const [rows,setRows]=useState<TeamRow[]>([]);
  const [focus,setFocus]=useState(false);
  const [error,setError]=useState("");
  const [reading,setReading]=useState(false);
  const generation=useRef(0);
  const refresh=useCallback(async()=>{
    const id=++generation.current;
    setReading(true);
    try{
      const res=await fetch("/api/local/team",{cache:"no-store"});
      if(!res.ok)throw Error();
      const data=await res.json();
      if(id===generation.current){setRows(data);setError("")}
    }catch{if(id===generation.current)setError("本机数据读取失败，请刷新后重试。")}
    finally{if(id===generation.current)setReading(false)}
  },[]);
  useEffect(()=>{
    const first=requestAnimationFrame(()=>void refresh());
    const timer=setInterval(()=>{if(!document.hidden)void refresh()},60000);
    window.addEventListener("focus",refresh);
    return ()=>{cancelAnimationFrame(first);clearInterval(timer);window.removeEventListener("focus",refresh)};
  },[refresh]);
  const active=rows.filter(attention).length;
  return <>
    <div className="team-heading">
      <div><h1>团队数据</h1><p>3 位老师 · {accounts.length} 个账号位</p></div>
      <button disabled={reading} onClick={refresh}><RefreshCw size={15}/>{reading?"读取中…":"刷新本机数据"}</button>
      <button aria-pressed={focus} onClick={()=>setFocus(!focus)}>{focus?"显示全部":"只看有互动"} · {active}</button>
    </div>
    {error&&<p className="error-text" role="alert">{error}</p>}
    <div className="team-totals">
      <div><Activity/><span>有播放数据</span><strong>{rows.filter(r=>r.stats?.views!=null).length}<small> 个账号</small></strong></div>
      <div><MessageCircle/><span>有评论</span><strong>{rows.filter(comments).length}<small> 个账号</small></strong></div>
      <div><Mail/><span>有未读私信</span><strong>{rows.filter(r=>r.badge?.value).length}<small> 个账号</small></strong></div>
    </div>
    <p className="flight-note">各账号按所示统计范围展示。评论含最新作品的累计留言，未读私信取最近一次记录。— 表示暂无数据。</p>
    {focus&&!active&&<p className="launch-empty">现有数据中没有评论或未读私信</p>}
    {(["sun","yang","xu"] as const).map(id=>{
      const teacher=teacherFor(id);
      const list=teacherAccounts(id).filter(a=>!focus||attention(rows.find(r=>r.slot===a.id)));
      if(!list.length)return null;
      return <section className="flight-card teacher-stats" key={id} aria-label={teacher.name}>
        <h2><Avatar account={list[0]}/>{teacher.name}</h2>
        {list.map(a=>{
          const row=rows.find(r=>r.slot===a.id);
          const data=row?.stats;
          return <div key={a.id} className="stats-account" data-active={attention(row)}>
            <Link href={"/?account="+a.id} className="team-identity"><BrandIcon platform={a.platform}/><div><b>{slotLabel(a)}</b><small>{row?.nickname||"未连接"}</small></div></Link>
            <div className="team-values">
              <div><small>播放量</small><strong>{count(data?.views)}</strong></div>
              <div data-comments={!!data?.comments}><small>评论</small><strong>{count(data?.comments)}</strong></div>
              <div data-inbox={!!row?.badge?.value}><small>未读私信</small><strong>{count(row?.badge?.value)}</strong></div>
            </div>
            <div className="team-actions">
              <ReportImport account={a} nickname={row?.nickname} onReport={refresh}/>
              {row?.handle&&<InboxCount row={row} account={a} refresh={refresh}/>}
              <Link href={"/accounts/"+a.id+"/review"}>作品复盘<ArrowUpRight size={14}/></Link>
            </div>
            {(data||row?.badge||row?.latest)&&<div className="team-detail">
              {data&&<span>{data.source} · {data.period}　{data.visits!=null?"主页访问 "+count(data.visits)+" · 净增粉丝 "+count(data.fans)+"　":""}更新于 {localTime(data.at)}</span>}
              {data?.highlight&&<b>{data.highlight}</b>}
              {row?.latest&&<span className={row.latest.comments?"has-replies":""}>最新作品「{row.latest.title}」累计 {count(row.latest.views)} 播放 · {row.latest.comments} 条评论</span>}
              {row?.badge&&<span className={row.badge.value?"has-mail":""}>私信 · {row.badge.source} · {localTime(row.badge.at)}</span>}
            </div>}
          </div>;
        })}
      </section>
    })}
  </>;
}

"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {Activity,ArrowUpRight,RefreshCw,Sparkles,MessagesSquare} from "lucide-react";
import {accounts,slotLabel,teacherAccounts,teachers} from "@/lib/accounts";
import {plusDays} from "@/lib/week-model";
import type {Monitor} from "@/lib/monitor";
import {BrandIcon} from "./planet";
import {ReportImport} from "./import-report";
import {DailyPanel} from "./daily-panel";
import {localTime} from "./common";

const num=(n?:number|null)=>n==null?"—":n.toLocaleString("zh-CN");
const date=(s:string)=>s.slice(5).replace("-","/");
function advice(d:Monitor){
  const result:string[]=[];
  const {stats:s,works:w}=d;
  if(s.waiting)result.push("先跟进 "+s.waiting+" 位待确认联系人，核实是否已添加微信。");
  if(d.me.badge?.value)result.push("最近记录有 "+d.me.badge.value+" 条未读私信。先查看是否有询问院校、学费或报名时间的家长。");
  const most=[...w].sort((a,b)=>(b.comments??0)-(a.comments??0))[0];
  if(most?.comments)result.push("先看《"+most.title.slice(0,38)+"》的 "+most.comments+" 条累计评论。把重复出现的问题选一个拍成答疑。");
  if(w.length>1&&w[0].views&&w[1].views!=null&&w[0].views>w[1].views)
    result.push("《"+w[0].title.slice(0,38)+"》累计播放领先。对比前两条发布时长和开头，再测试一次相同选题。");
  if(s.views==null)result.push("缺少这个周期的账号总播放。先同步后台，若平台只提供滚动七天，请从对应日期的报表补录。");
  else if(s.views>0&&s.comments===0)result.push("这段时间有播放、没有评论。下条视频结尾试着问「你最想了解哪所学校的费用？」观察留言变化。");
  if(!result.length)result.push("对照咨询记录，标记哪些选题带来了有效咨询，再决定下周优先拍什么。");
  return result.slice(0,3);
}
function Chart({d}:{d:Monitor}){
  const [metric,pick]=useState<"views"|"comments">("views");
  const [index,hover]=useState<number>();
  const values=d.days.map(v=>v[metric]),max=Math.max(1,...values.map(v=>Math.abs(v??0)));
  const known=values.filter(v=>v!=null).length;
  const selected=index??values.findLastIndex(v=>v!=null);
  return <section className="mon-card mon-chart">
    <header><h2><Activity size={18}/>每日变化</h2><div>{(["views","comments"] as const).map(k=><button key={k} aria-pressed={metric===k} onClick={()=>pick(k)}>{k==="views"?"播放":"评论"}</button>)}</div></header>
    <p>{known?date(d.days[selected].day)+"　"+(values[selected]==null?"无可比记录":num(values[selected])+" · "+(metric==="views"?d.days[selected].n:d.days[selected].replies)+" 条可比作品")+"　"+(d.source==="csv"?"导入报表":d.source==="mt"?"历史导入":"创作者后台"):"尚无连续两天的同作品记录"}</p>
    <div className="mon-bars" onMouseLeave={()=>hover(undefined)}>{d.days.map((v,i)=>{
      const n=values[i];
      return <button key={v.day} onFocus={()=>hover(i)} onMouseEnter={()=>hover(i)} onClick={()=>hover(i)} aria-pressed={i===selected}>
        <b>{v.day>d.to?"":num(n)}</b><span>{n!=null&&<i style={{height:Math.max(2,Math.abs(n)/max*100)+"%",background:n<0?"#f2b774":undefined}}/>}</span>
        {date(v.day)}</button>
    })}</div>
    <p>较前一天的累计数差值，仅比较同来源同作品。缺记录留空。</p>
  </section>
}
function Insights({d}:{d:Monitor}){
  const [ai,set]=useState(""),[busy,wait]=useState(false);
  async function analyze(){
    wait(true);
    try{
      const res=await fetch("/api/local/"+d.me.slot+"?insights",{method:"POST",headers:{"x-orbit":"desktop","Content-Type":"application/json"},
        body:JSON.stringify({period:[d.from,d.to],stats:d.stats,works:d.works.slice(0,10).map(({views,comments,likes})=>[views,comments,likes])})});
      const result=await res.json();
      set(result.advice||result.error||"本机模型未返回建议。");
    }catch{set("本机模型暂不可用。")}finally{wait(false)}
  }
  return <section className="mon-card mon-ideas"><header><h2><Sparkles size={18}/>跟进建议</h2><button disabled={busy} title="仅使用本机 Ollama，发送汇总数字，不含私信正文、账号和昵称" onClick={analyze}>{busy?"分析中…":"本机 AI 分析"}</button></header>
    {advice(d).map(s=><div key={s}>{s}</div>)}
    {ai&&<p role="status">{ai}</p>}
    <p>以上按数据规则生成。AI 分析仅使用本机模型和匿名数值。</p>
  </section>
}
export function MonitorPanel({slot,switchTo,open}:{slot:string;switchTo:(s:string)=>void;open:(day:string)=>void}){
  const [offset,change]=useState(1),[seq,update]=useState(0);
  const [d,set]=useState<Monitor>(),[error,fail]=useState(""),[notice,tell]=useState(""),[busy,wait]=useState(false);
  const a=accounts.find(a=>a.id===slot)!;
  const refresh=()=>update(n=>n+1);
  useEffect(()=>{
    const ctrl=new AbortController();
    const read=async()=>{
      try{
        const r=await fetch("/api/local/"+slot+"?monitor="+offset,{cache:"no-store",signal:ctrl.signal});
        const value=await r.json();
        if(!r.ok)throw Error(value.error);
        if(!ctrl.signal.aborted){set(value);fail("")}
      }catch(e){if(!ctrl.signal.aborted)fail((e as Error).message)}
    };
    void read();
    const timer=setInterval(()=>{if(!document.hidden)void read()},60000);
    window.addEventListener("orbit-report",refresh);
    return ()=>{ctrl.abort();clearInterval(timer);window.removeEventListener("orbit-report",refresh)};
  },[slot,offset,seq]);
  async function sync(){
    wait(true);tell("正在打开创作者后台，核实账号并读取已载入的作品…");
    try{
      const r=await fetch("/api/local/"+slot+"?daily",{method:"POST",headers:{"Content-Type":"application/json","x-orbit":"desktop"},body:JSON.stringify({action:"studio",revision:d?.me.revision})});
      const data=await r.json();
      tell(data.notice||data.error||"请检查当前账号。");
    }catch{tell("无法读取，请检查本地服务。")}finally{wait(false);refresh()}
  }
  if(error)return <p className="week-loading">{error} <button onClick={refresh}>重试</button></p>;
  if(!d)return <p className="week-loading">正在读取本机记录…</p>;
  const s=d.stats,m=d.me,latest=d.latest;
  const stats=[["已发作品",s.posts],["周期播放",s.views],["评论",s.comments],["收到私信",s.messages],["确认咨询",s.leads|| (s.confirmed?0:null)],["已加微信",s.added||(s.confirmed?0:null)]] as const;
  return <div className="weekly mon">
    <div className="week-head"><h1>数据监控</h1><div className="mon-tools">
      <select disabled={busy} aria-label="统计周期" value={offset} onChange={e=>{set(undefined);change(Number(e.target.value));tell("")}}>
        {["本周至今","上周","两周前","三周前","四周前"].map((t,i)=><option key={t} value={i}>{t}</option>)}</select>
      <button onClick={refresh} title="刷新本机记录" aria-label="刷新本机记录"><RefreshCw size={16}/></button>
    </div></div>
    <div className="mon-tools mon-controls"><BrandIcon platform={a.platform}/>
      <select aria-label="监控账号" value={slot} disabled={busy} onChange={e=>{tell("");set(undefined);switchTo(e.target.value)}}>
        {teachers.map(t=><optgroup key={t.id} label={t.name}>{teacherAccounts(t.id).map(acc=>{
          const item=d.team.find(r=>r.slot===acc.id)!;
          return <option value={acc.id} key={acc.id}>{acc.name} · {slotLabel(acc)} · {item.name||(item.linked?"已登记":"未连接")}</option>
        })}</optgroup>)}
      </select>
      <span>{date(d.from)} — {date(d.to)}</span>
      <ReportImport account={a} nickname={m.nickname} onReport={refresh}/>
      {d.registered?<button className="light-action" onClick={sync} disabled={busy}>{busy?"同步中…":"同步创作者后台"}</button>:<Link className="light-action" href={"/?account="+a.id}>去连接账号</Link>}
    </div>
    <DailyPanel account={a} key={slot} compact/>
    {notice&&<p role="status" className="mon-alert">{notice}</p>}
    {d.previousOwner&&<p className="mon-alert">该周报保留了换号前的数据，此处仅展示当前账号。</p>}
    <div className="week-summary">{stats.map(([l,n],i)=><div key={l} className={i===5?"week-green":i===4?"week-pending":""}><span>{l}</span><strong>{num(n)}</strong></div>)}</div>
    <div className="week-hint"><p>{s.confirmed?"已核实周报":s.views==null?"缺少同周期账号总量":"平台同周期总量"} · — 表示未知。咨询按人工确认的有效线索统计。</p>
      {!!offset&&!d.previousOwner&&<button onClick={()=>open(plusDays(d.from,7))}>登记咨询与微信 <ArrowUpRight size={13}/></button>}</div>
    {s.views==null&&latest&&<div className="mon-alert">最近可用周报　{date(latest.from)} — {date(latest.to)}　播放 {num(latest.views)}　点赞 {num(latest.likes)}　评论 {num(latest.comments)}　未计入所选周期</div>}
    <div className="mon-split"><Chart d={d}/><Insights key={slot+offset+JSON.stringify(s)} d={d}/></div>
    <section className="mon-card"><header><h2>周期内发布的作品</h2><Link href={"/accounts/"+slot+"/review"}>作品复盘 ↗</Link></header>
      {d.works.length?<><p>{d.workSource} · {d.snapshot&&localTime(d.snapshot)} · 截至读取时累计，按播放排序</p>
        <div className="mon-work"><span>发布日期 / 标题</span><span>播放</span><span>点赞</span><span>评论</span></div>
        {d.works.map((w,i)=><div className="mon-work" key={i}><span>{date(w.date)}　{w.title}</span><b>{num(w.views)}</b><span>{num(w.likes)}</span><span>{num(w.comments)}</span></div>)}</>:<p>还没有可核实发布日期的本期作品。同步后台或导入作品报表后会按日期归入对应周。</p>}
    </section>
    <section className="mon-card"><header><h2><MessagesSquare size={18}/>互动提醒</h2><span>最近快照 · 不限周期</span></header>
      <p>{m.badge?"未读私信 "+m.badge.value+" · "+localTime(m.badge.at):"暂无可核实的未读私信数"}。评论和未读数不能直接判断咨询意向。</p>
      {m.latest&&<div className="mon-alert">最近作品《{m.latest.title}》累计播放 {num(m.latest.views)} · 评论 {num(m.latest.comments)}</div>}
    </section>

  </div>
}

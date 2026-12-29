"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {Activity,ArrowUpRight,RefreshCw,Sparkles,MessagesSquare} from "lucide-react";
import {accounts,slotLabel,teacherAccounts,teachers} from "@/lib/accounts";
import {plusDays} from "@/lib/week-model";
import type {Monitor} from "@/lib/monitor";
import {BrandIcon} from "./planet";
import {ReportImport} from "./import-report";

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
  const daily=d.source==="daily";
  const known=values.filter(v=>v!=null).length;
  const selected=index!=null&&index<values.length?index:values.findLastIndex(v=>v!=null);
  return <section className="mon-card mon-chart">
    <header><h2><Activity size={18}/>每日变化</h2><div>{(["views","comments"] as const).map(k=><button key={k} aria-pressed={metric===k} onClick={()=>pick(k)}>{k==="views"?"播放":"评论"}</button>)}</div></header>
    <p>{known?date(d.days[selected].day)+"　"+(values[selected]==null?"无可比记录":num(values[selected])+(daily?" · 账号日表":" · "+(metric==="views"?d.days[selected].n:d.days[selected].replies)+" 条可比作品"))+"　"+(d.source==="csv"?"导入报表":d.source==="mt"?"历史导入":"创作者后台"):"尚无连续两天的同作品记录"}</p>
    {known>0&&<div className="mon-bars" onMouseLeave={()=>hover(undefined)}>{d.days.map((v,i)=>{
      const n=values[i];
      return <button key={v.day} onFocus={()=>hover(i)} onMouseEnter={()=>hover(i)} onClick={()=>hover(i)} aria-pressed={i===selected}>
        <b>{v.day>d.to?"":num(n)}</b><span>{n!=null&&<i style={{height:Math.max(2,Math.abs(n)/max*100)+"%",background:n<0?"#f2b774":undefined}}/>}</span>
        {date(v.day)}</button>
    })}</div>}
    <p>{daily?"平台每日账号数据，缺记录留空。":"较前一天的累计数差值，仅比较同来源同作品。缺记录留空。"}</p>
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
  const [range,choose]=useState<{from:string;to:string}>();
  const [d,set]=useState<Monitor>(),[error,fail]=useState(""),[notice,tell]=useState(""),[busy,wait]=useState(false);
  const a=accounts.find(a=>a.id===slot)!;
  const invalid=range&&(!range.from||!range.to||range.from>range.to||range.from<"2000-01-01"||range.to>(d?.today??"9999-12-31"));
  const query=range&&!invalid?"&from="+range.from+"&to="+range.to:"";
  const refresh=()=>update(n=>n+1);
  useEffect(()=>{
    if(invalid)return;
    const ctrl=new AbortController();
    const read=async()=>{
      try{
        const r=await fetch("/api/local/"+slot+"?monitor="+offset+query,{cache:"no-store",signal:ctrl.signal});
        const value=await r.json();
        if(!r.ok)throw Error(value.error);
        if(!ctrl.signal.aborted){set(value);fail("")}
      }catch(e){if(!ctrl.signal.aborted)fail((e as Error).message)}
    };
    void read();
    const timer=setInterval(()=>{if(!document.hidden)void read()},60000);
    window.addEventListener("orbit-report",refresh);
    return ()=>{ctrl.abort();clearInterval(timer);window.removeEventListener("orbit-report",refresh)};
  },[slot,offset,seq,query,invalid]);
  async function sync(identify=false){
    if(!d||busy||invalid)return;
    const from=identify?plusDays(d.today,-7):d.from,to=identify?plusDays(d.today,-1):d.to;
    wait(true);tell(identify?"正在识别账号、粉丝和历史作品，并读取最近 7 天数据…":"正在读取 "+from+" 至 "+to+" 的数据，请保持专用窗口打开…");
    try{
      const r=await fetch("/api/local/"+slot+"?daily&from="+from+"&to="+to,{method:"POST",headers:{"Content-Type":"application/json","x-orbit":"desktop"},body:JSON.stringify({action:"studio",revision:d?.me.revision})});
      const data=await r.json();
      if(identify&&r.ok)choose({from,to});
      tell(data.notice||data.error||"请检查当前账号。");

    }catch{tell("无法读取，请检查本地服务。")}finally{wait(false);refresh()}
  }
  if(error&&!d)return <p className="week-loading">{error} <button onClick={refresh}>重试</button></p>;
  if(!d)return <p className="week-loading">正在读取本机记录…</p>;
  const s=d.stats,m=d.me,latest=d.latest;
  const pending=!!range&&(range.from!==d.from||range.to!==d.to);
  const blocked=busy||pending||!!invalid;
  const account=d.account;
  const stats=[["已发作品",s.posts],["周期播放",s.views],["评论",s.comments],["收到私信",s.messages],["确认咨询",s.leads|| (s.confirmed?0:null)],["已加微信",s.added||(s.confirmed?0:null)]] as const;
  return <div className="weekly mon">
    <div className="week-head"><h1>数据监控</h1><div className="mon-tools">
      <select disabled={busy} aria-label="统计周期" value={range?"custom":offset} onChange={e=>{
        tell("");fail("");
        if(e.target.value==="recent"){choose({from:plusDays(d.today,-30),to:plusDays(d.today,-1)});return}
        if(e.target.value==="custom"){choose({from:d.from,to:d.to});return}
        choose(undefined);set(undefined);change(Number(e.target.value));
      }}>
        {["本周至今","上周","两周前","三周前","四周前"].map((t,i)=><option key={t} value={i}>{t}</option>)}<option value="recent">近 30 天（截至昨天）</option><option value="custom">自选日期</option></select>
      <button onClick={refresh} title="刷新本机记录" aria-label="刷新本机记录"><RefreshCw size={16}/></button>
    </div></div>
    <div className="mon-tools mon-controls"><BrandIcon platform={a.platform}/>
      <select aria-label="监控账号" value={slot} disabled={busy} onChange={e=>{tell("");if(invalid)choose(undefined);set(undefined);switchTo(e.target.value)}}>
        {teachers.map(t=><optgroup key={t.id} label={t.name}>{teacherAccounts(t.id).map(acc=>{
          const item=d.team.find(r=>r.slot===acc.id)!;
          return <option value={acc.id} key={acc.id}>{acc.name} · {slotLabel(acc)} · {item.name||(item.linked?"已登记":"未连接")}</option>
        })}</optgroup>)}
      </select>
      {d.registered&&<button className="quiet-action mon-identify" title="核对账号并读取粉丝、历史作品和近 7 天数据" disabled={blocked} onClick={()=>sync(true)}>识别</button>}
      <label>从 <input type="date" aria-label="开始日期" min="2000-01-01" max={d.today} disabled={busy} value={range?.from??d.from}
        onChange={e=>{choose({from:e.target.value,to:range?.to??d.to});tell("");fail("")}}/></label>
      <label>至 <input type="date" aria-label="结束日期" min="2000-01-01" max={d.today} disabled={busy} value={range?.to??d.to}
        onChange={e=>{choose({from:range?.from??d.from,to:e.target.value});tell("");fail("")}}/></label>
      <span/>
      <ReportImport account={a} nickname={m.nickname} onReport={refresh}/>
      {d.registered?<button className="light-action" onClick={()=>sync()} disabled={blocked}>{busy?"正在抓取…":"按日期抓取"}</button>:<Link className="light-action" href={"/?account="+a.id}>去连接账号</Link>}
    </div>
    {invalid?<p className="mon-alert" role="alert">请选完整日期，开始日期不能晚于结束日期，最多选到北京时间今天。</p>:error?<p role="alert" className="mon-alert">{error}</p>:pending?<p role="status">正在查询本机记录…</p>:null}
    {notice&&<p role="status" className="mon-alert">{notice}</p>}
    {!pending&&!invalid&&<>
    <section className="mon-card mon-overview"><header><h2>账号概况</h2><span>{account.observed?"最近读取 "+localTime(account.observed):"点击账号旁的「识别」读取基础数据"}</span></header>
      <div className="mon-counts">
        <div>总粉丝量<strong>{num(account.fans)}</strong><small>{account.asOf?"截至 "+account.asOf:"最近读取"}</small></div>
        <div>{account.totalViews!=null?"账号累计播放":"已读作品累计播放"}<strong>{num(account.totalViews??account.views??(account.videoCount===0?0:null))}</strong><small>{account.totalViews!=null?"平台总量":account.readable+" / "+account.total+" 条有播放数据"}</small></div>
        <div>区间发布作品累计播放<strong>{num(d.workViews??(s.posts===0?0:null))}</strong><small>{d.known+" / "+d.works.length+" 条有播放数据"}</small></div>
      </div>
      <p>周期播放含旧作品在所选日期内的播放。作品累计仅汇总有数字的作品，缺失项不按零计算。
        {account.earliestDate&&<button disabled={busy} className="mon-link" onClick={()=>{choose({from:account.earliestDate,to:d.today});tell("")}}>查看全部已读作品 ↗</button>}
      </p>
    </section>
    <h2 className="mon-period">{d.from} 至 {d.to}</h2>
    {d.previousOwner&&<p className="mon-alert">该周报保留了换号前的数据，此处仅展示当前账号。</p>}
    <div className="week-summary">{stats.map(([l,n],i)=><div key={l} className={i===5?"week-green":i===4?"week-pending":""}><span>{l}</span><strong>{num(n)}</strong></div>)}</div>
    <div className="week-hint"><p>{s.confirmed?"已核实周报":s.views==null?"缺少同周期账号总量":"平台同周期总量"} · — 表示未知。咨询按人工确认的有效线索统计。</p>
      {!!offset&&!range&&!d.previousOwner&&<button onClick={()=>open(plusDays(d.from,7))}>登记咨询与微信 <ArrowUpRight size={13}/></button>}</div>
    {s.views==null&&!latest&&<div className="mon-alert">暂缺平台同期数据，请按日期抓取。含今天的区间可能尚未结算。</div>}
    {s.views==null&&latest&&<div className="mon-alert">最近可用周报　{date(latest.from)} — {date(latest.to)}　播放 {num(latest.views)}　点赞 {num(latest.likes)}　评论 {num(latest.comments)}　未计入所选周期　<button disabled={busy} onClick={()=>{choose({from:latest.from,to:latest.to});tell("")}}>查看这段日期 ↗</button></div>}

    <section className="mon-card"><header><h2>周期内发布的作品</h2><Link href={"/accounts/"+slot+"/review"}>作品复盘 ↗</Link></header>
      {d.works.length?<><p>{d.workSource} · {d.snapshot&&localTime(d.snapshot)} · 截至读取时累计，按播放排序</p>
        <div className="mon-work"><span>发布日期 / 标题</span><span>播放</span><span>点赞</span><span>评论</span></div>
        {d.works.map((w,i)=><div className="mon-work" key={i}><span>{w.date}　{w.title}</span><b>{num(w.views)}</b><span>{num(w.likes)}</span><span>{num(w.comments)}</span></div>)}</>:<p>{account.videoCount===0?"平台显示该账号当前没有已发表的视频。":"当前记录中没有本期发布的作品。"}{account.latestDate&&<>最近作品发布于 <button className="mon-link" disabled={busy} onClick={()=>{choose({from:account.latestDate!,to:d.today});tell("")}}>{account.latestDate}，查看至今 ↗</button></>}</p>}
    </section>
    <div className="mon-split"><Chart key={d.from+d.to} d={d}/><Insights key={slot+d.from+d.to+JSON.stringify(s)} d={d}/></div>
    <section className="mon-card"><header><h2><MessagesSquare size={18}/>互动提醒</h2><span>最近快照 · 不限周期</span></header>
      <p>{m.badge?"未读私信 "+m.badge.value+" · "+localTime(m.badge.at):"暂无可核实的未读私信数"}。评论和未读数不能直接判断咨询意向。</p>
      {m.latest&&<div className="mon-alert">最近作品《{m.latest.title}》累计播放 {num(m.latest.views)} · 评论 {num(m.latest.comments)}</div>}
    </section>
    </>}
  </div>
}

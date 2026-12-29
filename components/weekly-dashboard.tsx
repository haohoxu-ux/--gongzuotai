"use client";
import {useEffect,useRef,useState} from "react";
import {CheckCircle2,ChevronLeft,ChevronRight,Download,Plus,RefreshCw,Trash2,X} from "lucide-react";
import {accounts,slotLabel,teacherAccounts,teachers} from "@/lib/accounts";
import {fields,metrics,monday,plusDays,progress,validateEntry,outcomes,sources,type Entry,type Lead,type Metric,type Week,type WeeklyRow} from "@/lib/week-model";
import {Avatar} from "./common";
import {BrandIcon} from "./planet";

const api="/api/local/weekly";
const date=(s:string)=>s.replaceAll("-",".");
const labels=["发布","播放","点赞","新增关注","私信","评论"];
function pending(d:Entry){
  const p=progress(d);
  return p.waiting>0||(!d.reviewed&&p.remaining>0);
}
function Editor({week,row,close,saved}:{week:Week;row:WeeklyRow;close:()=>void;saved:(r:WeeklyRow)=>void}){
  const account=accounts.find(a=>a.id===row.slot)!;
  const ref=useRef<HTMLDialogElement>(null);
  const [d,set]=useState(row.data),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const p=progress(d);
  const dirty=d!==row.data;
  useEffect(()=>{ref.current?.showModal()},[]);
  useEffect(()=>{
    if(!dirty)return;
    const warn=(e:BeforeUnloadEvent)=>e.preventDefault();
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[dirty]);
  function cancel(){
    if(!busy&&(!dirty||confirm("还有未保存的修改，确定放弃吗？")))close();
  }
  function change(patch:Partial<Entry>){
    setError("");
    set({...d,...patch,...("messages" in patch||"comments" in patch||patch.leads?{reviewed:false}:{})});
  }
  function edit(id:string,patch:Partial<Lead>){
    change({leads:d.leads.map(l=>l.id===id?{...l,...patch}:l)});
  }
  function add(){
    const source=(d.comments??0)>p.comments?"评论":"私信";
    change({leads:[...d.leads,{id:crypto.randomUUID(),alias:"",status:"待确认",source,note:""}]});
    requestAnimationFrame(()=>ref.current?.querySelectorAll<HTMLInputElement>(".lead-alias")[d.leads.length]?.focus());
  }
  async function save(verified:boolean){
    const reason=validateEntry(d,verified);
    if(reason){setError(reason);return}
    setBusy(true);setError("");
    try{
      const res=await fetch(api,{method:"POST",headers:{"Content-Type":"application/json","x-orbit":"desktop"},
        body:JSON.stringify({monday:week.monday,slot:row.slot,version:row.version,data:d,verified})});
      const result=await res.json();
      if(!res.ok)throw Error(result.error||"保存失败，请重试。");
      saved(result);
    }catch(e){setError((e as Error).message);setBusy(false)}
  }
  return <dialog ref={ref} className="compose weekly-editor" aria-label="核对周报" onCancel={e=>{e.preventDefault();cancel()}}>
    <div className="flight-heading"><h2><BrandIcon platform={account.platform}/>{account.name} · {slotLabel(account)}</h2><button aria-label="关闭" onClick={cancel}><X/></button></div>
    <p className="flight-note">{date(week.from)} — {date(week.to)}　{row.owner&&"账号 "+row.owner}</p>
    <fieldset disabled={busy}>
      <div className="week-name"><label>账号名称<input value={d.name} maxLength={80} placeholder="周报中显示的名称" onChange={e=>change({name:e.target.value})}/></label>
        {metrics.every(k=>d[k]==null)&&!d.leads.length&&<button onClick={()=>change({name:d.name||account.name+" · "+slotLabel(account),posts:0,views:0,likes:0,fans:0,comments:0,messages:0})}>{week.custom?"本期全部为 0":"本周全部为 0"}</button>}</div>
      <div className="week-inputs">{metrics.map(k=><label key={k}>{fields[k]}<input type="number" min={0} step={1} placeholder="待填" value={d[k]??""} onChange={e=>change({[k]:e.target.value===""?null:Number(e.target.value)})}/></label>)}</div>
      <p className="flight-note">{row.origin?"预填来源："+row.origin+"。":""}私信填所选日期内收到的数量，新增关注不扣除取关。</p>
      <div className="week-lead-title"><h3>线索确认</h3><span>{p.waiting} 待确认</span><b>{p.added} 已加微信</b>
        <button onClick={add}><Plus size={15}/>登记线索</button></div>
      <p className="flight-note">同一人只登记一次，两处都联系过选「评论和私信」。昵称可用代号。</p>
      {d.leads.map((l,i)=><div key={l.id} className="week-lead">
        <input className="lead-alias" aria-label={"昵称或代号 "+(i+1)} placeholder="昵称或代号" maxLength={64} value={l.alias} onChange={e=>edit(l.id,{alias:e.target.value})}/>
        <select aria-label={"线索来源 "+(i+1)} value={l.source} onChange={e=>edit(l.id,{source:e.target.value as Lead["source"]})}>{sources.map(s=><option key={s}>{s}</option>)}</select>
        <select aria-label={"微信状态 "+(i+1)} data-status={l.status} value={l.status} onChange={e=>edit(l.id,{status:e.target.value as Lead["status"]})}>{outcomes.map(s=><option key={s}>{s}</option>)}</select>
        <button aria-label={"删除线索 "+(i+1)} onClick={()=>{if(!l.alias&&!l.note||confirm("从周报移除这条线索？"))change({leads:d.leads.filter(x=>x.id!==l.id)})}}><Trash2 size={16}/></button>
        <input aria-label={"跟进备注 "+(i+1)} value={l.note} maxLength={350} placeholder="跟进备注（选填）" onChange={e=>edit(l.id,{note:e.target.value})}/>
      </div>)}
      {!!p.remaining&&<label className="week-review"><input type="checkbox" checked={d.reviewed} onChange={e=>change({reviewed:e.target.checked})}/>其余 {p.remaining} 次互动已核对，没有遗漏线索</label>}
      <label>周报备注<input value={d.note} maxLength={1500} onChange={e=>change({note:e.target.value})} placeholder="选填，例如本周停更原因"/></label>
    </fieldset>
    <footer>{error&&<p className="error-text" role="alert">{error}</p>}
      <div><button className="week-secondary" disabled={busy} onClick={()=>save(false)}>{row.verified?"改为草稿":"暂存草稿"}</button>
      <button className="light-action" disabled={busy} onClick={()=>save(true)}><CheckCircle2 size={17}/>确认完成</button></div>
    </footer>
  </dialog>;
}

type Range={from:string;to:string};
type Notice={ok:boolean;message:string};
const beijing=()=>new Date(Date.now()+28800000).toISOString().slice(0,10);
const fullWeek=(day:string)=>({from:plusDays(day,-7),to:plusDays(day,-1)});
const slotName=(id:string)=>{const a=accounts.find(a=>a.id===id)!;return a.name+" · "+slotLabel(a)};
const timeCN=(t:string)=>new Date(t).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",hour12:false});
function CaptureList({rows,notices,scope}:{rows:WeeklyRow[];notices:Record<string,Notice>;scope:string}){
  const list=rows.filter(r=>(!scope||scope===r.slot)&&(notices[r.slot]||r.capture?.works.length||r.capture?.delta||r.capture?.period||r.capture?.otherOwner));
  if(!list.length)return <p className="range-empty">本机还没有这个区间的数据。可抓取已登记账号，或在账号概览导入作品报表。</p>;
  const exact=list.flatMap(r=>r.capture?.period?.views??[]);
  const deltas=list.flatMap(r=>r.capture?.period?[]:r.capture?.delta?.views??[]);
  const total=(values:number[])=>values.reduce((a,b)=>a+b,0).toLocaleString("zh-CN");
  const works=list.flatMap(r=>r.capture?.works??[]);
  function sum(k:"views"|"likes"|"comments"){
    const nums=works.flatMap(w=>w[k]??[]);
    return nums.length?nums.reduce((a,b)=>a+b,0).toLocaleString("zh-CN"):"—";
  }
  return <section className="range-captures" aria-label="抓取明细">
    <div className="range-counts"><strong>区间播放量</strong>
      {exact.length?<span>平台同期 <b>{total(exact)}</b> · {exact.length} 个账号</span>:<span>暂无同期平台汇总</span>}
      {!!deltas.length&&<span>可比作品变化 <b>{total(deltas)}</b> · {deltas.length} 个账号（快照差值）</span>}
    </div>
    <div className="range-counts"><strong>区间发布的作品</strong><span>{works.length||"—"} 篇</span><span>累计播放 <b>{sum("views")}</b></span><span>点赞 <b>{sum("likes")}</b></span><span>评论 <b>{sum("comments")}</b></span></div>
    <p>按发布日期筛选，累计值含历史缓存，可能包含区间外播放。没有同期汇总时，仅在前一天和结束日都采集过同一作品时显示变化。</p>
    {list.map(r=>{
      const c=r.capture!,notice=notices[r.slot],delta=c.delta;
      const latest=c.works.map(w=>w.collected||"").sort().at(-1);
      const views=c.works.flatMap(w=>w.views??[]);
      return <details key={r.slot}>
        <summary><b>{slotName(r.slot)}</b><span data-bad={notice&&!notice.ok}>{c.otherOwner?"账号已变更，保留原记录":notice?.message||c.source+"记录"}</span><span>{c.works.length?c.works.length+" 篇 · 累计 "+(views.length?views.reduce((a,b)=>a+b,0).toLocaleString():"—"):"未匹配作品"}</span></summary>
        {c.period?<p>平台同期 · 播放 {c.period.views}　点赞 {c.period.likes??"—"}　评论 {c.period.comments??"—"}</p>:<p>暂无完全匹配该区间的平台汇总。</p>}
        {delta&&<p>可比作品播放变化 {delta.views>0?"+":""}{delta.views}（{delta.count} 篇 · {delta.source}快照差值，非全账号总量）<br/>{timeCN(delta.baseline)} 至 {timeCN(delta.at)}</p>}
        {(r.updated||r.verified)&&<p>已保留人工填写和核对记录。</p>}
        {latest&&<p>最近作品数据 · {timeCN(latest)} 北京时间</p>}
        {c.works.map((w,i)=><div className="range-work" key={i}><span>{w.date}　{w.title}</span><small>播放 {w.views??"—"}　点赞 {w.likes??"—"}　评论 {w.comments??"—"}　分享 {w.shares??"—"}</small></div>)}
      </details>;
    })}
  </section>;
}

export function WeeklyDashboard({review:target}:{review?:{slot:string;day:string}}){
  const openOnce=useRef(target?.slot);
  const [selected,choose]=useState<Range|undefined>(()=>target?fullWeek(target.day):undefined);
  const [today,setToday]=useState(beijing),[reload,refresh]=useState(0);
  const [week,setWeek]=useState<Week>(),[error,setError]=useState("");
  const [editing,select]=useState<WeeklyRow>();
  const [focus,filter]=useState(false);
  const [scope,setScope]=useState(""),[notices,setNotices]=useState<Record<string,Notice>>({});
  const [status,notify]=useState(""),[busy,setBusy]=useState(false);
  const active=useRef<AbortController|null>(null);
  useEffect(()=>{
    const timer=setInterval(()=>{if(!editing&&!busy)setToday(beijing())},30000);
    return ()=>clearInterval(timer);
  },[editing,busy]);
  useEffect(()=>()=>active.current?.abort(),[]);
  const latest=monday(Date.parse(today+"T00:00:00+08:00"));
  const {from,to}=selected??fullWeek(latest);
  const query="from="+from+"&to="+to;
  const invalid=!from||!to?"请补全日期":from>to?"结束日期不能早于开始日期":to>today?"不能选择未来日期":from<"2000-01-01"?"请选择 2000 年及以后的日期":"";
  useEffect(()=>{
    if(invalid)return;
    const ctrl=new AbortController();
    fetch(api+"?"+query,{signal:ctrl.signal,cache:"no-store"}).then(async res=>{
      const result=await res.json();
      if(!res.ok)throw Error(result.error||"读取统计失败");
      if(!ctrl.signal.aborted){
        setWeek(result);setError("");
        setScope(old=>result.rows.some((r:WeeklyRow)=>r.slot===old&&r.capture?.revision)?old:"");
        if(openOnce.current){select((result as Week).rows.find(r=>r.slot===openOnce.current));openOnce.current=undefined}
      }
    }).catch(e=>{if(!ctrl.signal.aborted)setError(e.message)});
    return ()=>ctrl.abort();
  },[query,invalid,reload]);
  function load(range?:Range){
    choose(range);setError("");filter(false);notify("");setNotices({});refresh(v=>v+1);
  }
  const ready=week&&week.from===from&&week.to===to&&!invalid&&!error;
  const linked=week?.rows.filter(r=>r.capture?.revision)??[];
  async function grab(){
    if(!ready||active.current)return;
    const queue=linked.filter(r=>!scope||r.slot===scope);
    if(!queue.length){notify("没有可抓取的账号，请先在驾驶舱登录并登记账号。");return}
    const ctrl=new AbortController();
    active.current=ctrl;setBusy(true);setNotices({});filter(false);
    let ok=0,attempted=0;
    try{
      for(const r of queue){
        if(ctrl.signal.aborted)break;
        notify("正在抓取 "+(++attempted)+" / "+queue.length+"　"+slotName(r.slot));
        let notice:Notice;
        try{
          const res=await fetch("/api/local/"+r.slot+"?daily&"+query,{method:"POST",headers:{"x-orbit":"desktop","Content-Type":"application/json"},
            signal:ctrl.signal,body:JSON.stringify({action:"studio",revision:r.capture!.revision})});
          const data=await res.json();
          if(!res.ok)throw Error(data.error||"后台未响应");
          ok++;notice={ok:true,message:data.notice||"已读取后台"};
        }catch(e){
          if(ctrl.signal.aborted)return;
          notice={ok:false,message:(e as Error).message||"读取失败"};
        }
        setNotices(n=>({...n,[r.slot]:notice}));
      }
      if(!ctrl.signal.aborted)notify("后台读取成功 "+ok+" / "+queue.length+" · "+timeCN(new Date().toISOString())+(ok<queue.length?"　失败项保留本机记录":""));
    }finally{
      if(active.current===ctrl){active.current=null;setBusy(false);refresh(v=>v+1)}
    }
  }
  const current=from===plusDays(latest,-7)&&to===plusDays(latest,-1);
  const shift=(n:number)=>load({from:plusDays(from,n),to:plusDays(to,n)});
  const controls=<fieldset className="range-tools" disabled={busy}>
    <div className="week-range">
      <button aria-label="上一周" disabled={!!invalid||from<"2000-01-08"} onClick={()=>shift(-7)}><ChevronLeft/></button>
      <label><input type="date" aria-label="开始日期" value={from} min="2000-01-01" max={today} onChange={e=>load({from:e.target.value,to})}/></label>
      <span>至</span>
      <label><input type="date" aria-label="结束日期" value={to} min="2000-01-01" max={today} onChange={e=>load({from,to:e.target.value})}/></label>
      <button aria-label="下一周" disabled={!!invalid||plusDays(to,7)>today} onClick={()=>shift(7)}><ChevronRight/></button>
      <select aria-label="抓取账号" value={scope} onChange={e=>{setScope(e.target.value);setNotices({});notify("")}}>
        <option value="">全部已登记账号（{linked.length}）</option>
        {linked.map(r=><option key={r.slot} value={r.slot}>{slotName(r.slot)}</option>)}
      </select>
      <button className="grab-now" onClick={grab} disabled={!ready||busy}><RefreshCw size={16}/>{busy?"抓取中":"抓取数据"}</button>
    </div>
    <div className="range-presets">{[["今天",today,today],["昨天",plusDays(today,-1),plusDays(today,-1)],["近 7 天",plusDays(today,-6),today],["本周",latest,today],["上周",plusDays(latest,-7),plusDays(latest,-1)]].map(([text,a,b])=>
      <button key={text} aria-pressed={a===from&&b===to} onClick={()=>load(text==="上周"?undefined:{from:a,to:b})}>{text}</button>)}
      {!current&&<button onClick={()=>load()}>最新一期</button>}
      <small>北京时间 · 含首尾两天</small>
    </div>
  </fieldset>;
  if(!week||!ready)return <div className="weekly"><div className="week-head"><div><h1>团队统计</h1></div></div>{controls}<p role="status" className="week-loading">{invalid||error||"正在读取本机统计…"}{error&&<button onClick={()=>load()}>重试最新一期</button>}</p></div>;
  const rows=week.rows;
  const done=rows.filter(r=>r.verified).length;
  const draft=done<rows.length;
  const waiting=rows.reduce((sum,r)=>sum+progress(r.data).waiting,0);
  const added=rows.reduce((sum,r)=>sum+progress(r.data).added,0);
  const review=rows.filter(r=>pending(r.data)).length;
  function total(k:Metric){
    const list=rows.flatMap(r=>r.data[k]??[]);
    return list.length?list.reduce((a,b)=>a+b,0).toLocaleString("zh-CN"):"—";
  }
  return <div className="weekly">
    <div className="week-head">
      <div><h1>{week.custom?"区间统计":"团队周报"}</h1><p>{week.custom?"自选日期 · 独立保存核对记录":"每周一统计上周数据 · 本期统计日 "+date(week.monday)}</p></div>
      <div className="week-tools">
        <button aria-label="刷新周报" title="更新未编辑的账号" disabled={busy} onClick={()=>load(selected)}><RefreshCw size={16}/></button>
        <a className="light-action" download aria-disabled={busy} href={busy?undefined:api+"?xlsx=1&"+query}><Download size={17}/>{draft?"导出草稿":week.custom?"导出统计":"导出周报"} · Excel</a>
      </div>
    </div>
    {controls}
    {status&&<div className="capture-feedback" role="status">{status}{busy&&<button onClick={()=>{active.current?.abort();notify("已停止后续抓取，当前账号可能仍在读取。")}}>停止</button>}</div>}
    {(week.custom||status||Object.keys(notices).length>0)&&<CaptureList rows={rows} notices={notices} scope={scope}/>}
    <section className="week-summary" aria-label="全团队统计">
      <div><span>账号核对</span><strong>{done}<small> / {rows.length}</small></strong><progress value={done} max={rows.length}/></div>
      <div><span>报表播放量</span><strong>{total("views")}</strong></div>
      <div><span>私信</span><strong>{total("messages")}</strong></div>
      <div><span>评论</span><strong>{total("comments")}</strong></div>
      <div className="week-pending"><span>待确认线索</span><strong>{waiting}</strong></div>
      <div className="week-green"><span>已加微信</span><strong>{added}</strong></div>
    </section>
    <div className="week-hint"><p>{draft?"仅汇总已填数据，— 表示待补。":"全部账号已核对，可以导出正式周报。"}转化按已加微信人数统计。</p>
      <button aria-pressed={focus} disabled={!review&&!focus} onClick={()=>filter(!focus)}>{focus?"查看全部账号":"待核对互动"} · {review}</button></div>
    {teachers.map(t=>{
      const all=teacherAccounts(t.id);
      const list=all.map(a=>({a,r:rows.find(r=>r.slot===a.id)!}));
      const visible=list.filter(({r})=>!focus||pending(r.data));
      if(!visible.length)return null;
      return <section key={t.id} className="week-group" aria-label={t.name}>
        <h2><Avatar account={all[0]}/>{t.name}<small>{list.filter(({r})=>r.verified).length} / {list.length} 已核对</small></h2>
        <div className="week-grid week-legend"><span>平台 / 账号</span>{labels.map(l=><span key={l}>{l}</span>)}<span>转化</span><span>核对状态</span></div>
        {visible.map(({a,r})=>{
          const d=r.data,p=progress(d);
          return <button className="week-grid week-row" key={r.slot} disabled={busy} onClick={()=>select(r)}>
            <span className="team-identity"><BrandIcon platform={a.platform}/><span><b>{slotLabel(a)}</b><small>{d.name||"待填账号"}</small></span></span>
            {metrics.map((k,i)=><span key={k} className="week-value" data-blank={d[k]==null}><small>{labels[i]}</small>{d[k]?.toLocaleString("zh-CN")??"—"}</span>)}
            <span className="week-green week-value"><small>转化</small>{p.added||r.verified?p.added:"—"}</span>
            <span className="week-status" data-flag={r.verified?"done":pending(d)?"wait":""}>{r.verified?"已核对":p.waiting?p.waiting+" 待确认":pending(d)?"核对互动":r.updated?"继续填写":week.custom?"填写数据":"填写周报"}<ChevronRight size={14}/></span>
          </button>
        })}
      </section>;
    })}
    <p className="flight-note">导出含区间统计、单篇累计数据和线索确认明细。作品来自已读取的后台或报表，线索和微信状态由老师核实后登记。请妥善保管包含线索的文件。</p>
    {editing&&<Editor row={editing} week={week} close={()=>select(undefined)} saved={r=>{
      setWeek({...week,rows:rows.map(x=>x.slot===r.slot?{...r,capture:x.capture}:x)});select(undefined);
      if(focus&&review===1&&!pending(r.data))filter(false);
    }}/>}
  </div>;
}

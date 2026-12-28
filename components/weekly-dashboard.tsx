"use client";
import {useEffect,useRef,useState} from "react";
import {CalendarDays,CheckCircle2,ChevronLeft,ChevronRight,Download,Plus,RefreshCw,Trash2,X} from "lucide-react";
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
        {metrics.every(k=>d[k]==null)&&!d.leads.length&&<button onClick={()=>change({name:d.name||account.name+" · "+slotLabel(account),posts:0,views:0,likes:0,fans:0,comments:0,messages:0})}>本周全部为 0</button>}</div>
      <div className="week-inputs">{metrics.map(k=><label key={k}>{fields[k]}<input type="number" min={0} step={1} placeholder="待填" value={d[k]??""} onChange={e=>change({[k]:e.target.value===""?null:Number(e.target.value)})}/></label>)}</div>
      <p className="flight-note">{row.origin?"预填来源："+row.origin+"。":""}私信填本周收到的数量，新增关注不扣除取关。</p>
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

export function WeeklyDashboard({review:target}:{review?:{slot:string;day:string}}){
  const openOnce=useRef(target?.slot);
  const [day,setDay]=useState(target?.day??""),[reload,refresh]=useState(0);
  const [week,setWeek]=useState<Week>(),[error,setError]=useState("");
  const [editing,select]=useState<WeeklyRow>();
  const [focus,filter]=useState(false);
  const [latest,setLatest]=useState(()=>monday());
  useEffect(()=>{
    const timer=setInterval(()=>{if(!editing)setLatest(monday())},30000);
    return ()=>clearInterval(timer);
  },[editing]);
  const requested=day||latest;
  useEffect(()=>{
    const ctrl=new AbortController();
    fetch(api+"?monday="+requested,{signal:ctrl.signal,cache:"no-store"}).then(async res=>{
      const result=await res.json();
      if(!res.ok)throw Error(result.error||"读取周报失败");
      if(!ctrl.signal.aborted){
        setWeek(result);setError("");
        if(openOnce.current){select((result as Week).rows.find(r=>r.slot===openOnce.current));openOnce.current=undefined}
      }
    }).catch(e=>{if(!ctrl.signal.aborted)setError(e.message)});
    return ()=>ctrl.abort();
  },[requested,reload]);
  function load(date=day){
    setWeek(undefined);setDay(date);setError("");refresh(v=>v+1);filter(false);
  }
  if(error)return <p role="alert" className="week-loading">{error} <button onClick={()=>load("")}>重试最新一期</button></p>;
  if(!week||week.monday!==requested)return <p className="week-loading">正在读取本机周报…</p>;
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
  const current=week.monday===week.latest;
  return <div className="weekly">
    <div className="week-head">
      <div><h1>团队周报</h1><p>每周一统计上周数据 · 本期统计日 {date(week.monday)}</p></div>
      <div className="week-tools">
        <button aria-label="刷新周报" title="更新未编辑的账号" onClick={()=>load()}><RefreshCw size={16}/></button>
        <a className="light-action" download href={api+"?xlsx=1&monday="+week.monday}><Download size={17}/>{draft?"导出草稿":"导出周报"} · Excel</a>
      </div>
    </div>
    <div className="week-range"><button aria-label="上一周" onClick={()=>load(plusDays(week.monday,-7))}><ChevronLeft/></button>
      <CalendarDays size={16}/>{date(week.from)} — {date(week.to)}
      <button aria-label="下一周" disabled={current} onClick={()=>load(plusDays(week.monday,7)===week.latest?"":plusDays(week.monday,7))}><ChevronRight/></button>
      {!current&&<button onClick={()=>load("")}>最新一期</button>}
    </div>
    <section className="week-summary" aria-label="全团队统计">
      <div><span>账号核对</span><strong>{done}<small> / {rows.length}</small></strong><progress value={done} max={rows.length}/></div>
      <div><span>播放量</span><strong>{total("views")}</strong></div>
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
          return <button className="week-grid week-row" key={r.slot} onClick={()=>select(r)}>
            <span className="team-identity"><BrandIcon platform={a.platform}/><span><b>{slotLabel(a)}</b><small>{d.name||"待填账号"}</small></span></span>
            {metrics.map((k,i)=><span key={k} className="week-value" data-blank={d[k]==null}><small>{labels[i]}</small>{d[k]?.toLocaleString("zh-CN")??"—"}</span>)}
            <span className="week-green week-value"><small>转化</small>{p.added||r.verified?p.added:"—"}</span>
            <span className="week-status" data-flag={r.verified?"done":pending(d)?"wait":""}>{r.verified?"已核对":p.waiting?p.waiting+" 待确认":pending(d)?"核对互动":r.updated?"继续填写":"填写周报"}<ChevronRight size={14}/></span>
          </button>
        })}
      </section>;
    })}
    <p className="flight-note">导出含周统计、单篇数据播放量和线索确认明细。作品来自本机已有报表，线索和微信状态由老师核实后登记。请妥善保管包含线索的文件。</p>
    {editing&&<Editor row={editing} week={week} close={()=>select(undefined)} saved={r=>{
      setWeek({...week,rows:rows.map(x=>x.slot===r.slot?r:x)});select(undefined);
      if(focus&&review===1&&!pending(r.data))filter(false);
    }}/>}
  </div>;
}

"use client";
import {useEffect,useState} from "react";
import {AlarmClock,Check,CheckCircle2,Send,Upload} from "lucide-react";
import type {Plan} from "@/lib/local-report";
import type {Dispatch} from "@/lib/delivery";
import type {Account} from "@/lib/accounts";
import {checkCaption,titleCheck} from "@/lib/plan-check";

function Countdown({plan}:{plan:Plan}){
  const [clock,setClock]=useState(Date.now);
  useEffect(()=>{
    const timer=setInterval(()=>setClock(Date.now()),1000);
    return ()=>clearInterval(timer);
  },[]);
  const seconds=Math.ceil((Date.parse(plan.date+"T"+plan.time+":00+08:00")-clock)/1000);
  if(seconds<=0)return <span className="countdown due"><AlarmClock size={14}/>已到计划时间</span>;
  const time=[Math.floor(seconds/3600)%24,Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,"0")).join(":");
  return <span className="countdown"><AlarmClock size={14}/>距计划 {seconds>=86400?Math.floor(seconds/86400)+"天 ":""}{time}</span>;
}

export function PlanExecution({plans,jobs,account,connected,outdated,offline,onOpen,highlight,point}:{
  highlight:string;point:(id:string)=>void;
  plans:Plan[];jobs:Dispatch[];account:Account;connected:boolean;outdated:boolean;offline:boolean;
  onOpen:(plan:Plan,mode:"edit"|"check"|"upload")=>void;
}){
  const [clock,setClock]=useState(Date.now);
  useEffect(()=>{
    const timer=setInterval(()=>setClock(Date.now()),10000);
    return ()=>clearInterval(timer);
  },[]);
  const state=(p:Plan)=>jobs.find(job=>job.id===p.id)?.state;
  const pending=plans.filter(p=>!["manual","sent"].includes(state(p)??""));
  const total=plans.length,left=pending.length,done=total-left;
  const progress=total?Math.floor(done/total*100):0;
  const next=pending[0];
  function action(p:Plan):["edit"|"check"|"upload",string]{
    const s=state(p);
    if(s==="ready"||s==="exported")return ["check","确认结果"];
    if(s==="partial")return ["check","去补全"];
    if(s==="queued"||s==="sending"||s==="preparing"||s==="unknown")return ["check","查看状态"];
    if(!p.filename)return ["edit","添加视频"];
    const title=titleCheck(p.title,account.platform);
    if(title.issue)return ["edit",title.length>title.max?"缩短标题":"补充标题"];
    try{checkCaption(p,account.platform)}catch{return ["edit","修改文案"]}
    const delay=Date.parse(p.date+"T"+p.time+":00+08:00")-clock;
    if(!connected||outdated||p.timed&&delay<=0)
      return ["check",connected?"发布检查":"连接账号"];
    return ["upload","上传填写"];
  }
  return <section className="flight-card launch-card" aria-label="发布队列">
    <div className="flight-heading"><h2><Send/>发布队列</h2>{offline?<span className="error-text">正在重连</span>:next&&(!state(next)||state(next)==="failed")?<Countdown plan={next}/>:<small>{left?"按计划时间排序":total?"已完成":"等待计划"}</small>}</div>
    <div className="desk-guide">{!left&&total?"误标完成？打开左侧计划详情可恢复待发布":"星舰内置填写"+" · 最后在"+account.platform+"确认发布"}</div>
    <div className="launch-counts" aria-live="polite">
      <div><span>已建计划</span><b>{total}</b></div>
      <div><span>待发布</span><b>{left}</b></div>
      <div><span>已完成</span><b>{done}</b></div>
      <div className="launch-ring" role="progressbar" aria-label="发布进度" aria-valuenow={progress} style={{"--progress":progress+"%"} as React.CSSProperties}><span>{progress}%</span></div>
    </div>
    {left?<div className="launch-list">{pending.map((p,i)=>{
      const [mode,label]=action(p);
      const s=state(p);
      const info=s==="ready"?"已填写 · 等你在平台发布":s==="exported"?"历史已导出":s==="partial"?"内容待核对":s==="preparing"?"正在上传":s==="queued"?"已排期":s==="sending"?"提交中":s==="unknown"?"请核实平台结果":p.date.slice(5).replace("-","/")+"  "+p.time+(p.timed?" · 定时":" · 仅提醒");
      return <div key={p.id} className="launch-row" data-paired={highlight===p.id}
        onMouseEnter={()=>point(p.id)} onMouseLeave={()=>point("")} onFocus={()=>point(p.id)} onBlur={()=>point("")}>
        <button className="launch-target" title={p.title+" · 查看、编辑或删除"} aria-label={"发布检查 "+p.title} onClick={()=>onOpen(p,"check")}>
          <span>{String(i+1).padStart(2,"0")}　{p.title}</span><small>{info}</small>
        </button>
        <button className="launch-now" disabled={offline} title={mode==="upload"?"打开"+account.platform+"并上传视频、自动填写，最后由你确认发布":label} onClick={()=>onOpen(p,mode)}>
          {mode==="upload"?<Upload size={14}/>:s==="ready"?<Check size={14}/>:null}{label}
        </button>
      </div>;
    })}</div>:<div className="launch-empty">{total?<><CheckCircle2 size={19}/>{total} 条计划全部完成</>:"保存计划后，在这里上传并填写"}</div>}
    {left>0&&<p className="flight-note">{pending.every(p=>["ready","partial","exported"].includes(state(p)??""))?"在"+account.platform+"完成发布后，回来确认结果。":"点标题可检查或修改计划，不会上传。"}</p>}
  </section>;
}

"use client";
import {slotLabel} from "@/lib/accounts";
import {splitCaption} from "@/lib/topics";
import {checkCaption,titleCheck} from "@/lib/plan-check";
import {useEffect,useEffectEvent,useRef,useState} from "react";
import {Check,Upload} from "lucide-react";
import type {Plan} from "@/lib/local-report";
import type {Account} from "@/lib/accounts";
import type {Dispatch} from "@/lib/delivery";
import type {Connection} from "@/lib/connections";
import {PlanCovers,type CoverChanges} from "./plan-covers";
import {ConnectAccount} from "./connect-account";

export function ManualPublish({editTitle,quick,consumed,account,plan,connection,job,busy,setBusy,update,outdated,onOutdated}:{
  editTitle?:(title:string)=>void;
  quick:boolean;consumed:()=>void;
  outdated:boolean;onOutdated:(value:boolean)=>void;
  account:Account;plan:Plan;connection?:Connection;job?:Dispatch;busy:boolean;
  setBusy:(b:boolean)=>void;update:(jobs:Dispatch[])=>void;
}){
  const [session,setSession]=useState("");
  const [schedule,setSchedule]=useState(false);
  const [timed,setTimed]=useState(!!plan.timed);
  const [covers,setCovers]=useState<CoverChanges>({});
  const [cropping,setCropping]=useState(false);
  const selected=Object.entries(covers).filter(([,data])=>!!data);

  const [action,setAction]=useState<"done"|"reset">();
  const [error,setError]=useState("");
  const [progress,setProgress]=useState("");
  const platform=account.platform;
  const [inspection,setInspection]=useState<{error?:string;repeat?:boolean}>();
  useEffect(()=>{
    if(!plan.filename||job&&job.state!=="failed")return;
    let live=true;
    fetch("/api/local/"+account.id+"?inspect="+plan.id,{cache:"no-store"})
      .then(async res=>{
        const info=await res.json();
        if(!res.ok)throw Error(info.error);
        if(live&&info.release&&info.release!==process.env.NEXT_PUBLIC_ORBIT_BUILD)onOutdated(true);
        if(info.version!==plan.version)throw Error("计划已变化，请重新打开。");
        if(live){
          const delay=Date.parse(plan.date+"T"+plan.time+":00+08:00")-Date.now();
          setSchedule(delay>0);
          setInspection({repeat:info.repeat});
        }
      }).catch(e=>{if(live)setInspection({error:(e as Error).message||"视频检查失败"})});
    return ()=>{live=false};
  },[account.id,plan.id,plan.filename,plan.version,plan.date,plan.time,job,onOutdated]);
  const title=titleCheck(plan.title,platform);
  let captionError="";
  try{checkCaption(plan,platform)}catch(e){captionError=(e as Error).message}
  const blocked=!inspection||!!inspection.error||!!captionError;
  async function send(step:"prepare"|"transfer"|"reset"|"done"){
    const extra=step==="prepare"?{revision:connection?.revision,engine:"builtin",timed}:
      step==="transfer"?{key:session,timed}:{};
    const meta=JSON.stringify({action:step,id:plan.id,version:plan.version,confirmed:true,...extra});
    const headers:Record<string,string>={"x-orbit":"desktop","x-orbit-build":process.env.NEXT_PUBLIC_ORBIT_BUILD||""};
    let body:FormData|string=meta;
    if((step==="prepare"||step==="transfer")&&selected.length){
      body=new FormData();
      body.set("meta",meta);
      for(const [key,cover] of selected){
        if(!cover)continue;
        const image=await (await fetch(cover.result)).blob();
        body.set(key,image,image.type==="image/png"?"cover.png":"cover.jpg");
      }
    }else headers["Content-Type"]="application/json";
    const res=await fetch("/api/local/"+account.id+"?handoff",{method:"POST",headers,body});
    const data=await res.json();
    if(data.outdated)onOutdated(true);
    if(!res.ok)throw Error(data.error||"服务未响应，请刷新后核对。");
    return data;
  }
  async function run(step:"prepare"|"reset"|"done"){
    if(busy||outdated)return;
    setError("");setBusy(true);
    try{
      setProgress(step==="prepare"?"正在核对账号、上传视频并填写内容，请保留平台窗口…":"正在保存…");
      const data=await send(step==="prepare"&&session?"transfer":step);
      if(step==="prepare"&&data.matched===false&&data.key){
        setSession(data.key);
        return;
      }
      update(data.jobs);setSession("");setAction(undefined);
      setCovers({});setTimed(false);
    }catch(e){setError((e as Error).message);setSession("")}
    finally{setBusy(false);setProgress("")}
  }
  // The queue button is the sole source of a one-shot upload request.
  const handled=useRef(false);
  const startOnce=useEffectEvent(()=>{
    if(handled.current||!quick||!inspection)return;
    handled.current=true;
    consumed();
    if(!blocked&&!outdated&&!busy&&!inspection.repeat&&connection?.handle&&(!job||job.state==="failed")
      &&(!plan.timed||schedule))void run("prepare");
  });
  useEffect(()=>{
    if(!quick||!inspection)return;
    const timer=requestAnimationFrame(()=>startOnce());
    return ()=>cancelAnimationFrame(timer);
  },[inspection,quick]);
  if(!plan.filename||job&&["sent","unknown","queued","sending"].includes(job.state))return null;
  if(outdated&&!busy)return <div className="manual-publish" role="alert">
    <b>工作台已更新</b><p>请刷新后重新打开这条计划。已保存的内容会保留，临时选择的封面需要重选。</p>
    <button className="light-action" onClick={()=>window.location.reload()}>刷新工作台</button>
  </div>;
  const prepared=job&&["ready","partial","manual","exported"].includes(job.state);
  return <div className="manual-publish">
    <div className="manual-cap"><b>{prepared?"发布确认":"上传与自动填写"}</b><span>{account.name} · {slotLabel(account)}</span></div>
    {!prepared&&job?.state!=="preparing"&&<div className="inspection" aria-live="polite">
      <div><span>账号</span><strong>{connection?.handle||"未登记"}</strong></div>
      <div><span>视频</span><strong data-warn={!!inspection?.error||!!inspection?.repeat}>{inspection?.error||(!inspection?"检查中…":inspection.repeat?"已有相同视频记录":"文件结构正常")}</strong></div>
      <div><span>{title.issue?"标题":"文案"}</span><strong data-warn={!!captionError}>{title.issue||captionError||(platform==="小红书"&&!splitCaption(plan.body).body?"正文自动使用标题":"标题和正文符合要求")}</strong></div>
      <div><span>登录</span><strong>{session?"需人工核对账号":connection?.handle?"上传前自动核对":"待登录"}</strong></div>
    </div>}
    {!prepared&&editTitle&&title.issue&&<div className="title-fix">
      {title.suggestion&&<p>建议标题　{title.suggestion}</p>}
      <button type="button" disabled={busy} onClick={()=>editTitle(title.suggestion||plan.title)}>{title.suggestion?"采用建议并编辑":"修改标题"}</button>
    </div>}
    {prepared?<>{action?<><p>{action==="done"?"已在平台亲自点击发布？此操作只更新本机记录。":"请先确认平台未发布、未定时，并已关闭原编辑页。重置只清除本机准备记录。"}</p>
      <div className="compose-actions"><button disabled={busy} onClick={()=>setAction(undefined)}>取消</button>
        <button disabled={busy} onClick={()=>run(action)}>{action==="done"?"确认标记已发布":job.state==="manual"?"确认恢复待发布":"确认重置"}</button></div></>:<>
      {job.state!=="manual"&&<button className="light-action" disabled={busy} onClick={()=>setAction("done")}><Check size={16}/>我已在平台发布</button>}
      <button className="reset-prepare" disabled={busy} onClick={()=>setAction("reset")}>{job.state==="manual"?"误标完成？恢复待发布":"未发布，重置记录"}</button></>}</>:
    job?.state==="preparing"?<p>填写中，请保留平台窗口，不要切换账号。</p>:
    !connection?.handle?<><p>请先登记账号，登录完成后关闭登录窗口。</p><ConnectAccount account={account}/></>:
    <>
      {session&&<p role="alert">平台没有显示账号 ID。请先核对专用窗口是 {connection.handle}，再继续上传。</p>}
      <p>星舰内置上传 · 先设置封面，再填写定时，最后由你确认发布。</p>
        <details className="cover-options">
          <summary>{plan.coverKeys?.length?"沿用计划封面 · "+plan.coverKeys.length+" 张，可临时替换":"添加封面"} {selected.length?" · 已选 "+selected.length+" 张":plan.coverKeys?.length?"":"（可选）"}</summary>
          <PlanCovers temporary disabled={busy} plan={plan} red={platform==="小红书"} changes={covers} onChange={setCovers} onLoading={setCropping}/>
        </details>
        {schedule?<label className="verify-account"><input type="checkbox" disabled={busy} checked={timed} onChange={e=>{setTimed(e.target.checked)}}/>填写定时　{plan.date} {plan.time} 北京时间</label>:
          <><p>计划时间已过，需先编辑计划或取消本次定时。</p>{timed&&<button className="quiet-action" onClick={()=>setTimed(false)}>本次不填写定时</button>}</>}
      <p>自动打开发布页，上传视频，填写标题、正文和话题。最后由你点击发布。</p>
      <button className="light-action" disabled={blocked||busy||cropping||timed&&!schedule} onClick={()=>run("prepare")}><Upload size={16}/>{session?"账号正确，继续上传并填写":"上传到"+platform+"并自动填写"}</button></>}
    <button className="pilot-link" type="button" onClick={()=>window.dispatchEvent(new CustomEvent("open-copilot",{detail:plan.id}))}>星舰副驾 · 查看本条检查</button>
    {busy&&progress&&<p role="status">{progress}</p>}
    {error&&<div className="error-text" role="alert">{error}</div>}
  </div>;
}

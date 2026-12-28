"use client";
import {slotLabel} from "@/lib/accounts";
import {checkCaption} from "@/lib/plan-check";
import {useEffect,useEffectEvent,useRef,useState} from "react";
import {Check,Upload} from "lucide-react";
import type {Plan} from "@/lib/local-report";
import type {Account} from "@/lib/accounts";
import type {Dispatch} from "@/lib/delivery";
import type {Connection} from "@/lib/connections";
import {PlanCovers,type CoverChanges} from "./plan-covers";
import {ConnectAccount} from "./connect-account";

export type EngineStatus={available:boolean;version:string};
export function ManualPublish({quick,consumed,engine,account,plan,connection,job,busy,setBusy,update,outdated,onOutdated}:{
  quick:boolean;consumed:()=>void;
  outdated:boolean;onOutdated:(value:boolean)=>void;
  engine?:EngineStatus;account:Account;plan:Plan;connection?:Connection;job?:Dispatch;busy:boolean;
  setBusy:(b:boolean)=>void;update:(jobs:Dispatch[])=>void;
}){
  const [copied,setCopied]=useState(false);
  const [bundle,setBundle]=useState<{dir:string;schedule:string}>();
  const [session,setSession]=useState("");
  const [choice,setChoice]=useState<"maitian"|"builtin">();
  const [schedule,setSchedule]=useState(false);
  const [timed,setTimed]=useState(!!plan.timed);
  const [covers,setCovers]=useState<CoverChanges>({});
  const [cropping,setCropping]=useState(false);
  const selected=Object.entries(covers).filter(([,data])=>!!data);
  const plugin=session?choice==="maitian":engine?.available&&choice!=="builtin";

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
          setSchedule(delay>7200000&&delay<14*86400000);
          setInspection({repeat:info.repeat});
        }
      }).catch(e=>{if(live)setInspection({error:(e as Error).message||"视频检查失败"})});
    return ()=>{live=false};
  },[account.id,plan.id,plan.filename,plan.version,plan.date,plan.time,job,onOutdated]);
  let captionError="";
  try{checkCaption(plan,platform)}catch(e){captionError=(e as Error).message}
  const blocked=!inspection||!!inspection.error||!!captionError;
  async function generate(){
    setError("");setBusy(true);setProgress("正在生成麦田发布工程…");
    try{
      const res=await fetch("/api/local/"+account.id+"?maitian",{method:"POST",headers:{"x-orbit":"desktop","Content-Type":"application/json"},body:JSON.stringify({id:plan.id,version:plan.version})});
      const result=await res.json();
      if(!res.ok)throw Error(result.error);
      setBundle(result);update(result.jobs);
    }catch(e){setError((e as Error).message)}
    finally{setBusy(false);setProgress("")}
  }
  async function send(step:"prepare"|"transfer"|"reset"|"done"){
    const extra=step==="prepare"?{revision:connection?.revision,engine:plugin?"maitian":"builtin",timed:!!plugin&&timed}:
      step==="transfer"?{key:session,timed:!!plugin&&timed}:{};
    const meta=JSON.stringify({action:step,id:plan.id,version:plan.version,confirmed:true,...extra});
    const headers:Record<string,string>={"x-orbit":"desktop","x-orbit-build":process.env.NEXT_PUBLIC_ORBIT_BUILD||""};
    let body:FormData|string=meta;
    if((step==="prepare"||step==="transfer")&&plugin&&selected.length){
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
        setChoice(data.engine);
        setSession(data.key);
        return;
      }
      setBundle(undefined);update(data.jobs);setSession("");setAction(undefined);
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
      &&(!plan.timed||plugin&&schedule)&&(!plan.coverKeys?.length||plugin))void run("prepare");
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
      <div><span>文案</span><strong data-warn={!!captionError}>{captionError||"标题和正文符合要求"}</strong></div>
      <div><span>登录</span><strong>{session?"需人工核对账号":connection?.handle?"上传前自动核对":"待登录"}</strong></div>
    </div>}
    {prepared?<>{action?<><p>{action==="done"?"已在平台亲自点击发布？此操作只更新本机记录。":"请先确认平台未发布、未定时，并已关闭原编辑页。重置只清除本机准备记录。"}</p>
      <div className="compose-actions"><button disabled={busy} onClick={()=>setAction(undefined)}>取消</button>
        <button disabled={busy} onClick={()=>run(action)}>{action==="done"?"确认标记已发布":job.state==="manual"?"确认恢复待发布":"确认重置"}</button></div></>:<>
      {job.state!=="manual"&&<button className="light-action" disabled={busy} onClick={()=>setAction("done")}><Check size={16}/>我已在平台发布</button>}
      <button className="reset-prepare" disabled={busy} onClick={()=>setAction("reset")}>{job.state==="manual"?"误标完成？恢复待发布":"未发布，重置记录"}</button></>}</>:
    job?.state==="preparing"?<p>填写中，请保留平台窗口，不要切换账号。</p>:
    !connection?.handle?<><p>请先登记账号，登录完成后关闭登录窗口。</p><ConnectAccount account={account}/></>:
    <>{!session&&engine?.available&&<div className="engine-switch" role="group" aria-label="填写方式">
        <button aria-pressed={!!plugin} disabled={busy} onClick={()=>{setChoice("maitian");setError("")}}>麦田助手</button>
        <button aria-pressed={!plugin} disabled={busy} onClick={()=>{setChoice("builtin");setError("")}}>星舰内置</button>
      </div>}
      {session&&<p role="alert">平台没有显示账号 ID。请先核对专用窗口是 {connection.handle}，再继续上传。</p>}
      {!plugin&&(plan.coverKeys?.length||plan.timed)?<p role="alert">内置填写仅上传视频和文案。封面或定时请选麦田助手，或到平台手动设置。</p>:null}
      {plugin&&<>
        <details className="mt-export">
          <summary>{plan.coverKeys?.length?"沿用计划封面 · "+plan.coverKeys.length+" 张，可临时替换":"添加封面"} {selected.length?" · 已选 "+selected.length+" 张":plan.coverKeys?.length?"":"（可选）"}</summary>
          <PlanCovers temporary disabled={busy} plan={plan} red={platform==="小红书"} changes={covers} onChange={setCovers} onLoading={setCropping}/>
        </details>
        {schedule?<label className="verify-account"><input type="checkbox" disabled={busy} checked={timed} onChange={e=>{setTimed(e.target.checked)}}/>填写定时　{plan.date} {plan.time} 北京时间</label>:
          <><p>计划时间不在 2 小时至 14 天内，定时请在平台设置。</p>{timed&&<button className="quiet-action" onClick={()=>setTimed(false)}>本次不填写定时</button>}</>}
      </>}
      <p>自动打开发布页，上传视频，填写标题、正文和话题。最后由你点击发布。</p>
      <button className="light-action" disabled={blocked||busy||cropping||!!plugin&&timed&&!schedule} onClick={()=>run("prepare")}><Upload size={16}/>{session?"账号正确，继续上传并填写":"上传到"+platform+"并自动填写"}</button></>}
    {(!prepared||job?.state==="exported")&&!session&&job?.state!=="preparing"&&<details className="mt-export"><summary>导出到麦田工作台</summary>
      <p>生成单平台工程，在麦田中选择下方目录。请先核对插件当前登录账号，避免两边重复上传。</p>
      {bundle?<><input readOnly aria-label="麦田工程目录" value={bundle.dir} onFocus={e=>e.currentTarget.select()}/>
        <p>{bundle.schedule?"工程含定时，请确认平台时间。":"未附加定时，请在平台选择发布时间。"}</p>
        <button className="quiet-action" onClick={()=>navigator.clipboard.writeText(bundle.dir).then(()=>setCopied(true)).catch(()=>setError("请选择路径手动复制"))}>{copied?"已复制目录":"复制工程目录"}</button></>:
      <button className="quiet-action" disabled={busy||(!prepared&&blocked)} onClick={generate}>{job?.state==="exported"?"查看原工程目录":"生成麦田工程"}</button>}
    </details>}
    {busy&&progress&&<p role="status">{progress}</p>}
    {error&&<div className="error-text" role="alert">{error}</div>}
  </div>;
}

"use client";
import {slotLabel} from "@/lib/accounts";

import { useEffect, useRef, useState } from "react";
import { Archive,ArchiveRestore,Pencil,CalendarDays, Check, ChevronRight, Clipboard, CloudUpload, Download, FileVideo, FolderOpen, Plus, Trash2, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import type { Draft } from "@/lib/content";
import type {Account} from "@/lib/accounts";
import type {Plan} from "@/lib/local-report";
import type {Report} from "@/lib/douyin-snapshot";
import {BrandIcon} from "./planet";

import {ManualPublish} from "./manual-publish";
import {CaptionPreview,PublishCaption} from "./publish-caption";
import {splitCaption} from "@/lib/topics";
import {OpenCenter} from "./connect-account";
import type {Connection} from "@/lib/connections";
import {PlanExecution} from "./plan-execution";
import {coverUrl,PlanCovers,SavedCovers,type CoverChanges} from "./plan-covers";
import {QueueSettings} from "./queue-settings";
import {canRemovePlan} from "@/lib/plan-actions";
import type {Dispatch} from "@/lib/delivery";
const labels={exported:"历史已导出",preparing:"准备中",ready:"待你发布",partial:"待补全",manual:"已手动发布",queued:"已排期",sending:"提交中",sent:"已提交",failed:"未提交",unknown:"待核实"};
type Entry={date:string;time:string;title:string};
type Hidden=Entry & {id:string;version:number;state:string};
const completed=(state?:string)=>state==="manual"||state==="sent";
type LocalPlan = Plan & {file?:File;coverChanges?:CoverChanges};
type Row = Entry & {plan?: LocalPlan};
function beijing(d=new Date()){
  return new Date(d.getTime()+8*3600000).toISOString().slice(0,16);
}
function table<T>(mode:IDBTransactionMode, action:(table:IDBObjectStore)=>IDBRequest<T>){
  return new Promise<T>((resolve,reject)=>{
    const request=indexedDB.open("orbit-publishing",1);
    request.onupgradeneeded=()=>{
      const db=request.result;
      db.createObjectStore("plans",{keyPath:"id"}).createIndex("account","accountId");
    };
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
      const db=request.result,tx=db.transaction("plans",mode);
      try {
        const result=action(tx.objectStore("plans"));
        tx.oncomplete=()=>resolve(result.result);
        tx.onabort=()=>reject(tx.error);
      }catch(error){reject(error)}
      finally{db.close()}
    };
  });
}

const endpoint=(id:string)=>"/api/local/"+id;
async function sendPlan(plan:LocalPlan,migration=false,revision?:string,repeat=false){
  const {accountId,file,...rest}=plan;
  const meta=new Blob([JSON.stringify({...rest,filename:file?.name??rest.filename,migration})]);
  const res=await fetch(endpoint(accountId),{method:"POST",headers:{"x-orbit":"desktop","x-meta-length":String(meta.size),...(file?{"x-video-present":"1"}:{}),...(repeat?{"x-repeat-draft":"confirmed"}:{}),...(revision!=null?{"x-account-revision":revision}:{})},body:file?new Blob([meta,file]):meta});
  const result=await res.json();
  if(!res.ok)throw Error(result.error);
  return result.plan as Plan;
}
async function readLocal(slot:string){
  const res=await fetch(endpoint(slot),{cache:"no-store"});
  if(!res.ok)throw Error("本机服务连接失败");
  return (await res.json()) as {release?:string;plans:Plan[];hidden?:Hidden[];jobs:Dispatch[];connection:Connection};
}
async function migrate(slot:string){
  if(!window.indexedDB||localStorage.getItem("orbit-migrated:"+slot))return;
  const legacy=await table<LocalPlan[]>("readonly",t=>t.index("account").getAll(slot));
  for(const plan of legacy)await sendPlan(plan,true);
  localStorage.setItem("orbit-migrated:"+slot,"1");
}
function Preview({file,plan}:{file?:File;plan?:Plan}){
  const video=useRef<HTMLVideoElement>(null);
  const link=useRef<HTMLAnchorElement>(null);
  useEffect(()=>{
    const url=file?URL.createObjectURL(file):endpoint(plan!.accountId)+"?video="+plan!.id+"&v="+plan!.version;
    video.current!.src=url;
    link.current!.href=url;
    return ()=>{if(file)URL.revokeObjectURL(url)};
  },[file,plan]);
  const name=file?.name??plan?.filename;
  return <div className="clip-preview"><video controls playsInline preload="metadata" ref={video}/><a ref={link} download={name}><Download size={15}/>{name}</a></div>
}

export function PublishDesk({account,report,full,go,openNew,nickname}:{account:Account;report?:Report|null;full:boolean;go:()=>void;openNew:number;nickname?:string}) {
  const params=useSearchParams();
  const draftId=full?params.get("draft"):null;
  const revisionId=params.get("revision");
  const [prefill,setPrefill]=useState<{title:string;body:string}>();
  const [jobs,setJobs]=useState<Dispatch[]>([]);
  const [outdated,setOutdated]=useState(false);
  const [offline,setOffline]=useState(false);
  const [link,setLink]=useState<Connection>();
  const readGeneration=useRef(0);
  const currentRevision=useRef<string|undefined>(undefined);
  const editRevision=useRef<string|undefined>(undefined);
  const [plans,setPlans]=useState<LocalPlan[]>([]);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [when,setWhen]=useState("");
  const [binOpen,setBinOpen]=useState(false);
  const [now,setNow]=useState("");
  const [row,setRow]=useState<Row>();
  const [executing,setExecuting]=useState(false);
  const [quick,setQuick]=useState<string>();
  const [coverChanges,setCoverChanges]=useState<CoverChanges>({});
  const [reading,setReading]=useState(false);
  const [editing,setEditing]=useState(false);
  const [keep,setKeep]=useState(false);
  const [file,setFile]=useState<File>();
  const [copied,setCopied]=useState(false);
  const [repeat,setRepeat]=useState(false);
  const bin=useRef<HTMLDialogElement>(null);
  const [hidden,setHidden]=useState<Hidden[]>([]);
  const [highlight,point]=useState("");
  const [feedback,notify]=useState("");
  const [deletion,setDeletion]=useState<{plan:Entry & {id:string;version?:number};state:string;revision:string;action:"remove"|"restore"|"purge"}>();
  const [deleteError,setDeleteError]=useState("");
  const confirmation=useRef<HTMLDialogElement>(null);
  const folders=useRef<HTMLDialogElement>(null);
  const [configuring,setConfiguring]=useState(false);
  const modal=useRef<HTMLDialogElement>(null);
  const [opened,setOpened]=useState(false);
  useEffect(()=>{
    let live=true;
    function refresh(){
      const generation=++readGeneration.current;
      setNow(beijing());
      readLocal(account.id).then(result=>{
        if(!live||generation!==readGeneration.current)return;
        setOffline(false);
        if(result.release&&result.release!==process.env.NEXT_PUBLIC_ORBIT_BUILD)setOutdated(true);
        currentRevision.current=result.connection.revision;
        setPlans(result.plans);setHidden(result.hidden??[]);
        setJobs(result.jobs);
        setLink(result.connection);
      })
        .catch(()=>{if(live&&generation===readGeneration.current)setOffline(true)});
    }
    void migrate(account.id).catch(()=>{if(live)setError("旧浏览器计划未迁移，原记录已保留。")}).finally(refresh);
    const timer=setInterval(refresh,10000);
    window.addEventListener("focus",refresh);window.addEventListener("orbit-connection",refresh);
    return ()=>{live=false;clearInterval(timer);window.removeEventListener("focus",refresh);window.removeEventListener("orbit-connection",refresh)};
  },[account.id]);
  function show(r?:Row,edit=false,execute=false,upload=false) {
    notify("");setExecuting(execute);setQuick(upload?currentRevision.current:undefined);
    setCoverChanges({});setReading(false);
    editRevision.current=currentRevision.current;
    setRepeat(false);setPrefill(undefined);
    setWhen(r?r.date+"T"+r.time:beijing(new Date(Date.now()+3600000)));
    setRow(r);setEditing(edit||!r);setFile(undefined);setKeep(!!r?.plan?.filename);setError("");setCopied(false);
    setOpened(true);modal.current?.showModal();
  }
  useEffect(()=>{
    if(!openNew)return;
    const start=requestAnimationFrame(()=>show());
    return ()=>cancelAnimationFrame(start);
  },[openNew]);
  useEffect(()=>{
    if(!draftId||!revisionId)return;
    let active=true;
    async function prepare(id:string){
      try {
        const res=await fetch("/api/drafts/"+encodeURIComponent(id),{cache:"no-store"});
        if(!res.ok)throw Error();
        const {draft}:{draft:Draft}=await res.json();
        const latest=draft.revisions.at(-1);
        if(draft.input.accountId!==account.id||!latest?.approvedAt||latest.id!==revisionId)throw Error();
        if(active){
          show();
          setPrefill({title:latest.title,body:[latest.hook,latest.body,latest.action].join("\n\n")});
        }
      }catch{if(active)setError("请从当前账号重新打开已审核的最新稿件。")}
      finally{if(active)window.history.replaceState(null,"",window.location.pathname)}
    }
    void prepare(draftId);
    return ()=>{active=false};
  },[account.id,draftId,revisionId]);
  const entries:Row[]=[...plans.map(plan=>({...plan,plan})).sort((a,b)=>{
    const finished=(id:string)=>Number(jobs.some(j=>j.id===id&&["manual","sent"].includes(j.state)));
    return finished(a.id)-finished(b.id)||(a.date+a.time).localeCompare(b.date+b.time)||a.title.localeCompare(b.title,"zh-CN")||a.id.localeCompare(b.id);
  }),
    ...(report?.scheduled ?? []).slice().sort((a,b)=>{
      const t=a.date+"T"+a.time,u=b.date+"T"+b.time;
      if(t<=now && u<=now)return u.localeCompare(t);
      if((t<=now)!==(u<=now))return t<=now?1:-1;
      return t.localeCompare(u);
    })];
  const clash=editing&&entries.find(e=>e.plan&&e.plan.id!==row?.plan?.id&&e.date+"T"+e.time===when&&!completed(jobs.find(j=>j.id===e.plan?.id)?.state));
  const status=(r:Row)=>{
    const job=r.plan&&jobs.find(j=>j.id===r.plan?.id);
    if(job)return labels[job.state];
    const passed=now && r.date+"T"+r.time<=now;

    return r.plan ? (passed?"待发布":"本机计划") : (passed?"待核实":"定时快照");
  };
  async function save(e:React.FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(busy||reading)return;
    const data=new FormData(e.currentTarget);
    const [date,time]=String(data.get("when")).split("T");
    const title=String(data.get("title")).trim();
    if(title.length>120){setError("标题超过 120 字，请缩短文件名带入的标题。");return}
    if(!title){setError("请填写标题。");return}
    if(!date||!time||(date+"T"+time<=beijing()&&!(row?.plan&&date===row.date&&time===row.time))){setError("请选择未来的北京时间。");return}
    let body=String(data.get("body")).trim();
    if(account.platform==="小红书"&&!splitCaption(body).body)body=[title,body].filter(Boolean).join("\n");
    if(body.length>6500||account.platform==="抖音"&&splitCaption(body).topics.length>5)return;
    const plan:LocalPlan={coverChanges,timed:data.has("timed"),accountId:account.id,id:row?.plan?.id??crypto.randomUUID(),title,body,date,time,file,filename:keep?row?.plan?.filename:undefined,version:row?.plan?.version};
    setBusy(true);setError("");
    try{
      const saved=await sendPlan(plan,false,editRevision.current,repeat);
      readGeneration.current++;
      notify(row?"修改已同步到队列":"已加入队列，尚未上传");
      setPlans(old=>[saved,...old.filter(p=>p.id!==plan.id)]);
      modal.current?.close();
    }catch(e){setError((e as Error).message||"保存失败，请检查本机空间。")}
    finally{setBusy(false)}
  }
  function askRemove(plan:Plan|Hidden,state="",action:"remove"|"restore"|"purge"="remove"){
    setDeleteError("");
    setDeletion({plan,state,action,revision:currentRevision.current??""});
    confirmation.current?.showModal();
  }
  async function remove(){
    if(!deletion||busy)return;
    const {plan,state,revision,action}=deletion;
    const query=new URLSearchParams({remove:plan.id,version:String(plan.version),state,move:action});
    setBusy(true);setDeleteError("");
    try{
      const res=await fetch(endpoint(account.id)+"?"+query,{method:"POST",headers:{"x-orbit":"desktop","x-account-revision":revision}});
      if(!res.ok){
        const result=await res.json();
        setDeleteError(result.error||"删除失败，请刷新后重试。");
        return;
      }
      readGeneration.current++;
      const result=await res.json();
      setPlans(old=>result.plans??old.filter(p=>p.id!==plan.id));
      setJobs(old=>result.jobs??old.filter(j=>j.id!==plan.id));
      setHidden(result.hidden??[]);
      point("");
      notify(action==="restore"?(completed(state)?"已恢复完成记录":"已恢复计划，未触发上传"):action==="purge"?"已彻底删除本机副本":completed(state)?"已归档，进度已更新":"已移至回收站，队列已同步");
      if(action!=="purge"||!result.hidden?.length)bin.current?.close();
      confirmation.current?.close();
      modal.current?.close();
    }catch{setDeleteError("未收到本机服务的确认，请刷新后核对。")}
    finally{setBusy(false)}
  }

  const archiving=completed(deletion?.state);
  const restoring=deletion?.action==="restore",purging=deletion?.action==="purge";
  const verb=restoring?"恢复":purging?"彻底删除":archiving?"归档":"删除";
  const job=jobs.find(j=>j.id===row?.plan?.id);
  const locked=job&&job.state!=="failed";
  const repeated=error.includes("请确认另建草稿");
  const prompt="计划到时显示待发布。上传需你确认，最后在平台点发布。";
  async function order(action:"cancel"){
    if(!row?.plan)return;
    const base={action,id:row.plan.id,version:row.plan.version};
    setBusy(true);setError("");
    try{
      const res=await fetch(endpoint(account.id)+"?dispatch",{method:"POST",headers:{"x-orbit":"desktop","Content-Type":"application/json"},
        body:JSON.stringify(base)});
      const data=await res.json();
      if(!res.ok)throw Error(data.error||"保存失败，请重试。");
      setJobs(data.jobs);
    }catch(e){setError((e as Error).message)}
    finally{setBusy(false)}
  }
  return <><section className="flight-card publish-card" aria-label="发布计划">
    <div className="flight-heading"><h2><CalendarDays/>发布计划</h2>
      {full?<button className="light-action" onClick={()=>show()}><Plus size={16}/>新建发布</button>:<div className="plan-links"><button aria-label="添加发布计划" onClick={()=>show()}><Plus/>建计划</button><button onClick={go}>全部计划<ChevronRight/></button></div>}
    </div>
    <div className="desk-guide"><span>编辑内容与时间 · 保存后同步到队列</span>
      {!!hidden.length&&<button onClick={()=>{setBinOpen(true);bin.current?.showModal()}}><ArchiveRestore size={14}/>回收站与归档 {hidden.length}</button>}</div>
    {!entries.length?<button className="flight-empty" onClick={()=>show()}><Plus size={23}/>添加第一条发布计划</button>:
    <div className="agenda">{entries.map((entry,i)=>{
      const {plan}=entry;
      const state=plan&&jobs.find(j=>j.id===plan.id)?.state;
      const removable=plan&&(canRemovePlan(state)||completed(state));
      const editable=plan&&(!state||state==="failed");
      const tags=plan?splitCaption(plan.body).topics.slice(0,3).map(t=>"#"+t).join("  "):"";
      const cover=plan?.coverKeys?.[0];
      return <div className="agenda-row" key={plan?.id??i} data-paired={!!plan&&highlight===plan.id}
        onMouseEnter={()=>point(plan?.id??"")} onMouseLeave={()=>point("")} onFocus={()=>point(plan?.id??"")} onBlur={()=>point("")}>
      <button className="agenda-open" onClick={()=>show(entry)}>
        <time dateTime={entry.date+"T"+entry.time+"+08:00"}><b>{entry.date.slice(5).replace("-","/")}</b> {entry.time}</time>
        <span className="event-identity">
          {cover&&plan&&<span className="agenda-cover" data-aspect={cover} style={{backgroundImage:"url("+coverUrl(plan,cover)+")"}}/>}
          <span className="event-copy"><span className="event-title">{entry.title.split("#")[0].trim()||entry.title}</span>
            {tags&&<small>{tags}</small>}</span>
        </span>
        <span className={"event-state "+(status(entry)==="待发布"?"due":status(entry)==="待核实"?"past":"")}><i/>{status(entry)}</span>
        {!removable&&<ChevronRight size={15}/>}
      </button>
      {editable&&<button className="agenda-edit" aria-label={"编辑计划 "+plan.title} title="编辑计划" disabled={offline||outdated} onClick={()=>show(entry,true)}><Pencil size={15}/></button>}
      {removable&&<button className="agenda-delete" aria-label={(completed(state)?"归档记录 ":"删除计划 ")+plan.title} disabled={offline||outdated}
        title={completed(state)?"归档完成记录，可恢复":"移至回收站，可恢复"} onClick={()=>askRemove(plan,state)}>
        {completed(state)?<><Archive size={14}/>归档</>:<><Trash2 size={14}/>删除</>}
      </button>}
      </div>;
    })}</div>}
    {feedback&&<p className="desk-feedback" role="status"><Check size={14}/>{feedback}<button aria-label="关闭提示" onClick={()=>notify("")}><X size={14}/></button></p>}
    {full&&<p className="flight-note">北京时间 · {prompt}{!!report?.scheduled?.length&&" 抖音排期来自 "+report.capturedAt.slice(0,10)+" 的快照，过期记录请在后台核实。"}</p>}
    {offline&&!opened&&<p className="error-text" role="alert">无法读取计划，正在重新连接本机服务…</p>}
    {outdated&&!opened&&<button className="quiet-action" onClick={()=>window.location.reload()}>工作台已更新，点击刷新</button>}
    {error&&!opened&&<p className="error-text" role="alert">{error}</p>}
    <dialog onClose={event=>{
      // React also delivers close events from the nested cover crop dialog.
      if(event.target!==event.currentTarget||event.currentTarget.open)return;
      setOpened(false);
      setQuick(undefined);
      setExecuting(false);
      setEditing(false);
      setRow(undefined);
      setError("");
      setFile(undefined);
      setCoverChanges({});
      setReading(false);
    }} className={"compose"+(executing&&row?.plan?.filename?" inspect-dialog":"")} ref={modal} onCancel={e=>{if(e.target===e.currentTarget&&(busy||reading))e.preventDefault()}} aria-label={editing?"新建或修改发布计划":"计划详情"}>
      <div className="flight-heading"><h2>{editing?(row?"编辑计划":"新建发布"):executing?"发布检查":row?.plan?"计划详情":"抖音排期快照"}</h2><button aria-label="关闭" disabled={busy||reading} onClick={()=>modal.current?.close()}><X/></button></div>
      <div className="compose-owner"><BrandIcon platform={account.platform}/>{account.name} · {slotLabel(account)}{nickname&&" · "+nickname}</div>
      {editing?<form onSubmit={save} key={(row?.plan?.id??"create")+openNew}>
        {file||keep?<><Preview file={file} plan={row?.plan}/><button type="button" className="remove-file" onClick={()=>{setKeep(false);setFile(undefined);setError("");setRepeat(false)}}>移除视频</button></>:<label className="upload-zone">
          <CloudUpload size={24}/>选择视频 <small>MP4 / MOV / WebM，可稍后添加</small>
          <input type="file" aria-label="选择视频" accept="video/mp4,video/quicktime,video/webm" onChange={e=>{
            const next=e.target.files?.[0]; if(!next)return;
            if(!/\.(mp4|mov|webm)$/i.test(next.name)){setError("请选择 MP4、MOV 或 WebM 视频。");return}
            if(!next.size||next.size>2*1024**3){setError("请选择非空且不超过 2 GB 的视频。");e.target.value="";return}
            setRepeat(false);setFile(next);setError("");
          }}/>
        </label>}
        {!row&&<button type="button" className="folder-settings" onClick={()=>{setConfiguring(true);folders.current?.showModal()}}><FolderOpen size={16}/>自动读取文件夹<ChevronRight size={15}/></button>}
        <PublishCaption red={account.platform==="小红书"} filename={prefill?.title?undefined:file?.name} key={prefill?.title??row?.plan?.id??"new"} title={row?.title??prefill?.title??""}
          caption={row?.plan?.body??prefill?.body??""} douyin={account.platform==="抖音"}
          history={plans.filter(p=>p.accountId===account.id&&p.id!==row?.plan?.id)}/>
        <PlanCovers red={account.platform==="小红书"} plan={row?.plan} changes={coverChanges} onChange={setCoverChanges} onLoading={setReading}/>
        <label>计划时间（北京时间）<input type="datetime-local" name="when" required value={when} onChange={e=>setWhen(e.target.value)}/></label>
        {clash&&<p role="status" className="plan-clash">同一时间已有《{clash.title}》。可以调整时间，或保留两条计划。</p>}
        <label className="verify-account"><input type="checkbox" name="timed" defaultChecked={row?!!row.plan?.timed:true}/>上传时同步平台定时（以平台允许的时间为准）</label>
        <p className="flight-note">取消勾选后，计划时间仅用于本机提醒。保存只加入队列，上传后由你在平台确认。</p>
        {repeated&&<label className="verify-account"><input type="checkbox" checked={repeat} onChange={e=>setRepeat(e.target.checked)}/>保留原发布记录，确认另建草稿</label>}
        <button className="light-action" disabled={reading||busy||(repeated&&!repeat)}><FileVideo size={16}/>{busy?"保存中…":"保存本机计划"}</button>
      </form>:row&&<div className="plan-detail">
        <div className="plan-material">
        <p>{row.date}　{row.time} 北京时间 · {status(row)}</p>
        <h3>{row.title}</h3>{row.plan?.filename&&<Preview plan={row.plan}/>}
        {row.plan&&<SavedCovers plan={row.plan}/>}
        {row.plan&&<CaptionPreview caption={row.plan.body}/>}
        {executing&&row.plan&&job&&["partial","ready","exported"].includes(job.state)&&<details className="extra-topics">
          <summary>补充话题</summary>
          <PublishCaption copyOnly title={row.plan.title} caption={row.plan.body} douyin={account.platform==="抖音"}
            history={plans.filter(p=>p.accountId===account.id&&p.id!==row.plan?.id)}/>
        </details>}
        {row.plan&&job?.note&&<p role="status">{job.note}</p>}
        {executing&&row.plan&&job?.state==="queued"&&<button className="quiet-action" disabled={busy} onClick={()=>order("cancel")}>取消定时提交</button>}
        </div>
        {(executing||job?.state==="manual")&&row.plan&&<ManualPublish editTitle={locked||offline||outdated?undefined:title=>{
          show({...row,title},true);
          requestAnimationFrame(()=>modal.current?.querySelector<HTMLInputElement>('input[name="title"]')?.focus());
        }} quick={!!quick&&quick===link?.revision} consumed={()=>setQuick(undefined)} outdated={outdated} onOutdated={setOutdated} key={row.plan.id+"-"+row.plan.version+"-"+(link?.revision??"")+"-"+(job?.state??"")} account={account} plan={row.plan} connection={link} job={job} busy={busy} setBusy={setBusy} update={next=>{
          readGeneration.current++;
          setJobs(next);
          if(next.some(j=>j.id===row.plan?.id&&j.state==="manual")){notify("已标记完成，可在详情中撤销误标");modal.current?.close()}
          else if(job&&!next.some(j=>j.id===row.plan?.id)){notify("已恢复待发布，未重新上传");modal.current?.close()}
        }}/>}
        {row.plan&&!row.plan.filename&&<p>请编辑计划并添加视频后再准备发布。</p>}
        {!row.plan&&<p className="flight-note">{"来自 "+report?.capturedAt.slice(0,10)+" 的后台排期。实际发布结果请到抖音核对。"}</p>}
        <div className="compose-actions">
          <button onClick={async()=>{try{await navigator.clipboard.writeText([row.title,row.plan?.body].filter(Boolean).join("\n"));setCopied(true)}catch{setError("复制失败，请手动选取文案。")}}}>{copied?<Check size={15}/>:<Clipboard size={15}/>}{copied?"已复制":"复制文案"}</button>
          {!row.plan&&<OpenCenter account={account} label={"仅查看"+account.platform+"后台"}/>}
        </div>
        {row.plan&&completed(job?.state)&&<button className="quiet-action" disabled={busy||outdated} onClick={()=>askRemove(row.plan!,job?.state)}><Archive size={15}/>归档完成记录</button>}
        {row.plan&&!canRemovePlan(job?.state)&&!completed(job?.state)&&<p className="flight-note">请先核实发布状态。处理期间无法编辑或删除。</p>}
        {row.plan&&canRemovePlan(job?.state)&&!quick&&<div className="compose-actions">
          {!locked&&<button disabled={busy||offline||outdated} onClick={()=>show(row,true)}>编辑计划</button>}
          <button className="error-text" disabled={busy||offline||outdated} onClick={()=>askRemove(row.plan!,job?.state)}><Trash2 size={15}/>删除计划</button>
        </div>}
      </div>}
      {error&&<p className="error-text" role="alert">{error}</p>}
    </dialog>
    <dialog className="compose plan-bin" onClose={()=>setBinOpen(false)} ref={bin} aria-label="回收站与归档">
      <div className="flight-heading"><h2>回收站与归档</h2><button aria-label="关闭" onClick={()=>bin.current?.close()}><X/></button></div>
      <div className="compose-owner"><BrandIcon platform={account.platform}/>{account.name} · {slotLabel(account)}　{nickname}</div>
      <p className="flight-note">恢复会保留原状态，不会自动上传。已完成的记录只归档，用于防止重复发布。</p>
      {binOpen&&hidden.map(p=><div className="bin-entry" key={p.id}>
        <div><b>{p.title}</b><small>{p.date} {p.time} · {completed(p.state)?"已归档":"已删除"}</small></div>
        <button disabled={busy||offline||outdated} onClick={()=>askRemove(p,p.state,"restore")}>恢复</button>
        {!completed(p.state)&&<button className="error-text" disabled={busy||offline||outdated} onClick={()=>askRemove(p,p.state,"purge")}>彻底删除</button>}
      </div>)}
    </dialog>
    <dialog ref={confirmation} className="compose plan-deletion" aria-label={verb+"计划"} onClose={()=>setDeletion(undefined)} onCancel={e=>{if(busy)e.preventDefault()}}>
      <div className="flight-heading"><h2>{restoring?<ArchiveRestore/>:archiving?<Archive/>:<Trash2/>}{verb}这条{archiving?"完成记录":"计划"}？</h2></div>
      <div className="compose-owner"><BrandIcon platform={account.platform}/>{account.name} · {slotLabel(account)}{nickname&&" · "+nickname}</div>
      {deletion&&<div className="deletion-summary"><strong>{deletion.plan.title}</strong><time>{deletion.plan.date}　{deletion.plan.time}</time></div>}
      <p className="flight-note">{restoring?(archiving?"恢复到已完成，不会重新排队。":"恢复到计划和队列，不会触发上传。请先检查平台是否已有草稿。"):purging?"永久删除本机计划、封面及对应的视频副本，无法撤销。原视频和平台内容不受影响。":archiving?"从两栏移除并更新统计。可在「回收站与归档」恢复，不影响平台作品。":"同时从计划和队列移除，可在回收站恢复。原视频、平台草稿和定时发布不受影响。"}</p>
      {deleteError&&<p className="error-text" role="alert">{deleteError}</p>}
      <div className="compose-actions">
        <button disabled={busy} onClick={()=>confirmation.current?.close()}>取消</button>
        <button disabled={busy||offline||outdated} className={restoring||archiving?"":"confirm-remove"} onClick={remove}>{busy?"处理中…":"确认"+verb}</button>
      </div>
    </dialog>
    <dialog ref={folders} className="compose local-settings" aria-label="自动读取文件夹" onClose={()=>setConfiguring(false)}>
      <div className="flight-heading"><h2><FolderOpen/>自动读取文件夹</h2><button aria-label="关闭" onClick={()=>folders.current?.close()}><X/></button></div>
      <div className="compose-owner"><BrandIcon platform={account.platform}/>{account.name} · {slotLabel(account)}</div>
      {configuring&&<QueueSettings account={account}/>}
    </dialog>
  </section>
    <div className="queue-column">
    <PlanExecution highlight={highlight} point={point} plans={entries.flatMap(r=>r.plan?[r.plan]:[])} jobs={jobs} account={account} offline={offline} outdated={outdated}
      connected={!!link?.handle}
      onOpen={(p,mode)=>show({...p,plan:p},mode==="edit",mode!=="edit",mode==="upload")}/>
    </div>
  </>;
}

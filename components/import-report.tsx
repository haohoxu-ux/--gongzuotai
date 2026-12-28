"use client";
import {slotLabel} from "@/lib/accounts";
import { useState, useRef } from "react";
import { Download, FileUp, X } from "lucide-react";
import type { Account } from "@/lib/accounts";
import { analyze, columns, type LocalReport, type Work } from "@/lib/local-report";
import { formatCount, localTime } from "./common";
import { WorkStats } from "./douyin-data";

import {BrandIcon} from "./planet";

export function ReportImport({account,nickname,onReport}:{account:Account;nickname?:string;onReport:(r:LocalReport)=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [open,setOpen]=useState(false);
  return <>
    <button className="report-trigger" onClick={()=>{setOpen(true);dialog.current?.showModal()}}>导入报表</button>
    <dialog ref={dialog} className="compose local-settings" aria-label="导入报表" onClose={()=>setOpen(false)}>
      <div className="flight-heading"><h2>导入报表</h2><button aria-label="关闭" onClick={()=>dialog.current?.close()}><X/></button></div>
      <div className="compose-owner"><BrandIcon platform={account.platform}/>{account.name} · {slotLabel(account)} {nickname}</div>
      <div className="plan-detail">
        {open&&<ImportReport account={account} onDone={r=>{onReport(r);dialog.current?.close()}}/>}
        <p>「未读私信」是账号总数，填在第一行即可。旧报表仍可导入。每日回传可在「作品复盘」设置。</p>
      </div>
    </dialog>
  </>;
}
export function ImportReport({account,onDone}:{account:Account;onDone:(report:LocalReport)=>void}){
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [file,setFile]=useState<File>();
  const csv="\uFEFF"+[...columns,"未读私信"].join(",")+"\r\n";
  async function submit(){
    if(!file)return;
    setBusy(true);setError("");
    try{
      const res=await fetch("/api/local/"+account.id+"?report",{method:"POST",headers:{"x-orbit":"desktop"},body:file});
      const result=await res.json();
      if(!res.ok)throw Error(result.error);
      setFile(undefined);onDone(result.report);
    }catch(e){setError((e as Error).message)}
    finally{setBusy(false)}
  }
  return <div className="file-report">
    <p>作品报表 · UTF-8 CSV</p>
    <div className="compose-actions">
      <a href={"data:text/csv;charset=utf-8,"+encodeURIComponent(csv)} download={account.name+"-"+slotLabel(account)+"-模板.csv"}><Download size={15}/>下载模板</a>
      <label><FileUp size={15}/>选择报表<input className="sr-only" type="file" aria-label="选择报表" accept=".csv,.json" onChange={e=>{setFile(e.target.files?.[0]);setError("")}}/></label>
    </div>
    {file&&<><p className="flight-note">{file.name} · 导入后替换当前账号的本机分析报表，保留原始抖音快照。</p><button className="light-action" onClick={submit} disabled={busy}>确认导入到{account.name} · {slotLabel(account)}</button></>}
    {error&&<p role="alert" className="error-text">{error}</p>}
  </div>
}

export function Insights({works,change}:{works:Work[];change?:LocalReport["change"]}){
  const stats=analyze(works);
  return <div className="flight-card insights">
    <h2>自动分析</h2>
    <p>{stats.known} 条作品有播放数据，{stats.missing} 条缺失。{stats.median!=null&&"播放中位数 "+formatCount(stats.median)+"。"}{stats.high!=null&&stats.high+" 条播放量达到中位数的 2 倍或以上。"}</p>
    {stats.top&&<p>播放最高　{stats.top.title.split("#")[0]||stats.top.title} · {formatCount(stats.top.views!)}</p>}
    <p>互动率 {stats.rate}　按 {stats.complete} 条指标完整的作品计算，点赞、评论、分享和收藏总和除以播放量。</p>
    {change&&<p>{change.matched?"与上次报表匹配 "+change.matched+" 条，累计播放变化 "+(change.views>0?"+":"")+formatCount(change.views):"两次报表没有可比较的作品。"}</p>}
  </div>
}

export function ImportedReview({report}:{report:LocalReport}){
  return <div className="dy-review">
    <p className="flight-note">{report.nickname} · {report.handle}　{localTime(report.imported)} 导入</p>
    <Insights works={report.works} change={report.change}/>
    <WorkStats report={report}/>
  </div>
}

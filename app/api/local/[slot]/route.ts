import {snapshot,askPilot} from "@/lib/copilot";
import { createReadStream } from "node:fs";
import { open, stat, unlink } from "node:fs/promises";
import { Readable } from "node:stream";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { fingerprint,validateVideo } from "@/lib/video";
import {insights} from "@/lib/local-insights";
import {monitor} from "@/lib/monitor";
import {saveWeekly,weeklyView,reportKey} from "@/lib/weekly";
import {exportWeek} from "@/lib/weekly-export";
import {recordInbox,teamData} from "@/lib/team-data";
import { hiddenPlans,relocatePlan,coverSource,savedCover,duplicate,indexLegacyClips,database,commitPlan, getPlan, listPlans, mediaPath, planSchema, readReport, removePlan, saveReport, slotOf } from "@/lib/desktop-store";
import { parseReport, compare } from "@/lib/local-report";
import { addFromInbox,configure,readRules,scanState } from "@/lib/inbox";
import { loadDouyin } from "@/lib/douyin-store";

import {connection,record,updateConnection} from "@/lib/connections";
import {daily,changeReturn,rememberReport} from "@/lib/daily";
import {refreshStudio,studioProfile} from "@/lib/studio-sync";
import {handoffInput} from "@/lib/publish-extras";
import {discardHandoff,handoff} from "@/lib/handoff";
import {dispatchList,orderDispatch} from "@/lib/delivery";

export const runtime="nodejs";
const release=process.env.NEXT_PUBLIC_ORBIT_BUILD;
type Context={params:Promise<{slot:string}>};
const headers={"Cache-Control":"no-store","Cross-Origin-Resource-Policy":"same-origin","X-Content-Type-Options":"nosniff"};
const answer=(obj:unknown,status=200)=>Response.json(obj,{status,headers});
function allowed(request:Request){
  const host=request.headers.get("host");
  const origin=request.headers.get("origin");
  return !!host&&/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)&&
    (!origin||origin==="http://"+host)&&
    (request.method==="GET"||request.headers.get("x-orbit")==="desktop");
}
function failure(error:unknown){
  const msg=error instanceof Error?error.message:"";
  return answer({error:error instanceof z.ZodError?"文件不符合模板，请检查必填字段、日期和账号。":
    /^[\u4e00-\u9fa5]/.test(msg)?msg:"操作失败，请检查文件格式和本机存储空间。"},400);
}
async function discard(key?:string){
  if(key&&!database().prepare("SELECT 1 FROM plans WHERE media=?").get(key))await unlink(/* turbopackIgnore: true */ mediaPath(key)).catch(()=>{});
}
async function video(request:Request,slot:string,id:string){
  const row=getPlan(slot,z.uuid().parse(id));
  if(!row?.media||!row.plan.filename)return answer({error:"未找到视频"},404);
  const path=mediaPath(row.media);
  const {size}=await stat(/* turbopackIgnore: true */ path);
  const range=request.headers.get("range");
  const parts=range?.match(/^bytes=(\d*)-(\d*)$/);
  const suffix=parts&&!parts[1];
  const start=suffix?Math.max(0,size-Number(parts[2])):Number(parts?.[1]??0);
  const end=suffix?size-1:Math.min(Number(parts?.[2]||size-1),size-1);
  if((range&&!parts)||start>end||start>=size)return new Response(null,{status:416,headers:{"Content-Range":"bytes */"+size}});
  const ext=row.plan.filename.split(".").pop()?.toLowerCase();
  const stream=createReadStream(/* turbopackIgnore: true */ path,{start,end});
  const h=new Headers(headers);
  h.set("Content-Type",ext==="webm"?"video/webm":ext==="mov"?"video/quicktime":"video/mp4");
  h.set("Content-Disposition","inline; filename*=UTF-8''"+encodeURIComponent(row.plan.filename));
  h.set("Accept-Ranges","bytes");h.set("Content-Length",String(end-start+1));
  if(range)h.set("Content-Range","bytes "+start+"-"+end+"/"+size);
  return new Response(Readable.toWeb(stream) as ReadableStream,{status:range?206:200,headers:h});
}
export async function GET(request:Request,context:Context){
  if(!allowed(request))return answer({},403);
  try{
    const {slot}=await context.params;
    const params=new URL(request.url).searchParams;
    if(params.has("copilot"))return answer(snapshot(slot,params.get("plan")));
    if(slot==="weekly"){
      const key=params.has("from")||params.has("to")?reportKey(params.get("from")??"",params.get("to")??""):params.get("monday")??undefined;
      const week=weeklyView(key,(await loadDouyin()).douyin);
      if(!params.has("xlsx"))return answer(week);
      const file=exportWeek(week);
      return new Response(new Uint8Array(file.bytes),{headers:{...headers,
        "Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition":"attachment; filename*=UTF-8''"+encodeURIComponent(file.name)}});
    }
    if(params.has("monitor")){
      const range=params.has("from")||params.has("to")?{from:params.get("from")??"",to:params.get("to")??""}:undefined;
      return answer(monitor(slot,Number(params.get("monitor")),(await loadDouyin()).douyin,range));
    }
    if(slot==="team")return answer(teamData((await loadDouyin()).douyin));
    if(slot==="health")return answer({app:"orbit-local-v1"});
    const account=slotOf(slot);
    if(params.has("connection"))return answer(connection(slot,account.platform==="抖音"?(await loadDouyin()).targetId:""));
    if(params.has("daily"))return answer(daily(slot));
    if(params.has("scan"))return answer({state:scanState(account),settings:readRules()});
    if(params.has("inspect")){
      const current=getPlan(slot,z.uuid().parse(params.get("inspect")));
      if(!current?.media||!current.plan.filename)throw Error("请先添加视频。");
      await validateVideo(mediaPath(current.media),current.plan.filename);
      await indexLegacyClips();
      const digest=database().prepare("SELECT digest FROM clip_digests WHERE media=?").get(current.media)?.digest;
      if(!digest)throw Error("视频无法核验，请重新添加。");
      const previous=duplicate(slot,String(digest),current.plan.id);
      return answer({release,version:current.plan.version,repeat:!!previous});
    }
    if(params.has("cover")){
      const id=z.uuid().parse(params.get("cover"));
      const aspect=z.enum(["3x4","4x3"]).parse(params.get("aspect"));
      if(getPlan(slot,id)?.plan.version!==Number(params.get("v")))return answer({},404);
      if(params.has("original"))return answer(coverSource(slot,id,aspect));
      const image=savedCover(slot,id,aspect);
      if(!image)return answer({},404);
      return new Response(image.bytes,{headers:{...headers,"Content-Type":image.mime}});
    }
    if(params.has("video"))return await video(request,slot,params.get("video")!);
    if(params.has("report"))return answer({report:readReport(slot),profile:studioProfile(slot),handle:record(slot)?.handle||""});
    return answer({release,plans:listPlans(slot),hidden:hiddenPlans(slot),jobs:dispatchList(slot),connection:connection(slot,account.platform==="抖音"?(await loadDouyin()).targetId:"")});
  }catch(error){return failure(error)}
}

// A UTF-8 metadata prefix followed by an optional video stream, without loading the entire video into memory.
async function save(request:Request,slot:string){
  const revision=record(slot)?.revision;
  const editRevision=request.headers.get("x-account-revision");
  if(editRevision!==null&&editRevision!==(revision??""))throw Error("账号已切换，请重新打开当前账号的计划。");
  const length=Number(request.headers.get("x-meta-length"));
  if(!Number.isInteger(length)||length<2||length>28*1024**2||!request.body)throw Error("计划信息不完整");
  const reader=request.body.getReader(),head=Buffer.alloc(length);
  let offset=0,bytes=0,key:string|undefined,handle:Awaited<ReturnType<typeof open>>|undefined;
  try{
    while(true){
      const {value,done}=await reader.read();
      if(done)break;
      const prefix=Math.min(value.length,length-offset);
      if(prefix){head.set(value.subarray(0,prefix),offset);offset+=prefix}
      if(value.length>prefix){
        if(!handle){
          listPlans(slot);
          key=randomUUID();handle=await open(/* turbopackIgnore: true */ mediaPath(key),"wx");
        }
        bytes+=value.length-prefix;
        if(bytes>2*1024**3)throw Error("单条视频不能超过 2 GB");
        await handle.writeFile(value.subarray(prefix));
      }
    }
    await handle?.close();handle=undefined;
    const data=planSchema.parse(JSON.parse(head.toString("utf8")));
    if(key&&!data.filename)throw Error("请检查视频文件名");
    if(!key&&request.headers.has("x-video-present"))throw Error("视频文件为空，请重新选择。");
    let digest:string|undefined;
    if(key&&data.filename){
      await validateVideo(mediaPath(key),data.filename);
      await indexLegacyClips();
      digest=await fingerprint(mediaPath(key));
    }
    if(!data.migration&&Date.parse(data.date+"T"+data.time+":00+08:00")<=Date.now()){
      const before=getPlan(slot,data.id)?.plan;
      if(!before||before.date!==data.date||before.time!==data.time)throw Error("请选择未来的北京时间");
    }
    if(revision!==record(slot)?.revision)throw Error("账号已变化，请刷新后重新保存计划。");
    const result=commitPlan(slot,data,key,digest,request.headers.get("x-repeat-draft")==="confirmed");
    key=undefined;
    await discard(result.unused);
    return answer({plan:result.plan});
  }finally{
    reader.releaseLock();
    await handle?.close().catch(()=>{});
    await discard(key);
  }
}
export async function POST(request:Request,context:Context){
  if(!allowed(request))return answer({},403);
  try{
    const {slot}=await context.params;
    if(slot==="weekly"){
      if(Number(request.headers.get("content-length"))>3000000)throw Error("本次记录过大，请精简备注。");
      return answer(saveWeekly(await request.json()));
    }
    const account=slotOf(slot);
    const params=new URL(request.url).searchParams;
    if(params.has("copilot")){
      if(request.headers.get("sec-fetch-site")!=="same-origin"||Number(request.headers.get("content-length"))>24000)return answer({},403);
      return answer({answer:await askPilot(await request.json())});
    }
    if(params.has("insights")){
      if(request.headers.get("sec-fetch-site")!=="same-origin")return answer({},403);
      return answer({advice:await insights(await request.json())});
    }
    if(params.has("inbox-count")){
      recordInbox(slot,await request.json());
      return answer({ok:true});
    }
    if(params.has("studio")||params.has("connection")||params.has("dispatch")||params.has("handoff")||params.has("daily")){
      if(request.headers.get("origin")!=="http://"+request.headers.get("host")||request.headers.get("sec-fetch-site")!=="same-origin")return answer({},403);
      const pilot=account.platform==="抖音"?(await loadDouyin()).targetId:"";
      if(params.has("studio")){
        const ticket=z.uuid().optional().parse(request.headers.get("x-login-ticket")??undefined);
        const state=await refreshStudio(slot,pilot,ticket);
        return answer({...state,report:readReport(slot)});
      }
      if(params.has("connection"))return answer(await updateConnection(slot,await request.json(),pilot));
      if(params.has("daily")){
        const op=await request.json();
        const from=params.get("from");
        if(from!==null){
          const to=params.get("to")??"";
          const key=reportKey(from,to);
          if(op.action!=="studio")throw Error("仅支持读取创作者后台。");
          const row=weeklyView(key,(await loadDouyin()).douyin).rows.find(r=>r.slot===slot);
          if(!row?.capture?.revision||op.revision!==row.capture.revision)throw Error("账号已变化，请刷新后再抓取。");
          return answer(await changeReturn(slot,op,pilot,from,to));
        }
        return answer(await changeReturn(slot,op,pilot));
      }
      if(params.has("handoff")){
        if(!release||request.headers.get("x-orbit-build")!==release)
          return answer({error:"工作台已更新，请刷新工作台再打开这条计划。",outdated:true},409);
        const input=await handoffInput(request);
        if(input?.action==="preview")return answer({error:"旧版入口已停用，请刷新工作台。",outdated:true},409);
        return answer(await handoff(slot,input,pilot));
      }
      const op=await request.json();
      if(op?.action!=="cancel")return answer({error:"当前版本需要人工确认发布。"},403);
      return answer({jobs:orderDispatch(slot,op,pilot)});
    }
    if(params.has("restore")){
      const {name,digest,revision}=z.strictObject({name:z.string().max(255),digest:z.string().length(64),revision:z.string()}).parse(await request.json());
      await addFromInbox(account,name,digest,revision);
      return answer(scanState(account));
    }
    if(params.has("settings"))return answer({settings:await configure(await request.json())});
    if(params.has("report")){
      if(Number(request.headers.get("content-length")??Infinity)>8*1024*1024)throw Error("请导入 8 MB 以内的报表");
      const revision=record(slot)?.revision;
      const text=await request.text();
      const pilot=account.platform==="抖音"?await loadDouyin():null;
      if(revision!==record(slot)?.revision)throw Error("账号已变化，请重新导入报表。");
      const old=readReport(slot);
      const binding=connection(slot,pilot?.targetId);
      const report=parseReport(text,account,binding.handle||binding.expected);
      if(slot!=="sun-douyin"&&report.handle===pilot?.targetId)throw Error("该账号已登记在孙老师名下");
      if(!report.works.length)throw Error("没有可分析的作品");
      if(!old&&slot==="sun-douyin"&&pilot?.douyin?.report)report.change=compare(report.works,pilot.douyin.report.works);
      saveReport(slot,report);rememberReport(slot,report);
      return answer({report});
    }
    if(params.has("remove")){
      await indexLegacyClips();
      const id=z.uuid().parse(params.get("remove"));
      if(params.has("move")){
        const action=z.enum(["remove","restore","purge"]).parse(params.get("move"));
        const filename=getPlan(slot,id)?.plan.filename;
        const unused=relocatePlan(slot,id,Number(params.get("version")),params.get("state")??"",request.headers.get("x-account-revision"),action);
        if(action==="remove"&&filename)await discardHandoff(slot,id,filename);
        await discard(unused);
        return answer({ok:true,plans:listPlans(slot),jobs:dispatchList(slot),hidden:hiddenPlans(slot)});
      }
      const filename=getPlan(slot,id)?.plan.filename;
      const key=removePlan(slot,id,Number(params.get("version")),params.get("state")??"",request.headers.get("x-account-revision")??undefined);
      if(filename)await discardHandoff(slot,id,filename);
      await discard(key);
      return answer({ok:true});
    }
    return await save(request,slot);
  }catch(error){return failure(error)}
}

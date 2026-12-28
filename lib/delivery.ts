import {openAsBlob,statSync} from "node:fs";
import {z} from "zod";
import {connection,credentials} from "./connections.ts";
import {database,getPlan,mediaPath} from "./desktop-store.ts";
import type {Plan} from "./local-report.ts";

export type Dispatch={id:string;state:"queued"|"sending"|"sent"|"failed"|"unknown"|"preparing"|"ready"|"partial"|"manual"|"exported";note:string};
export function dispatchList(slot:string){
  return database().prepare("SELECT id,state,note FROM dispatches WHERE slot=?").all(slot) as Dispatch[];
}
const request=z.discriminatedUnion("action",[
  z.strictObject({action:z.literal("schedule"),id:z.uuid(),version:z.int().positive(),destination:z.string().min(1),consent:z.literal(true)}),
  z.strictObject({action:z.literal("cancel"),id:z.uuid(),version:z.int().positive()}),
]);
function videoFile(plan:Plan,media?:string){
  if(!media||!plan.filename||!plan.filename.toLowerCase().endsWith(".mp4"))throw Error("自动发布目前支持 MP4 文件");
  const path=mediaPath(media);
  const size=statSync(/* turbopackIgnore: true */ path).size;
  if(size<12||size>300*1000*1000)throw Error("请选择完整且不超过 300 MB 的 MP4 视频");
  const text=[plan.title,plan.body].filter(Boolean).join("\n");
  if(text.length>1000)throw Error("标题及文案合计不能超过 1000 字");
  return {path,text};
}
export function orderDispatch(slot:string,input:unknown,pilot=""){
  const op=request.parse(input),db=database();
  const current=getPlan(slot,op.id);
  if(!current||current.plan.version!==op.version)throw Error("计划已变化，请重新打开。");
  if(op.action==="cancel"){
    if(!db.prepare("DELETE FROM dispatches WHERE slot=? AND id=? AND version=? AND state='queued'").run(slot,op.id,op.version).changes)throw Error("该任务已不在等待队列，请核对平台状态。");
  }else{
    const info=connection(slot,pilot),api=credentials(slot);
    if(!api||!info.delivery||info.destination!==op.destination)throw Error("该账号的抖音代发凭据未配置或已变化。");
    const {plan,media}=current;
    const due=Date.parse(plan.date+"T"+plan.time+":00+08:00");
    if(!Number.isFinite(due)||due<=Date.now())throw Error("请编辑计划，选择未来的发布时间。");
    videoFile(plan,media);
    if(!db.prepare("INSERT INTO dispatches VALUES(?,?,?,?,?,'queued','') ON CONFLICT(slot,id) DO UPDATE SET version=excluded.version,target=excluded.target,due=excluded.due,state='queued',note='' WHERE dispatches.state='failed'")
      .run(slot,plan.id,plan.version!,api.key,due).changes)throw Error("该计划已安排或已提交，请勿重复提交。");
  }
  return dispatchList(slot);
}
type Job={slot:string;id:string;version:number;target:string;due:number};
const endpoint="https://open.douyin.com/api/douyin/v1/video/";
export async function runDue(now=Date.now(),send:typeof fetch=fetch){
  const db=database();
  const jobs=db.prepare("SELECT * FROM dispatches WHERE state='queued' AND due<=? ORDER BY due").all(now) as Job[];
  for(const job of jobs){
    const {slot,id,version,target}=job;
    if(!db.prepare("UPDATE dispatches SET state='sending' WHERE slot=? AND id=? AND state='queued' AND version=? AND target=? AND due=?").run(slot,id,version,target,job.due).changes)continue;
    const finish=(state:Dispatch["state"],note:string)=>db.prepare("UPDATE dispatches SET state=?,note=? WHERE slot=? AND id=? AND state='sending'").run(state,note,slot,id);
    let submitted=false;
    try{
      const current=getPlan(slot,id),auth=credentials(slot);
      if(!current||current.plan.version!==version||!auth||auth.key!==target||!connection(slot).delivery){finish("failed","账号授权或视频版本已变化，未上传。");continue}
      if(now-job.due>300000){finish("failed","已错过计划时间，请重新排期。");continue}
      const {path,text}=videoFile(current.plan,current.media);
      const api=async(method:string,body:FormData|string)=>{
        const headers=new Headers({"access-token":auth.token});
        if(typeof body==="string")headers.set("Content-Type","application/json");
        const response=await send(endpoint+method+"/?open_id="+encodeURIComponent(auth.openId),{method:"POST",headers,body,redirect:"error",signal:AbortSignal.timeout(180000)});
        if(!response.ok)throw Error();
        const payload=await response.json();
        if(payload?.data?.error_code!==0||payload?.extra?.error_code)throw Error();
        return payload.data;
      };
      const form=new FormData();
      form.set("video",await openAsBlob(/* turbopackIgnore: true */ path,{type:"video/mp4"}),"video.mp4");
      const upload=await api("upload_video",form);
      const videoId=z.string().min(1).parse(upload?.video?.video_id);
      submitted=true;
      const result=await api("create_video",JSON.stringify({video_id:videoId,text}));
      z.string().min(1).parse(result.item_id);
      finish("sent","已提交抖音审核，请到创作者中心核实。");
    }catch{
      if(submitted)finish("unknown","提交结果不明确，请在抖音后台核实，系统不会重发。");
      else finish("failed","未提交作品，请检查视频、网络及抖音授权。");
    }
  }
}
const runtime=globalThis as typeof globalThis & {orbitDelivery?:ReturnType<typeof setInterval>};
export function startDelivery(){
  if(runtime.orbitDelivery)return;
  database().prepare("UPDATE dispatches SET state='unknown',note='提交时服务中断，请先核对抖音后台，系统不会重发。' WHERE state='sending'").run();
  let busy=false;
  runtime.orbitDelivery=setInterval(async()=>{
    if(busy)return;
    busy=true;
    try{await runDue()}catch{console.error("自动发布队列检查失败")}finally{busy=false}
  },5000);
  runtime.orbitDelivery.unref();
}

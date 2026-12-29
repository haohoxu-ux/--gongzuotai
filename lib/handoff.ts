import {recorder,reason} from "./copilot.ts";
import {randomUUID} from "node:crypto";
import {validateVideo} from "./video.ts";
import {link,copyFile,mkdir,unlink} from "node:fs/promises";
import {extname,join} from "node:path";
import {z} from "zod";
import type {Page} from "playwright-core";
import {database,directory,getPlan,mediaPath,slotOf,savedCover} from "./desktop-store.ts";
import {connection} from "./connections.ts";
import {dispatchList} from "./delivery.ts";
import {joinCaption,splitCaption} from "./topics.ts";
import {checkCaption} from "./plan-check.ts";
import {requireHandle} from "./identity.ts";
import {openComposer,prepareFields,requireComposer,checkRedOwner,checkPlatformOwner} from "./composer.ts";

import {fillExtras,validatePictures} from "./publish-extras.ts";

const base={id:z.uuid(),version:z.int().positive()};
const upload={confirmed:z.literal(true),timed:z.boolean().optional(),
  covers:z.strictObject({"3x4":z.instanceof(File).optional(),"4x3":z.instanceof(File).optional()}).optional()};
const schema=z.discriminatedUnion("action",[
  z.strictObject({...base,...upload,action:z.literal("prepare"),revision:z.uuid(),engine:z.literal("builtin")}),
  z.strictObject({...base,action:z.literal("preview"),revision:z.uuid(),verifyOwner:z.boolean().optional(),engine:z.literal("builtin").default("builtin")}),
  z.strictObject({...base,...upload,action:z.literal("transfer"),key:z.uuid()}),
  z.strictObject({...base,action:z.literal("done"),confirmed:z.literal(true)}),
  z.strictObject({...base,action:z.literal("reset"),confirmed:z.literal(true)}),
]);
type Preview={engine:"builtin";slot:string;id:string;version:number;page:Page;revision:string;expires:number};
const local=globalThis as typeof globalThis & {orbitPreviews?:Map<string,Preview>};
const previews=local.orbitPreviews??=new Map();
function state(slot:string,id:string){
  return database().prepare("SELECT state FROM dispatches WHERE slot=? AND id=?").get(slot,id)?.state;
}
const exportPath=(slot:string,id:string,filename:string)=>join(directory,"handoff",slot+"-"+z.uuid().parse(id)+extname(filename).toLowerCase());
export async function discardHandoff(slot:string,id:string,filename:string){
  await unlink(/* turbopackIgnore: true */ exportPath(slot,id,filename)).catch(()=>{});
}
export function restoreHandoffs(){
  database().prepare("UPDATE dispatches SET state='partial',note='准备过程中服务中断，请先到平台核对，不会自动重传。' WHERE state='preparing'").run();
}
export async function handoff(slot:string,input:unknown,pilot="",open=openComposer,fill=prepareFields){
  const op=schema.parse(input);
  const log=recorder(slot,op.id,op.version);
  if(op.action==="done"||op.action==="reset")return execute(slot,op,pilot,open,fill,()=>{});
  log("发布前检查","检查中");
  try{return await execute(slot,op,pilot,open,fill,log)}
  catch(e){log("流程中断","中断",reason(e));throw e}
}
async function execute(slot:string,op:z.infer<typeof schema>,pilot:string,open:typeof openComposer,fill:typeof prepareFields,log:ReturnType<typeof recorder>){

  const db=database();
  const {id,version}=op,account=slotOf(slot);
  const current=getPlan(slot,id);
  if(!current||current.plan.version!==version)throw Error("计划已修改，请重新打开。");
  const {media}=current;
  const plan={...current.plan};
  if(account.platform==="小红书"&&!splitCaption(plan.body).body)
    plan.body=joinCaption(plan.title,splitCaption(plan.body).topics);
  if(!plan.filename||!media)throw Error("请先选择视频。");
  const previous=state(slot,id);
  const file=exportPath(slot,id,plan.filename);
  if(op.action==="reset"||op.action==="done"){
    if(previous!=="exported"&&previous!=="ready"&&previous!=="partial"&&!(previous==="manual"&&op.action==="reset"))throw Error("状态已变化，请重新打开。");
    if(op.action==="done")db.prepare("UPDATE dispatches SET state='manual',note='由你标记为已发布，平台审核结果请在后台查看。' WHERE slot=? AND id=?").run(slot,id);
    else db.prepare("DELETE FROM dispatches WHERE slot=? AND id=?").run(slot,id);
    await discardHandoff(slot,id,plan.filename);
    return {jobs:dispatchList(slot)};
  }
  if(previous&&previous!=="failed")throw Error("计划正在处理或已有记录，请先核对状态。");
  const target=connection(slot,pilot);
  if(!target.handle||(target.expected&&target.expected!==target.handle))throw Error("请先在驾驶舱扫码登记并核对账号。");
  requireHandle(account.platform,target.handle);
  const profile=String(db.prepare("SELECT profile FROM connections WHERE slot=?").get(slot)?.profile);
  for(const [k,p] of previews)if(p.expires<Date.now()||p.page.isClosed())previews.delete(k);
  if(op.action==="preview"||op.action==="prepare"){
    if(op.revision!==target.revision)throw Error("账号已变化，请重新打开计划。");
    checkCaption(plan,account.platform);
    await validateVideo(mediaPath(media),plan.filename);
    const schedule=plan.date+"T"+plan.time+":00+08:00";
    if(op.action==="prepare"){
      if((op.timed??plan.timed)&&Date.parse(schedule)<=Date.now())throw Error("计划时间已过，请修改定时或明确取消本次定时。");
      await validatePictures(account.platform,op.covers);
    }
    log("发布前检查","通过","星舰内置");
    log("打开平台","检查中");
    const page=await open(account.platform,profile,target.handle);
    requireComposer(page,account.platform);
    log("打开平台","通过","星舰独立窗口");
    const matched=account.platform==="小红书"||(op.action==="prepare"||!!op.verifyOwner)&&await checkPlatformOwner(page,account.platform,target.handle);
    requireComposer(page,account.platform);
    if(connection(slot,pilot).revision!==op.revision||getPlan(slot,id)?.plan.version!==version)
      throw Error("账号或计划已变化，请重新打开。");
    for(const [k,p] of previews)if(p.slot===slot)previews.delete(k);
    const key=randomUUID();
    previews.set(key,{engine:op.engine,slot,id,version,page,revision:op.revision,expires:Date.now()+600000});
    if(op.action==="preview"||!matched)log("账号核对",matched?"通过":"待核对","尚未上传，请在发布页确认账号");
    if(op.action==="preview"||!matched)return {key,schedule,engine:op.engine,matched,jobs:dispatchList(slot)};
    // Continue in this request even when opening the platform puts the desk tab to sleep.
    op={action:"transfer",id,version,key,confirmed:op.confirmed,timed:op.timed,covers:op.covers};
  }
  const session=previews.get(op.key);
  if(!session||session.id!==id||session.slot!==slot||session.version!==version||target.revision!==session.revision)throw Error("发布页已过期、关闭或账号已变更，请重新打开。");
  const timed=op.timed??plan.timed??false;
  if(timed&&Date.parse(plan.date+"T"+plan.time+":00+08:00")<=Date.now())throw Error("计划时间已过，请重新核对。");
  if(plan.coverKeys?.length){
    op.covers??={};
    for(const aspect of plan.coverKeys){
      if(op.covers[aspect])continue;
      const image=savedCover(slot,id,aspect);
      if(!image)throw Error("已保存的封面缺失，请重新编辑计划。");
      op.covers[aspect]=new File([image.bytes],"cover."+(image.mime==="image/png"?"png":"jpg"),{type:image.mime});
    }
  }
  const images=await validatePictures(account.platform,op.covers);
  if(connection(slot,pilot).revision!==session.revision||getPlan(slot,id)?.plan.version!==version)throw Error("账号或计划已变化，请重新核对。");
  if(db.prepare("SELECT 1 FROM dispatches WHERE slot=? AND state='preparing'").get(slot))
    throw Error("此账号正在准备另一条视频，请稍后再试。");
  previews.delete(op.key);
  requireComposer(session.page,account.platform);
  const claim=db.prepare("INSERT INTO dispatches VALUES(?,?,?,?,0,'preparing','正在准备，请勿重复操作。') ON CONFLICT(slot,id) DO UPDATE SET version=excluded.version,target=excluded.target,state='preparing',note=excluded.note WHERE dispatches.state='failed'")
    .run(slot,id,version,target.handle);
  if(!claim.changes)throw Error("计划正在处理。");
  const finish=(status:string,note:string)=>db.prepare("UPDATE dispatches SET state=?,note=? WHERE slot=? AND id=? AND state='preparing'").run(status,note,slot,id);
  let started=false;
  try{
    if(account.platform==="小红书")await checkRedOwner(session.page,target.handle);
    requireComposer(session.page,account.platform);
    log("账号核对","通过",op.action==="transfer"?"已确认上传":"");
    const path=mediaPath(media);
    await validateVideo(path,plan.filename);
    await mkdir(/* turbopackIgnore: true */ join(directory,"handoff"),{recursive:true});
    await link(/* turbopackIgnore: true */ path,/* turbopackIgnore: true */ file).catch(async err=>{
      if(err.code==="EEXIST")throw err;
      await copyFile(/* turbopackIgnore: true */ path,/* turbopackIgnore: true */ file,1);
    });
    const begin=()=>{
      if(connection(slot,pilot).revision!==session.revision)throw Error("账号已变化，请重新核对。");
      log("视频与文案","检查中","开始选择视频文件");
      started=true;
    };
    const result=await fill(session.page,account.platform,file,plan.title,plan.body,begin);
    const videoWarning=result.warnings?.find(item=>item.startsWith("视频"));
    log("视频与文案",videoWarning?"待核对":"记录",videoWarning||"已核对视频处理状态");
    const parts=splitCaption(plan.body);
    for(const field of ["标题",...(parts.body?["文案"]:[]),...(parts.topics.length?["话题"]:[])]){
      const ok=result.filled.includes(field);
      log(field,ok?"通过":"待核对",field==="话题"?parts.topics.length+" 个计划话题，已检查实体标签":field==="文案"&&!splitCaption(current.plan.body).body?"已用标题补正文":"");
    }
    if(timed||Object.keys(images).length)log("平台同步","检查中","等待视频、封面和定时控件");
    const grids=new Map<string,string>();
    const extra=videoWarning?{filled:[] as string[],warnings:["视频未就绪，已停止后续填写"]}:await fillExtras(session.page,account.platform,plan,images,timed,()=>{
      if(connection(slot,pilot).revision!==session.revision||getPlan(slot,id)?.plan.version!==version)throw Error("账号或计划已变化");
    },(aspect,grid)=>grids.set(aspect,grid));
    if(timed||Object.keys(images).length){
      const videoError=extra.warnings.find(x=>x.startsWith("视频"));
      log("平台同步",videoError?"待核对":"记录",videoError||"已检查平台回显");
    }
    for(const k of Object.keys(images)){
      const name=k==="3x4"?"竖封面":"横封面";
      const ok=extra.filled.some(x=>x.includes(name));
      const note=extra.warnings.find(x=>x.includes(name))||"";
      log(name,ok?"通过":"待核对",ok?"两次预览画面比对通过":/上传框|文件框/.test(note)?"未定位唯一上传框":/页签/.test(note)?"未找到竖封面页签":/弹窗/.test(note)?"编辑窗口未关闭":/平台封面已变化/.test(note)?"二次回读时平台换图":"未确认预览一致，请对照计划图");
    }
    for(const [aspect,grid] of grids)log((aspect==="3x4"?"竖":"横")+"图差异","记录",grid);
    const alerts=await Promise.resolve().then(()=>session.page.locator('[role=alert]:visible,.semi-toast-content:visible,.el-message--error:visible,.ant-message-error:visible').evaluateAll((nodes:Element[])=>nodes.slice(0,6).map(n=>n.textContent||"").join(" "))).catch(()=>"");
    const alert=alerts.match(/上传失败|系统繁忙|网络异常|格式不支持|登录失效|正文不能为空|请填写正文|封面上传失败|定时设置失败/);
    if(alert){log("平台提示","待核对",alert[0]);extra.warnings.push(alert[0])}
    if(timed){
      const ok=extra.filled.some(x=>x.startsWith("定时"));
      const detail=extra.warnings.find(x=>x.startsWith("定时"))?.split("（")[1]?.replace("）","")||"请检查视频处理进度和平台限制";
      log("定时",ok?"通过":"待核对",ok?"已回读北京时间":detail);
    }
    const finalIssues=await result.verify?.()??[];
    for(const issue of finalIssues)log("最终核对","待核对",issue);
    const warnings=[...(result.warnings??[]),...extra.warnings,...finalIssues];
    const fields=[...result.filled,...extra.filled];
    const filled=fields.length?"已填写"+fields.join("、")+"。":"请手动填写标题和文案。";
    const missing=warnings.length?"请手动核对"+warnings.join("、")+"。":"";
    log("人工确认",result.complete&&!warnings.length?"记录":"待核对","请在平台核对后亲自发布，勿重复上传");
    finish(result.complete&&!warnings.length?"ready":"partial","星舰内置已选择视频。"+filled+missing+"请在平台确认上传结果，最后亲自点击发布。");
  }catch(error){
    if(started)log("流程中断","中断",reason(error)+"。视频可能已上传，勿重复操作");
    if(started)finish("partial","视频可能已经开始上传。请在平台核对并手动补齐，工作台不会重传。");
    else{
      await unlink(/* turbopackIgnore: true */ file).catch(()=>{});
      db.prepare("DELETE FROM dispatches WHERE slot=? AND id=? AND state='preparing'").run(slot,id);
      const msg=(error as Error).message;
      throw Error(/^[\u4e00-\u9fa5]/.test(msg)?msg:"未上传，请检查视频、页面状态和本机存储。");
    }
  }
  return {jobs:dispatchList(slot)};
}

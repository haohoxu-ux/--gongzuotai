import {randomUUID} from "node:crypto";
import {validateVideo} from "./video.ts";
import {link,copyFile,mkdir,unlink} from "node:fs/promises";
import {extname,join} from "node:path";
import {z} from "zod";
import type {Page} from "playwright-core";
import {database,directory,getPlan,mediaPath,slotOf,savedCover} from "./desktop-store.ts";
import {connection} from "./connections.ts";
import {dispatchList} from "./delivery.ts";
import {checkCaption} from "./plan-check.ts";
import {requireHandle} from "./identity.ts";
import {openComposer,prepareFields,requireComposer,checkRedOwner,checkPlatformOwner} from "./composer.ts";

import {fillExtras,validatePictures} from "./publish-extras.ts";
import {checkMaitian,fillMaitian} from "./maitian-engine.ts";

const base={id:z.uuid(),version:z.int().positive()};
const upload={confirmed:z.literal(true),timed:z.boolean().optional(),
  covers:z.strictObject({"3x4":z.instanceof(File).optional(),"4x3":z.instanceof(File).optional()}).optional()};
const schema=z.discriminatedUnion("action",[
  z.strictObject({...base,...upload,action:z.literal("prepare"),revision:z.uuid(),engine:z.enum(["builtin","maitian"])}),
  z.strictObject({...base,action:z.literal("preview"),revision:z.uuid(),verifyOwner:z.boolean().optional(),engine:z.enum(["builtin","maitian"]).default("builtin")}),
  z.strictObject({...base,...upload,action:z.literal("transfer"),key:z.uuid()}),
  z.strictObject({...base,action:z.literal("done"),confirmed:z.literal(true)}),
  z.strictObject({...base,action:z.literal("reset"),confirmed:z.literal(true)}),
]);
type Preview={engine:"builtin"|"maitian";slot:string;id:string;version:number;page:Page;revision:string;expires:number};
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
  let op=schema.parse(input);
  const db=database();
  const {id,version}=op,account=slotOf(slot);
  const current=getPlan(slot,id);
  if(!current||current.plan.version!==version)throw Error("计划已修改，请重新打开。");
  const {plan,media}=current;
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
    if(op.engine==="maitian")checkMaitian(plan,account.platform);
    const schedule=plan.date+"T"+plan.time+":00+08:00";
    if(op.action==="prepare"){
      if((op.timed??plan.timed)&&Date.parse(schedule)<=Date.now())throw Error("计划时间已过，请修改定时或明确取消本次定时。");
      await validatePictures(account.platform,op.covers);
    }
    const page=await open(account.platform,profile,target.handle);
    requireComposer(page,account.platform);
    const matched=account.platform==="小红书"||(op.action==="prepare"||!!op.verifyOwner)&&await checkPlatformOwner(page,account.platform,target.handle);
    requireComposer(page,account.platform);
    if(connection(slot,pilot).revision!==op.revision||getPlan(slot,id)?.plan.version!==version)
      throw Error("账号或计划已变化，请重新打开。");
    for(const [k,p] of previews)if(p.slot===slot)previews.delete(k);
    const key=randomUUID();
    previews.set(key,{engine:op.engine,slot,id,version,page,revision:op.revision,expires:Date.now()+600000});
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
    const path=mediaPath(media);
    await validateVideo(path,plan.filename);
    await mkdir(/* turbopackIgnore: true */ join(directory,"handoff"),{recursive:true});
    await link(/* turbopackIgnore: true */ path,/* turbopackIgnore: true */ file).catch(async err=>{
      if(err.code==="EEXIST")throw err;
      await copyFile(/* turbopackIgnore: true */ path,/* turbopackIgnore: true */ file,1);
    });
    const begin=()=>{
      if(connection(slot,pilot).revision!==session.revision)throw Error("账号已变化，请重新核对。");
      started=true;
    };
    const plugin=session.engine==="maitian";
    const result=plugin?await fillMaitian(session.page,account.platform,file,plan,begin,false):
      await fill(session.page,account.platform,file,plan.title,plan.body,begin);
    // Both desktop and standalone use the same cover/time pipeline, independent of extension availability.
    const extra=await fillExtras(session.page,account.platform,plan,images,timed,()=>{
      if(connection(slot,pilot).revision!==session.revision||getPlan(slot,id)?.plan.version!==version)throw Error("账号或计划已变化");
    });
    const warnings=[...("warnings" in result&&Array.isArray(result.warnings)?result.warnings:[]),...extra.warnings];
    const fields=[...result.filled,...extra.filled];
    const filled=fields.length?"已填写"+fields.join("、")+"。":"请手动填写标题和文案。";
    const missing=warnings.length?"请手动核对"+warnings.join("、")+"。":"";
    finish(result.complete&&!warnings.length?"ready":"partial",(plugin?"麦田助手":"星舰内置")+"已选择视频。"+filled+missing+"请在平台确认上传结果，最后亲自点击发布。");
  }catch(error){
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

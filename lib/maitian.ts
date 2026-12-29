import {validateVideo} from "./video.ts";
import {DatabaseSync} from "node:sqlite";
import {existsSync} from "node:fs";
import {mkdir,copyFile,writeFile,lstat,readFile} from "node:fs/promises";
import {basename,isAbsolute,join,dirname} from "node:path";
import {randomUUID,createHash} from "node:crypto";
import {z} from "zod";
import {accounts,channelOf} from "./accounts.ts";
import {connection} from "./connections.ts";
import {database,directory,getPlan,mediaPath,readReport,savedCover,saveReport,slotOf} from "./desktop-store.ts";
import {parseReport,type Work,type LocalReport} from "./local-report.ts";
import {readStudio} from "./studio-reader.ts";
import {dispatchList} from "./delivery.ts";
import {readRules} from "./inbox.ts";

import {project,platformKeys} from "./maitian-project.ts";
export {project};
const exporting=new Set<string>();
export async function exportProject(slot:string,input:unknown){
  const {id,version}=z.strictObject({id:z.uuid(),version:z.int().positive()}).parse(input);
  const db=database(),account=slotOf(slot),current=getPlan(slot,id),binding=connection(slot);
  if(!current?.media||!current.plan.filename||current.plan.version!==version)throw Error("请检查视频和计划版本。");
  const row=db.prepare("SELECT episode,handle FROM exports_mt WHERE slot=? AND plan=? AND version=?").get(slot,id,version);
  const episode=row?String(row.episode):"xs-"+slot+"-"+randomUUID();
  const dir=join(directory,"麦田发布工程",account.name,channelOf(account),episode);
  const check=()=>{
    if(db.prepare("SELECT 1 FROM dispatches WHERE slot=? AND id=? AND state NOT IN ('failed','exported')").get(slot,id))throw Error("该计划已在处理，请勿重复上传。");
    if(getPlan(slot,id)?.plan.version!==version||connection(slot).revision!==binding.revision)throw Error("计划或账号已经变更。");
  };
  const register=()=>{
    check();
    db.prepare("INSERT OR REPLACE INTO dispatches VALUES(?,?,?,?,0,'exported','已生成麦田工程，请在麦田登记并核对账号，最后亲自发布。')").run(slot,id,version,binding.handle||binding.expected);
    return dispatchList(slot);
  };
  check();
  if(row){
    if(row.handle&&binding.handle!==row.handle)throw Error("原工程属于另一个账号，请先核对。");
    const manifest=JSON.parse(await readFile(/* turbopackIgnore: true */ join(dir,"publish.json"),"utf8"));
    return {dir,schedule:manifest.schedule||"",existing:true,jobs:register()};
  }
  if(db.prepare("SELECT 1 FROM dispatches WHERE slot=? AND id=? AND state<>'failed'").get(slot,id))throw Error("请先核实计划是否已上传或发布。");
  if(exporting.has(id))throw Error("正在生成麦田工程。");
  exporting.add(id);
  try{
    await validateVideo(mediaPath(current.media),current.plan.filename);
    const bundle=project(current.plan,account.platform,episode);
    if(current.plan.timed&&!bundle.schedule)throw Error("计划时间已过，请修改时间或取消定时后再导出。");
    await mkdir(/* turbopackIgnore: true */ dir,{recursive:true});
    const fields=bundle.platforms[platformKeys[account.platform]];
    for(const aspect of current.plan.coverKeys??[]){
      const image=savedCover(slot,id,aspect);
      if(!image)throw Error("已保存的封面缺失，请重新编辑计划。");
      const filename="封面/cover-"+aspect+(image.mime==="image/png"?".png":".jpg");
      await mkdir(/* turbopackIgnore: true */ join(dir,"封面"),{recursive:true});
      await writeFile(/* turbopackIgnore: true */ join(dir,filename),image.bytes,{flag:"wx"});
      bundle.covers[aspect]=filename;
      fields.covers.push(aspect);
    }
    await copyFile(/* turbopackIgnore: true */ mediaPath(current.media),/* turbopackIgnore: true */ join(dir,bundle.video),1);
    if(getPlan(slot,id)?.plan.version!==version||connection(slot).revision!==binding.revision)throw Error("计划或账号已变更，未生成工程。");
    await writeFile(/* turbopackIgnore: true */ join(dir,"publish.json"),JSON.stringify(bundle,null,2),{flag:"wx"});
    db.prepare("INSERT INTO exports_mt VALUES(?,?,?,?,?,?)").run(slot,id,version,episode,binding.handle||binding.expected,current.plan.title);
    return {dir,schedule:bundle.schedule||"",existing:false,jobs:register()};
  }finally{exporting.delete(id)}
}

const dateCN=(ts:number)=>new Date(ts+28800000).toISOString().slice(0,10);
const options=z.strictObject({web:z.boolean().default(false),enabled:z.boolean(),time:z.iso.time({precision:-1}),path:z.string().trim().max(300)});
type Options=z.infer<typeof options>;
function config(slot:string):Options{
  const row=database().prepare("SELECT data FROM return_config WHERE slot=?").get(slot);
  return row?options.parse(JSON.parse(String(row.data))):{web:false,enabled:false,time:"13:00",path:""};
}
const numeric=z.number().int().nonnegative().nullable();
const sample=z.object({day:z.iso.date(),views:numeric,likes:numeric,comments:numeric,saves:numeric,shares:numeric,collected:z.iso.datetime({offset:true})});
type Point=z.infer<typeof sample>&{date?:string;work:string;title:string};
function persist(slot:string,source:string,points:Point[]){
  const db=database(),stmt=db.prepare("INSERT INTO returns_daily VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(slot,source,day,work) DO UPDATE SET views=excluded.views,likes=excluded.likes,comments=excluded.comments,saves=excluded.saves,shares=excluded.shares,collected=excluded.collected,title=excluded.title WHERE excluded.collected>=returns_daily.collected");
  db.exec("BEGIN IMMEDIATE");
  try{
    const dates=db.prepare("INSERT OR REPLACE INTO work_dates VALUES(?,?,?,?)");
    for(const p of points){
      stmt.run(slot,source,p.day,p.work,p.title,p.views,p.likes,p.comments,p.saves,p.shares,p.collected);
      if(p.date&&z.iso.date().safeParse(p.date).success)dates.run(slot,source,p.work,p.date);
    }
    db.exec("COMMIT");
  }catch(e){db.exec("ROLLBACK");throw e}
}
const workId=(w:Work)=>createHash("sha256").update(JSON.stringify([w.date,w.time||"",w.title])).digest("hex");
export function rememberReport(slot:string,r:LocalReport){
  persist(slot,"csv",r.works.map(w=>({...w,work:workId(w),day:dateCN(Date.parse(r.imported)),collected:r.imported})));
}
export function pullHub(slot:string,path:string,handle:string){
  const platform=platformKeys[slotOf(slot).platform],db=database();
  const rows=db.prepare("SELECT episode,handle,title FROM exports_mt WHERE slot=?").all(slot);
  const hub=new DatabaseSync(path,{readOnly:true,allowExtension:false});
  try{
    hub.exec("PRAGMA query_only=ON;PRAGMA trusted_schema=OFF;PRAGMA busy_timeout=1000");
    if(!hub.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='metrics'").get())throw Error("未找到麦田作品数据表。");
    const stmt=hub.prepare("SELECT day,views,likes,comments,favorites AS saves,shares,collected_at AS collected FROM metrics WHERE episode_id=? AND platform=? ORDER BY day DESC LIMIT 120");
    const points:Point[]=[];
    for(const row of rows){
      if(row.handle&&row.handle!==handle)continue;
      for(const m of stmt.all(row.episode,platform)){
        const point=sample.parse(m);
        points.push({...point,work:String(row.episode),title:String(row.title)});
      }
    }
    persist(slot,"mt",points);
    return points.length;
  }finally{hub.close()}
}
function csvPath(slot:string){
  const a=slotOf(slot);
  return join(readRules().root,a.name,channelOf(a)+".csv");
}
async function checkHub(path:string){
  if(!isAbsolute(path)||/^[\\/]/.test(path)||basename(path).toLowerCase()!=="hub.db"||!(await lstat(/* turbopackIgnore: true */ path).catch(()=>null))?.isFile())throw Error("请选择本机麦田 data 目录中的 hub.db。");
}
const checking=new Set<string>();
async function collect(slot:string,opts:Options,pilot:string,once=false){
  if(checking.has(slot))throw Error("正在读取数据，请稍后再试。");
  checking.add(slot);
  let message="";
  const conn=connection(slot,pilot),handle=conn.expected||conn.handle;
  const current=()=>conn.revision===connection(slot,pilot).revision&&JSON.stringify(config(slot))===JSON.stringify(opts);
  try{
    if(conn.handle&&conn.expected&&conn.handle!==conn.expected)throw Error("登记账号与本机报表不符，停止读取。");
    if(opts.web||once){
      const studio=await readStudio(slotOf(slot));
      const ts=new Date();
      if(!current())throw Error("账号或配置变化，未保存。");
      persist(slot,"studio",studio.map(({work,key})=>({...work,work:createHash("sha256").update(key).digest("hex"),day:dateCN(ts.getTime()),collected:ts.toISOString()})));
      message="已读取管理页当前载入的 "+studio.length+" 条作品。";
    }else if(opts.path){
      await checkHub(opts.path);
      if(!current())throw Error("账号或配置变化，未保存。");
      const count=pullHub(slot,opts.path,handle);
      message=count?"已核对 "+count+" 条麦田作品日记录。":"麦田暂无与本账号工程匹配的数据。";
    }else{
      const path=csvPath(slot),file=await lstat(/* turbopackIgnore: true */ path).catch(()=>null);
      if(!file?.isFile()||file.size>8*1024*1024)throw Error("未找到有效 CSV，请按模板放入对应老师目录。");
      if(!handle)throw Error("请先登记账号或首次手动导入报表。");
      if(Date.now()-file.mtimeMs<10000)throw Error("文件刚刚更新，请稍后重试。");
      const day=dateCN(file.mtimeMs);
      const old=readReport(slot);
      if(old&&Date.parse(old.imported)>=file.mtimeMs)throw Error("报表尚未更新，已保留上次记录。");
      const raw=await readFile(/* turbopackIgnore: true */ path,"utf8");
      if((await lstat(/* turbopackIgnore: true */ path)).mtimeMs!==file.mtimeMs||raw.trimStart().startsWith("{"))throw Error("请检查 CSV 是否保存完整。");
      const r=parseReport(raw,slotOf(slot),handle);
      if(!current()||handle!==(connection(slot,pilot).expected||connection(slot,pilot).handle))throw Error("账号或设置已变化。");
      r.imported=file.mtime.toISOString();
      saveReport(slot,r);rememberReport(slot,r);
      message="已读取 "+day+" 的 "+r.works.length+" 条作品。";
    }
  }catch(e){
    const msg=(e as Error).message;
    message=/^[\u4e00-\u9fa5]/.test(msg)?msg:"数据源不可用或格式已变化，历史记录已保留。";
  }finally{checking.delete(slot)}
  if(once){
    if(!current())throw Error("账号或配置已变更，请刷新后重试。");
    if(!message.startsWith("已读取"))throw Error(message);
    return message;
  }
  if(current())database().prepare("INSERT OR REPLACE INTO return_log VALUES(?,?,?)").run(slot,new Date().toISOString(),message);
}
export function daily(slot:string){
  const db=database(),settings=config(slot);
  const history=db.prepare("SELECT day,source,work,title,views,likes,comments,saves,shares FROM returns_daily WHERE slot=? AND day>=date('now','+8 hours','-30 days') ORDER BY day DESC,views DESC").all(slot);
  const summaries=new Map<string,{likes:number|null;comments:number|null;saves:number|null;shares:number|null;day:string;source:string;n:number;views:number|null;delta:number;matches:number;top:string}>();
  const known=new Map(history.map(p=>[JSON.stringify([p.source,p.work,p.day]),p.views]));
  for(const p of history){
    const key=p.source+"-"+p.day;
    const group=summaries.get(key)??{likes:null,comments:null,saves:null,shares:null,day:String(p.day),source:String(p.source),n:0,views:null,delta:0,matches:0,top:""};
    group.n++;
    for(const key of ["likes","comments","saves","shares"] as const){
      const v=p[key];
      if(typeof v==="number")group[key]=(group[key]??0)+v;
    }
    if(typeof p.views==="number"){
      group.views=(group.views??0)+p.views;
      group.top||=String(p.title);
      const yesterday=new Date(Date.parse(String(p.day))-86400000).toISOString().slice(0,10);
      const before=known.get(JSON.stringify([p.source,p.work,yesterday]));
      if(typeof before==="number"){group.delta+=p.views-before;group.matches++}
    }
    summaries.set(key,group);
  }
  const sibling=join(dirname(dirname(dirname(directory))),"麦田工作台","data","hub.db");
  return {settings,csv:csvPath(slot),suggestion:existsSync(/* turbopackIgnore: true */ sibling)?sibling:"",log:db.prepare("SELECT checked,error AS message FROM return_log WHERE slot=?").get(slot),
    history:[...summaries.values()].slice(0,30)};
}
export async function changeReturn(slot:string,input:unknown,pilot:string){
  const op=z.discriminatedUnion("action",[z.strictObject({action:z.literal("save"),settings:options}),z.strictObject({action:z.literal("pull")}),z.strictObject({action:z.literal("studio"),revision:z.string()})]).parse(input);
  if(op.action==="save"){
    const revision=connection(slot,pilot).revision;
    if(!op.settings.web&&op.settings.path&&op.settings.enabled)await checkHub(op.settings.path);
    if(revision!==connection(slot,pilot).revision)throw Error("账号已变化，请重新设置回传。");
    database().prepare("INSERT OR REPLACE INTO return_config VALUES(?,?)").run(slot,JSON.stringify(op.settings));
  }else if(op.action==="studio"){
    if(connection(slot,pilot).revision!==op.revision)throw Error("账号已变更，请刷新后重试。");
    return {...daily(slot),notice:await collect(slot,config(slot),pilot,true)};
  }else await collect(slot,config(slot),pilot);
  return daily(slot);
}
export async function tickReturns(now=Date.now()){
  for(const a of accounts){
    const settings=config(a.id);
    if(!settings.enabled||new Date(now+28800000).toISOString().slice(11,16)<settings.time)continue;
    const prev=database().prepare("SELECT checked FROM return_log WHERE slot=?").get(a.id);
    if(prev&&dateCN(Date.parse(String(prev.checked)))===dateCN(now)&&new Date(Date.parse(String(prev.checked))+28800000).toISOString().slice(11,16)>=settings.time)continue;
    await collect(a.id,settings,"");
  }
}
const runtime=globalThis as typeof globalThis & {orbitReturns?:ReturnType<typeof setInterval>};
export function startReturns(){
  if(runtime.orbitReturns)return;
  const run=()=>void tickReturns().catch(()=>console.error("本机日报检查失败"));
  runtime.orbitReturns=setInterval(run,60000);
  runtime.orbitReturns.unref();run();
}

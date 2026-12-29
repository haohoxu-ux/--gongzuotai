import {join} from "node:path";
import {lstat,readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {z} from "zod";
import {accounts,channelOf} from "./accounts.ts";
import {connection} from "./connections.ts";
import {database,readReport,saveReport,slotOf} from "./desktop-store.ts";
import {parseReport,type Work,type LocalReport} from "./local-report.ts";
import {readStudio} from "./studio-reader.ts";
import {readRules} from "./inbox.ts";
const dateCN=(ts:number)=>new Date(ts+28800000).toISOString().slice(0,10);
const options=z.strictObject({web:z.boolean().default(false),enabled:z.boolean(),time:z.iso.time({precision:-1}),path:z.string().trim().max(300)});
type Options=z.infer<typeof options>;
function config(slot:string):Options{
  const row=database().prepare("SELECT data FROM return_config WHERE slot=?").get(slot);
  const cfg=row?options.parse(JSON.parse(String(row.data))):{web:false,enabled:false,time:"13:00",path:""};
  return cfg.path?{...cfg,path:"",enabled:false}:cfg;
}
type Point={day:string;collected:string;date?:string;work:string;title:string;views:number|null;likes:number|null;comments:number|null;saves:number|null;shares:number|null};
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
function csvPath(slot:string){
  const a=slotOf(slot);
  return join(readRules().root,a.name,channelOf(a)+".csv");
}
const checking=new Set<string>();
async function collect(slot:string,opts:Options,pilot:string,once=false,from?:string,to?:string){
  if(checking.has(slot))throw Error("正在读取数据，请稍后再试。");
  checking.add(slot);
  let message="";
  const conn=connection(slot,pilot),handle=conn.expected||conn.handle;
  const current=()=>conn.revision===connection(slot,pilot).revision&&JSON.stringify(config(slot))===JSON.stringify(opts);
  try{
    if(conn.handle&&conn.expected&&conn.handle!==conn.expected)throw Error("登记账号与本机报表不符，停止读取。");
    if(opts.web||once){
      const {rows:studio,expected,hasPeriod,empty,dayCount}=await readStudio(slotOf(slot),from,to);
      const ts=new Date();
      if(!current())throw Error("账号或配置变化，未保存。");
      persist(slot,"studio",studio.map(({work,key})=>({...work,work:createHash("sha256").update(key).digest("hex"),day:dateCN(ts.getTime()),collected:ts.toISOString()})));
      const matched=from&&to?studio.filter(r=>r.work.date>=from&&r.work.date<=to).length:studio.length;
      const coverage=expected?"（平台列表 "+expected+" 条）":"";
      message=studio.length?"已读取 "+studio.length+" 条作品"+coverage+(from?"，区间内 "+matched+" 条。":"。"):empty?"已读取账号概况，平台显示 0 条视频。":"已读取账号概况，未取得可核实的作品清单。";
      if(dayCount)message+=" 已读取 "+dayCount+" 天的账号日表。";
      if(from&&!hasPeriod)message+=" 本次未取得完整区间统计，保留已有数据。请尝试选择截至昨天的较短区间。";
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
  return {settings,csv:csvPath(slot),log:db.prepare("SELECT checked,error AS message FROM return_log WHERE slot=?").get(slot),
    history:[...summaries.values()].slice(0,30)};
}
export async function changeReturn(slot:string,input:unknown,pilot:string,from?:string,to?:string){
  const op=z.discriminatedUnion("action",[z.strictObject({action:z.literal("save"),settings:options}),z.strictObject({action:z.literal("pull")}),z.strictObject({action:z.literal("studio"),revision:z.string()})]).parse(input);
  if(op.action==="save"){
    const revision=connection(slot,pilot).revision;
    if(op.settings.path)throw Error("请选择 CSV 或创作者后台。");
    if(revision!==connection(slot,pilot).revision)throw Error("账号已变化，请重新设置回传。");
    database().prepare("INSERT OR REPLACE INTO return_config VALUES(?,?)").run(slot,JSON.stringify(op.settings));
  }else if(op.action==="studio"){
    if(connection(slot,pilot).revision!==op.revision)throw Error("账号已变更，请刷新后重试。");
    const notice=await collect(slot,config(slot),pilot,true,from,to);
    return {...daily(slot),notice};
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

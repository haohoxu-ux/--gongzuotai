import { DatabaseSync } from "node:sqlite";
import {fingerprint} from "./video.ts";
import {canRemovePlan} from "./plan-actions.ts";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { accounts,slotLabel } from "./accounts.ts";
import { mediaPattern, compare, type Aspect, type LocalReport, type Plan } from "./local-report.ts";

const base=process.env.WORKBENCH_STORE||join(process.cwd(),".local","workbench.json");
export const directory=base+".desktop";
const runtime=globalThis as typeof globalThis & {orbitDB?:DatabaseSync};
export function database(){
  if(!runtime.orbitDB){
    mkdirSync(/* turbopackIgnore: true */ directory,{recursive:true});
    const db=new DatabaseSync(join(directory,"workspace.sqlite"));
    db.exec(`PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS work_dates(slot TEXT,source TEXT,work TEXT,published TEXT,PRIMARY KEY(slot,source,work));
      CREATE TABLE IF NOT EXISTS account_days(slot TEXT,handle TEXT,day TEXT,views INTEGER NOT NULL,likes INTEGER,comments INTEGER,collected TEXT,PRIMARY KEY(slot,handle,day));
      CREATE TABLE IF NOT EXISTS monitor_periods(slot TEXT,handle TEXT,start TEXT,stats TEXT,PRIMARY KEY(slot,handle,start));
      CREATE TABLE IF NOT EXISTS weekly_stats(monday TEXT NOT NULL,slot TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(monday,slot));
      CREATE TABLE IF NOT EXISTS plans(slot TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, media TEXT, PRIMARY KEY(slot,id));
      CREATE TABLE IF NOT EXISTS cover_originals(slot TEXT NOT NULL,id TEXT NOT NULL,aspect TEXT NOT NULL,mime TEXT NOT NULL,bytes BLOB NOT NULL,frame TEXT NOT NULL,PRIMARY KEY(slot,id,aspect));
      CREATE TABLE IF NOT EXISTS plan_covers(slot TEXT NOT NULL,id TEXT NOT NULL,aspect TEXT NOT NULL,mime TEXT NOT NULL,bytes BLOB NOT NULL,PRIMARY KEY(slot,id,aspect));
      CREATE TABLE IF NOT EXISTS inbox_counts(slot TEXT NOT NULL,handle TEXT NOT NULL,observed TEXT NOT NULL,unread INTEGER NOT NULL,PRIMARY KEY(slot,handle,observed));
      CREATE TABLE IF NOT EXISTS reports(slot TEXT PRIMARY KEY,handle TEXT NOT NULL, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sources(slot TEXT NOT NULL,path TEXT NOT NULL,stamp TEXT NOT NULL,digest TEXT NOT NULL,id TEXT NOT NULL,PRIMARY KEY(slot,path));
      CREATE INDEX IF NOT EXISTS contentHash ON sources(slot,digest);
      CREATE TABLE IF NOT EXISTS configuration(id INTEGER PRIMARY KEY,data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS assets(teacher TEXT NOT NULL,digest TEXT NOT NULL,PRIMARY KEY(teacher,digest));
      CREATE TABLE IF NOT EXISTS clip_digests(media TEXT PRIMARY KEY,digest TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS clip_hash ON clip_digests(digest);
      CREATE TABLE IF NOT EXISTS removed_clips(slot TEXT NOT NULL,digest TEXT NOT NULL,PRIMARY KEY(slot,digest));
      CREATE TABLE IF NOT EXISTS scans(slot TEXT PRIMARY KEY,state TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS connections(slot TEXT PRIMARY KEY,profile TEXT UNIQUE NOT NULL,handle TEXT NOT NULL,confirmed TEXT NOT NULL,revision TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS identified(slot TEXT PRIMARY KEY,revision TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS studio_profiles(slot TEXT NOT NULL,handle TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(slot,handle));
      CREATE TABLE IF NOT EXISTS account_owners(slot TEXT PRIMARY KEY,handle TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS dispatches(slot TEXT NOT NULL,id TEXT NOT NULL,version INTEGER NOT NULL,target TEXT NOT NULL,due INTEGER NOT NULL,state TEXT NOT NULL,note TEXT NOT NULL,PRIMARY KEY(slot,id));
      CREATE TABLE IF NOT EXISTS exports_mt(slot TEXT NOT NULL,plan TEXT NOT NULL,version INTEGER NOT NULL,episode TEXT NOT NULL UNIQUE,handle TEXT NOT NULL,title TEXT NOT NULL,PRIMARY KEY(slot,plan,version));
      CREATE TABLE IF NOT EXISTS returns_daily(slot TEXT NOT NULL,source TEXT NOT NULL,day TEXT NOT NULL,work TEXT NOT NULL,title TEXT NOT NULL,views INTEGER,likes INTEGER,comments INTEGER,saves INTEGER,shares INTEGER,collected TEXT NOT NULL,PRIMARY KEY(slot,source,day,work));
      CREATE TABLE IF NOT EXISTS return_config(slot TEXT PRIMARY KEY,data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS return_log(slot TEXT PRIMARY KEY,checked TEXT,error TEXT);
      CREATE TABLE IF NOT EXISTS migrated(slot TEXT NOT NULL,id TEXT NOT NULL,PRIMARY KEY(slot,id));`);
    runtime.orbitDB=db;
  }
  return runtime.orbitDB;
}
export function slotOf(id:string){
  const found=accounts.find(a=>a.id===id);
  if(!found)throw Error("未知账号位");
  return found;
}
export function savedOwner(slot:string){
  return String(database().prepare("SELECT handle FROM account_owners WHERE slot=?").get(slot)?.handle??"");
}
export function readReport(slot:string):LocalReport|null{
  const row=database().prepare("SELECT data FROM reports WHERE slot=?").get(slot);
  return row?JSON.parse(String(row.data)):null;
}
export function saveReport(slot:string,report:LocalReport){
  const binding=database().prepare("SELECT handle FROM connections WHERE slot=?").get(slot)?.handle||savedOwner(slot);
  if(binding&&binding!==report.handle)throw Error("报表账号与已登记的登录账号不一致");
  const old=readReport(slot);
  if(old&&old.handle!==report.handle)throw Error("账号不一致，请检查老师和平台");
  for(const item of accounts){
    if(item.platform===slotOf(slot).platform&&item.id!==slot){
      const other=database().prepare("SELECT handle FROM reports WHERE slot=?").get(item.id);
      if(other?.handle===report.handle||database().prepare("SELECT handle FROM connections WHERE slot=?").get(item.id)?.handle===report.handle||savedOwner(item.id)===report.handle)throw Error("该平台账号已经登记在"+item.name+"名下（"+slotLabel(item)+"）");
    }
  }
  if(old)report.change=compare(report.works,old.works);
  database().prepare("INSERT OR REPLACE INTO reports(slot,handle,data) VALUES(?,?,?)").run(slot,report.handle,JSON.stringify(report));
  return report;
}
export function listPlans(slot:string):Plan[]{
  return database().prepare("SELECT data FROM plans WHERE slot=?").all(slot).map(row=>JSON.parse(String(row.data)));
}
export function savedCover(slot:string,id:string,aspect:Aspect){
  return database().prepare("SELECT mime,bytes FROM plan_covers WHERE slot=? AND id=? AND aspect=?").get(slot,id,aspect) as {mime:string;bytes:Uint8Array<ArrayBuffer>}|undefined;
}
const imageData=z.string().max(7000000);
const frame=z.strictObject({x:z.number().min(0).max(1),y:z.number().min(0).max(1),zoom:z.number().min(1).max(3)});
const picture=z.union([imageData,z.strictObject({result:imageData,source:imageData,frame})]).nullable().optional();

function decodeCover(data:string){
  const header=data.slice(0,data.indexOf(","));
  const bytes=Buffer.from(data.slice(header.length+1),"base64");
  const mime=bytes.subarray(0,8).toString("hex")==="89504e470d0a1a0a"?"image/png":
    bytes.subarray(0,3).toString("hex")==="ffd8ff"?"image/jpeg":"";
  if(!mime||header!=="data:"+mime+";base64"||bytes.length>5*1024**2)throw Error("请选择 5 MB 以内的 JPG 或 PNG 封面。");
  return {mime,bytes};
}
export function coverSource(slot:string,id:string,aspect:Aspect){
  const row=database().prepare("SELECT mime,bytes,frame FROM cover_originals WHERE slot=? AND id=? AND aspect=?").get(slot,id,aspect);
  const image=row??savedCover(slot,id,aspect);
  if(!image)throw Error("未找到封面，请重新选择。");
  return {source:"data:"+image.mime+";base64,"+Buffer.from(image.bytes as Uint8Array).toString("base64"),
    frame:row?frame.parse(JSON.parse(String(row.frame))):undefined};
}
function saveCovers(slot:string,id:string,changes:Partial<Record<Aspect,z.infer<typeof picture>>>){
  const db=database();
  for(const aspect of ["3x4","4x3"] as const){
    const data=changes[aspect];
    if(data===undefined)continue;
    db.prepare("DELETE FROM cover_originals WHERE slot=? AND id=? AND aspect=?").run(slot,id,aspect);
    if(data===null){
      db.prepare("DELETE FROM plan_covers WHERE slot=? AND id=? AND aspect=?").run(slot,id,aspect);
      continue;
    }
    if(aspect==="4x3"&&slotOf(slot).platform==="小红书")throw Error("小红书仅支持竖封面。");
    if(typeof data!=="string"){
      const original=decodeCover(data.source);
      db.prepare("INSERT INTO cover_originals VALUES(?,?,?,?,?,?)").run(slot,id,aspect,original.mime,original.bytes,JSON.stringify(data.frame));
    }
    const {mime,bytes}=decodeCover(typeof data==="string"?data:data.result);
    db.prepare("INSERT OR REPLACE INTO plan_covers VALUES(?,?,?,?,?)").run(slot,id,aspect,mime,bytes);
  }
  return db.prepare("SELECT aspect FROM plan_covers WHERE slot=? AND id=? ORDER BY aspect").all(slot,id).map(r=>r.aspect as Aspect);
}
export const planSchema=z.strictObject({
  timed:z.boolean().optional(),coverChanges:z.strictObject({"3x4":picture,"4x3":picture}).optional(),
  id:z.uuid(),title:z.string().trim().min(1).max(120),date:z.iso.date(),time:z.iso.time({precision:-1}),
  body:z.string().max(6500),filename:z.string().min(1).max(255).regex(mediaPattern).refine(v=>!/[\\/\x00-\x1f]/.test(v)).optional(),
  version:z.number().int().positive().optional(),migration:z.boolean().optional(),
});
export function getPlan(slot:string,id:string){
  const row=database().prepare("SELECT data,media FROM plans WHERE slot=? AND id=?").get(slot,id);
  if(!row)return null;
  return {plan:JSON.parse(String(row.data)) as Plan,media:row.media?String(row.media):undefined};
}
export function mediaPath(key:string){
  return join(directory,z.uuid().parse(key)+".clip");
}
let indexing:Promise<void>|undefined;
export async function indexLegacyClips(){
  if(indexing)return indexing;
  const db=database();
  const rows=db.prepare("SELECT DISTINCT media FROM plans WHERE media IS NOT NULL AND media NOT IN (SELECT media FROM clip_digests)").all();
  if(!rows.length)return;
  indexing=(async()=>{
    for(const row of rows){
      const digest=await fingerprint(mediaPath(String(row.media))).catch(()=>null);
      if(digest)db.prepare("INSERT OR IGNORE INTO clip_digests VALUES(?,?)").run(row.media,digest);
    }
  })().finally(()=>{indexing=undefined});
  return indexing;
}
export function duplicate(slot:string,digest:string,except=""){
  return database().prepare(`SELECT p.id, d.state FROM plans p JOIN clip_digests c ON p.media=c.media
    LEFT JOIN dispatches d ON p.slot=d.slot AND p.id=d.id
    WHERE (p.slot=? OR (p.slot=? AND d.state IN ('manual','sent'))) AND c.digest=? AND p.id<>?
    ORDER BY CASE WHEN d.state IN ('manual','sent') THEN 1 ELSE 0 END LIMIT 1`).get(slot,"bin:"+slot,digest,except);
}
export function clipRemoved(slot:string,digest:string){
  return !!database().prepare("SELECT 1 FROM removed_clips WHERE slot=? AND digest=?").get(slot,digest);
}
function rememberRemoved(slot:string,media?:string){
  if(media)database().prepare("INSERT OR IGNORE INTO removed_clips SELECT ?,digest FROM clip_digests WHERE media=?").run(slot,media);
}
export function commitPlan(slot:string,input:z.infer<typeof planSchema>,media?:string,digest?:string,repeat=false){
  const {migration,coverChanges,...fields}=input;
  const db=database();
  const old=getPlan(slot,input.id);
  if(migration&&db.prepare("SELECT id FROM migrated WHERE slot=? AND id=?").get(slot,input.id))return {unused:media,plan:old?.plan};
  if(getPlan("bin:"+slot,input.id))throw Error("计划已移入回收站或归档，请先恢复。");
  checkEditable(slot,input.id);
  if(input.version!==old?.plan.version)throw Error("计划已变化，请刷新后重试");
  if(input.filename&&!media&&(!old?.media||input.filename!==old.plan.filename))throw Error("缺少视频文件");
  const key=input.filename?media??old?.media:undefined;
  const plan:Plan={...fields,version:(input.version??0)+1,accountId:slot};
  db.exec("BEGIN IMMEDIATE");
  try{
    const covers=coverChanges?saveCovers(slot,plan.id,coverChanges):old?.plan.coverKeys;
    if(covers?.length)plan.coverKeys=covers;
    if(key&&digest){
      const match=duplicate(slot,digest,plan.id);
      if(match){
        if(match.state!=="manual"&&match.state!=="sent")throw Error("此账号已有相同视频的计划，请打开原计划，避免重复上传。");
        if(!repeat)throw Error("此账号已有相同视频的发布记录。如需再次使用，请确认另建草稿。");
      }
      db.prepare("INSERT OR IGNORE INTO clip_digests VALUES(?,?)").run(key,digest);
      db.prepare("DELETE FROM removed_clips WHERE slot=? AND digest=?").run(slot,digest);
    }
    if(old?.media&&old.media!==key)rememberRemoved(slot,old.media);
    db.prepare("INSERT OR REPLACE INTO plans(slot,id,data,media) VALUES(?,?,?,?)").run(slot,plan.id,JSON.stringify(plan),key??null);
    if(migration)db.prepare("INSERT OR IGNORE INTO migrated(slot,id) VALUES(?,?)").run(slot,plan.id);
    db.exec("COMMIT");
  }catch(e){db.exec("ROLLBACK");throw e}
  return {plan,unused:old?.media!==key?old?.media:undefined};
}
function checkEditable(slot:string,id:string){
  const job=database().prepare("SELECT state FROM dispatches WHERE slot=? AND id=?").get(slot,id);
  if(job&&job.state!=="failed")throw Error("请先核对发布状态，未发布时可以重置准备记录。");
}
export function removePlan(slot:string,id:string,version:number,expectedState="",revision?:string){
  const db=database();
  db.exec("BEGIN IMMEDIATE");
  try{
    const old=getPlan(slot,id);
    if(!old||version!==old.plan.version)throw Error("计划已变化，请刷新后重试");
    if(revision!==undefined&&revision!==(db.prepare("SELECT revision FROM connections WHERE slot=?").get(slot)?.revision??""))
      throw Error("账号已切换，请重新打开当前账号的计划。");
    const state=String(db.prepare("SELECT state FROM dispatches WHERE slot=? AND id=?").get(slot,id)?.state??"");
    if(state!==expectedState||!canRemovePlan(state))throw Error("发布状态已变化，请刷新后核对计划。");
    rememberRemoved(slot,old.media);
    db.prepare("DELETE FROM dispatches WHERE slot=? AND id=?").run(slot,id);
    db.prepare("DELETE FROM cover_originals WHERE slot=? AND id=?").run(slot,id);
    db.prepare("DELETE FROM plan_covers WHERE slot=? AND id=?").run(slot,id);
    db.prepare("DELETE FROM plans WHERE slot=? AND id=?").run(slot,id);
    db.exec("COMMIT");
    return old.media;
  }catch(e){db.exec("ROLLBACK");throw e}
}

// Store hidden records under a private slot so list, scheduling, upload and editing all exclude them.
// Shared media stays referenced until the last local copy is permanently removed.
export function hiddenPlans(slot:string){
  slotOf(slot);
  return database().prepare(`SELECT p.id,json_extract(p.data,'$.title') AS title,
    json_extract(p.data,'$.date') AS date,json_extract(p.data,'$.time') AS time,
    json_extract(p.data,'$.version') AS version,coalesce(d.state,'') AS state
    FROM plans p LEFT JOIN dispatches d USING(slot,id) WHERE p.slot=? ORDER BY date DESC,time DESC`).all("bin:"+slot);
}
export function relocatePlan(slot:string,id:string,version:number,state:string,revision:string|null,action:"remove"|"restore"|"purge"){
  slotOf(slot);
  const db=database(),bin="bin:"+slot,source=action==="remove"?slot:bin,target=source===slot?bin:slot;
  const completed=state==="manual"||state==="sent";
  if(revision!==(db.prepare("SELECT revision FROM connections WHERE slot=?").get(slot)?.revision??""))
    throw Error("账号已切换，请刷新后重试。");
  if(action==="purge")return removePlan(bin,id,version,state);
  db.exec("BEGIN IMMEDIATE");
  try{
    const row=getPlan(source,id);
    if(!row||row.plan.version!==version||getPlan(target,id))throw Error("计划已变化，请刷新后核对。");
    const actual=db.prepare("SELECT state FROM dispatches WHERE slot=? AND id=?").get(source,id)?.state??"";
    if(state!==actual||(!canRemovePlan(state)&&!completed))throw Error("发布状态已变化，请刷新后核对。");
    if(action==="remove")rememberRemoved(slot,row.media);
    else if(row.media){
      const hash=db.prepare("SELECT digest FROM clip_digests WHERE media=?").get(row.media)?.digest;
      if(hash){
        const match=duplicate(slot,String(hash),id);
        if(!completed&&match)throw Error("同一视频已有计划或发布记录，未恢复。请先核对现有记录。");
        db.prepare("DELETE FROM removed_clips WHERE slot=? AND digest=?").run(slot,hash);
      }
    }
    db.prepare("UPDATE plans SET slot=?,data=json_set(data,'$.version',?) WHERE slot=? AND id=?").run(target,version+1,source,id);
    db.prepare("UPDATE dispatches SET slot=?,version=? WHERE slot=? AND id=?").run(target,version+1,source,id);
    for(const table of ["plan_covers","cover_originals"])
      db.prepare("UPDATE "+table+" SET slot=? WHERE slot=? AND id=?").run(target,source,id);
    db.exec("COMMIT");
    return undefined;
  }catch(e){db.exec("ROLLBACK");throw e}
}

import { randomUUID } from "node:crypto";
import {fingerprint,validateVideo} from "./video.ts";
import { copyFile, lstat, mkdir, readFile, readdir, unlink } from "node:fs/promises";
import { basename, dirname, extname, join, resolve, parse, isAbsolute } from "node:path";
import { accounts, channelOf, teacherFor, type Account } from "./accounts.ts";
import { database, directory, mediaPath, planSchema, indexLegacyClips, duplicate, clipRemoved } from "./desktop-store.ts";
import {connection} from "./connections.ts";
import { defaults,rules,planTime,type Rules } from "./rules.ts";
import { mediaPattern } from "./local-report.ts";

const initialRoot=process.env.ORBIT_INBOX||join(process.env.WORKBENCH_STORE?directory:process.cwd(),"待发布视频");
export function readRules():Rules{
  const row=database().prepare("SELECT data FROM configuration WHERE id=1").get();
  return row?rules.parse(JSON.parse(String(row.data))):defaults(initialRoot);
}
export async function configure(input:unknown){
  const settings=rules.parse(input);
  const root=settings.root;
  if(!isAbsolute(root)||root.startsWith("\\")||root.startsWith("//")||resolve(root)===parse(root).root||root.includes(".."))throw Error("请选择本机绝对路径下的文件夹，不能直接选择盘符");
  settings.root=resolve(root);
  if(!(await lstat(/* turbopackIgnore: true */ settings.root).catch(()=>null))?.isDirectory())throw Error("请先创建总目录并检查路径");
  await plainDirectory(settings.root);
  for(const id of settings.priority)await plainDirectory(join(settings.root,teacherFor(id).name));
  database().prepare("INSERT OR REPLACE INTO configuration(id,data) VALUES(1,?)").run(JSON.stringify(settings));
  return settings;
}
const folder=(slot:Account)=>join(readRules().root,slot.name);
export type ScanState={folder:string;checked:string;waiting:number;error:string;files?:{name:string;stamp:string}[]};
const runtime=globalThis as typeof globalThis & {orbitWorker?:ReturnType<typeof setInterval>};
export function scanState(slot:Account){
  const record=database().prepare("SELECT state FROM scans WHERE slot=?").get(slot.teacherId);
  const state:ScanState=record?JSON.parse(String(record.state)):{folder:folder(slot),checked:"",waiting:0,error:""};
  const items=(state.files??[]).flatMap(({name,stamp})=>{
    const row=database().prepare("SELECT digest FROM sources WHERE slot=? AND path=? AND stamp=?").get(slot.teacherId,join(state.folder,name),stamp);
    if(!row)return [];
    const digest=String(row.digest),match=duplicate(slot.id,digest);
    const status=match?["manual","sent"].includes(String(match.state))?"已有发布记录":"已有计划":clipRemoved(slot.id,digest)?"已移除":"未加入";
    return [{name,status,canAdd:!match,digest}];
  });
  return {...state,items,revision:connection(slot.id).revision};
}
const pending=new Map<string,{stamp:string;since:number;error?:string}>();
async function plainDirectory(path:string){
  await mkdir(/* turbopackIgnore: true */ path,{recursive:true});
  const info=await lstat(/* turbopackIgnore: true */ path);
  if(!info.isDirectory()||info.isSymbolicLink())throw Error("投递路径不能为链接");
}
async function signature(path:string){
  const info=await lstat(/* turbopackIgnore: true */ path);
  if(!info.isFile()||info.isSymbolicLink())throw Error("仅支持普通文件");
  return {stamp:info.size+"-"+info.mtimeMs,size:info.size};
}
async function caption(path:string){
  try{
    const info=await signature(path);
    if(info.size>30000)throw Error("文案文件过大");
    return (await readFile(/* turbopackIgnore: true */ path,"utf8")).replace(/^\uFEFF/,"").trim();
  }catch(error){if((error as NodeJS.ErrnoException).code==="ENOENT")return "";throw error}
}

async function ingest(slot:Account,path:string,stamp:string,size:number,settings:Rules,now:number,cursor:number,restore?:{revision:string;digest:string}){
  const db=database(),name=basename(path),stem=basename(path,extname(name));
  if(size<12||size>2*1024**3)throw Error("文件为空、不完整或超过 2 GB");
  const key=randomUUID(),destination=mediaPath(key);
  let saved=false;
  try{
    await copyFile(/* turbopackIgnore: true */ path,/* turbopackIgnore: true */ destination);
    await validateVideo(destination,name);
    const digest=await fingerprint(destination);
    if((await signature(path)).stamp!==stamp||(await signature(destination)).size!==size)throw Error("复制期间文件发生变化");
    const body=await caption(join(dirname(path),stem+".txt"));
    const person=slot.teacherId,config=settings[person];
    if(JSON.stringify(settings)!==JSON.stringify(readRules()))throw Error("规则已变化，请重新检查目录。");
    if(restore&&(connection(slot.id).revision!==restore.revision||digest!==restore.digest))throw Error("账号或文件已变化，请重新检查。");
    const gap=config.gap*60000;
    const old=db.prepare("SELECT MAX(json_extract(data,'$.date')||'T'||json_extract(data,'$.time')) AS last FROM plans WHERE slot LIKE ?").get(person+"-%")?.last;
    const start=planTime(config.times.length?now:Math.max(now,cursor),old?Date.parse(String(old)+":00+08:00")+gap:0,person,settings);
    const targets=restore?[slot]:config.channels.map(platform=>accounts.find(a=>a.teacherId===person&&channelOf(a)===platform)!);
    const plans=targets.filter(a=>!duplicate(a.id,digest)&&(restore||!clipRemoved(a.id,digest))).map((target,index)=>{
      const clock=new Date(start+index*gap+28800000).toISOString();
      const draft=planSchema.parse({id:randomUUID(),filename:name,title:stem.trim().slice(0,120),date:clock.slice(0,10),time:clock.slice(11,16),body,version:1});
      return {...draft,accountId:target.id};
    });
    db.exec("BEGIN IMMEDIATE");
    try{
      if(restore&&!plans.length)throw Error("此账号已有相同视频的计划或发布记录。");
      if(restore)db.prepare("DELETE FROM removed_clips WHERE slot=? AND digest=?").run(slot.id,digest);
      if(plans.length)db.prepare("INSERT INTO clip_digests VALUES(?,?)").run(key,digest);
      for(const plan of plans)db.prepare("INSERT INTO plans(slot,id,data,media) VALUES(?,?,?,?)").run(plan.accountId,plan.id,JSON.stringify(plan),key);
      db.prepare("INSERT OR REPLACE INTO sources(slot,path,stamp,digest,id) VALUES(?,?,?,?,?)").run(person,path,stamp,digest,plans[0]?.id??"");
      db.exec("COMMIT");
      saved=plans.length>0;
      if(saved&&!config.times.length)return start+plans.length*gap;
    }catch(error){db.exec("ROLLBACK");throw error}
  }finally{
    if(!saved)await unlink(/* turbopackIgnore: true */ destination).catch(()=>{});
  }
}

export async function addFromInbox(slot:Account,name:string,digest:string,revision:string){
  await indexLegacyClips();
  const settings=readRules(),dir=folder(slot),path=join(dir,name);
  if(!mediaPattern.test(name)||basename(name)!==name||/[\\/:]/.test(name))throw Error("请从目录中选择成片。");
  await plainDirectory(settings.root);
  await plainDirectory(dir);
  const {stamp,size}=await signature(path);
  if(!database().prepare("SELECT 1 FROM sources WHERE slot=? AND path=? AND stamp=? AND digest=?").get(slot.teacherId,path,stamp,digest))
    throw Error("文件发生变化，请等待扫描完成。");
  await ingest(slot,path,stamp,size,settings,Date.now(),0,{digest,revision});
}

export async function scan(now=Date.now()){
  await indexLegacyClips();
  const db=database();
  const seen=new Set<string>();
  let cursor=0;
  const settings=readRules(),root=settings.root;
  for(const person of settings.priority){
    const config=settings[person];
    const dir=join(root,teacherFor(person).name);
    const state:ScanState={folder:dir,checked:new Date().toISOString(),waiting:0,error:"",files:[]};
    try{
      await plainDirectory(root);

      await plainDirectory(dir);
      const entries=config.enabled?await readdir(/* turbopackIgnore: true */ dir,{withFileTypes:true}):[];
      const dates=new Map<string,number>();
      if(config.sort!=="name")for(const e of entries)if(e.isFile()&&mediaPattern.test(e.name))dates.set(e.name,(await lstat(/* turbopackIgnore: true */ join(dir,e.name))).mtimeMs);
      entries.sort((a,b)=>((dates.get(a.name)??0)-(dates.get(b.name)??0))*(config.sort==="new"?-1:1)||a.name.localeCompare(b.name,"zh-CN",{numeric:true}));
      for(const entry of entries){
        if(!entry.isFile()||!mediaPattern.test(entry.name)||/^[.~]/.test(entry.name))continue;
        const path=join(dir,entry.name);
        try{
          const {stamp,size}=await signature(path);
          state.files!.push({name:entry.name,stamp});
          if(db.prepare("SELECT stamp FROM sources WHERE slot=? AND path=?").get(person,path)?.stamp===stamp)continue;
          seen.add(path);
          const item=pending.get(path);
          if(!item||item.stamp!==stamp){
            pending.set(path,{stamp,since:now});state.waiting++;continue;
          }
          if(now-item.since<15000){if(item.error)state.error=item.error;else state.waiting++;continue}
          cursor=(await ingest(accounts.find(a=>a.teacherId===person)!,path,stamp,size,settings,now,cursor))??cursor;
          pending.delete(path);
        }catch(error){
          const msg=(error as Error).message;
          state.error=entry.name+" · "+(/^[\u4e00-\u9fa5]/.test(msg)?msg:"读取失败，请检查文件和文案长度");
          const item=pending.get(path);
          if(item)pending.set(path,{stamp:item.stamp,since:now,error:state.error});
        }
      }
    }catch{state.error="无法打开投递目录，请检查磁盘和权限"}
    db.prepare("INSERT OR REPLACE INTO scans(slot,state) VALUES(?,?)").run(person,JSON.stringify(state));
  }
  for(const path of pending.keys())if(!seen.has(path))pending.delete(path);
}
export function startInbox(){
  if(runtime.orbitWorker)return;
  let busy=false;
  async function tick(){
    if(busy)return;
    busy=true;
    try{await scan()}catch(error){console.error("读取投递目录失败",error)}
    finally{busy=false}
  }
  void tick();
  runtime.orbitWorker=setInterval(tick,5000);
  runtime.orbitWorker.unref();
}

import {execFile,spawn} from "node:child_process";
import {promisify} from "node:util";
import {randomUUID,createHash} from "node:crypto";
import {existsSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
import {requireHandle} from "./identity.ts";
import {z} from "zod";
import {accounts,slotLabel,type Account} from "./accounts.ts";
import {database,readReport,savedOwner,slotOf} from "./desktop-store.ts";

export const centers={"抖音":"https://creator.douyin.com/","小红书":"https://creator.xiaohongshu.com/","视频号":"https://channels.weixin.qq.com/"};
export type Connection={identified:boolean;handle:string;expected:string;confirmed:string;opened:boolean;revision:string;delivery:boolean;destination:string;ticket?:string};
const authPrefix=(a:Account)=>"ORBIT_DOUYIN_"+a.teacherId.toUpperCase()+(a.number===2?"_2_":"_");
export function credentials(slot:string){
  const a=slotOf(slot);
  if(a.platform!=="抖音")return;
  const prefix=authPrefix(a);
  const token=process.env[prefix+"ACCESS_TOKEN"]?.trim(),openId=process.env[prefix+"OPEN_ID"]?.trim(),handle=process.env[prefix+"HANDLE"]?.trim();
  if(!token||!openId||!handle)return;
  if(accounts.some(b=>b.id!==slot&&b.platform==="抖音"&&process.env[authPrefix(b)+"OPEN_ID"]?.trim()===openId))return;
  return {token,openId,handle,key:createHash("sha256").update(JSON.stringify([slot,openId,handle])).digest("hex")};
}
export function record(slot:string){
  return database().prepare("SELECT profile,handle,confirmed,revision FROM connections WHERE slot=?").get(slot) as
    {profile:string;handle:string;confirmed:string;revision:string}|undefined;
}
export function connection(slot:string,pilot=""):Connection{
  const row=record(slot);
  const expected=savedOwner(slot)||readReport(slot)?.handle||(slot==="sun-douyin"?pilot:"");
  const api=credentials(slot);
  const delivery=!!(process.env.ORBIT_ALLOW_API==="1"&&api&&row?.handle===api.handle&&(!expected||expected===api.handle));
  const identified=!!row?.handle&&!!database().prepare("SELECT 1 FROM identified WHERE slot=? AND revision=?").get(slot,row.revision);
  return {identified,handle:row?.handle||"",confirmed:row?.confirmed||"",expected,opened:!!row,revision:row?.revision||"",delivery,
    destination:delivery?api!.handle+" · OpenID 尾号 "+api!.openId.slice(-6):""};
}

export function profilePath(profile:string){
  return join(process.env.LOCALAPPDATA||join(homedir(),"AppData","Local"),"XueshiStarship","Profiles",z.uuid().parse(profile));
}
export function studioTool(){
  const native=join(process.cwd(),"StudioWindow.exe");
  return existsSync(/* turbopackIgnore: true */ native)?native:join(process.cwd(),".local","tools","StudioWindow.exe");
}
const launching=new Map<string,Promise<void>>();
export async function openOfficial(account:Account,profile:string){
  const ongoing=launching.get(profile);
  if(ongoing)return ongoing;
  const opening=showOfficial(account,profile).finally(()=>launching.delete(profile));
  launching.set(profile,opening);
  return opening;
}
async function showOfficial(account:Account,profile:string){
  if(existsSync(/* turbopackIgnore: true */ profilePath(profile))){
    try{
      await promisify(execFile)(studioTool(),[profile,account.id.split("-")[1],"focus"],{windowsHide:true,timeout:4500});
      return;
    }catch(error){
      const code=Number((error as NodeJS.ErrnoException).code);
      if(code!==2&&code!==4&&(error as NodeJS.ErrnoException).code!=="ENOENT")
        throw Error("暂时无法唤起登录窗口，请先查看任务栏。");
    }
  }
  const roots=[process.env["ProgramFiles(x86)"],process.env.ProgramFiles,process.env.LOCALAPPDATA].filter(Boolean) as string[];
  const executable=["Microsoft/Edge/Application/msedge.exe","Google/Chrome/Application/chrome.exe"]
    .flatMap(bin=>roots.map(root=>join(root,bin))).find(path=>existsSync(/* turbopackIgnore: true */ path));
  if(!executable||process.platform!=="win32")throw Error("需要 Windows 版 Edge 或 Chrome，请安装后重试。");
  const env={...process.env};
  for(const k of Object.keys(env))if(/^(ORBIT_|__NEXT_)/i.test(k))delete env[k];
  const child=spawn(executable,["--user-data-dir="+profilePath(profile),"--no-first-run","--no-default-browser-check",centers[account.platform]],{
    stdio:"ignore",detached:true,windowsHide:false,shell:false,
    env,
  });
  await new Promise<void>((ok,fail)=>{
    child.once("error",()=>fail(Error("专用浏览器启动失败，请检查浏览器安装。")));
    child.once("spawn",()=>{child.unref();ok()});
  });
}
const name=z.string().trim().min(1).max(80).regex(/^[^\x00-\x1f\x7f]+$/);
const registration={revision:z.uuid(),handle:name,verified:z.literal(true),ticket:z.uuid().optional()};
type PendingLogin={ticket:string;profile:string;revision:string;expires:number};
const runtime=globalThis as typeof globalThis & {orbitLogins?:Map<string,PendingLogin>};
const pendingLogins=runtime.orbitLogins??=new Map<string,PendingLogin>();
export function pendingLogin(slot:string,ticket:string){
  const pending=pendingLogins.get(slot);
  if(!pending||pending.ticket!==ticket||pending.expires<Date.now()||record(slot)?.revision!==pending.revision)
    throw Error("这次登录已过期，请重新切换账号。");
  return pending;
}
const action=z.discriminatedUnion("action",[
  z.strictObject({action:z.literal("open")}),
  z.strictObject({action:z.literal("begin"),revision:z.uuid()}),
  z.strictObject({action:z.literal("cancel"),revision:z.uuid(),ticket:z.uuid()}),
  z.strictObject({action:z.literal("resume"),revision:z.uuid(),ticket:z.uuid()}),
  z.strictObject({action:z.literal("confirm"),...registration}),
  z.strictObject({action:z.literal("switch"),...registration}),
  z.strictObject({action:z.literal("reset"),revision:z.uuid()}),
  z.strictObject({action:z.literal("forget"),revision:z.uuid()}),
]);

function checkIdle(slot:string){
  if(database().prepare("SELECT 1 FROM dispatches WHERE slot=? AND state IN ('queued','sending','preparing')").get(slot)){
    throw Error("该账号有正在处理的发布任务，请先在发布计划中核对。");
  }
}

function switchHistory(slot:string,before:string,after:string){
  const db=database();
  const archive=(id:string)=>"history:"+slot+":"+id;
  for(const table of ["removed_clips","plans","plan_covers","cover_originals","reports","dispatches","exports_mt","work_dates","returns_daily","return_config","return_log","migrated"]){
    const move=db.prepare("UPDATE "+table+" SET slot=? WHERE slot=?");
    move.run(archive(before),slot);
    move.run(slot,archive(after));
    if(["plans","plan_covers","cover_originals","dispatches"].includes(table)){
      move.run("bin:"+archive(before),"bin:"+slot);
      move.run("bin:"+slot,"bin:"+archive(after));
    }
  }
  // A previously enabled schedule requires a fresh opt-in after switching accounts.
  db.prepare("UPDATE return_config SET data=json_set(data,'$.enabled',json('false')) WHERE slot=?").run(slot);
}

export async function updateConnection(slot:string,input:unknown,pilot="",launch=openOfficial){
  const account=slotOf(slot),db=database(),op=action.parse(input);
  const row=record(slot);
  if(op.action==="open"){
    const profile=row?.profile??randomUUID(),revision=randomUUID();
    if(!row)db.prepare("INSERT INTO connections VALUES(?,?,?,?,?)").run(slot,profile,"","",revision);
    try{await launch(account,profile)}
    catch(err){
      if(!row)db.prepare("DELETE FROM connections WHERE slot=? AND revision=? AND handle=''").run(slot,revision);
      throw err;
    }
    return connection(slot,pilot);
  }

  if(!row||row.revision!==op.revision)throw Error("本机账号登记已变化，请关闭弹窗再打开。");
  if(op.action==="cancel"){
    if(pendingLogins.get(slot)?.ticket===op.ticket)pendingLogins.delete(slot);
    return connection(slot,pilot);
  }
  if(op.action==="begin"||op.action==="resume"){
    checkIdle(slot);
    // Keep the active profile until the new login has actually succeeded.
    const current=pendingLogins.get(slot);
    const pending=op.action==="resume"?pendingLogin(slot,op.ticket):
      current&&current.revision===row.revision&&current.expires>Date.now()?current:
      {profile:randomUUID(),revision:row.revision,ticket:randomUUID(),expires:Date.now()+15*60*1000};
    pendingLogins.set(slot,pending);
    await launch(account,pending.profile);
    return {...connection(slot,pilot),ticket:pendingLogin(slot,pending.ticket).ticket};
  }
  const before=row.handle||connection(slot,pilot).expected;
  if(op.action==="forget"||op.action==="reset"){
    checkIdle(slot);
    db.exec("BEGIN IMMEDIATE");
    try{
      if(before)db.prepare("INSERT OR REPLACE INTO account_owners VALUES(?,?)").run(slot,before);
      db.prepare("UPDATE return_config SET data=json_set(data,'$.enabled',json('false')) WHERE slot=?").run(slot);
      if(op.action==="forget")db.prepare("DELETE FROM connections WHERE slot=?").run(slot);
      else db.prepare("UPDATE connections SET profile=?,handle='',confirmed='',revision=? WHERE slot=?").run(randomUUID(),randomUUID(),slot);
      db.exec("COMMIT");
    }catch(e){db.exec("ROLLBACK");throw e}
    return connection(slot,pilot);
  }

  requireHandle(account.platform,op.handle);
  const profile=op.ticket?pendingLogin(slot,op.ticket).profile:row.profile;
  const changed=Boolean(before&&before!==op.handle);
  if(changed&&op.action!=="switch")throw Error("所填账号与原登记不一致，请确认更换账号。");
  for(const other of accounts.filter(x=>x.id!==slot&&x.platform===account.platform)){
    const r=connection(other.id,pilot);
    if([r.handle,r.expected].includes(op.handle))throw Error("此账号已在"+other.name+"名下（"+slotLabel(other)+"），请核对账号。");
  }
  checkIdle(slot);
  db.exec("BEGIN IMMEDIATE");
  try{
    if(changed)switchHistory(slot,before,op.handle);
    db.prepare("INSERT OR REPLACE INTO account_owners VALUES(?,?)").run(slot,op.handle);
    db.prepare("UPDATE connections SET profile=?,handle=?,confirmed=?,revision=? WHERE slot=?").run(profile,op.handle,new Date().toISOString(),randomUUID(),slot);
    db.exec("COMMIT");
    pendingLogins.delete(slot);
  }catch(e){db.exec("ROLLBACK");throw e}
  return connection(slot,pilot);
}

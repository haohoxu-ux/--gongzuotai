import {validHandle} from "./identity.ts";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import type {Account} from "./accounts.ts";
import {database,slotOf} from "./desktop-store.ts";
import {connection,record,updateConnection,studioTool,pendingLogin} from "./connections.ts";

type Period={from:string;to:string;views:number;visits:number;netFans:number;likes:number;shares:number;comments:number;exposure?:number;saves?:number};
type Snapshot={videoCount?:number;fans?:number;fanIndex?:number;totalViews?:number;unread?:number;handle:string;nickname:string;weekly?:Period;latest?:{title:string;views:number;likes:number;comments:number;shares:number}};
export type StudioProfile=Snapshot & {observed:string};

function count(lines:string[],label:string){
  const index=lines.lastIndexOf(label);
  const value=index<0?"":lines[index+1]?.replace(/[,，]/g,"")||"";
  return /^[+-]?\d{1,14}$/.test(value)?Number(value):undefined;
}
function douyinMetrics(lines:string[]):Pick<Snapshot,"weekly"|"latest">{
  const result:Pick<Snapshot,"weekly"|"latest">={};
  const period=lines.join("").match(/统计周期[:：](\d{4}\.\d\d\.\d\d)[-至~](\d{4}\.\d\d\.\d\d)/);
  const start=lines.indexOf("账号总览");
  if(period&&start>=0){
    const from=period[1].replaceAll(".","-"),to=period[2].replaceAll(".","-");
    const block=lines.slice(start);
    const [views,visits,netFans,likes,shares,comments]=["播放量","主页访问量","净增粉丝","作品点赞","作品分享","作品评论"].map(k=>count(block,k));
    if(views!=null&&visits!=null&&netFans!=null&&likes!=null&&shares!=null&&comments!=null&&Date.parse(to)-Date.parse(from)===6*86400000)
      result.weekly={from,to,views,visits,netFans,likes,shares,comments};
  }
  const latest=lines.indexOf("最新作品");
  if(latest>=0&&start>latest){
    const block=lines.slice(latest+1,start);
    const title=block[0]?.split("#")[0]?.trim();
    const [views,likes,comments,shares]=["播放量","点赞量","评论量","分享量"].map(k=>count(block,k));
    if(title&&title!=="播放量"&&views!=null&&likes!=null&&comments!=null&&shares!=null)
      result.latest={title,views,likes,comments,shares};
  }
  return result;
}

function redNickname(lines:string[],at:number){
  const before=lines.slice(0,at);
  const header=before.indexOf("创作服务平台");
  const sidebar=before.findLastIndex(line=>/^(收起|展开)侧边栏$/.test(line));
  const nameInHeader=header>=0?before[header+1]:undefined;
  const nameInCard=sidebar>=0?before[sidebar+1]:undefined;
  if(nameInHeader&&nameInCard&&nameInHeader!==nameInCard)return;
  // The creator card places counters between the nickname and account ID.
  // Legacy pages place the nickname directly before the ID.
  const name=nameInCard??nameInHeader??(before.includes("获赞与收藏")?undefined:before.at(-1));
  if(name&&!["发布笔记","笔记管理","关注数","粉丝数","获赞与收藏"].includes(name))return name;
}

export function redMetrics(lines:string[],length=7):Period|undefined{
  const start=lines.findIndex(line=>line.startsWith("统计周期"));
  if(start<0)return;
  const end=lines.indexOf("创作话题",start);
  const block=lines.slice(start,end<0?undefined:end);
  const dates=block.slice(0,5).join("").match(/统计周期\s*[:：]?\s*(\d\d-\d\d)\s*至\s*(\d\d-\d\d)/);
  if(!dates)return;
  // The platform displays month and day only. Infer the latest completed period in Beijing.
  const today=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  let year=Number(today.slice(0,4));
  if(dates[2]>today.slice(5))year--;
  const to=year+"-"+dates[2];
  const from=(dates[1]>dates[2]?year-1:year)+"-"+dates[1];
  if(Date.parse(to)-Date.parse(from)!==(length-1)*86400000)return;
  const [views,visits,netFans,likes,comments,shares,exposure,saves]=
    ["观看数","主页访客","净涨粉","点赞数","评论数","分享数","曝光数","收藏数"].map(key=>count(block,key));
  if(views==null||visits==null||netFans==null||likes==null||comments==null||shares==null)return;
  return {from,to,views,visits,netFans,likes,comments,shares,exposure,saves};
}

const patterns={
  "抖音":/^抖音号\s*[:：]\s*([\w.-]{1,64})?$/,
  "小红书":/^小红书(?:账|帐)?号\s*[:：]\s*([\w.-]{1,64})?$/,
  "视频号":/^视频号\s*ID\s*[:：]\s*([\w.@-]{1,80})?$/i,
};
export function parseHomepage(platform:Account["platform"],text:string):Snapshot|undefined{
  const lines=text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  if(lines.some(line=>/^(扫码登录|请先登录|验证码登录|安全验证)$/.test(line)))return;
  const pattern=patterns[platform];
  const indices=lines.flatMap((line,i)=>pattern.test(line)?[i]:[]);
  if(indices.length!==1||indices[0]<1||indices[0]>70)return;
  const at=indices[0];
  const handle=lines[at].match(pattern)?.[1]||lines[at+1];
  const nickname=platform==="小红书"?redNickname(lines,at):platform==="视频号"&&/^(申请认证|去认证|已认证)$/.test(lines[at-1])?lines[at-2]:lines[at-1];
  if(!handle||!validHandle(platform,handle)||!nickname||nickname.length>80||/^(首页|退出登录|账号信息|账号管理|个人资料)$/.test(nickname))return;
  // Only trust an explicit unread direct-message count. Generic notifications include likes and comments.
  const badge=lines.join("\n").match(/(?:^|\n)(?:未读私信(?:数)?|私信未读(?:数)?)[：: \t]*(?:\n)?([0-9]{1,8})(?:\n|$)/);
  const inbox=badge?{unread:Number(badge[1])}:{};
  if(platform==="抖音"){
    const profile=lines.slice(at,at+16);
    if(!profile.includes("关注")||!profile.includes("获赞")||!profile.some(s=>s==="粉丝"||s==="粉丝指数"))return;
    return {handle,nickname,...inbox,...douyinMetrics(lines),fans:count(profile,"粉丝")??count(profile,"粉丝数"),
      fanIndex:count(profile,"粉丝指数"),totalViews:count(profile,"累计播放量")??count(profile,"总播放量")};
  }
  if(platform==="小红书"){
    const i=lines.lastIndexOf("粉丝数",at);
    const raw=i>0?lines[i-1].replace(/[,，]/g,""):"";
    return {nickname,handle,...inbox,fans:/^\d{1,14}$/.test(raw)?Number(raw):undefined,weekly:redMetrics(lines.slice(at+1))};
  }
  const profile=lines.slice(at,at+8).join("\n");
  const figure=(label:string)=>{
    const raw=profile.match(new RegExp("(?:^|\\n)"+label+"\\s*([0-9,，]+)(?:\\n|$)"))?.[1];
    return raw?Number(raw.replace(/[,，]/g,"")):undefined;
  };
  return {nickname,handle,...inbox,fans:figure("关注者"),videoCount:figure("视频")};
}

export function studioProfile(slot:string):StudioProfile|null{
  const row=database().prepare("SELECT data FROM studio_profiles WHERE slot=? AND handle=(SELECT handle FROM connections WHERE slot=?)").get(slot,slot);
  return row?JSON.parse(String(row.data)):null;
}

export function parseWindows(platform:Account["platform"],text:string){
  const pages=text.split("\x1e")
    .filter(page=>page.trim()&&!/^(扫码登录|请先登录|验证码登录)$/m.test(page))
    .map(page=>parseHomepage(platform,page));
  const first=pages[0];
  if(pages.length>1&&(!first||pages.some(p=>p?.handle!==first.handle))){
    throw Error("检测到不同账号，请只保留要使用的创作者首页。");
  }
  return pages.find(p=>p?.weekly)??first;
}

async function readHomepage(account:Account,profile:string){
  if(process.platform!=="win32")return;
  const program=studioTool();
  const platform=account.id.split("-")[1];
  try{
    const {stdout}=await promisify(execFile)(/* turbopackIgnore: true */ program,[profile,platform],{
      windowsHide:true,timeout:9000,maxBuffer:256*1024,encoding:"utf8",
    });
    return parseWindows(account.platform,stdout);
  }catch(error){
    const code=(error as NodeJS.ErrnoException).code;
    if(Number(code)===2||Number(code)===4)return;
    if(error instanceof Error&&error.message.startsWith("检测到不同账号"))throw error;
    throw Error("专用窗口暂时无法读取，可手动填写账号。");
  }
}

export function archivePeriod(slot:string,snapshot:Snapshot|null){
  if(snapshot?.weekly)database().prepare("INSERT OR REPLACE INTO monitor_periods VALUES(?,?,?,?)")
    .run(slot,snapshot.handle,snapshot.weekly.from,JSON.stringify(snapshot.weekly));
}
export function storedPeriod(slot:string,handle:string,start:string):Period|undefined{
  const row=database().prepare("SELECT stats FROM monitor_periods WHERE slot=? AND handle=? AND start=?").get(slot,handle,start);
  if(row)return JSON.parse(String(row.stats));
}
// Reading analytics must never switch the binding when a browser is signed into another account.
export function recordOverview(slot:string,revision:string,snapshot:Snapshot){
  const binding=record(slot);
  if(!binding||binding.revision!==revision||snapshot.handle!==binding.handle)throw Error("账号已变化，停止同步。");
  const old=studioProfile(slot);
  archivePeriod(slot,old);archivePeriod(slot,snapshot);
  const next={...snapshot,weekly:snapshot.weekly??old?.weekly,latest:snapshot.latest??old?.latest,observed:new Date().toISOString()};
  database().prepare("INSERT OR REPLACE INTO studio_profiles VALUES(?,?,?)").run(slot,snapshot.handle,JSON.stringify(next));
}

export async function syncHomepage(slot:string,pilot:string,read=readHomepage,ticket?:string){
  const before=record(slot);
  if(!before)return false;
  const profileId=ticket?pendingLogin(slot,ticket).profile:before.profile;
  const snapshot=await read(slotOf(slot),profileId);
  if(!snapshot||record(slot)?.revision!==before.revision)return false;
  if(ticket||snapshot.handle!==before.handle){
    await updateConnection(slot,{action:"switch",ticket,verified:true,revision:before.revision,handle:snapshot.handle},pilot);
  }
  const current=record(slot);
  if(current?.profile!==profileId||current.handle!==snapshot.handle)return false;
  if(!connection(slot,pilot).identified)database().prepare("INSERT OR REPLACE INTO identified VALUES(?,?)").run(slot,current.revision);
  const old=studioProfile(slot);
  archivePeriod(slot,old);archivePeriod(slot,snapshot);
  const next={...snapshot,weekly:snapshot.weekly??old?.weekly,latest:snapshot.latest??old?.latest};
  if(old&&old.videoCount===next.videoCount&&old.fans===next.fans&&old.fanIndex===next.fanIndex&&old.totalViews===next.totalViews&&old.unread===next.unread&&old.nickname===next.nickname&&JSON.stringify(old.weekly)===JSON.stringify(next.weekly)&&JSON.stringify(old.latest)===JSON.stringify(next.latest))return true;
  const profile:StudioProfile={...next,observed:new Date().toISOString()};
  database().prepare("INSERT OR REPLACE INTO studio_profiles VALUES(?,?,?)").run(slot,snapshot.handle,JSON.stringify(profile));
  return true;
}

const checks=new Map<string,Promise<boolean>>();
export async function refreshStudio(slot:string,pilot:string,ticket?:string){
  const key=slot+":"+(ticket??"");
  let check=checks.get(key);
  if(!check){
    check=syncHomepage(slot,pilot,readHomepage,ticket).finally(()=>checks.delete(key));
    checks.set(key,check);
  }
  const detected=await check;
  return {detected,profile:studioProfile(slot),connection:connection(slot,pilot)};
}

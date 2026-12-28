import {requireHandle} from "./identity.ts";
import {z} from "zod";
import type {Account} from "./accounts.ts";
import {verifySnapshot, type Report} from "./douyin-snapshot.ts";

export type Work=Report["works"][number];
export type LocalReport={handle:string;nickname:string;imported:string;unread?:number;works:Work[];change?:{matched:number;views:number}};
export type Aspect="3x4"|"4x3";
export type Plan={accountId:string;id:string;title:string;date:string;time:string;body:string;filename?:string;version?:number;coverKeys?:Aspect[];timed?:boolean};
export const columns=["平台","账号","昵称","发布日期","发布时间","标题","播放量","点赞","评论","分享","收藏"];
export const mediaPattern=/\.(mp4|mov|webm)$/i;

function parseCSV(raw:string){
  const rows:string[][]=[];
  let quoted=false,row:string[]=[],value="";
  const text=raw.replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n")+"\n";
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(c==='"'){
      if(quoted&&text[i+1]==='"'){value+='"';i++}
      else quoted=!quoted;
    }else if(!quoted&&(c===","||c==="\n")){
      row.push(value.trim());value="";
      if(c==="\n"){if(row.some(Boolean))rows.push(row);row=[]}
    }else value+=c;
  }
  if(quoted)throw Error("CSV 引号未闭合");
  return rows;
}

function numberOf(s:string,line:number){
  if(!s||/^(—|--?|暂无)$/.test(s))return null;
  if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s))throw Error("第 "+line+" 行有无效计数，请填整数或留空");
  const n=Number(s.replaceAll(",",""));
  if(!Number.isSafeInteger(n))throw Error("计数超出范围");
  return n;
}
const workKey=(w:Work)=>JSON.stringify([w.date,w.time??"",w.title]);
export function parseReport(raw:string,slot:Account,expected?:string): LocalReport{
  const imported=new Date().toISOString();
  if(raw.trimStart().startsWith("{")){
    if(slot.platform!=="抖音")throw Error("此 JSON 格式仅用于抖音创作者中心快照");
    const obj=JSON.parse(raw);
    if(obj?.profile?.accountId!==slot.id||obj?.report?.accountId!==slot.id)throw Error("快照与所选账号位不匹配");
    const {profile,report}=verifySnapshot(expected??obj.profile.douyinId,obj,slot.id);
    requireHandle(slot.platform,profile.douyinId);
    return {handle:profile.douyinId,nickname:profile.nickname,works:report.works,imported};
  }
  const [header,...rows]=parseCSV(raw);
  if(!header||columns.some(c=>!header.includes(c))||new Set(header).size!==header.length)throw Error("请使用工作台的 UTF-8 CSV 模板，保留完整表头");
  if(!rows.length||rows.length>10000)throw Error("请导入 1 至 10000 条作品");
  const keys=new Set<string>();
  let handle="",nickname="",unread:number|undefined;
  const inbox=header.indexOf("未读私信");
  const works=rows.map((row,i)=>{
    const line=i+2;
    if(row.length!==header.length)throw Error("第 "+line+" 行列数不符");
    const [platform,id,name,day,at,title,...stats]=columns.map(k=>row[header.indexOf(k)]);
    if(platform!==slot.platform)throw Error("第 "+line+" 行平台与当前账号位不一致");
    requireHandle(slot.platform,id);
    if(!name||name.length>80||!title||title.length>2000)throw Error("第 "+line+" 行请检查账号、昵称和标题");
    if((expected&&expected!==id)||(handle&&(handle!==id||nickname!==name)))throw Error("账号不一致，未覆盖原数据");
    handle=id;nickname=name;
    const date=day.replaceAll("/","-").replace(/-(\d)(?=-|$)/g,"-0$1");
    const time=at?at.padStart(5,"0"):undefined;
    if(!z.iso.date().safeParse(date).success||(time&&!z.iso.time({precision:-1}).safeParse(time).success))throw Error("第 "+line+" 行请填写日期 YYYY-MM-DD 和时间 HH:mm");
    if(inbox>=0){
      const n=numberOf(row[inbox],line);
      if(n!=null){
        if(unread!=null&&unread!==n)throw Error("未读私信是账号总数，请仅填写一次或保持一致。");
        unread=n;
      }
    }
    const [views,likes,comments,shares,saves]=stats.map(v=>numberOf(v,line));
    const work={date,time,title,views,likes,comments,shares,saves};
    const key=workKey(work);
    if(keys.has(key))throw Error("第 "+line+" 行作品重复，请核对日期、时间和标题");
    keys.add(key);
    return work;
  });
  works.sort((a,b)=>(b.date+(b.time??"")).localeCompare(a.date+(a.time??"")));
  return {handle,nickname,works,imported,...(unread!=null?{unread}:{})};
}

export function compare(works:Work[],previous:Work[]){
  const prior=new Map(previous.map(w=>[workKey(w),w.views]));
  let matched=0,views=0;
  for(const w of works){
    const before=prior.get(workKey(w));
    if(before!=null&&w.views!=null){matched++;views+=w.views-before}
  }
  return {matched,views};
}
export function analyze(works:Work[]){
  const known=works.filter(w=>w.views!=null).sort((a,b)=>b.views!-a.views!);
  const n=known.length;
  const median=n?(known[Math.floor(n/2)].views!+known[Math.floor((n-1)/2)].views!)/2:null;
  const complete=known.filter(w=>[w.likes,w.shares,w.comments,w.saves].every(v=>v!=null));
  const exposures=complete.reduce((n,w)=>n+w.views!,0);
  const actions=complete.reduce((n,w)=>n+w.likes!+w.shares!+w.comments!+w.saves!,0);
  return {missing:works.length-n,known:n,views:n?known.reduce((n,w)=>n+w.views!,0):null,median,top:known[0],
    rate:exposures?(100*actions/exposures).toFixed(2)+"%":"—",complete:complete.length,
    high:median&&median>0&&n>=3?known.filter(w=>w.views!>=median*2).length:null};
}

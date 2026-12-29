import {accounts} from "./accounts.ts";
import {database,readReport,savedOwner} from "./desktop-store.ts";
import {record} from "./connections.ts";
import {studioProfile} from "./studio-sync.ts";
import type {DouyinData} from "./douyin-snapshot.ts";
import {z} from "zod";

export function recordInbox(slot:string,raw:unknown){
  const input=z.strictObject({handle:z.string().min(1),revision:z.string(),unread:z.int().min(0).max(99999999)}).parse(raw);
  const binding=record(slot);
  if((binding?.revision??"")!==input.revision||input.handle!==(binding?.handle||readReport(slot)?.handle||savedOwner(slot)))
    throw Error("账号已变化，请刷新后重新核对。");
  database().prepare("INSERT INTO inbox_counts VALUES(?,?,?,?)").run(slot,input.handle,new Date().toISOString(),input.unread);
}

type Sample={at:string;source:string;views:number|null;comments:number|null;period:string;visits?:number;fans?:number;highlight?:string};
type Badge={source:string;at:string;value:number};
const recent=<T extends {at:string}>(items:T[]):T|undefined=>items.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))[0];

export function teamData(pilot:DouyinData|null){
  const db=database();
  return accounts.map(a=>{
    const slot=a.id,binding=record(slot),report=readReport(slot),studio=studioProfile(slot);
    const handle=binding?.handle||report?.handle||savedOwner(slot);
    const fallback=pilot?.profile.accountId===slot&&(!handle||handle===pilot.profile.douyinId)?pilot:undefined;
    const samples:Sample[]=[],badges:Badge[]=[];
    const manual=db.prepare("SELECT unread,observed FROM inbox_counts WHERE slot=? AND handle=? ORDER BY observed DESC LIMIT 1").get(slot,handle);
    if(manual)badges.push({source:"手动记录",at:String(manual.observed),value:Number(manual.unread)});
    if(studio?.unread!=null)badges.push({source:"创作者首页",at:studio.observed,value:studio.unread});
    if(report?.unread!=null)badges.push({source:"报表",at:report.imported,value:report.unread});
    const week=studio?.weekly??fallback?.report?.weekly;
    if(week)samples.push({source:studio?.weekly?"创作者周报":"历史周报",at:studio?.weekly?studio.observed:fallback!.report!.capturedAt,
      period:week.from+" 至 "+week.to,views:week.views,comments:week.comments,visits:week.visits,fans:week.netFans});
    if(report){
      const total=(key:"views"|"comments")=>report.works.reduce<number|null>((n,w)=>w[key]==null?n:(n??0)+w[key]!,null);
      const top=report.works.filter(w=>w.comments).sort((a,b)=>b.comments!-a.comments!)[0];
      samples.push({source:"导入报表",period:report.works.length+" 篇作品累计",at:report.imported,views:total("views"),comments:total("comments"),
        highlight:top?top.title+" · "+top.comments+" 条评论":undefined});
    }
    const hub=db.prepare("SELECT day,source,MAX(collected) AS at,SUM(views) AS views,SUM(comments) AS comments,COUNT(*) AS n FROM returns_daily WHERE slot=? AND source IN ('mt','studio') GROUP BY day,source ORDER BY day DESC,at DESC LIMIT 1").get(slot);
    if(hub)samples.push({source:hub.source==="mt"?"历史导入":"作品管理页",period:hub.day+" · "+hub.n+" 篇累计",at:String(hub.at),views:hub.views as number|null,comments:hub.comments as number|null});
    const latest=studio?.latest;
    if(latest&&!studio.weekly)samples.push({source:"创作者首页",period:"最新作品累计",at:studio.observed,views:latest.views,comments:latest.comments});
    return {slot,handle,revision:binding?.revision??"",nickname:studio?.nickname||report?.nickname||fallback?.profile.nickname||handle,
      stats:recent(samples),badge:recent(badges),latest};
  });
}
export type TeamRow=ReturnType<typeof teamData>[number];

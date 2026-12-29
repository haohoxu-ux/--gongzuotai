import {centerStats} from "./douyin-center.ts";
import {database,readReport,slotOf} from "./desktop-store.ts";
import {studioProfile,storedPeriod} from "./studio-sync.ts";
import {record} from "./connections.ts";
import {teamData} from "./team-data.ts";
import {dayTotals} from "./studio-days.ts";
import {weeklyReport,studioWorks,reportKey} from "./weekly.ts";
import {monday,plusDays,progress} from "./week-model.ts";
import type {DouyinData} from "./douyin-snapshot.ts";

type Sample={day:string;work:string;source:string;views:number|null;comments:number|null};
export function trend(points:Sample[],from:string,end:string){
  const known=new Map(points.map(p=>[p.day+"|"+p.work,p]));
  const groups=Map.groupBy(points,p=>p.day);
  return Array.from({length:1+(Date.parse(end)-Date.parse(from))/86400000},(_,i)=>{
    const day=plusDays(from,i);
    let views:number|null=null,comments:number|null=null,n=0,replies=0;
    for(const p of groups.get(day)??[]){
      if(p.day!==day||day>end)continue;
      const prev=known.get(plusDays(day,-1)+"|"+p.work);
      if(!prev||prev.source!==p.source)continue;
      if(p.views!=null&&prev.views!=null){views=(views??0)+p.views-prev.views;n++}
      if(p.comments!=null&&prev.comments!=null){comments=(comments??0)+p.comments-prev.comments;replies++}
    }
    return {day,views,comments,n,replies};
  });
}
export function monitor(slot:string,offset:number,pilot:DouyinData|null,range?:{from:string;to:string}){
  slotOf(slot);
  if(!Number.isInteger(offset)||offset<0||offset>4)throw Error("请查看最近五周。");
  const today=new Date(Date.now()+28800000).toISOString().slice(0,10);
  const from=range?.from??plusDays(monday(),-7*offset),to=range?.to??(offset?plusDays(from,6):today);
  const key=reportKey(from,to);
  const team=teamData(pilot);
  const me=team.find(r=>r.slot===slot)!;
  const id=me.handle||"";
  const studio=studioProfile(slot);
  const report=readReport(slot);
  const fallback=pilot?.profile.accountId===slot&&(!id||pilot.profile.douyinId===id)?pilot.report:null;
  const latest=studio?.weekly??fallback?.weekly;
  const center=centerStats(slot,id,from,to);
  const period=center.period??[latest,storedPeriod(slot,id,from)].find(s=>s?.from===from&&s.to===to)??dayTotals(slot,id,from,to);
  const week=key.startsWith("@")?null:weeklyReport(key,pilot);
  const row=week?.rows.find(r=>r.slot===slot);
  const same=row&&(!row.owner||row.owner===id);
  const entry=same?row.data:null;
  const csv=(report?.works??fallback?.works??[]).filter(w=>w.date>=from&&w.date<=to);
  const web=studioWorks(slot,from,to);
  const useWeb=web.length>0&&(!csv.length||web[0].collected>=(report?.imported??fallback?.capturedAt??""));
  const works=(useWeb?web:csv).map(w=>({date:w.date,title:w.title,views:w.views,comments:w.comments,likes:w.likes}))
    .sort((a,b)=>(b.views??-1)-(a.views??-1));
  const points=database().prepare("SELECT day,work,source,views,comments FROM returns_daily WHERE slot=? AND day BETWEEN ? AND ? ORDER BY day DESC").all(slot,plusDays(from,-1),to) as Sample[];
  const choices=[...new Set(points.map(p=>p.source))].map(source=>({source,days:trend(points.filter(p=>p.source===source),from,to)}));
  const count=(s:typeof choices[number])=>s.days.filter(d=>d.views!=null).length;
  const best=choices.sort((a,b)=>count(b)-count(a))[0];
  const daily=database().prepare("SELECT day,views,comments FROM account_days WHERE slot=? AND handle=? AND day BETWEEN ? AND ?").all(slot,id,from,to) as {day:string;views:number;comments:number|null}[];
  const byDate=new Map(daily.map(d=>[d.day,d]));
  const days=daily.length?trend([],from,to).map(d=>({...d,...byDate.get(d.day)})):best?.days??trend([],from,to);
  const confirmed=same&&row.verified;
  const p=entry?progress(entry):null;
  const known=works.filter(w=>w.views!=null);
  const all=studioWorks(slot,"2000-01-01",today);
  const readable=all.filter(w=>w.views!=null);
  const dates=all.map(w=>w.date).sort();
  const account={fans:center.audience?.fans??studio?.fans,asOf:center.audience?.asOf,totalViews:studio?.totalViews,
    videoCount:studio?.videoCount,total:all.length,readable:readable.length,views:readable.length?readable.reduce((sum,w)=>sum+w.views!,0):null,
    earliestDate:dates[0],latestDate:dates.at(-1),observed:all[0]?.collected??studio?.observed};
  return {from,to,today,account,workViews:known.length?known.reduce((sum,w)=>sum+w.views!,0):null,known:known.length,registered:!!record(slot)?.handle,team:team.map(r=>({slot:r.slot,name:r.nickname,linked:!!record(r.slot)?.handle})),me,latest,works,
    workSource:useWeb?"创作者后台":"本机报表",snapshot:useWeb?web[0].collected:report?.imported??fallback?.capturedAt,
    source:daily.length?"daily":best?.source,days,previousOwner:!!row&&!same,
    stats:{views:confirmed?entry?.views:period?.views,comments:confirmed?entry?.comments:period?.comments,
      posts:confirmed?entry?.posts:center.period?.posts??(works.length||(studio?.videoCount===0?0:null)),likes:confirmed?entry?.likes:period?.likes,
      messages:entry?.messages,leads:entry?.leads.filter(l=>l.status==="已加微信"||l.status==="未加微信").length,
      waiting:p?.waiting,added:p?.added,confirmed:!!confirmed},
    coverage:week?.rows.filter(r=>r.verified).length};
}
export type Monitor=ReturnType<typeof monitor>;

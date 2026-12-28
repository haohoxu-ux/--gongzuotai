import {database,readReport,slotOf} from "./desktop-store.ts";
import {studioProfile,storedPeriod} from "./studio-sync.ts";
import {record} from "./connections.ts";
import {teamData} from "./team-data.ts";
import {weeklyReport,studioWorks} from "./weekly.ts";
import {monday,plusDays,progress} from "./week-model.ts";
import type {DouyinData} from "./douyin-snapshot.ts";

type Sample={day:string;work:string;source:string;views:number|null;comments:number|null};
export function trend(points:Sample[],from:string,end:string){
  const known=new Map(points.map(p=>[p.day+"|"+p.work,p]));
  return Array.from({length:7},(_,i)=>{
    const day=plusDays(from,i);
    let views:number|null=null,comments:number|null=null,n=0,replies=0;
    for(const p of points){
      if(p.day!==day||day>end)continue;
      const prev=known.get(plusDays(day,-1)+"|"+p.work);
      if(!prev||prev.source!==p.source)continue;
      if(p.views!=null&&prev.views!=null){views=(views??0)+p.views-prev.views;n++}
      if(p.comments!=null&&prev.comments!=null){comments=(comments??0)+p.comments-prev.comments;replies++}
    }
    return {day,views,comments,n,replies};
  });
}
export function monitor(slot:string,offset:number,pilot:DouyinData|null){
  slotOf(slot);
  if(!Number.isInteger(offset)||offset<0||offset>4)throw Error("请查看最近五周。");
  const today=new Date(Date.now()+28800000).toISOString().slice(0,10);
  const from=plusDays(monday(),-7*offset),to=offset?plusDays(from,6):today;
  const team=teamData(pilot);
  const me=team.find(r=>r.slot===slot)!;
  const id=me.handle||"";
  const studio=studioProfile(slot);
  const report=readReport(slot);
  const fallback=pilot?.profile.accountId===slot&&(!id||pilot.profile.douyinId===id)?pilot.report:null;
  const latest=studio?.weekly??fallback?.weekly;
  const period=[latest,storedPeriod(slot,id,from)].find(s=>s?.from===from&&s.to===to);
  const week=offset?weeklyReport(plusDays(from,7),pilot):null;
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
  const confirmed=same&&row.verified;
  const p=entry?progress(entry):null;
  return {from,to,registered:!!record(slot)?.handle,team:team.map(r=>({slot:r.slot,name:r.nickname,linked:!!record(r.slot)?.handle})),me,latest,works,
    workSource:useWeb?"创作者后台":"本机报表",snapshot:useWeb?web[0].collected:report?.imported??fallback?.capturedAt,
    source:best?.source,days:best?.days??trend([],from,to),previousOwner:!!row&&!same,
    stats:{views:confirmed?entry?.views:period?.views,comments:confirmed?entry?.comments:period?.comments,
      posts:confirmed?entry?.posts:works.length||null,likes:confirmed?entry?.likes:period?.likes,
      messages:entry?.messages,leads:entry?.leads.filter(l=>l.status==="已加微信"||l.status==="未加微信").length,
      waiting:p?.waiting,added:p?.added,confirmed:!!confirmed},
    coverage:week?.rows.filter(r=>r.verified).length};
}
export type Monitor=ReturnType<typeof monitor>;

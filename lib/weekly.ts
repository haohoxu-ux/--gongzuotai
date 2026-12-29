import {centerStats} from "./douyin-center.ts";
import {dayTotals} from "./studio-days.ts";
import {z} from "zod";
import {accounts,teacherAccounts} from "./accounts.ts";
import {database,readReport,savedOwner} from "./desktop-store.ts";
import {record} from "./connections.ts";
import {studioProfile,storedPeriod} from "./studio-sync.ts";
import type {DouyinData} from "./douyin-snapshot.ts";
import {monday,plusDays,entry,validateEntry,type Week,type WeeklyRow} from "./week-model.ts";

const slots=(["sun","yang","xu"] as const).flatMap(teacherAccounts);
export function reportKey(from:string,to:string){
  const today=new Date(Date.now()+28800000).toISOString().slice(0,10);
  if(!z.iso.date().safeParse(from).success||!z.iso.date().safeParse(to).success||from<"2000-01-01"||to>today||from>to)
    throw Error("请选择有效起止日期，结束日期不能早于开始日期或晚于北京时间今天。");
  const next=plusDays(to,1);
  if(next<=monday()&&plusDays(from,6)===to&&new Date(from+"T00:00:00Z").getUTCDay()===1)return next;
  return "@"+from+"~"+to;
}
function checkDate(day:string){
  if(day.startsWith("@")){
    const [from,to]=day.slice(1).split("~");
    if(reportKey(from,to)!==day)throw Error("统计区间无效。");
    return;
  }
  if(!z.iso.date().safeParse(day).success||day<"2000-01-01"||day>monday()||new Date(day+"T00:00:00Z").getUTCDay()!==1)
    throw Error("请选择已经到来的统计周一。");
}
function read(day:string,slot:string){
  const row=database().prepare("SELECT data FROM weekly_stats WHERE monday=? AND slot=?").get(day,slot);
  return row?JSON.parse(String(row.data)) as WeeklyRow:undefined;
}
function persist(day:string,r:WeeklyRow){
  database().prepare("INSERT OR REPLACE INTO weekly_stats VALUES(?,?,?)").run(day,r.slot,JSON.stringify(r));
}
export function studioWorks(slot:string,from:string,to:string){
  return database().prepare(`WITH ranked AS (
    SELECT d.published AS date,r.title,r.views,r.comments,r.likes,r.shares,r.saves,r.collected,
      ROW_NUMBER() OVER(PARTITION BY r.work ORDER BY r.day DESC) AS pos
    FROM returns_daily r JOIN work_dates d USING(slot,source,work)
    WHERE r.slot=? AND r.source='studio' AND d.published BETWEEN ? AND ?)
    SELECT * FROM ranked WHERE pos=1 ORDER BY collected DESC`).all(slot,from,to) as
    {date:string;title:string;views:number|null;comments:number|null;likes:number|null;shares:number|null;saves:number|null;collected:string}[];
}
function collect(slot:string,from:string,to:string,pilot:DouyinData|null){
  const report=readReport(slot),studio=studioProfile(slot);
  const id=record(slot)?.handle||report?.handle||savedOwner(slot);
  const fallback=pilot?.profile.accountId===slot&&(!id||id===pilot.profile.douyinId)?pilot:null;
  const owner=id||fallback?.profile.douyinId||"";
  const center=centerStats(slot,owner,from,to).period;
  const match=center??[studio?.weekly,storedPeriod(slot,owner,from),fallback?.report?.weekly].find(w=>w?.from===from&&w.to===to)??dayTotals(slot,owner,from,to);
  let works:WeeklyRow["works"]=(report?.works??fallback?.report?.works??[]).filter(w=>w.date>=from&&w.date<=to)
    .map(({date,time,title,views,likes,comments,saves,shares})=>({date,time,title,views,likes,comments,saves,shares,collected:report?.imported??fallback?.report?.capturedAt}));
  const web=studioWorks(slot,from,to);
  const fromStudio=web.length>0&&(!works.length||web[0].collected>=(report?.imported??fallback?.report?.capturedAt??""));
  if(fromStudio)
    works=web.map(({date,title,views,likes,comments,shares,saves,collected})=>({date,title,views,likes,comments,shares,saves,collected}));
  const origin=[match?"平台同期数据":"",works.length?"作品清单 · 发布数量":""].filter(Boolean).join(" / ");
  const name=studio?.nickname||report?.nickname||fallback?.profile.nickname||owner;
  return {works,owner,origin,fromStudio,data:{name,posts:center?.posts??(works.length||null),views:match?.views??null,likes:match?.likes??null,
    comments:match?.comments??null,fans:null,messages:null,leads:[],note:"",reviewed:false}};
}
export function weeklyReport(day=monday(),pilot:DouyinData|null=null):Week{
  checkDate(day);
  const custom=day.startsWith("@");
  const [from,to]=custom?day.slice(1).split("~"):[plusDays(day,-7),plusDays(day,-1)];
  const rows=slots.map(a=>{
    const existing=read(day,a.id);
    const old=existing??(!custom?read("@"+from+"~"+to,a.id):undefined);
    if(old&&!existing)persist(day,old);
    if(old&&(old.verified||old.updated))return old;
    const {works,owner,origin,data}=collect(a.id,from,to,pilot);
    const sample={works,owner,origin,data};
    if(old?.owner&&old.owner!==sample.owner)return old;
    if(old){
      if(!sample.works.length&&old.works.length){sample.works=old.works;sample.data.posts=old.data.posts}
      if(sample.data.views==null&&old.data.views!=null){
        sample.data.views=old.data.views;sample.data.likes=old.data.likes;sample.data.comments=old.data.comments;
      }
      if(old.data.name&&!sample.data.name)sample.data.name=old.data.name;
      sample.origin=[sample.data.views!=null?"平台同期数据":"",sample.works.length?"作品清单 · 发布数量":""].filter(Boolean).join(" / ");
    }
    const next:WeeklyRow={slot:a.id,version:old?.version??0,verified:false,updated:"",...sample};
    if(old&&JSON.stringify(old)===JSON.stringify(next))return old;
    next.version++;persist(day,next);
    return next;
  });
  return {monday:day,latest:monday(),from,to,rows,custom};
}
const post=z.strictObject({monday:z.string(),slot:z.string(),version:z.int().positive(),data:entry,verified:z.boolean()});
export function saveWeekly(raw:unknown){
  const input=post.safeParse(raw);
  if(!input.success)throw Error("请核对统计字段，数量须为非负整数，备注或线索过长请精简。");
  const {monday:day,slot,version,data,verified}=input.data;
  checkDate(day);
  if(!accounts.some(a=>a.id===slot))throw Error("未找到账号位。");
  const reason=validateEntry(data,verified);
  if(reason)throw Error(reason);
  const db=database();
  db.exec("BEGIN IMMEDIATE");
  try{
    const old=read(day,slot);
    if(!old||old.version!==version)throw Error("这份周报已更新，请关闭并刷新后重新核对。");
    const row={...old,version:version+1,data,verified,updated:new Date().toISOString()};
    persist(day,row);
    db.exec("COMMIT");return row;
  }catch(e){db.exec("ROLLBACK");throw e}
}

const runtime=globalThis as typeof globalThis & {orbitWeekly?:ReturnType<typeof setInterval>};
export function startWeekly(){
  if(runtime.orbitWeekly)return;
  let last="";
  function tick(){
    const day=monday();
    if(last===day)return;
    try{
      const db=database();
      const prior=db.prepare("SELECT data FROM configuration WHERE id=2").get()?.data;
      let due=typeof prior==="string"&&prior<day?plusDays(prior,7):day;
      while(due<=day){
        weeklyReport(due);
        db.prepare("INSERT OR REPLACE INTO configuration VALUES(2,?)").run(due);
        due=plusDays(due,7);
      }
      last=day;
    }catch{console.error("本周统计初始化失败，将自动重试。")}
  }
  tick();
  runtime.orbitWeekly=setInterval(tick,60000);runtime.orbitWeekly.unref();
}

// Snapshot deltas compare the same work and source at the two collection times.
// Keep them separate from platform totals, which cover an entire calendar period.
function comparable(slot:string,from:string,to:string){
  const set=database().prepare(`SELECT e.source,COUNT(*) AS count,SUM(e.views-b.views) AS views,
    MIN(b.collected) AS baseline,MAX(e.collected) AS at
    FROM returns_daily e JOIN returns_daily b USING(slot,source,work)
    WHERE e.slot=? AND b.day=? AND e.day=? AND e.source IN ('csv','studio')
      AND e.views IS NOT NULL AND b.views IS NOT NULL AND b.collected<e.collected
    GROUP BY e.source ORDER BY count DESC,at DESC LIMIT 1`).get(slot,plusDays(from,-1),to);
  return set?{views:Number(set.views),count:Number(set.count),source:set.source==="studio"?"后台":"报表",at:String(set.at),baseline:String(set.baseline)}:undefined;
}
export function weeklyView(day:string|undefined,pilot:DouyinData|null):Week{
  const week=weeklyReport(day,pilot);
  for(const row of week.rows){
    const link=record(row.slot);
    const now=collect(row.slot,week.from,week.to,pilot);
    const otherOwner=!!row.owner&&row.owner!==now.owner;
    const {views,likes,comments}=now.data;
    row.capture={
      revision:link?.handle&&!otherOwner?link.revision:"",
      otherOwner,
      period:!otherOwner&&views!=null?{views,likes,comments}:undefined,
      delta:otherOwner?undefined:comparable(row.slot,week.from,week.to),
      works:otherOwner?[]:now.works,
      source:now.fromStudio?"后台":"报表"
    };
  }
  return week;
}

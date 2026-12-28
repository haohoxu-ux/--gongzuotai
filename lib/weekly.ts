import {z} from "zod";
import {accounts,teacherAccounts} from "./accounts.ts";
import {database,readReport,savedOwner} from "./desktop-store.ts";
import {record} from "./connections.ts";
import {studioProfile,storedPeriod} from "./studio-sync.ts";
import type {DouyinData} from "./douyin-snapshot.ts";
import {monday,plusDays,entry,validateEntry,type Week,type WeeklyRow} from "./week-model.ts";

const slots=(["sun","yang","xu"] as const).flatMap(teacherAccounts);
function checkDate(day:string){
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
    SELECT d.published AS date,r.title,r.views,r.comments,r.likes,r.collected,
      ROW_NUMBER() OVER(PARTITION BY r.work ORDER BY r.day DESC) AS pos
    FROM returns_daily r JOIN work_dates d USING(slot,source,work)
    WHERE r.slot=? AND r.source='studio' AND d.published BETWEEN ? AND ?)
    SELECT * FROM ranked WHERE pos=1 ORDER BY collected DESC`).all(slot,from,to) as
    {date:string;title:string;views:number|null;comments:number|null;likes:number|null;collected:string}[];
}
function collect(slot:string,from:string,to:string,pilot:DouyinData|null){
  const report=readReport(slot),studio=studioProfile(slot);
  const id=record(slot)?.handle||report?.handle||savedOwner(slot);
  const fallback=pilot?.profile.accountId===slot&&(!id||id===pilot.profile.douyinId)?pilot:null;
  const owner=id||fallback?.profile.douyinId||"";
  const match=[studio?.weekly,storedPeriod(slot,owner,from),fallback?.report?.weekly].find(w=>w?.from===from&&w.to===to);
  let works:WeeklyRow["works"]=(report?.works??fallback?.report?.works??[]).filter(w=>w.date>=from&&w.date<=to)
    .map(({date,time,title,views})=>({date,time,title,views}));
  const web=studioWorks(slot,from,to);
  if(web.length&&(!works.length||web[0].collected>=(report?.imported??fallback?.report?.capturedAt??"")))
    works=web.map(({date,title,views})=>({date,title,views}));
  const origin=[match?"同周期周报 · 播放、点赞、评论":"",works.length?"作品清单 · 发布数量":""].filter(Boolean).join(" / ");
  const name=studio?.nickname||report?.nickname||fallback?.profile.nickname||owner;
  return {works,owner,origin,data:{name,posts:works.length||null,views:match?.views??null,likes:match?.likes??null,
    comments:match?.comments??null,fans:null,messages:null,leads:[],note:"",reviewed:false}};
}
export function weeklyReport(day=monday(),pilot:DouyinData|null=null):Week{
  checkDate(day);
  const from=plusDays(day,-7),to=plusDays(day,-1);
  const rows=slots.map(a=>{
    const old=read(day,a.id);
    if(old&&(old.verified||old.updated))return old;
    const sample=collect(a.id,from,to,pilot);
    if(old?.owner&&old.owner!==sample.owner)return old;
    if(old){
      if(!sample.works.length&&old.works.length){sample.works=old.works;sample.data.posts=old.data.posts}
      if(sample.data.views==null&&old.data.views!=null){
        sample.data.views=old.data.views;sample.data.likes=old.data.likes;sample.data.comments=old.data.comments;
      }
      if(old.data.name&&!sample.data.name)sample.data.name=old.data.name;
      sample.origin=[sample.data.views!=null?"同周期周报 · 播放、点赞、评论":"",sample.works.length?"作品清单 · 发布数量":""].filter(Boolean).join(" / ");
    }
    const next:WeeklyRow={slot:a.id,version:old?.version??0,verified:false,updated:"",...sample};
    if(old&&JSON.stringify(old)===JSON.stringify(next))return old;
    next.version++;persist(day,next);
    return next;
  });
  return {monday:day,latest:monday(),from,to,rows};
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

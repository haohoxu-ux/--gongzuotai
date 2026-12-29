import {z} from "zod";

export function plusDays(date:string,n:number){
  return new Date(Date.parse(date+"T00:00:00Z")+86400000*n).toISOString().slice(0,10);
}
// Reports are keyed by the Monday on which the previous full week is reviewed.
export function monday(now=Date.now()){
  const day=new Date(now+8*3600000);
  return plusDays(day.toISOString().slice(0,10),-((day.getUTCDay()+6)%7));
}
export const fields={posts:"视频发布数量",views:"视频播放量",likes:"视频点赞量",fans:"新增关注人数",messages:"私信",comments:"评论"};
export type Metric=keyof typeof fields;
export const metrics=Object.keys(fields) as Metric[];
export const outcomes=["待确认","已加微信","未加微信","非线索"] as const;
export const sources=["私信","评论","评论和私信"] as const;
const count=z.int().nonnegative().max(999999999999).nullable();
export const entry=z.strictObject({
  name:z.string().trim().max(80),posts:count,views:count,likes:count,fans:count,messages:count,comments:count,
  note:z.string().trim().max(1500),reviewed:z.boolean(),
  leads:z.array(z.strictObject({id:z.uuid(),alias:z.string().trim().max(64),source:z.enum(sources),status:z.enum(outcomes),note:z.string().trim().max(350)})).max(1000)
});
export type Entry=z.infer<typeof entry>;
export type Lead=Entry["leads"][number];
export type ReportWork={date:string;time?:string;title:string;views:number|null;likes?:number|null;comments?:number|null;shares?:number|null;saves?:number|null;collected?:string};
export type Capture={revision:string;works:ReportWork[];source:string;period?:{views:number;likes:number|null;comments:number|null};delta?:{views:number;count:number;at:string;baseline:string;source:string};otherOwner:boolean};
export type WeeklyRow={slot:string;owner:string;version:number;data:Entry;verified:boolean;updated:string;
  origin:string;works:ReportWork[];capture?:Capture};
export type Week={custom?:boolean;monday:string;latest:string;from:string;to:string;rows:WeeklyRow[]};
export function progress(data:Entry){
  const added=data.leads.filter(l=>l.status==="已加微信").length;
  const waiting=data.leads.filter(l=>l.status==="待确认").length;
  const messages=data.leads.filter(l=>l.source!=="评论").length;
  const comments=data.leads.filter(l=>l.source!=="私信").length;
  const remaining=Math.max(0,(data.messages??0)-messages)+Math.max(0,(data.comments??0)-comments);
  return {added,waiting,messages,comments,remaining};
}
export function validateEntry(d:Entry,final:boolean){
  const p=progress(d);
  const names=d.leads.map(l=>l.alias.trim().toLowerCase()).filter(Boolean);
  if(new Set(names).size!==names.length||new Set(d.leads.map(l=>l.id)).size!==d.leads.length)return "同一账号内请合并同一人的记录。可选「评论和私信」，重名时请加识别标记。";
  if((d.messages!=null&&p.messages>d.messages)||(d.comments!=null&&p.comments>d.comments))return "登记人数超过了互动数，请核对私信和评论。";
  if(!final)return "";
  if(!d.name.trim())return "请填写账号名称。";
  const missing=metrics.filter(k=>d[k]==null);
  if(missing.length)return "请补全"+missing.map(k=>fields[k]).join("、")+"。没有时填 0。";
  if(d.leads.some(l=>!l.alias.trim()))return "请给每条线索填写昵称或代号。";
  if(p.waiting)return "还有 "+p.waiting+" 条线索需要确认是否已加微信。";
  if(p.remaining&&!d.reviewed)return "请核对其余互动，补录线索或确认没有遗漏。";
  return "";
}

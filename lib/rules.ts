import {z} from "zod";
import {platforms,channels, type TeacherId} from "./accounts.ts";
export const order=["sun","yang","xu"] as const;
export const rule=z.strictObject({
  enabled:z.boolean(),sort:z.enum(["name","old","new"]),
  channels:z.array(z.enum(channels)).min(1).max(5).refine(a=>new Set(a).size===a.length),
  times:z.array(z.iso.time({precision:-1})).max(24).refine(a=>new Set(a).size===a.length),
  gap:z.int().min(1).max(1440),
});
const single=rule.refine(r=>r.channels.every(c=>platforms.some(p=>p===c)),"该老师没有第二个账号");
export const rules=z.strictObject({
  root:z.string().trim().min(3).max(220),
  priority:z.array(z.enum(order)).length(3).refine(a=>new Set(a).size===3),
  sun:rule,yang:single,xu:single,
});
export type Rules=z.infer<typeof rules>;
export function defaults(root:string):Rules{
  const init=()=>rule.parse({enabled:true,channels:[...platforms],sort:"name",times:[],gap:10});
  return {root,priority:[...order],sun:init(),yang:init(),xu:init()};
}
export function planTime(now:number,after:number,person:TeacherId,settings:Rules){
  const config=settings[person];
  const earliest=Math.max(Math.ceil(now/60000)*60000,after);
  const local=new Date(earliest+28800000).toISOString();
  const times=[...config.times].sort();
  if(!times.length)return earliest;
  const next=times.find(t=>t>=local.slice(11,16));
  const date=next?local.slice(0,10):new Date(earliest+28800000+86400000).toISOString().slice(0,10);
  return Date.parse(date+"T"+(next??times[0])+":00+08:00");
}

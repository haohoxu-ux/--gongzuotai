import {extname} from "node:path";
import type {Account} from "./accounts.ts";
import type {Plan} from "./local-report.ts";
import {checkCaption} from "./plan-check.ts";

export const platformKeys={"抖音":"douyin","小红书":"xhs","视频号":"channels"};
export function project(plan:Plan,platform:Account["platform"],episode:string,now=Date.now()){
  const {body,topics}=checkCaption(plan,platform);
  const schedule=plan.date+"T"+plan.time+":00+08:00",wait=Date.parse(schedule)-now;
  const covers:Record<string,string>={};
  const fields=platform==="视频号"?{shortTitle:plan.title}:{title:plan.title};
  return {version:1,id:episode,name:plan.title,video:"成片"+extname(plan.filename!).toLowerCase(),
    ...(plan.timed&&wait>0?{schedule}:{}),requiredTags:[],covers,
    platforms:{[platformKeys[platform]]:{...fields,body,topics,covers:[] as string[]}}};
}

import type {Account} from "./accounts.ts";
import type {Plan} from "./local-report.ts";
import {splitCaption} from "./topics.ts";

export function titleCheck(raw:string,platform:Account["platform"]){
  const max={"抖音":30,"小红书":20,"视频号":16}[platform],min=platform==="视频号"?6:1;
  const title=raw.trim(),length=[...title].length;
  const issue=!length?"请填写标题":length>max?"当前 "+length+" 字，最多 "+max+" 字，超出 "+(length-max)+" 字":
    length<min?"当前 "+length+" 字，至少 "+min+" 字，还差 "+(min-length)+" 字":"";
  // Suggest punctuation-only edits. Never cut a word or alter numbers, links or names.
  let suggestion="";
  if(length>max){
    const withoutEnd=title.replace(/[。.，,、；;！!？?]+$/u,"").trimEnd();
    const compact=withoutEnd.replace(/(\p{Script=Han})[，,](?=\p{Script=Han})/gu,"$1");
    suggestion=[withoutEnd,compact].find(t=>[...t].length>=min&&[...t].length<=max)??"";
  }
  return {length,min,max,issue,suggestion};
}

export function checkCaption(plan:Plan,platform:Account["platform"]){
  const {issue}=titleCheck(plan.title,platform);
  if(issue)throw Error(platform+"标题"+issue+"。");
  const caption=splitCaption(plan.body);
  const topics=caption.topics,body=caption.body||(platform==="小红书"?plan.title:"");
  if([...body].length>1000||platform==="抖音"&&topics.length>5)throw Error("正文最多 1000 字，抖音最多 5 个话题，请先编辑。");
  return {body,topics};
}

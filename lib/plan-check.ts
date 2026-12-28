import type {Account} from "./accounts.ts";
import type {Plan} from "./local-report.ts";
import {splitCaption} from "./topics.ts";

export function checkCaption(plan:Plan,platform:Account["platform"]){
  const max={"抖音":30,"小红书":20,"视频号":16}[platform],min=platform==="视频号"?6:1;
  if([...plan.title].length>max||[...plan.title].length<min)throw Error(platform+"标题需 "+min+" 至 "+max+" 字，请先编辑。");
  const {body,topics}=splitCaption(plan.body);
  if(platform==="小红书"&&!body)throw Error("小红书需要正文，请先编辑计划。");
  if([...body].length>1000||platform==="抖音"&&topics.length>5)throw Error("正文最多 1000 字，抖音最多 5 个话题，请先编辑。");
  return {body,topics};
}

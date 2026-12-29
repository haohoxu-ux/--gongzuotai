import {database,listPlans,slotOf} from "./desktop-store.ts";
import {dispatchList} from "./delivery.ts";
import {z} from "zod";
import {randomUUID} from "node:crypto";

export type Step={label:string,status:"检查中"|"通过"|"待核对"|"中断"|"记录",detail:string,at:number};
type Entry={time:number,steps:Step[],version:number,plan:string,run:string};
function db(){
  const d=database();
  d.exec("CREATE TABLE IF NOT EXISTS flight_checks(slot TEXT,plan TEXT,version INTEGER,run TEXT PRIMARY KEY,time INTEGER,steps TEXT)");
  return d;
}
export function recorder(slot:string,id:string,version:number){
  const run=randomUUID(),steps:Step[]=[];
  return (label:string,status:Step["status"],detail="")=>{
    try{
      const at=Date.now();
      if(steps.at(-1)?.label===label&&steps.at(-1)?.status==="检查中")steps.pop();
      if(status==="中断"&&steps.at(-1)?.status==="检查中")steps[steps.length-1].status="中断";
      steps.push({label,status,detail,at});
      const d=db();
      d.prepare("INSERT OR REPLACE INTO flight_checks VALUES(?,?,?,?,?,?)").run(slot,id,version,run,at,JSON.stringify(steps));
      d.prepare("DELETE FROM flight_checks WHERE slot=? AND run NOT IN (SELECT run FROM flight_checks WHERE slot=? ORDER BY time DESC LIMIT 30)").run(slot,slot);
    }catch{/* Diagnostic storage must never restart or interrupt an upload. */}
  };
}
export function reason(e:unknown){
  const s=e instanceof Error?e.message:"";
  return [/过期|登录|扫码|验证/,/账号|登记/,/定时|时间/,/封面|图片/,/标题|文案|正文|话题/,/视频|文件/,/重复|已有记录|正在处理/,/窗口|浏览器|页面|发布页/]
    .map((p,i)=>p.test(s)?["需重新登录或验证","账号未核对或已切换","请检查计划时间和平台限制","请检查图片格式与裁剪","请核对标题、正文和话题限制","请检查视频是否完整且可播放","请核对已有任务，避免重复上传","请检查专用窗口和发布页"][i]:"").find(Boolean)||"未能完成此步骤，请核对平台页面";
}
export function snapshot(slot:string,id?:string|null){
  const platform=slotOf(slot).platform;
  const plans=listPlans(slot),jobs=dispatchList(slot);
  const rows=db().prepare("SELECT * FROM flight_checks WHERE slot=? ORDER BY time DESC").all(slot);
  const entries=rows.filter(r=>(!id||id===r.plan)&&plans.some(p=>p.id===r.plan&&p.version===r.version)).map(r=>{
    const steps=JSON.parse(String(r.steps)) as Step[];
    const last=steps.at(-1);
    if(last?.status==="检查中"&&Date.now()-last.at>300000){last.status="待核对";last.detail="超过五分钟无进展，请检查平台后再操作"}
    return {...r,steps} as unknown as Entry;
  });
  const done=plans.filter(p=>jobs.some(j=>j.id===p.id&&["manual","sent"].includes(j.state))).length;
  return {platform,done,total:plans.length,entries:entries.map(e=>({run:e.run,time:e.time,steps:e.steps,title:plans.find(p=>p.id===e.plan)?.title}))};
}
export type Snapshot=ReturnType<typeof snapshot>;
const providers={
  DeepSeek:"https://api.deepseek.com/chat/completions",
  OpenAI:"https://api.openai.com/v1/chat/completions",
  "通义千问":"https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions"
};
export async function askPilot(raw:unknown){
  const {provider,key,model,question,report}=z.strictObject({provider:z.enum(["本机","DeepSeek","OpenAI","通义千问"]),model:z.string().trim().max(100),key:z.string().max(512),question:z.string().trim().min(1).max(1200),report:z.string().max(4000)}).parse(raw);
  const prompt="你是星舰驾驶舱的只读助手，简短中文解答。仅依据提供的检查记录，不能声称已操作、发布或查看平台。上传不等于发布。最终由用户在平台点击发布。避免重复上传，不索取密钥、验证码。左侧建计划，右侧上传填写。小红书正文留空使用标题。周报在团队数据。";
  const user=report+"\n问题："+question;
  const local=provider==="本机";
  if(!local&&(!key.trim()||!model))throw Error("请填写模型和密钥");
  try{
    const base="http://127.0.0.1:11434/api/";
    const opts={redirect:"error",cache:"no-store"} as const;
    let name=model;
    if(local){
      const res=await fetch(base+"tags",{...opts,signal:AbortSignal.timeout(2500)});
      name=(await res.json()).models.find((x:{name:string})=>!/(embed|cloud)/i.test(x.name))?.name;
      if(!name)throw Error();
    }
    const response=await fetch(local?base+"generate":providers[provider],{...opts,method:"POST",signal:AbortSignal.timeout(60000),
      headers:{"Content-Type":"application/json",...(!local?{Authorization:"Bearer "+key.trim()}:{})},
      body:JSON.stringify(local?{model:name,prompt:prompt+"\n"+user,stream:false,options:{num_predict:500}}:{model:name,messages:[{role:"system",content:prompt},{role:"user",content:user}]})});
    if(!response.ok)throw Error();
    const json=await response.json(),answer=local?json.response:json.choices?.[0]?.message?.content;
    if(typeof answer!=="string"||!answer.trim())throw Error();
    return answer.slice(0,3500);
  }catch{throw Error(local?"本机 Ollama 未就绪，请使用离线帮助或配置云端模型。":"模型未响应，请检查网络、模型名称和密钥。")}
}

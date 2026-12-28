import {z} from "zod";
const value=z.int().nullable().optional();
const input=z.strictObject({period:z.tuple([z.iso.date(),z.iso.date()]),
  stats:z.strictObject({views:value,comments:value,likes:value,posts:value,messages:value,leads:value,waiting:value,added:value,confirmed:z.boolean()}),
  works:z.array(z.tuple([value,value,value])).max(10)});
export async function insights(raw:unknown){
  const stats=input.parse(raw);
  const base="http://127.0.0.1:11434/api/";
  const unavailable="未检测到本机 Ollama 文本模型，当前仅展示规则建议。";
  try{
    const tags=await fetch(base+"tags",{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(2500)});
    const model=(await tags.json()).models.find((m:{name:string})=>!/(embed|cloud)/i.test(m.name))?.name;
    if(!model)return unavailable;
    const res=await fetch(base+"generate",{method:"POST",redirect:"error",headers:{"Content-Type":"application/json"},
      signal:AbortSignal.timeout(80000),body:JSON.stringify({model,stream:false,options:{num_predict:400},
        prompt:"你是升学视频运营顾问。基于以下数据用简短中文提出两条具体跟进或选题建议，附数字依据。缺失值未知，不能推测咨询。stats 是统计期总量，leads是人工确认咨询，added是加微信人数。works 按播放排序，每项为单篇累计播放、点赞、评论，不代表期间增长。不能把留言当成咨询。"+JSON.stringify(stats)})});
    if(res.ok){
      const answer=(await res.json()).response;
      if(typeof answer==="string"&&answer.trim())return "AI 建议 · "+answer.trim().slice(0,1200);
    }
    return "模型未能生成建议，请检查本机模型。";
  }catch{return "本机 AI 服务未响应。"+unavailable}
}

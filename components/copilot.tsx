"use client";
import {useEffect,useState,useRef} from "react";
import {Orbit,X,Copy,Settings2,Send,ChevronDown} from "lucide-react";
import type {Snapshot} from "@/lib/copilot";
import "./copilot.css";

const modes=["离线帮助","本机","DeepSeek","通义千问","OpenAI"];
const stamp=(t:number)=>new Date(t).toLocaleString("zh-CN",{hour12:false});
function localHelp(q:string,data?:Snapshot){
  if(/封面|裁剪|图片/.test(q))return "抖音请分别核对竖版和横版。小红书请看 3∶4 预览。若画面不符，在已打开的发布页更换封面即可，无需重传视频。";
  if(/正文|文案|标题|话题/.test(q))return "导入视频会读取文件名作为标题。小红书正文留空时会使用标题。话题可手动添加或选择 AI 匹配。平台没识别话题时，请在正文编辑器里重新选中候选项。";
  if(/登录|扫码|账号/.test(q))return "先选老师和平台，再点击账号名称下的连接按钮。请在专用窗口登录，核对账号后再上传。";
  if(/时间|定时/.test(q))return "编辑计划，设置未来的北京时间并勾选同步定时。若平台未接受，请在发布页手动选取允许的时间，最后由你确认。";
  if(/数据|周报|统计/.test(q))return "打开顶部团队数据，选择统计周和老师。评论与私信需核实是否属于咨询，再确认是否已加微信。";
  if(/多少|几条|剩|队列/.test(q)&&data)return "当前账号共 "+data.total+" 条计划，已完成 "+data.done+" 条，尚未标记完成 "+(data.total-data.done)+" 条。";
  if(/发布|上传|新建/.test(q))return "左侧建计划，右侧选上传填写。平台已出现视频时请先核对草稿，不要重传。亲自在平台发布后，回工作台标记已发布。";
  return "离线帮助支持账号、发布、封面、正文、定时、队列和周报。开放式提问可在右上角设置本机 Ollama 或云端模型。";
}
function saveImage(report:string){
  const canvas=document.createElement("canvas"),lines=report.split("\n").flatMap(l=>l.match(/.{1,30}/gu)||[]);
  canvas.width=900;canvas.height=118+lines.length*44;
  const ctx=canvas.getContext("2d")!;
  ctx.fillStyle="#0c1626";ctx.fillRect(0,0,900,canvas.height);
  ctx.font="24px Microsoft YaHei UI";
  lines.forEach((line,i)=>{
    ctx.fillStyle=/待核对|中断/.test(line)?"#ffc187":/通过/.test(line)?"#65e3d3":"#dcecff";
    ctx.fillText(line,34,55+i*44);
  });
  ctx.fillStyle="#a7bed7";ctx.fillText("封面差异   □ 小   ▧ 中   ■ 大   / 换行       不含原图",34,canvas.height-30);
  const a=document.createElement("a");a.href=canvas.toDataURL();a.download="星舰诊断-"+Date.now()+".png";a.click();
}
export function Copilot({slot}:{slot:string}){
  const ref=useRef<HTMLDialogElement>(null),[open,setOpen]=useState(false),[plan,setPlan]=useState(""),[run,setRun]=useState("");
  const [data,setData]=useState<Snapshot>(),[failed,setFailed]=useState(false),[settings,configure]=useState(false);
  const [mode,choose]=useState(modes[0]),[key,secret]=useState(""),[model,setModel]=useState("");
  const [q,input]=useState(""),[answer,reply]=useState(""),[busy,pending]=useState(false),[copy,setCopy]=useState("");
  const endpoint="/api/local/"+slot+"?copilot";
  function show(id=""){
    setRun("");setPlan(id);setData(undefined);setCopy("");reply("");input("");configure(false);setOpen(true);ref.current?.showModal();
  }
  useEffect(()=>{
    const listener=(e:Event)=>show((e as CustomEvent).detail);
    window.addEventListener("open-copilot",listener);
    return ()=>window.removeEventListener("open-copilot",listener);
  },[]);
  useEffect(()=>{
    let stopped=false,timer:ReturnType<typeof setTimeout>;
    async function tick(){
      try{
        const r=await fetch(endpoint+(open&&plan?"&plan="+encodeURIComponent(plan):""),{cache:"no-store"});
        if(!r.ok)throw Error();
        const d=await r.json();
        if(!Array.isArray(d?.entries)||!d.entries.every((e:Snapshot["entries"][number])=>Array.isArray(e?.steps)&&e.steps.every(s=>typeof s?.label==="string"&&typeof s.detail==="string")))throw Error();
        if(!stopped){setData(d);setFailed(false)}
      }catch{if(!stopped)setFailed(true)}
      if(!stopped)timer=setTimeout(tick,open?1800:10000);
    }
    void tick();return ()=>{stopped=true;clearTimeout(timer)};
  },[endpoint,open,plan]);
  const entry=data?.entries.find(e=>e.run===run)??data?.entries[0];
  const issue=entry?.steps.find(s=>s.status==="中断"&&s.detail)||entry?.steps.find(s=>s.status==="待核对"||s.status==="中断");
  const report=["星舰副驾 v0.1.7 · "+data?.platform,"计划 "+data?.total+" · 已完成 "+data?.done,
    ...(entry?[stamp(entry.time),...entry.steps.map(s=>stamp(s.at).split(" ").pop()+" "+s.label+" · "+s.status+" "+s.detail)]:["暂无本版本诊断"])].join("\n");
  async function ask(question:string){
    if(!question.trim()||busy||!data||failed)return;
    input(question);
    if(mode===modes[0]){
      reply(/失败|报错|异常|哪里|怎么处理/.test(question)?issue?issue.label+" · "+issue.detail+"。"+localHelp(issue.label+issue.detail+"发布",data):"没有记录到明确异常。请核对平台页面，检查通过不表示已发布。":localHelp(question,data));return;
    }
    pending(true);reply("");
    try{
      const r=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json","x-orbit":"desktop"},body:JSON.stringify({provider:mode,key,model,question,report})});
      const json=await r.json();reply(json.answer||json.error||"请求未完成");
    }catch{reply("无法连接本地工作台")}finally{pending(false)}
  }
  return <>
    <button className="pilot-launch" onClick={()=>show()} aria-label="星舰副驾"><Orbit size={18}/>{issue?"待核对":"星舰副驾"}</button>
    <dialog ref={ref} className="pilot" aria-label="星舰副驾" onClose={()=>{setOpen(false);secret("");choose(modes[0]);setModel("")}}>
      <header><Orbit size={23}/><strong>星舰副驾</strong><small>{mode}</small>
        <button aria-label="模型设置" onClick={()=>configure(!settings)} disabled={busy}><Settings2 size={18}/></button>
        <button aria-label="关闭副驾" onClick={()=>ref.current?.close()}><X size={18}/></button></header>
      {settings?<section>
        <label>问答方式<select value={mode} onChange={e=>{choose(e.target.value);secret("");setModel("");reply("")}}>{modes.map(m=><option key={m}>{m}</option>)}</select></label>
        {mode===modes[0]?<p>离线帮助使用内置规则，无需密钥。诊断始终在本机运行。</p>:mode==="本机"?<p>使用本机 Ollama 的首个可用文本模型。</p>:<>
          <label>模型名称<input value={model} onChange={e=>setModel(e.target.value)} placeholder="填写服务商提供的模型 ID"/></label>
          <label>API Key<input type="password" autoComplete="off" value={key} onChange={e=>secret(e.target.value)}/></label>
          <p>点击提问才向 {mode} 发送本次问题和下方脱敏报告。请勿填写学生信息。密钥仅在本次面板打开期间使用。</p></>}
        <button onClick={()=>configure(false)}>返回诊断</button>
      </section>:failed?<p>无法读取本机检查记录，正在重试…</p>:!data?<p>读取检查记录中…</p>:<>
      <section><strong>{data.platform} · 发布检查</strong><p>计划 {data.total}　已完成 {data.done}　未完成 {data.total-data.done}</p>
        {entry?<><select aria-label="检查记录" value={run} onChange={e=>{setRun(e.target.value);reply("");setCopy("")}}>
          <option value="">跟随最新检查</option>{data.entries.map(e=><option key={e.run} value={e.run}>{stamp(e.time)} · {e.title}</option>)}</select>
          <p>{entry.title} · {stamp(entry.time)}</p>
          {entry.steps.map((s,i)=><div className="pilot-check" key={i}><span>{s.label}</span><b data-state={s.status}>{s.status}</b>{s.detail&&<small>{s.label.endsWith("图差异")?<>{s.detail.replaceAll("/","\n")}　□ 小 ▧ 中 ■ 大</>:s.detail}</small>}</div>)}
        </>:<p>还没有检查记录。点击「上传填写」后，这里会自动显示进度。旧版记录不会补录。</p>}
        <details><summary>预览脱敏报告 <ChevronDown size={14}/></summary><pre>{report}</pre></details>
        <button onClick={async()=>{try{await navigator.clipboard.writeText(report);setCopy("已复制，可粘贴给 Codex")}catch{setCopy("请展开报告手动复制")}}}><Copy size={15}/>{copy||"复制诊断报告"}</button> <button onClick={()=>saveImage(report)}>保存诊断图</button>
      </section>
      <section><strong>问副驾</strong><p>{mode===modes[0]?"离线解答 · 右上角可设置 AI":mode==="本机"?"使用本机 Ollama":"将向 "+mode+" 发送问题和脱敏报告"}</p>
        {mode===modes[0]&&<nav>{["哪里报错了？","封面不对","如何定时"].map(t=><button key={t} onClick={()=>ask(t)}>{t}</button>)}</nav>}
        <form onSubmit={e=>{e.preventDefault();void ask(q)}}><input maxLength={1200} placeholder="输入问题…" value={q} onChange={e=>input(e.target.value)}/><button disabled={busy||!q.trim()} aria-label="发送问题"><Send size={17}/></button></form>
        <p role="status">{busy?"正在回答…":answer}</p></section></>}
    </dialog>
  </>;
}

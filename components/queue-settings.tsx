"use client";
import {useEffect,useState} from "react";
import {ArrowUp,FolderOpen,Plus,X} from "lucide-react";
import {channelOf,slotLabel,teacherAccounts,teacherFor,type Account} from "@/lib/accounts";
import type {Rules} from "@/lib/rules";
import type {scanState} from "@/lib/inbox";

function shift<T>(all:T[],i:number){
  const next=[...all];[next[i],next[i-1]]=[next[i-1],next[i]];return next;
}
export function QueueSettings({account}:{account:Account}){
  const [cfg,setCfg]=useState<Rules>();
  const [state,setState]=useState<ReturnType<typeof scanState>>();
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const id=account.teacherId;
  const url="/api/local/"+account.id;
  useEffect(()=>{
    let live=true;
    async function check(){
      try{
        const response=await fetch(url+"?scan",{cache:"no-store"});
        if(!response.ok)throw Error();
        const result=await response.json();
        if(live){setCfg(prev=>prev??result.settings);setState(result.state)}
      }catch{if(live)setNotice("连接本机服务失败")}
    }
    void check();const timer=setInterval(check,5000);
    return ()=>{live=false;clearInterval(timer)};
  },[url]);
  if(!cfg)return <p>{notice||"正在读取规则…"}</p>;
  const rule=cfg[id];
  const targets=teacherAccounts(id);
  const label=(target:string)=>slotLabel(targets.find(a=>channelOf(a)===target)!);
  function edit(changes:Partial<Rules>){setCfg(prev=>prev&&({...prev,...changes}));setNotice("")}
  const update=(data:Partial<typeof rule>)=>edit({[id]:{...rule,...data}});
  async function add(name:string,digest:string){
    setBusy(true);
    try{
      const response=await fetch(url+"?restore",{method:"POST",headers:{"x-orbit":"desktop","Content-Type":"application/json"},body:JSON.stringify({name,digest,revision:state?.revision})});
      const result=await response.json();
      if(!response.ok)throw Error(result.error);
      setState(result);setNotice("已加入"+slotLabel(account)+"本机计划。");
      window.dispatchEvent(new Event("orbit-connection"));
    }catch(error){setNotice((error as Error).message)}
    finally{setBusy(false)}
  }
  async function save(){
    setBusy(true);
    try{
      const response=await fetch(url+"?settings",{method:"POST",headers:{"x-orbit":"desktop","Content-Type":"application/json"},body:JSON.stringify(cfg)});
      const result=await response.json();
      if(!response.ok)throw Error(result.error);
      setCfg(result.settings);setState(undefined);setNotice("已保存。已有成片可在目录记录中单独加入。");
    }catch(error){setNotice((error as Error).message)}
    finally{setBusy(false)}
  }
  return <div className="rule-form">
    <label>视频总目录 · 三位老师共用<input aria-label="视频总目录" value={cfg.root} onChange={e=>edit({root:e.target.value})}/></label>
    <p className="flight-note"><FolderOpen size={14}/> 当前读取　{state?.folder??"正在检查目录…"}</p>
    {!!state?.items?.length&&<details className="scan-log">
      <summary>{account.name} · {slotLabel(account)}　目录记录（{state.items.length}）</summary>
      {state.items.map(item=><div key={item.name}><span>{item.name}</span><small>{item.status}</small>
        {item.canAdd&&<button disabled={busy} onClick={()=>add(item.name,item.digest)}>加入计划</button>}</div>)}
    </details>}
    <div className="order-row">老师顺序{cfg.priority.map((person,i)=><button key={person} disabled={!i} onClick={()=>edit({priority:shift(cfg.priority,i)})}>{teacherFor(person).name}{i>0&&<ArrowUp size={12}/>}</button>)}</div>
    <label className="enable-watch"><input type="checkbox" checked={rule.enabled} onChange={e=>update({enabled:e.target.checked})}/>{account.name} · 自动读取成片</label>
    <label>视频顺序<select value={rule.sort} aria-label="视频顺序" onChange={e=>update({sort:e.target.value as typeof rule.sort})}>
      <option value="name">按文件名，01、02、03…</option><option value="old">修改时间从早到晚</option><option value="new">修改时间从晚到早</option>
    </select></label>
    <div>目标账号 · 点击箭头提前</div>
    <div className="order-row">
      {rule.channels.map((p,i)=><div key={p}>{i>0&&<button aria-label={"提前"+label(p)} onClick={()=>update({channels:shift(rule.channels,i)})}><ArrowUp size={14}/></button>}{label(p)}
        <button disabled={rule.channels.length===1} aria-label={"移除"+label(p)} onClick={()=>update({channels:rule.channels.filter(c=>c!==p)})}><X size={14}/></button></div>)}
      {targets.map(channelOf).filter(p=>!rule.channels.includes(p)).map(p=><button key={p} onClick={()=>update({channels:[...rule.channels,p]})}><Plus size={13}/>{label(p)}</button>)}
    </div>
    <div className="order-row">每日首发时段<button disabled={rule.times.length>=24} onClick={()=>update({times:[...rule.times,"19:30"]})}><Plus size={14}/>添加时间</button></div>
    {rule.times.map((t,i)=><div className="order-row" key={i}><input type="time" value={t} aria-label={"时段"+(i+1)} onChange={e=>update({times:rule.times.map((v,j)=>i===j?e.target.value:v)})}/><button onClick={()=>update({times:rule.times.filter((_,j)=>i!==j)})}>移除</button></div>)}
    {new Set(rule.times).size!==rule.times.length&&<p className="error-text">时段重复，请调整时间。</p>}
    <label>发布间隔（分钟）<input type="number" min="1" max="1440" value={rule.gap||""} onChange={e=>update({gap:Number(e.target.value)})}/></label>
    <p className="flight-note">北京时间。每个时段安排一条成片，其他目标账号依次顺延。未设时段时，同一轮发现的成片按老师顺序错开。工作台运行时每 5 秒检查一次，当前仅生成本机计划。</p>
    {state?.error&&<p className="error-text">{state.error}</p>}
    {state?.waiting?<p>{state.waiting} 条视频等待复制完成</p>:null}
    <div className="rule-save">
    {notice&&<p role="status">{notice}</p>}
    <button className="light-action" disabled={busy||!rule.gap||rule.gap>1440||!Number.isInteger(rule.gap)||rule.times.includes("")||new Set(rule.times).size!==rule.times.length} onClick={save}>保存规则</button></div>
  </div>;
}

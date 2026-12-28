"use client";
import {useEffect,useState} from "react";
import type {Account} from "@/lib/accounts";
import type {daily} from "@/lib/maitian";
import {localTime} from "./common";

type Data=ReturnType<typeof daily>;
const names:Record<string,string>={mt:"麦田",csv:"报表",studio:"后台"};
export function DailyPanel({account,compact=false}:{account:Account;compact?:boolean}){
  const [data,setData]=useState<Data>();
  const [mode,setMode]=useState("csv");
  const [opts,setOpts]=useState<Data["settings"]>();
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const url="/api/local/"+account.id+"?daily";
  useEffect(()=>{
    let active=true;
    const load=async()=>{
      try{
        const res=await fetch(url,{cache:"no-store"});
        if(!res.ok)throw Error();
        const result:Data=await res.json();
        if(!active)return;
        setData(result);setOpts(result.settings);
        setMode(result.settings.web?"studio":result.settings.path?"mt":"csv");
      }catch{if(active)setNotice("本机日报加载失败")}
    };
    void load();
    const timer=setInterval(()=>void fetch(url,{cache:"no-store"}).then(r=>r.ok?r.json():null).then(r=>{if(active&&r)setData(r)}).catch(()=>{}),60000);
    return ()=>{active=false;clearInterval(timer)};
  },[url]);
  if(!data||!opts)return <p className="flight-note">{notice}</p>;
  const settings={...opts,web:mode==="studio",path:mode==="mt"?opts.path.trim():""};
  const invalid=!opts.time||mode==="mt"&&!settings.path;
  const changed=Object.keys(settings).some(k=>settings[k as keyof typeof settings]!==data.settings[k as keyof typeof settings]);
  async function run(action:"save"|"pull"){
    setBusy(true);setNotice("");
    try{
      const res=await fetch(url,{method:"POST",headers:{"x-orbit":"desktop","Content-Type":"application/json"},
        body:JSON.stringify(action==="save"?{action,settings}:{action})});
      const result=await res.json();
      if(!res.ok)throw Error(result.error||"操作失败");
      setData(result);
      if(action==="save")setNotice("已保存，仅适用于当前账号。");
      else window.dispatchEvent(new Event("orbit-report"));
    }catch(e){setNotice((e as Error).message)}
    finally{setBusy(false)}
  }
  return <section className="flight-card day-card">
    <details>
      <summary>{compact?"每日监控":"每日数据回传"}　{data.settings.enabled?"每天 "+data.settings.time+" · "+(data.settings.web?"创作者后台":data.settings.path?"麦田":"CSV"):compact?"未开启 · 点此设置":"手动读取"}</summary>
      {compact&&<p className="flight-note">要自动读取平台，请选「创作者后台」，勾选每日读取，设置时间并保存。只对当前账号生效。</p>}
      <div className="day-setting">
        <select aria-label="回传来源" disabled={busy} value={mode} onChange={e=>{setMode(e.target.value);setOpts({...opts,path:opts.path||data.suggestion,enabled:false});setNotice("")}}>
          <option value="csv">本机 CSV</option><option value="mt">麦田数据库</option><option value="studio">创作者后台 · 试用</option>
        </select>
        <label><input type="checkbox" disabled={busy} checked={opts.enabled} onChange={e=>setOpts({...opts,enabled:e.target.checked})}/>每日读取</label>
        <input type="time" aria-label="每日回传时间" disabled={busy} value={opts.time} onChange={e=>setOpts({...opts,time:e.target.value})}/>
        {mode==="mt"&&<input className="hub-path" aria-label="麦田数据库路径" placeholder="请选择麦田 data 目录下的 hub.db，粘贴完整路径" disabled={busy} value={opts.path} onChange={e=>setOpts({...opts,path:e.target.value})}/>}
        <button className="quiet-action" disabled={busy||!!invalid} onClick={()=>run("save")}>保存设置</button>
        <button className="light-action" disabled={busy||changed||!!invalid} onClick={()=>run("pull")}>{busy?"处理中…":"立即读取"}</button>
      </div>
      <p className="flight-note">{mode==="mt"?"只读本账号导出并在麦田登记的工程。需麦田完成数据采集。":mode==="studio"?"运行时会打开登录窗口，读取可验证的主页概览和管理页当前载入的作品。需要已登记账号且页面可核对 ID。仅在平台允许时启用。":"更新模板报表并保存到 "+data.csv}　按北京时间运行，需保持工作台开启。</p>
      {notice&&<p role="status">{notice}</p>}
    </details>
    {data.log&&<p className="flight-note">{localTime(String(data.log.checked))}　{String(data.log.message)}</p>}
    {!compact&&data.history.length>0&&<><div className="day-table"><table><thead><tr>{["日期","来源","作品","累计播放","较昨日","点赞","评论","收藏","分享"].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{data.history.map(d=><tr key={d.day+d.source} title={d.top?"播放最高 · "+d.top:""}>
        <td>{d.day.slice(5)}</td><td>{names[d.source]}</td><td>{d.n}</td><td>{d.views?.toLocaleString()??"—"}</td>
        <td>{d.matches?(d.delta>0?"+":"")+d.delta.toLocaleString()+" ("+d.matches+"条)":"—"}</td>
        {[d.likes,d.comments,d.saves,d.shares].map((n,i)=><td key={i}>{n?.toLocaleString()??"—"}</td>)}
      </tr>)}</tbody></table></div>
      <p className="flight-note">按来源单独统计已知值。增量只比较昨天也有播放记录的同一批作品。</p></>}
  </section>;
}

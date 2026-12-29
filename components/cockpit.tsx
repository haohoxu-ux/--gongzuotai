"use client";

import {Copilot} from "./copilot";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Activity, ArrowLeft, ArrowUpRight, Maximize, Minimize, PenLine, Plus, ChartNoAxesCombined } from "lucide-react";
import { accounts, platforms, slotLabel, teacherFor, type Account, type TeacherId } from "@/lib/accounts";
import type { DouyinData, Report } from "@/lib/douyin-snapshot";
import { Avatar, formatCount } from "./common";
import { BrandIcon, Planet } from "./planet";
import { ConnectAccount } from "./connect-account";
import { PublishDesk } from "./publish-desk";
import {DailyPanel} from "./daily-panel";
import { ImportedReview, Insights } from "./import-report";
import { analyze, type LocalReport } from "@/lib/local-report";
import type { StudioProfile } from "@/lib/studio-sync";
import { DouyinReview } from "./douyin-data";

type Platform=Account["platform"];
type Section="home"|"publish"|"review"|"inbox";
const people:TeacherId[]=["sun","yang","xu"];
const find=(teacher:TeacherId,platform:Platform)=>accounts.find(a=>a.teacherId===teacher && a.platform===platform)!;

function Tools({account}:{account:Account}){
  const [time,setTime]=useState("");
  const [full,setFull]=useState(false);
  const [error,setError]=useState(false);
  useEffect(()=>{
    const formatter=new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
    const tick=()=>setTime(formatter.format(new Date()));
    const update=()=>{setError(false);setFull(!!document.fullscreenElement)};
    tick();update();
    const timer=setInterval(tick,10000);
    document.addEventListener("fullscreenchange",update);
    return ()=>{clearInterval(timer);document.removeEventListener("fullscreenchange",update)};
  },[]);
  return <div className="right-tools">
    <time title="北京时间">{time}</time>
    <Link className="team-entry" href={"/team?account="+account.id}><ChartNoAxesCombined size={17}/>团队数据</Link>
    <button className="expand" aria-label={full?"退出全屏":"全屏驾驶舱"} title={full?"退出全屏":"全屏驾驶舱"}
      onClick={async()=>{try{if(full)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{setError(true)}}}>{full?<Minimize/>:<Maximize/>}</button>
    {error&&<button className="fullscreen-error" onClick={()=>setError(false)}>当前窗口不支持全屏，点击关闭</button>}
  </div>;
}

function Curve({works}:{works:Report["works"]}){
  const [index,setIndex]=useState<number>();
  const points=works.filter(w=>w.views!=null).slice(0,14).reverse();
  if(points.length<2)return null;
  const peak=Math.max(1,...points.map(p=>p.views!));
  const coords=points.map((w,i)=>({x:i*480/(points.length-1),y:66-60*w.views!/peak}));
  const line=coords.map(({x,y},i)=>{
    if(!i)return "M0 "+y;
    const prev=coords[i-1],mid=(prev.x+x)/2;
    return "C"+mid+" "+prev.y+" "+mid+" "+y+" "+x+" "+y;
  }).join(" ");
  const focus=index==null?undefined:points[index];
  return <div className="curve" onMouseLeave={()=>setIndex(undefined)} onBlur={()=>setIndex(undefined)}>
    <div className="curve-caption">{focus?<span>{focus.date.slice(5)} · {focus.title.split("#")[0]} · {formatCount(focus.views!)} 播放</span>:<>最近 {points.length} 条有数据作品 · 累计播放量</>}</div>
    <svg viewBox="0 0 480 76" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="lightFill" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#69adff" stopOpacity=".4"/><stop offset="1" stopColor="#529fff" stopOpacity="0"/></linearGradient></defs>
      <path d="M0 23H480 M0 48H480" stroke="#96b3d722" strokeDasharray="3 5"/>
      <path d={line+"L480 76H0Z"} fill="url(#lightFill)"/>
      <path d={line} fill="none" stroke="#80beff" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
    </svg>
    {coords.map((pt,i)=><button key={i} style={{left:pt.x/4.8+"%",top:pt.y/76*100+"%"}} aria-label={points[i].title+" "+points[i].views+" 播放"} onFocus={()=>setIndex(i)} onMouseEnter={()=>setIndex(i)} onClick={()=>setIndex(i)} data-focus={i===(index??points.length-1)}/>)}
  </div>;
}

function Signals({data,href,imported,profile,platform,children}:{children?:React.ReactNode;platform:Platform;profile?:StudioProfile;data:DouyinData|null;href:string;imported:LocalReport|null}){
  const stats=imported?analyze(imported.works):null;
  const report=data?.report,w=profile?.weekly??report?.weekly;
  const latest=profile?.latest;
  const notes=platform==="小红书";
  return <section className="flight-card signals" aria-label="数据概览">
    <div className="flight-heading"><h2><Activity/>数据概览</h2>
      {children}
      <Link href={href}>{href.startsWith("/?")?"返回驾驶舱":"作品复盘"}<ArrowUpRight/></Link>
    </div>
    {imported&&stats&&!profile?.weekly?<><div className="signal-values">
      <div><span>作品数</span><strong>{imported.works.length}</strong></div>
      <div><span>累计播放</span><strong>{stats.views==null?"—":formatCount(stats.views)}</strong></div>
      <div><span>互动率</span><strong>{stats.rate}</strong></div>
    </div><Curve works={imported.works}/></>:w?<><div className="signal-values">
      {[[notes?"观看数":"播放量",formatCount(w.views)],[notes?"主页访客":"主页访问",formatCount(w.visits)],[notes?"净涨粉":"净增粉丝",(w.netFans>0?"+":"")+formatCount(w.netFans)]].map(([name,value])=><div key={name}><span>{name}</span><strong>{value}</strong></div>)}
      <small>{w.from.slice(5).replace("-","/")} – {w.to.slice(5).replace("-","/")}</small>
    </div>
    {notes&&profile?.weekly?<div className="studio-latest note-summary">
      <span>笔记数据{profile.weekly.exposure!=null?" · 曝光 "+formatCount(profile.weekly.exposure):""}</span>
      <strong>点赞 {formatCount(w.likes)}　评论 {formatCount(w.comments)}　{profile.weekly.saves!=null?"收藏 "+formatCount(profile.weekly.saves)+"　":""}分享 {formatCount(w.shares)}</strong>
    </div>:latest?<div className="studio-latest"><span>最新作品 · 累计播放 {formatCount(latest.views)}</span>
      <strong title={latest.title}>{latest.title}</strong>
      <span>点赞 {latest.likes}　评论 {latest.comments}　分享 {latest.shares}</span></div>:
      <Curve works={imported?.works??report?.works??[]}/>}</>:<Link className="flight-empty" href={href}><Activity/>暂无账号数据，查看接入状态</Link>}
  </section>;
}

function Board({account,data,report,profile,handle}:{profile?:StudioProfile;handle?:string;account:Account;data:DouyinData|null;report:LocalReport|null}){
  const [open,setOpen]=useState({handle,n:0});
  const router=useRouter();
  const base="/accounts/"+account.id;
  return <>
    <div className="identity" aria-live="polite">
      <h1>{profile?.nickname??report?.nickname??data?.profile.nickname??(handle||account.name+" · "+slotLabel(account))}</h1>
      <div className="account-line">
        {profile?null:report?<span>{account.platform} · {report.handle}　 本机报表</span>:data?<span>抖音号 {data.profile.douyinId}　 历史快照</span>:null}
        <ConnectAccount account={account} nickname={profile?.nickname??report?.nickname??data?.profile.nickname}/>
      </div>
      <div className="primary-actions">
        <button className="light-action" onClick={()=>setOpen(prev=>({handle,n:prev.n+1}))}><Plus/>新建发布</button>
        <Link className="quiet-action" href={"/content?account="+account.id}><PenLine/>写文案</Link>
      </div>
    </div>
    <div className="dock">
      <PublishDesk key={account.id+"-"+(handle||"")} account={account} report={data?.report} full={false} go={()=>router.push(base+"/publish")} openNew={open.handle===handle?open.n:0} nickname={profile?.nickname??report?.nickname??data?.profile.nickname}/>
    </div>
  </>;
}

export function Cockpit({douyin,initialId,section="home"}:{douyin:DouyinData|null;initialId?:string;section?:Section;targetId?:string}){
  const params=useSearchParams();
  const router=useRouter();
  const id=initialId??params.get("account");
  const account=accounts.find(a=>a.id===id)??accounts[0];
  const home=section==="home";
  const [reports,setReports]=useState<Record<string,LocalReport|null>>({});
  const [profiles,setProfiles]=useState<Record<string,StudioProfile|undefined>>({});
  const [handles,setHandles]=useState<Record<string,string>>({});
  const handle=handles[account.id];
  const profile=profiles[account.id];
  const report=reports[account.id]??null;
  const owner=handle||report?.handle;
  const data=account.id===douyin?.profile.accountId&&handle!==undefined&&(!owner||owner===douyin.profile.douyinId)?douyin:null;
  const ownerKey=account.id+"-"+(handle||report?.handle||data?.profile.douyinId||"");
  useEffect(()=>{
    const slot=account.id;
    const url="/api/local/"+slot;
    let live=true,checking=false,version=0,repeat=false;
    let lastHandle:string|undefined;
    function apply(result:{handle:string;profile?:StudioProfile;report:LocalReport|null}){
      if(!live)return;
      lastHandle=result.handle;
      setHandles(old=>({...old,[slot]:result.handle}));
      setProfiles(old=>({...old,[slot]:result.profile}));
      setReports(old=>({...old,[slot]:result.report}));
    }
    async function refresh(){
      const request=++version;
      const response=await fetch(url+"?report",{cache:"no-store"}).catch(()=>null);
      if(!response?.ok)return;
      const result=await response.json();
      if(request===version)apply(result);
    }
    function notify(detail:object){
      if(live)window.dispatchEvent(new CustomEvent("orbit-studio-result",{detail:{slot,...detail}}));
    }
    async function check(event?:Event){
      const detail=(event as CustomEvent|undefined)?.detail;
      if(detail?.slot&&detail.slot!==slot)return;
      const manual=!!detail?.manual;
      const dialog=document.querySelector<HTMLDialogElement>("dialog.account-dialog[open]");
      if(!live||document.hidden||(!dialog&&document.querySelector("dialog[open]")))return;
      if(dialog?.dataset.pause==="true")return;
      const ticket=dialog?.dataset.ticket;
      if(checking){
        if(manual)repeat=true;
        return;
      }
      checking=true;
      const request=++version;
      try{
        const response=await fetch(url+"?studio",{method:"POST",headers:{"x-orbit":"desktop",...(ticket?{"x-login-ticket":ticket}:{})}});
        const result=await response.json();
        if(!live)return;
        if(request!==version){if(manual)notify({error:"账号资料已更新，请重新识别。"});return}
        if(!response.ok){if(!ticket||dialog?.dataset.ticket===ticket)notify({error:result.error,manual});return}
        const current=result.connection.handle;
        const changed=lastHandle!==undefined&&lastHandle!==current;
        apply({...result,handle:current});
        if(changed||(ticket&&result.detected)){
          window.dispatchEvent(new Event("orbit-connection"));
          router.refresh();
        }
        notify({...result,changed,manual,ticket});
      }catch{if(manual)notify({error:"无法连接本机服务，请重试。"})}
      finally{
        checking=false;
        if(repeat&&live){
          repeat=false;
          void check(new CustomEvent("retry",{detail:{slot,manual:true}}));
        }
      }
    }
    // Only read the other slot's saved display name. Never open its login window.
    const peer=account.number&&accounts.find(a=>a.teacherId===account.teacherId&&a.platform===account.platform&&a.id!==slot);
    if(peer)void fetch("/api/local/"+peer.id+"?report",{cache:"no-store"}).then(async res=>{
      if(!res.ok)return;
      const result=await res.json();
      if(!live)return;
      setHandles(old=>({...old,[peer.id]:result.handle}));
      setProfiles(old=>({...old,[peer.id]:result.profile}));
      setReports(old=>({...old,[peer.id]:result.report??null}));
    }).catch(()=>{});
    void refresh().then(()=>check());
    const timer=setInterval(check,8000);
    const whenVisible=()=>{if(!document.hidden)void check()};
    document.addEventListener("visibilitychange",whenVisible);
    window.addEventListener("focus",check);
    window.addEventListener("orbit-studio-check",check);
    window.addEventListener("orbit-report",refresh);
    window.addEventListener("orbit-connection",refresh);
    return ()=>{
      live=false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange",whenVisible);
      window.removeEventListener("focus",check);
      window.removeEventListener("orbit-studio-check",check);
      window.removeEventListener("orbit-report",refresh);
      window.removeEventListener("orbit-connection",refresh);
    };
  },[account,router]);
  function switchAccount(next:Account){
    if(next.id===account.id)return;
    if(home)window.history.pushState(null,"","/?account="+next.id);
    else router.push("/accounts/"+next.id+"/"+section);
  }
  function selectPlatform(p:Platform){if(p!==account.platform)switchAccount(find(account.teacherId,p))}
  const platformPicker=<div className="channel-deck"><nav className="channel-switch" aria-label="切换平台">{platforms.map(p=>
    <button type="button" key={p} aria-pressed={account.platform===p} onClick={()=>selectPlatform(p)}><BrandIcon platform={p}/>{p}</button>)}</nav>
    {account.number&&<div className="slot-switch" role="group" aria-label={account.platform+"账号切换"}>
      {accounts.filter(a=>a.teacherId===account.teacherId&&a.platform===account.platform).map(a=>{
        const name=profiles[a.id]?.nickname||reports[a.id]?.nickname||handles[a.id];
        const current=a.id===account.id;
        return <button type="button" key={a.id} aria-pressed={current} onClick={()=>switchAccount(a)}
          aria-label={slotLabel(a)+(name?" · "+name:"")} title={slotLabel(a)+(name?" · "+name:"")}>
          <b>0{a.number}</b><span>{name||(handles[a.id]===""?"待连接":a.number+" 号")}</span>
          {handles[a.id]?<i aria-hidden="true"/>:handles[a.id]===""?<Plus size={14}/>:null}
        </button>;
      })}
    </div>}
  </div>;
  return <div className={"cockpit"+(home?" home-flight":" sub-flight")}>
    <header className="mast flight-width">
      <Link className="wordmark" href={"/?account="+account.id} aria-label="学识教育 · 星舰驾驶舱">
        <svg width="42" height="42" aria-hidden="true" viewBox="0 0 48 48" fill="none">
  <defs>
    <linearGradient id="wind" x1="35" x2="11" y1="4" y2="41" gradientUnits="userSpaceOnUse">
      <stop stop-color="#f7fcff"/><stop offset=".48" stop-color="#97d2ff"/><stop offset="1" stop-color="#438bff"/>
    </linearGradient>
  </defs>
  <path d="M4 33 28 5 21 27Z" fill="url(#wind)"/>
  <path d="m28 5 10 31-14-9Z" fill="url(#wind)"/>
  <path d="m22 30 4 3-9 11z" fill="#6cbaff"/>
  <path d="M14 21C-1 23-2 35 10 36c11 1 30-8 34-16 2-5-3-6-8-6" stroke="#8abfff" strokeWidth="1.65" strokeLinecap="round"/>
  <path d="m11 7 1.3 4.4L17 13l-4.7 1.6L11 19l-1.4-4.4L5 13l4.6-1.6Z" fill="white"/>
</svg>
        <span className="ship-title">星舰驾驶舱<small>学识教育<i/>XUESHI</small></span>
      </Link>
      <nav className="pilots" aria-label="老师工作区">
        {people.map(person=><button type="button" key={person} aria-pressed={person===account.teacherId}
          onClick={()=>switchAccount(find(person,account.platform))}>
          <Avatar account={find(person,account.platform)}/>{teacherFor(person).name}
        </button>)}
      </nav>
      <Tools account={account}/>
    </header>
    <main className="flight-width" id="main" aria-label={account.name+"的"+account.platform+"驾驶舱"}>
      {home?<div className="stage-grid">
        {platformPicker}
        <Planet key={account.teacherId} account={account} choose={switchAccount}/>
        <Board key={account.id} account={account} data={data} report={report} profile={profile} handle={handle}/>
      </div>:<>
        <div className="subnav"><Link href={"/?account="+account.id}><ArrowLeft size={16}/>返回驾驶舱</Link>{platformPicker}</div>
        {section==="review"&&<DailyPanel key={ownerKey} account={account}/>}
        {section==="publish"?<div className="dock full-dock"><PublishDesk key={ownerKey} account={account} report={data?.report} nickname={profile?.nickname??report?.nickname??data?.profile.nickname} full go={()=>{}} openNew={0}/></div>:
        section==="review"&&report?<ImportedReview key={account.id} report={report}/>:
        section==="review"&&profile?.weekly?<section className="studio-review"><h2>{profile.nickname} · {profile.handle}</h2><Signals platform={account.platform} profile={profile} data={data} imported={null} href={"/?account="+account.id}/></section>:
        section==="review"&&data?<>{data.report&&<Insights works={data.report.works}/>}<DouyinReview data={data}/></>:<section className="flight-card no-channel">
          <BrandIcon platform={account.platform}/><h2>{account.name} · {slotLabel(account)}</h2>
          <p>{section==="inbox"?"私信与线索未接入":"此账号还没有导入数据"}</p>
          <ConnectAccount key={account.id} account={account}/>
        </section>}
      </>}
      {home&&<footer className="flight-foot"><span>{account.name} · {slotLabel(account)}　北京时间</span><span>半自动 · 由你确认发布</span></footer>}
    </main>
    <Copilot key={ownerKey} slot={account.id}/>
  </div>;
}

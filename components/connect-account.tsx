"use client";
import {slotLabel} from "@/lib/accounts";
import {useEffect,useRef,useState} from "react";
import {ArrowLeft,ArrowLeftRight,Check,ChevronRight,Ellipsis,ExternalLink,Keyboard,Link2Off,LoaderCircle,RefreshCw,ScanLine,ShieldCheck,X} from "lucide-react";
import type {Account} from "@/lib/accounts";
import type {Connection} from "@/lib/connections";
import {validHandle} from "@/lib/identity";
import {BrandIcon} from "./planet";

const endpoints=(slot:string)=>"/api/local/"+slot+"?connection";
async function request(slot:string,body?:object):Promise<Connection>{
  const res=await fetch(endpoints(slot),body?{method:"POST",headers:{"Content-Type":"application/json","x-orbit":"desktop"},body:JSON.stringify(body)}:{cache:"no-store"});
  const result=await res.json();
  if(!res.ok)throw Error(result.error||"请从本机工作台打开");
  return result;
}
export function OpenCenter({account,label}:{account:Account;label?:string}){
  const [error,setError]=useState(false),[busy,setBusy]=useState(false);
  return <button type="button" className="quiet-action" disabled={busy} onClick={async()=>{
    setBusy(true);setError(false);
    try{await request(account.id,{action:"open"})}catch{setError(true)}finally{setBusy(false)}
  }}>{error?"打开失败，重试":label||"打开"+account.platform+"后台"}<ExternalLink size={15}/></button>;
}

type View="manage"|"waiting"|"manual"|"forget"|"done";
type Action="open"|"begin"|"resume"|"forget"|"switch"|"confirm";

export function ConnectAccount({account,nickname}:{account:Account;nickname?:string}){
  const [state,setState]=useState<Connection>();
  const [view,setView]=useState<View>("manage");
  const [busy,setBusy]=useState<Action>();
  const [checking,setChecking]=useState(false);
  const [error,setError]=useState("");
  const [menu,setMenu]=useState(false);
  const [handle,setHandle]=useState("");
  const [verified,setVerified]=useState(false);
  const [ticket,setTicket]=useState("");
  const session=useRef<{ticket:string;revision:string}|null>(null);
  const modal=useRef<HTMLDialogElement>(null);
  const sequence=useRef(0);
  const slot=account.id,platform=account.platform;
  const app=platform==="视频号"?"微信":platform;
  const idLabel=platform==="视频号"?"视频号 ID":platform+"号";
  const owner=state?.handle||state?.expected;
  const valid=validHandle(platform,handle.trim());
  const replacing=!!owner&&!!handle.trim()&&handle.trim()!==owner;
  const waiting=view==="waiting";
  const managing=view==="manage";
  const done=view==="done";
  const canGoBack=view==="manual"||view==="forget"||(waiting&&!!state?.handle);
  const [manualFrom,setManualFrom]=useState<View>("manage");

  function finish(){
    session.current=null;
    setTicket("");
    setMenu(false);
    setError("");
    setChecking(false);
    setView("done");
  }
  useEffect(()=>{
    let active=true;
    const id=++sequence.current;
    request(slot).then(r=>{if(active&&id===sequence.current)setState(r)}).catch(()=>{});
    function refresh(){
      if(modal.current?.open)return;
      const latest=++sequence.current;
      request(slot).then(r=>{if(active&&latest===sequence.current)setState(r)}).catch(()=>{});
    }
    window.addEventListener("orbit-connection",refresh);
    return ()=>{active=false;window.removeEventListener("orbit-connection",refresh)};
  },[slot]);
  useEffect(()=>{
    function onSync(event:Event){
      const detail=(event as CustomEvent).detail;
      if(detail.slot!==slot)return;
      if(detail.ticket&&detail.ticket!==session.current?.ticket){
        if(!modal.current?.open&&detail.detected)setState(detail.connection);
        return;
      }
      if(session.current&&!detail.ticket&&!detail.error)return;
      setChecking(false);
      if(detail.error){
        if(modal.current?.open)setError(detail.error);
        return;
      }
      if(!detail.connection)return;
      setState(detail.connection);
      if(!modal.current?.open)return;
      if(detail.detected){
        setError("");
        if(detail.changed||detail.ticket||view==="waiting"||(!state?.handle&&detail.connection.handle))finish();
      }else if(detail.manual)setError("请在登录窗口进入创作者首页，或手动填写账号。");
    }
    window.addEventListener("orbit-studio-result",onSync);
    return ()=>window.removeEventListener("orbit-studio-result",onSync);
  },[slot,state?.handle,view]);
  useEffect(()=>{
    if(!done)return;
    const timer=setTimeout(()=>modal.current?.close(),1300);
    return ()=>clearTimeout(timer);
  },[done]);

  function checkNow(){
    setChecking(true);
    setError("");
    window.dispatchEvent(new CustomEvent("orbit-studio-check",{detail:{slot,manual:true}}));
  }
  function cancelLogin(){
    const pending=session.current;
    session.current=null;
    setTicket("");
    if(pending)void request(slot,{action:"cancel",...pending}).catch(()=>{});
  }
  function back(){
    setError("");
    setChecking(false);
    if(view==="manual"){setView(manualFrom);return}
    if(waiting)cancelLogin();
    setView("manage");
  }
  function manual(){
    setMenu(false);
    setManualFrom(view);
    setHandle("");
    setVerified(false);
    setError("");
    setView("manual");
  }
  async function act(action:Action){
    const id=++sequence.current;
    setBusy(action);
    setError("");
    setMenu(false);
    const revision=state?.revision;
    const body=action==="open"?{action}:action==="resume"?{action,revision,ticket}:
      action==="confirm"||action==="switch"?{action,handle:handle.trim(),verified,revision,ticket:ticket||undefined}:
      {action,revision};
    try{
      const data=await request(slot,body);
      if(id!==sequence.current||!modal.current?.open){
        if(data.ticket)void request(slot,{action:"cancel",revision:data.revision,ticket:data.ticket}).catch(()=>{});
        return;
      }
      setState(data);
      if(action==="begin"||action==="resume"||action==="open"){
        if(data.ticket){
          session.current={ticket:data.ticket,revision:data.revision};
          setTicket(data.ticket);
        }
        if(action!=="open"||!data.handle)setView("waiting");
        return;
      }
      window.dispatchEvent(new Event("orbit-connection"));
      if(action==="forget")modal.current?.close();
      else finish();
    }catch(e){
      if(id===sequence.current)setError((e as Error).message);
    }finally{if(id===sequence.current)setBusy(undefined)}
  }
  function show(){
    setError("");
    setMenu(false);
    setChecking(false);
    setView(state?.handle?"manage":"waiting");
    modal.current?.showModal();
    if(!state?.handle)void act("open");
  }
  const blocked=!!busy||checking;
  return <>
    <button className={"slot-connect"+(state?.handle?" registered":"")} disabled={!!busy} onClick={show}>
      {state?.handle?state.identified?<ShieldCheck size={15}/>:<Keyboard size={15}/>:<ScanLine size={16}/>}
      <span>{state?.handle?"已登记 · "+state.handle:"扫码连接"+slotLabel(account)}</span><ChevronRight size={13}/>
    </button>
    <dialog className="compose account-dialog" ref={modal} aria-label="连接账号"
      data-ticket={ticket||undefined} data-pause={!!busy||view==="manual"||view==="forget"||done}
      onClose={()=>{cancelLogin();setMenu(false);setChecking(false)}}
      onCancel={e=>{if(menu){e.preventDefault();setMenu(false)}else if(canGoBack&&!busy){e.preventDefault();back()}}}
      onClick={e=>{
        if(!(e.target as HTMLElement).closest(".account-options"))setMenu(false);
        if(e.target===modal.current)modal.current.close();
      }}>
      <div className="account-frame">
        <header className="account-top">
          {canGoBack&&<button aria-label="返回" disabled={!!busy} onClick={back}><ArrowLeft/></button>}
          <span>{account.name}<b>/</b>{slotLabel(account)}</span>
          {!done&&(managing||waiting)&&state?.opened&&<div className="account-options">
            <button aria-label="更多操作" aria-expanded={menu} disabled={!!busy} onClick={()=>setMenu(!menu)}><Ellipsis/></button>
            {menu&&<div className="account-pop">
              {managing&&<button onClick={manual}><Keyboard/>手动填写账号</button>}
              {waiting&&!ticket&&<button onClick={()=>act("begin")}><ScanLine/>使用新窗口扫码</button>}
              {waiting&&ticket&&<button onClick={()=>{setMenu(false);if(state?.handle)back();else modal.current?.close()}}><ArrowLeft/>取消切换</button>}
              {managing&&<button className="account-remove" onClick={()=>{setMenu(false);setError("");setView("forget")}}><Link2Off/>解除登记</button>}
            </div>}
          </div>}
          <button aria-label="关闭" onClick={()=>modal.current?.close()}><X/></button>
        </header>
        <div className="account-scene" key={view}>
          <div className="account-orbit" aria-hidden="true">
            <div className="account-rings"><span/><span/><span/></div>
            <div className={"account-core"+(waiting?" scanning":"")+(done?" success":"")}>
              {done?<Check/>:view==="forget"?<Link2Off/>:view==="manual"?<Keyboard/>:<BrandIcon platform={platform}/>}
            </div>
          </div>
          <div className="account-name" role="status">
            <h2>{managing?nickname||account.platform+"账号":done?state?.identified?"已识别平台账号":"已在本机登记":waiting?busy?"正在打开登录窗口":"请在官方窗口扫码":view==="manual"?"手动填写账号":"解除账号登记？"}</h2>
            {managing&&<div className="account-id">{idLabel}　{state?.handle}</div>}
            {(done||managing)&&!state?.identified&&<div>平台身份待核对，登记后仍需在官方窗口登录。</div>}
            {waiting&&<div>用{app}扫码后停留在创作者首页，驾驶舱会自动{state?.handle?"切换":"连接"}。</div>}
            {done&&<div>{idLabel}　{state?.handle}</div>}
            {view==="forget"&&<div>解除 {state?.handle} 的本机登记后，计划和报表会保留。</div>}
          </div>
          {error&&<div className="account-feedback" role="alert">{error}</div>}
          {managing&&<>
            <button className="light-action account-main" disabled={blocked} onClick={()=>act("begin")}>
              {busy?<LoaderCircle className="account-spin"/>:<ArrowLeftRight/>}{busy==="begin"?"正在打开登录窗口":"切换账号"}
            </button>
            <button className="account-link" disabled={blocked} onClick={()=>act("open")}>打开创作者中心<ExternalLink/></button>
          </>}
          {waiting&&<>
            <button className="light-action account-main" disabled={blocked} onClick={()=>act(ticket?"resume":"open")}>
              {busy?<LoaderCircle className="account-spin"/>:<ExternalLink/>}{busy?"正在打开…":"回到登录窗口"}
            </button>
            <div className="account-shortcuts">
              <button className="account-link" disabled={blocked} onClick={checkNow}><RefreshCw className={checking?"account-spin":""}/>{checking?"识别中…":"重新识别"}</button>
              {state?.opened&&<button className="account-link" disabled={blocked} onClick={manual}>手动填写</button>}
            </div>
          </>}
          {view==="manual"&&<form onSubmit={e=>{
            e.preventDefault();
            if(!busy&&verified&&valid)void act(replacing?"switch":"confirm");
          }}>
            <label>{idLabel}<input maxLength={80} autoComplete="off" placeholder="填写创作者首页显示的账号 ID" value={handle}
              onChange={e=>{setHandle(e.target.value);setVerified(false);setError("")}}/></label>
            {handle.trim()&&!valid&&<div role="alert" className="account-feedback">请填账号 ID，不能填昵称、空格或主页链接。</div>}
            <label className="verify-account"><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/>我已核对专用窗口中的账号</label>
            <button className="light-action" disabled={!!busy||!verified||!valid}>{replacing?"确认更换账号":"登记到"+account.name+" · "+slotLabel(account)}</button>
          </form>}
          {view==="forget"&&<div className="compose-actions">
            <button onClick={back}>取消</button><button className="account-remove" disabled={!!busy} onClick={()=>act("forget")}>确认解除登记</button>
          </div>}
        </div>
      </div>
    </dialog>
  </>;
}

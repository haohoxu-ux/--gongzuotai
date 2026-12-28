"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { teacherAccounts, slotLabel, type Account } from "@/lib/accounts";

export function BrandIcon({platform}: {platform: Account["platform"]}) {
  return <svg className="channel-icon" aria-hidden="true" viewBox="0 0 40 40">
    {platform === "抖音" ? <>
      {["#29e5f0","#ff285b","#fff"].map((color,i) => <path key={color} fill={color}
        transform={["translate(-1.5 -1)","translate(1.5 1)",""][i]}
        d="M21.4 5.3H27c.3 4.6 2.7 7.6 7.6 8.3v5.6A15 15 0 0 1 27 16.6v9A10.1 10.1 0 1 1 18.3 15.5v5.9a4.55 4.55 0 1 0 3.1 4.3Z"/>)}
    </> : platform === "小红书" ? <>
      <rect x="1" y="1" width="38" height="38" rx="10" fill="#ff2447"/>
      <text x="20" y="24.2" textAnchor="middle" fill="white" fontWeight="850" fontSize="11.6" letterSpacing="-.5">小红书</text>
    </> : <path fill="none" stroke="#ff982a" strokeWidth="5" strokeLinecap="round" d="M8 19C4 13 7 7 13 9C20 11 25 24 30 23C36 22 36 11 31 10C26 8 21 19 16 26C8 36 3 27 8 19M22 26C28 35 37 29 31 22"/>}
  </svg>;
}

function locate(angle:number) {
  const a=Math.cos(angle), b=Math.sin(angle);
  return {left:(50+a*39+b*3.1)+"%",top:(50+b*31-a*15)+"%",zIndex:b>0?5:4};
}
const initial = [2.75, 5.38, .58];
const five = Array.from({length:5},(_,i)=>2.75+i*Math.PI*2/5);

export function Planet({account, choose}:{account:Account;choose:(a:Account)=>void}) {
  const slots=teacherAccounts(account.teacherId);
  const start=slots.length===5?five:initial;
  const stage=useRef<HTMLDivElement>(null);
  const [pause,setPause]=useState(false);
  const drag=useRef<{x:number;origin:number;moved:boolean}|null>(null);
  const angle=useRef(0);
  const target=useRef(0);
  useEffect(()=>{
    const area=stage.current!;
    const icons=area.querySelectorAll<HTMLButtonElement>(".satellite");
    const reduced=matchMedia("(prefers-reduced-motion: reduce)");
    let raf=0,last=0;
    function frame(t:number){
      raf=requestAnimationFrame(frame);
      if(t-last<32)return;
      const dt=Math.min(65,t-last);
      last=t;
      if(!pause && !reduced.matches && !drag.current && !document.hidden && !area.matches(":hover,:focus-within")) target.current+=dt*.000024;
      if(Math.abs(target.current-angle.current)<.00001)return;
      angle.current+=(target.current-angle.current)*(drag.current||reduced.matches?1:.16);
      icons.forEach((el,i)=>Object.assign(el.style,locate(start[i]+angle.current)));
      area.style.setProperty("--tilt",Math.sin(angle.current)*6+"deg");
    }
    const wheel=(e:WheelEvent)=>{
      if(e.ctrlKey || window.innerWidth<760)return;
      e.preventDefault();
      target.current+=Math.max(-.42,Math.min(.42,(e.deltaX+e.deltaY)*.0028));
    };
    area.addEventListener("wheel",wheel,{passive:false});
    raf=requestAnimationFrame(frame);
    return ()=>{cancelAnimationFrame(raf);area.removeEventListener("wheel",wheel)};
  },[pause,start]);
  const moved=useRef(false);
  return <div className="star-view">
    <div className="planet-space" ref={stage} role="group" aria-label="平台轨道" tabIndex={0}
      onKeyDown={e=>{if(e.key==="ArrowLeft"||e.key==="ArrowRight"){e.preventDefault();target.current+=e.key==="ArrowLeft"?-.4:.4;}}}
      onPointerDown={e=>{
        if(e.button!==0)return;
        drag.current={x:e.clientX,origin:target.current,moved:false};moved.current=false;
      }}
      onPointerMove={e=>{
        const d=drag.current;if(!d||!e.buttons)return;
        const distance=e.clientX-d.x;
        if(Math.abs(distance)>5){
          d.moved=moved.current=true;
          e.currentTarget.setPointerCapture(e.pointerId);
          target.current=d.origin+distance*.009;
        }
      }} onPointerUp={()=>drag.current=null} onPointerCancel={()=>drag.current=null}
      onPointerLeave={()=>drag.current=null}>
      <div className={"world hue-"+account.teacherId} aria-hidden="true">
        <div className="ice-surface"/>
        <span className="dawn"/>
      </div>
      <svg className="paths" viewBox="0 0 640 360" fill="none" aria-hidden="true">
        <defs><linearGradient id="orbitInk" x1="0" y1=".2" x2=".85" y2="1">
          <stop stopColor="#a7dbff" stopOpacity=".2"/><stop offset=".52" stopColor="#88c7ff" stopOpacity=".75"/><stop offset="1" stopColor="#6a9eef" stopOpacity=".24"/>
        </linearGradient></defs>
        <g transform="rotate(-13 320 180)" stroke="url(#orbitInk)">
          <ellipse cx="320" cy="180" rx="309" ry="145" strokeDasharray="1 6" opacity=".75"/>
          <ellipse cx="320" cy="180" rx="285" ry="128" opacity=".52" strokeWidth=".8"/>
          <ellipse cx="320" cy="180" rx="255" ry="109"/>
          <ellipse cx="320" cy="180" rx="210" ry="83" strokeDasharray="2 5" opacity=".72"/>
          <circle cx="35" cy="180" r="2.6" fill="white"/><circle cx="547" cy="257" r="2.2" fill="#9eccff"/>
          <circle cx="176" cy="274" r="2.5" fill="#d5ecff"/>
        </g>
      </svg>
      <div className={"world front hue-"+account.teacherId} aria-hidden="true"><div className="ice-surface"/></div>
      {slots.map((a,i)=><button type="button" aria-label={"切换到"+slotLabel(a)} key={a.id} style={locate(start[i])} title={slotLabel(a)} className="satellite" aria-pressed={account.id===a.id} onClick={e=>{if(!moved.current||!e.detail)choose(a)}}>
        <BrandIcon platform={a.platform}/>{a.number&&<span className="moon-number" aria-hidden="true">{a.number}</span>}
      </button>)}
    </div>
    <button type="button" className="flight-control" title={pause?"开始公转":"暂停公转"} aria-label={pause?"开始公转":"暂停公转"} onClick={()=>setPause(!pause)}>{pause?<Play size={13}/>:<Pause size={13}/>}</button>
  </div>;
}


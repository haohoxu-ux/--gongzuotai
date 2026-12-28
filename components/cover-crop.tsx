"use client";
import {useEffect,useRef,useState} from "react";
import {Crop,Move,RotateCcw,X,ZoomIn,ZoomOut} from "lucide-react";
import type {Aspect} from "@/lib/local-report";

export type Frame={x:number;y:number;zoom:number};
export type Cropped={source:string;result:string;frame:Frame};
export type Original={source:string;frame?:Frame};
export type Editing=Original & {image:HTMLImageElement;aspect:Aspect};
const center:Frame={x:.5,y:.5,zoom:1};
const clamp=(v:number)=>Math.max(0,Math.min(1,v));

export async function loadCover(file:File):Promise<Original>{
  if(!["image/png","image/jpeg"].includes(file.type)||file.size>5*1024**2)throw Error();
  const source=await new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result));
    reader.onerror=reject;reader.readAsDataURL(file);
  });
  return {source};
}

// x and y are fractions of the excess image beyond the frame, independent of preview size.
function geometry(item:Editing,frame:Frame){
  const {naturalWidth:w,naturalHeight:h}=item.image;
  const ratio=item.aspect==="3x4"?3/4:4/3;
  const width=Math.min(w,h*ratio)/frame.zoom;
  const height=width/ratio;
  return {x:(w-width)*frame.x,y:(h-height)*frame.y,width,height,scaleX:w/width,scaleY:h/height};
}
function render(item:Editing,frame:Frame){
  const area=geometry(item,frame);
  const canvas=document.createElement("canvas");
  const unit=Math.max(1,Math.min(540,Math.round(Math.max(area.width,area.height)/4)));
  canvas.width=unit*(item.aspect==="3x4"?3:4);
  canvas.height=unit*(item.aspect==="3x4"?4:3);
  const ctx=canvas.getContext("2d");
  if(!ctx)throw Error();
  ctx.imageSmoothingQuality="high";
  ctx.drawImage(item.image,area.x,area.y,area.width,area.height,0,0,canvas.width,canvas.height);
  let result=canvas.toDataURL(item.source.startsWith("data:image/png")?"image/png":"image/jpeg",.96);
  if(result.length>6990500){
    ctx.globalCompositeOperation="destination-over";ctx.fillStyle="#fff";
    ctx.fillRect(0,0,canvas.width,canvas.height);
    result=canvas.toDataURL("image/jpeg",.9);
  }
  if(result.length>6990500||!result.startsWith("data:image/"))throw Error();
  return result;
}
export function CoverCrop({item,apply,cancel}:{item:Editing;apply:(value:Cropped)=>void;cancel:()=>void}){
  const modal=useRef<HTMLDialogElement>(null);
  const drag=useRef<{id:number;start:Frame;x:number;y:number;dx:number;dy:number}|null>(null);
  const [frame,setFrame]=useState(item.frame??center);
  const [error,setError]=useState(false);
  const {scaleX,scaleY}=geometry(item,frame);
  const vertical=scaleY>=scaleX;
  const movable=Math.max(scaleX,scaleY)>1.000001;
  useEffect(()=>{
    const dialog=modal.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  function confirm(){
    try{apply({frame,source:item.source,result:render(item,frame)})}
    catch{setError(true)}
  }
  return <dialog ref={modal} className="compose crop-dialog" aria-label="裁剪封面" onCancel={e=>{e.preventDefault();cancel()}}
    onKeyDown={e=>{if(e.key==="Enter"&&e.target instanceof HTMLInputElement)e.preventDefault()}}>
    <div className="flight-heading"><h2><Crop/>裁剪封面</h2><button type="button" aria-label="关闭裁剪" onClick={cancel}><X/></button></div>
    <div className="crop-stage">
      <div className="crop-window" data-aspect={item.aspect} tabIndex={0} role="group" aria-label="拖动封面调整位置，也可以使用方向键"
        style={{backgroundImage:"url("+item.source+")",backgroundSize:scaleX*100+"% "+scaleY*100+"%",backgroundPosition:frame.x*100+"% "+frame.y*100+"%"}}
        onPointerDown={e=>{
          if(e.button!==0||!e.isPrimary)return;
          const box=e.currentTarget.getBoundingClientRect();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current={id:e.pointerId,start:frame,x:e.clientX,y:e.clientY,dx:(scaleX-1)*box.width,dy:(scaleY-1)*box.height};
        }}
        onPointerMove={e=>{
          const d=drag.current;
          if(!d||d.id!==e.pointerId)return;
          setFrame({...d.start,x:d.dx>.01?clamp(d.start.x-(e.clientX-d.x)/d.dx):d.start.x,
            y:d.dy>.01?clamp(d.start.y-(e.clientY-d.y)/d.dy):d.start.y});
        }}
        onLostPointerCapture={()=>{drag.current=null}}
        onKeyDown={e=>{
          if(!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key))return;
          e.preventDefault();
          const step=e.shiftKey?.1:.02;
          setFrame({...frame,x:clamp(frame.x+(e.key==="ArrowRight"?step:e.key==="ArrowLeft"?-step:0)),
            y:clamp(frame.y+(e.key==="ArrowDown"?step:e.key==="ArrowUp"?-step:0))});
        }}>
        <div aria-hidden="true" className="crop-grid"/>
      </div>
    </div>
    <div className="crop-hint"><Move size={14}/>{movable?"拖动图片调整取景":"放大后可拖动图片"}<span>{item.aspect==="3x4"?"竖封面 3∶4":"横封面 4∶3"}</span></div>
    <div className="crop-zoom"><ZoomOut size={16}/><input type="range" aria-label="封面缩放" min={1} max={3} step={.01} value={frame.zoom}
      onChange={e=>setFrame({...frame,zoom:e.currentTarget.valueAsNumber})}/><ZoomIn size={16}/><span>{Math.round(frame.zoom*100)}%</span></div>
    <div className="crop-anchors">
      {(vertical?["顶部","居中","底部"]:["左侧","居中","右侧"]).map((name,i)=>
        <button key={name} type="button" disabled={!movable}
          aria-pressed={movable&&(vertical?frame.y:frame.x)===i/2&&(i!==1||frame.x===frame.y)}
          onClick={()=>setFrame({...frame,x:vertical&&i!==1?frame.x:i/2,y:!vertical&&i!==1?frame.y:i/2})}>{name}</button>)}
      <button type="button" onClick={()=>setFrame(center)}><RotateCcw size={14}/>重置</button>
    </div>
    {error&&<p className="error-text" role="alert">无法生成封面，请换一张图片重试。</p>}
    <div className="compose-actions"><button type="button" onClick={cancel}>取消</button><button type="button" className="light-action" onClick={confirm}>使用封面</button></div>
  </dialog>;
}

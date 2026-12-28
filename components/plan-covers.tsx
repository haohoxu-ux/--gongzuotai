"use client";
import {useState} from "react";
import {ImagePlus,X,Crop,RefreshCw} from "lucide-react";
import type {Aspect,Plan} from "@/lib/local-report";
import {CoverCrop,loadCover,type Editing,type Cropped,type Original} from "./cover-crop";
export type CoverChanges=Partial<Record<Aspect,Cropped|null>>;
export const coverUrl=(p:Plan,k:Aspect)=>"/api/local/"+p.accountId+"?cover="+p.id+"&aspect="+k+"&v="+p.version;
export function SavedCovers({plan}:{plan:Plan}){
  if(!plan.coverKeys?.length)return null;
  return <div className="saved-covers">{plan.coverKeys.map(k=><a key={k} target="_blank" rel="noreferrer" href={coverUrl(plan,k)}><span data-aspect={k} style={{backgroundImage:"url("+coverUrl(plan,k)+")"}}/>{k==="3x4"?"竖":"横"}封面</a>)}</div>;
}
export function PlanCovers({plan,red,changes,onChange,onLoading,temporary=false,disabled=false}:{
  plan?:Plan;red:boolean;changes:CoverChanges;onChange:(value:CoverChanges)=>void;onLoading:(loading:boolean)=>void;temporary?:boolean;disabled?:boolean;
}){
  const [error,setError]=useState("");
  const [reading,setReading]=useState(false);
  const [editing,setEditing]=useState<Editing>();
  async function start(key:Aspect,file?:File){
    if(disabled||reading||editing)return;
    setError("");setReading(true);onLoading(true);
    try{
      let original:Original|undefined=file?await loadCover(file):changes[key]??undefined;
      if(!original&&plan){
        const response=await fetch(coverUrl(plan,key)+"&original=1",{cache:"no-store"});
        if(!response.ok)throw Error();
        original=await response.json();
      }
      if(!original)throw Error();
      const image=new Image();
      image.src=original.source;await image.decode();
      setEditing({...original,image,aspect:key});
    }catch{
      setError(file?"请使用可打开的 JPG 或 PNG 图片，每张不超过 5 MB。":"封面已变更或无法打开，请重新选择。");
      onLoading(false);
    }finally{setReading(false)}
  }
  function close(){setEditing(undefined);onLoading(false)}
  return <div className="plan-covers">
    <span>{temporary?"本次封面":"视频封面"} <small>{temporary?"仅本次上传生效":"可选 · 麦田助手填写"}</small></span>
    <div>{(["3x4","4x3"] as const).slice(0,red?1:2).map(k=>{
      const saved=plan?.coverKeys?.includes(k);
      const src=changes[k]!==undefined?changes[k]?.result:saved?coverUrl(plan!,k):null;
      const name=k==="3x4"?"竖封面 3∶4":"横封面 4∶3";
      return <div className="cover-picker" data-filled={!!src} key={k}>
        {src&&<button disabled={disabled||reading} type="button" className="cover-edit" aria-label={"裁剪"+name} onClick={()=>start(k)}>
          <span data-aspect={k} style={{backgroundImage:"url("+src+")"}}/>
          <span>{name}<small><Crop size={12}/>调整取景</small></span>
        </button>}
        <label title={src?"更换图片":name}>{src?<RefreshCw size={14}/>:<><ImagePlus size={16}/>{name}</>}
          <input type="file" disabled={disabled||reading} aria-label={(src?"更换":"")+name} accept="image/jpeg,image/png" onChange={e=>{
            const file=e.target.files?.[0];if(file)void start(k,file);e.target.value="";
          }}/>
        </label>
        {src&&(!temporary||!saved||changes[k])&&<button disabled={disabled||reading} type="button" aria-label={(temporary&&saved?"恢复":"移除")+name}
          onClick={()=>onChange({...changes,[k]:temporary?undefined:null})}><X size={14}/></button>}
      </div>;
    })}</div>
    {editing&&<CoverCrop item={editing} cancel={close} apply={value=>{onChange({...changes,[editing.aspect]:value});close()}}/>}
    {error&&<p className="error-text" role="alert">{error}</p>}
  </div>;
}

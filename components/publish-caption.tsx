"use client";

import {useState} from "react";
import {Hash,Plus,Sparkles,X} from "lucide-react";
import type {Plan} from "@/lib/local-report";
import {joinCaption,parseTopics,splitCaption,uniqueTopics} from "@/lib/topics";
import {titleCheck} from "@/lib/plan-check";
import {trainTopics} from "@/lib/topic-model";

export function PublishCaption({title:initialTitle,caption,history,douyin,red=false,copyOnly=false,filename}:{
  title:string;caption:string;history:Plan[];douyin:boolean;red?:boolean;copyOnly?:boolean;filename?:string;
}){
  const [predict]=useState(()=>trainTopics(history));
  const [override,setTitle]=useState<string>();
  const title=override??(filename?.replace(/\.(?:mov|webm|mp4)$/i,"").trim()||initialTitle);
  const platform=douyin?"抖音":red?"小红书":"视频号";
  const limit=titleCheck(title,platform);
  const [body,setBody]=useState(()=>splitCaption(caption).body);
  const [manual,setManual]=useState(()=>splitCaption(caption).topics);
  const [input,setInput]=useState("");
  const [auto,setAuto]=useState(false);
  const [copied,setCopied]=useState<string>();
  const [excluded,setExcluded]=useState<string[]>([]);
  const typed=parseTopics(input);
  const selected=uniqueTopics([...manual,...typed]);
  const suggestions=auto?predict(title,body).filter(t=>!excluded.includes(t)):[];
  const topics=uniqueTopics([...selected,...suggestions]).slice(0,douyin?Math.max(5,selected.length):undefined);
  const shown=topics.filter(t=>manual.includes(t)||!typed.includes(t));
  const value=joinCaption(copyOnly?"":body,topics);
  const count=splitCaption(value).topics.length;
  const error=douyin&&count>5?"抖音最多添加 5 个话题，请移除多余的话题。":
    value.length>6500?"文案和话题合计超过 6500 个字符，请精简。":"";
  function add(){
    setManual(selected);
    setInput("");
  }
  function remove(tag:string){
    setManual(manual.filter(t=>t!==tag));
    setExcluded([...excluded,tag]);
  }
  return <>
    {!copyOnly&&<>
      <div className="plan-title-field">
      <label><span>标题<small>{platform} · {limit.min>1?limit.min+"–":""}{limit.max} 字{limit.min===1?"以内":""}</small></span>
        <input name="title" aria-label="标题" aria-invalid={!!title&&!!limit.issue} required maxLength={120} value={title} onChange={e=>setTitle(e.target.value)} autoComplete="off" placeholder="选择视频后自动读取文件名，可修改"/></label>
      <div className="title-hint" aria-live="polite" data-warn={!!title&&!!limit.issue}>
        <span>{title&&limit.issue?limit.issue:limit.length+" / "+limit.max+" 字"}</span>
        {limit.suggestion&&<button type="button" onClick={()=>setTitle(limit.suggestion)}>精简标点</button>}
      </div>
      </div>
      <label>发布文案<textarea value={body} onChange={e=>setBody(e.target.value)} rows={3} maxLength={6500} placeholder={red?"留空时自动用标题作为正文":"写一段作品介绍"}/></label>
      <input type="hidden" name="body" value={value}/>
    </>}
    <div className="topic-editor" role="group" aria-label="发布话题">
      <div className="topic-head">
        <span><Hash size={15}/>话题 <small>{count}{douyin?" / 5":""}</small></span>
        <button type="button" aria-pressed={auto} onClick={()=>{setAuto(!auto);setExcluded([])}}>
          <Sparkles size={14}/>AI 匹配
        </button>
      </div>
      <div className="topic-entry">
        <input aria-label="输入话题" placeholder="输入话题，按回车添加" value={input} autoComplete="off"
          onChange={e=>setInput(e.target.value)}
          onPaste={e=>{
            if(input)return;
            const pasted=parseTopics(e.clipboardData.getData("text/plain"));
            if(pasted.length>1){
              e.preventDefault();
              setManual(uniqueTopics([...manual,...pasted]));
            }
          }}
          onKeyDown={e=>{
            if(e.nativeEvent.isComposing)return;
            if(["Enter"," ",",","，","、"].includes(e.key)){e.preventDefault();add()}
          }}/>
        <button type="button" aria-label="添加话题" disabled={!typed.length} onClick={add}><Plus size={17}/></button>
      </div>
      {shown.length>0&&<div className="topic-list">{shown.map(t=>
        <button type="button" key={t} aria-label={"移除话题 "+t} data-ai={!manual.includes(t)} onClick={()=>remove(t)}>
          <span>#{t}</span><X size={13}/>
        </button>)}</div>}
      {auto&&<small role="status">{!title.trim()&&!body.trim()?"输入标题或文案后，自动匹配话题。":!shown.some(t=>!manual.includes(t))?"暂无更多匹配，可以手动添加。":
        copyOnly?"紫色为推荐话题，点击即可移除。":"根据标题和文案在本机推荐紫色话题，点击可移除。"}</small>}
      {error&&<small role="alert" className="error-text">{error}</small>}
      {copyOnly&&<>
        <button type="button" className="quiet-action" disabled={!value||!!error} onClick={async()=>{
          try{await navigator.clipboard.writeText(value);setCopied(value)}catch{setCopied("")}
        }}>{value&&copied===value?"已复制，请到平台粘贴":"复制话题"}</button>
        {copied===""&&<input aria-label="手动复制话题" readOnly value={value} onFocus={e=>e.currentTarget.select()}/>}
        <small>请在平台编辑页粘贴并核对。这里不会改动原计划或重新上传视频。</small>
      </>}
    </div>
  </>;
}

export function CaptionPreview({caption}:{caption:string}){
  const {body,topics}=splitCaption(caption);
  return <>
    {body&&<p>{body}</p>}
    {topics.length>0&&<div className="topic-list" aria-label="已选话题">{topics.map(t=><span key={t}>#{t}</span>)}</div>}
  </>;
}

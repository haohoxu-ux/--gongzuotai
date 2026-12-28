import {createHash} from "node:crypto";
import {readFileSync,statSync} from "node:fs";
import {dirname,join} from "node:path";
import {compileFunction} from "node:vm";
import type {Page} from "playwright-core";
import type {Account} from "./accounts.ts";
import type {Plan} from "./local-report.ts";
import {directory} from "./desktop-store.ts";
import {checkedVideo,isComposer} from "./composer.ts";
import {fillRedTopics} from "./red-topics.ts";
import {project,platformKeys} from "./maitian-project.ts";

type Platform=Account["platform"];
type Aspect="3x4"|"4x3";
export type Covers=Partial<Record<Aspect,File>>;
type Engine={
  adapter:{id:string;url:string;fill:(ctx:object)=>Promise<void>;uploadDone:string;afterUpload?:(ctx:object)=>Promise<void>};
  bjTime:(iso:string)=>{text:string};
};
const version="0.7.1";
const extension="eaaipbilkhibicihiollecmbpneikpnj";
// Only the reviewed, byte-identical form adapters are executable. No extension
// service worker, account storage, browser-wide permissions or remote code.
const hashes:Record<string,string>={
  common:"04c63a94d3d7e1cd23ca02e115c7d8641760de73d5a76abbee2b54327da57630",
  douyin:"4791f4e7e211aa022f9c1030046edb0a55b8a01e212e2e1181a2f6f9ed844373",
  xhs:"f69459c1ca89828f4eb81bb8c9893e50e8fe530e1a26afc5e3a1cfb15ab8a92d",
  channels:"ba8d656ecca7b4ec90dc9569a23a21d6e30f5a69599ffab9efaac76dbaf5d7f1",
};
function readAdapter(name:string){
  const home=process.env.ORBIT_MAITIAN_HOME||join(dirname(dirname(dirname(directory))),"麦田工作台");
  const path=join(home,"chrome-profile","Default","Extensions",extension,version+"_0","lib","platforms",name+".js");
  if(statSync(/* turbopackIgnore: true */ path).size>128*1024)throw Error("插件文件大小异常");
  const bytes=readFileSync(/* turbopackIgnore: true */ path);
  if(createHash("sha256").update(bytes).digest("hex")!==hashes[name])throw Error("插件版本未通过校验");
  return bytes.toString("utf8");
}
function factory(platform:Platform){
  const key=platformKeys[platform];
  try{
    const common=readAdapter("common"),source=readAdapter(key);
    // Convert the two pinned ES modules to a per-page factory. No plan data
    // participates in compilation. Bind the browser helpers to this page only.
    const withoutImports=(s:string)=>s.replace(/import\s*\{[^}]+\}\s*from\s*'[^']+';/g,"");
    const body='"use strict";\n'+withoutImports(common).replace(/^export /gm,"")+"\n"+
      withoutImports(source).replace("export default {","const adapter = {")+"\nreturn {adapter,bjTime};";
    const init=compileFunction(body,helpers,{filename:"maitian-"+key+".js"});
    return (bridge:ReturnType<typeof pageBridge>)=>init(...helpers.map(k=>bridge[k])) as Engine;
  }catch{
    throw Error("未找到通过校验的麦田发布助手 "+version+"，请改用星舰内置填写。");
  }
}
export function engineStatus(platform:Platform){
  try{factory(platform);return {available:true,version}}
  catch{return {available:false,version}}
}
export function checkMaitian(plan:Plan,platform:Platform){
  const init=factory(platform);
  const data=project(plan,platform,plan.id);
  return {init,data};
}

const helpers=["evaluate","setFiles","sleep","waitFor","insertText","pressKey","typeLines","focusEnd","click","hover","byText","firstByText","fire"] as const;
const sleep=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
function pageBridge(page:Page,guard:()=>void,select:(expr:string,files:string[])=>Promise<void>){
  const evaluate=async(_tab:number,expr:string)=>{guard();return page.evaluate(expr)};
  const waitFor=async(tab:number,expr:string,timeout=20000,interval=500)=>{
    const end=Date.now()+timeout;
    while(Date.now()<end){
      guard();
      if(await evaluate(tab,expr).catch(()=>false))return true;
      await sleep(interval);
    }
    return false;
  };
  const editable=async()=>{
    guard();
    const ok=await page.evaluate(()=>{
      let node=document.activeElement;
      while(node?.shadowRoot?.activeElement)node=node.shadowRoot.activeElement;
      return node instanceof HTMLElement&&(node.isContentEditable||node.matches('textarea,input:not([type]),input[type=text],input[type=search]'));
    });
    if(!ok)throw Error("请检查当前编辑框");
    guard();
  };
  const insertText=async(_tab:number,text:string)=>{await editable();await page.keyboard.insertText(text)};
  const pressKey=async(_tab:number,key="Enter")=>{
    if(key!=="Enter"&&key!=="Escape")throw Error("不支持此按键");
    if(key==="Enter"){
      await editable();
      const implicitSubmit=await page.evaluate(()=>{
        let el=document.activeElement;
        while(el?.shadowRoot?.activeElement)el=el.shadowRoot.activeElement;
        return el instanceof HTMLInputElement&&!!el.form;
      });
      if(implicitSubmit)throw Error("请手动确认时间");
    }
    guard();
    await page.keyboard.press(key);
  };
  const typeLines=async(tab:number,text:string)=>{
    const lines=text.split(/\r?\n/);
    for(const [index,line] of lines.entries()){
      if(index)await pressKey(tab);
      if(line)await insertText(tab,line);
      await sleep(50);
    }
  };
  const byText=(text:string,root="document.body",first=false)=>
    `(()=>{const w=document.createTreeWalker(${root},NodeFilter.SHOW_TEXT),hits=[];let node;
      while((node=w.nextNode()))if(node.nodeValue.trim()===${JSON.stringify(text)}&&node.parentElement?.getClientRects().length)hits.push(node.parentElement);
      return hits.at(${first?0:-1})||null})()`;
  const interact=async(expr:string,mode:"click"|"hover"|"fire")=>{
    guard();
    const handle=await page.evaluateHandle<HTMLElement>(expr);
    try{
      const el=handle.asElement();
      if(!el)return false;
      const blocked=await el.evaluate(n=>{
        const button=n.closest('button,[role=button],input[type=submit],a')||n;
        const label=(button.textContent||button.getAttribute("aria-label")||"").replace(/\s/g,"");
        return /^(确认|立即|定时|直接)?(发布|发表|提交)(作品|视频|笔记)?$/.test(label)||button.matches('input[type=submit],button[type=submit]');
      });
      if(blocked)throw Error("发布必须由本人确认");
      guard();
      if(mode==="hover")await el.hover({timeout:3000});
      else if(mode==="fire")await el.evaluate(n=>{
        for(const type of ["pointerdown","mousedown","pointerup","mouseup","click"])
          n.dispatchEvent(new MouseEvent(type,{bubbles:true,cancelable:true,view:window}));
      });
      else await el.click({timeout:3000});
      return true;
    }finally{await handle.dispose()}
  };
  return {
    evaluate,waitFor,sleep,insertText,pressKey,typeLines,byText,
    firstByText:(text:string,root?:string)=>byText(text,root,true),
    click:(_tab:number,expr:string)=>interact(expr,"click"),
    hover:(_tab:number,expr:string)=>interact(expr,"hover"),
    fire:(_tab:number,expr:string)=>interact(expr,"fire"),
    focusEnd:(tab:number,expr:string)=>evaluate(tab,`(()=>{const el=${expr};el.focus();const r=document.createRange();r.selectNodeContents(el);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r)})()`),
    setFiles:(_tab:number,expr:string,files:string[])=>select(expr,files)
  };
}

const aspects:Aspect[]=["3x4","4x3"];
export async function handoffInput(request:Request){
  if(!request.headers.get("content-type")?.startsWith("multipart/form-data"))return request.json();
  const length=Number(request.headers.get("content-length"));
  if(!length||length>11*1024*1024)throw Error("每张封面请控制在 5 MB 以内。");
  const form=await request.formData();
  const op=JSON.parse(String(form.get("meta")));
  if(op?.action!=="transfer"&&op?.action!=="prepare")throw Error("仅在确认上传时可以选择封面。");
  return {...op,covers:Object.fromEntries(aspects.filter(key=>form.has(key)).map(key=>[key,form.get(key)]))};
}
async function imageBuffer(file:File){
  if(file.size>5*1024*1024)throw Error("单张封面不能超过 5 MB。");
  const buffer=Buffer.from(await file.arrayBuffer());
  const ext=buffer.subarray(0,8).toString("hex")==="89504e470d0a1a0a"?"png":
    buffer.subarray(0,3).toString("hex")==="ffd8ff"?"jpeg":null;
  if(!ext)throw Error("请使用 JPG 或 PNG 封面。");
  return {name:"cover."+ext,mimeType:"image/"+ext,buffer};
}
export async function fillMaitian(page:Page,platform:Platform,file:string,plan:Plan,begin:()=>void,
  timed:boolean,covers:Covers={}){
  const {init,data}=checkMaitian(plan,platform);
  if(timed&&!data.schedule)throw Error("计划时间已不在麦田可填范围，请重新核对。");
  if(platform==="小红书"&&covers["4x3"])throw Error("小红书仅支持竖封面。");
  const pictures=new Map<string,Awaited<ReturnType<typeof imageBuffer>>>();
  for(const key of aspects){
    const pic=covers[key];
    if(pic)pictures.set(key,await imageBuffer(pic));
  }
  const guard=()=>{
    if(page.isClosed()||!isComposer(platform,page.url()))throw Error("发布页面变更，请核对登录账号与当前页面。");
  };
  guard();
  let started=false;
  const selected=new Set<string>();
  const bridge=pageBridge(page,guard,async(expr,files)=>{
    guard();
    if(files.length!==1)throw Error("每次只能选择一个文件。");
    const key=files[0];
    if(key===file&&!started){
      const input=await checkedVideo(page,platform);
      guard();
      begin();
      started=true;
      await input.setInputFiles(file,{timeout:30000});
      return;
    }
    const image=pictures.get(key);
    if(!started||!image||selected.has(key))throw Error("请核对选中的封面。");
    const handle=await page.evaluateHandle<HTMLElement>(expr);
    try{
      const el=handle.asElement();
      if(!el||!await el.evaluate(n=>n instanceof HTMLInputElement&&n.type==="file"&&
        /image|jpg|jpeg|png/i.test(n.accept)&&!n.files?.length))throw Error("未找到空白封面上传框。");
      guard();
      await el.setInputFiles(image,{timeout:10000});
      selected.add(key);
    }finally{await handle.dispose()}
  });
  const {adapter,bjTime}=init(bridge);
  const id=platformKeys[platform];
  if(adapter.id!==id||!isComposer(platform,adapter.url))throw Error("麦田平台不匹配。");
  const fields=data.platforms[id];
  const filled:string[]=[];
  const warnings=new Set<string>();
  const ctx={
    tabId:1,p:platform==="小红书"?{...fields,topics:[]}:fields,video:file,projectId:plan.id,durationSec:0,
    schedule:timed&&data.schedule?bjTime(data.schedule):null,
    cover:(key:string)=>pictures.has(key)?key:null,
    withFocus:async(fn:()=>Promise<void>)=>{guard();await page.bringToFront();await fn()},
    fail:(msg:string)=>warnings.add(msg.includes("定时")?"定时":"标题"),
    log:(msg:string)=>{
      if(/^(短)?标题：/.test(msg))filled.push("标题");
      if(/^(简介|描述|正文)：/.test(msg)&&fields.body)filled.push("文案");
      if(msg.startsWith("话题：")){
        const picked=msg.slice(3).split(/[、\s]+/).map(t=>t.replace(/^#/,""));
        if(fields.topics.every(t=>picked.includes(t)))filled.push("话题");
        else warnings.add("话题");
      }
      if(/^定时(发布|发表)：/.test(msg))filled.push("定时");
    },
    note:(msg:string)=>{if(msg.includes("普通文字"))warnings.add("话题")}
  };
  await page.bringToFront();
  await adapter.fill(ctx);
  if(!started)throw Error("麦田未选择视频。");
  guard();
  if(platform==="小红书"){
    const editor=page.locator('.tiptap.ProseMirror[contenteditable=true]');
    const normalize=(s:string)=>s.replace(/\s+/g,"");
    if(normalize(await editor.innerText({timeout:2500}))!==normalize(fields.body)){
      if(filled.includes("文案"))filled.splice(filled.indexOf("文案"),1);
      warnings.add("文案");
    }else if(fields.topics.length){
      const missing=await fillRedTopics(page,editor,fields.topics,guard);
      if(missing.length)missing.forEach(t=>warnings.add(t));
      else filled.push("话题");
    }
  }
  if(pictures.size&&adapter.afterUpload){
    if(await bridge.waitFor(1,adapter.uploadDone,90000,1200))await adapter.afterUpload(ctx);
  }
  if(pictures.size){
    if(selected.size!==pictures.size)warnings.add("封面");
    else filled.push("封面");
  }
  if(!filled.includes("标题"))warnings.add("标题");
  if(fields.topics.length&&!filled.includes("话题")&&platform!=="小红书")warnings.add("话题");
  if(timed&&!filled.includes("定时"))warnings.add("定时");
  return {complete:!warnings.size,filled,warnings:[...warnings]};
}

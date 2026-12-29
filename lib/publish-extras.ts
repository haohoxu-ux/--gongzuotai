import type {Locator,Page} from "playwright-core";
import type {Account} from "./accounts.ts";
import type {Plan,Aspect} from "./local-report.ts";
import {requireComposer} from "./composer.ts";
import type {Covers} from "./maitian-engine.ts";

type Platform=Account["platform"];
type Media={buffer:Buffer;name:string;mimeType:string};
export type Pictures=Partial<Record<Aspect,Media>>;
const aspects:Aspect[]=["4x3","3x4"];
export async function validatePictures(platform:Platform,files:Covers={}){
  const pictures:Pictures={};
  for(const key of aspects){
    const f=files[key];
    if(!f)continue;
    if(key==="4x3"&&platform==="小红书")throw Error("小红书仅支持竖封面。");
    if(f.size>5*1024*1024)throw Error("单张封面不能超过 5 MB。");
    const buffer=Buffer.from(await f.arrayBuffer());
    const ext=buffer.subarray(0,8).toString("hex")==="89504e470d0a1a0a"?"png":
      buffer.subarray(0,3).toString("hex")==="ffd8ff"?"jpeg":"";
    if(!ext)throw Error("请使用 JPG 或 PNG 封面。");
    pictures[key]={buffer,name:"cover-"+key+"."+ext,mimeType:"image/"+ext};
  }
  return pictures;
}

const pause=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(check:()=>Promise<boolean>,ms:number){
  const end=Date.now()+ms;
  do{
    if(await check())return true;
    await pause(180);
  }while(Date.now()<end);
  return false;
}
async function one(locator:Locator,ms=3000){
  if(!await until(async()=>await locator.count()===1,ms))throw Error("控件不唯一或页面未就绪");
  return locator;
}
async function clickControl(node:Locator,guard:()=>void){
  guard();
  const safe=await node.evaluate(el=>{
    const control=el.closest("button,input,a,[role=button]")||el;
    return !control.matches("a[href],input[type=submit],button[type=submit],button:not([type])[form]")&&
      !(control instanceof HTMLButtonElement&&control.form&&control.type==="submit")&&
      !/^(立即|确认|定时|直接)?(发布|发表|提交)(视频|作品|笔记)?$/.test((control.textContent||"").trim());
  },undefined,{timeout:2000});
  if(!safe)throw Error("请人工确认");
  guard();
  await node.click({timeout:3500});
}

function timing(page:Page,platform:Platform){
  const red=platform==="小红书",wx=platform==="视频号";
  const area=page.locator(red?".post-time-wrapper":wx?".post-time-wrap":'[class*="schedule-part"],[class*="schedulePart"]');
  const field=area.locator('input:not([type]),input[type=text],input[type=datetime-local],input[type=date],input[type=time]').filter({visible:true});
  const option=red?page.locator(".post-time-switch-container").locator('.d-switch-simulator,[role=switch]').filter({visible:true}):
    area.locator('label').filter({hasText:wx?/^\s*定时(?:发表)?\s*$/:/定时发布/}).filter({visible:true});
  return {field,area,option,red};
}
async function matchesTime(page:Page,platform:Platform,expected:string){
  const {field,area,option,red}=timing(page,platform);
  if(await area.locator('[aria-invalid=true]:visible,[role=alert]:visible,[class*=error]:visible').count())return false;
  if(red&&!await option.first().evaluate(n=>n.classList.contains("checked")||n.getAttribute("aria-checked")==="true",undefined,{timeout:1000}).catch(()=>false))return false;
  if(await option.locator("input[type=radio],input[type=checkbox]").count()&&!await option.locator("input:checked").count())return false;
  const actual=await field.evaluateAll(nodes=>nodes.map(n=>(n as HTMLInputElement).value.trim()).join(" "));
  return actual.replace("T"," ").replace(/\//g,"-").replace(/(\d\d:\d\d):00$/,"$1")===expected;
}
async function setTime(page:Page,platform:Platform,expected:string,guard:()=>void){
  const {field,option,red}=timing(page,platform);
  {
    const selector=await one(option,4500);
    if(red){
      if(!await selector.evaluate(n=>n.classList.contains("checked")||n.getAttribute("aria-checked")==="true"))
        await clickControl(selector,guard);
    }else if(!await selector.locator("input:checked").count()){
      // Only a radio label within the scheduling section. Never click the platform submit control.
      guard();
      if(await selector.locator("button,a,input[type=submit]").count())throw Error("请人工选择定时");
      await selector.click({timeout:2500});
    }
  }
  if(!await until(async()=>!!await field.count(),4000))throw Error("没有时间输入框");
  const inputs=await field.all();
  if(inputs.length>2)throw Error("时间控件不明确");
  for(const [index,input] of inputs.entries()){
    guard();
    const type=await input.getAttribute("type");
    const value=inputs.length===2?expected.split(" ")[index]:type==="datetime-local"?expected.replace(" ","T"):expected;
    if(await input.inputValue()===value)continue;
    if(!await input.isEditable())throw Error("请在平台日历中选择时间");
    await input.fill(value,{timeout:3000});
    // Some date pickers commit on Enter. Never send Enter inside a form.
    if(type!=="datetime-local"&&await input.evaluate(n=>n.matches(":focus")&&!(n as HTMLInputElement).form)){
      guard();await input.press("Enter",{timeout:1500});
    }
    guard();
    await input.blur({timeout:2000});
  }
  await pause(450);
  if(!await matchesTime(page,platform,expected))throw Error("平台未接受计划时间");
}

const modalSelector='[role=dialog]:visible,.semi-modal-content:visible,.d-modal:visible,.weui-desktop-dialog:visible,[class*=cover-modal]:visible,[class*=cover-dialog]:visible';
const previewSelector='[class*=cover] img,[class*=cover] [style*="background-image"],[class*=cover][style*="background-image"],img[alt*=封面]';
async function previews(page:Page){
  return page.locator(previewSelector).filter({visible:true}).evaluateAll(nodes=>nodes.filter(n=>
    !n.closest('[role=dialog],.semi-modal-content,.d-modal,.weui-desktop-dialog,[class*=cover-modal],[class*=cover-dialog]')
  ).map(n=>n instanceof HTMLImageElement?(n.complete&&n.naturalWidth?n.currentSrc:""):getComputedStyle(n).backgroundImage)
    .filter(src=>src&&src!=="none"));
}
async function cover(page:Page,platform:Platform,requested:Aspect[],images:Pictures,guard:()=>void){
  const red=platform==="小红书",wx=platform==="视频号";
  const before=await previews(page);
  if(red){
    await page.locator(".cover .default").first().hover({timeout:2500}).catch(()=>{});
    await clickControl(await one(page.locator(".cover-edit-entry-text:visible")),guard);
  }else if(wx){
    const area=requested[0]==="3x4"?".vertical-cover-wrap":".horizon-cover-wrap";
    await clickControl(await one(page.locator(area+" .edit-btn:visible")),guard);
    const direct=page.getByText("直接编辑",{exact:true}).filter({visible:true});
    if(await until(async()=>await direct.count()===1,1200))await clickControl(direct,guard);
  }else{
    const entry=page.getByText(/^(选择封面|设置封面|编辑封面)$/).filter({visible:true});
    await clickControl(await one(entry,6000),guard);
  }
  const dialogs=page.locator(modalSelector);
  await until(async()=>!!await dialogs.count(),2000);
  const hasDialog=!!await dialogs.count();
  const root=hasDialog?dialogs.last():page.locator("body");
  for(const key of requested){
    guard();
    if(!red&&!wx){
      const vertical=key==="3x4";
      const tab=root.getByText(vertical?/^(设置竖封面|竖封面|竖版封面)$/:/^(设置横封面|横封面|横版封面)$/).filter({visible:true});
      if(vertical||await tab.count()){
        await clickControl(await one(tab),guard);
        await pause(550);
      }
    }
    const candidates=root.locator('input[type=file][accept*="image" i],input[type=file][accept*="jpg" i],input[type=file][accept*="png" i]');
    if(!await until(async()=>!!await candidates.count(),5000))throw Error("没有封面文件框");
    const good:Locator[]=[];
    for(const input of await candidates.all()){
      const valid=await input.evaluate((n,dialog)=>{
        const file=n as HTMLInputElement;
        if(file.disabled||/video/i.test(file.accept))return false;
        let el:Element|null=file;
        for(let i=0;i<6&&el&&el!==document.body;i++,el=el.parentElement){
          if(el.getAttribute("aria-hidden")==="true"||i>0&&getComputedStyle(el).display==="none"&&el.getAttribute("role")==="tabpanel")return false;
          const label=el.getAttribute("aria-label")||el.textContent||"";
          if(/参考图|上传正文图片/.test(label)&&!label.includes("上传封面"))return false;
          if(/上传封面|本地上传|封面图片/.test(label))return true;
        }
        return dialog||!!file.closest('[class*=cover],[class*=crop]');
      },hasDialog);
      if(valid)good.push(input);
    }
    if(good.length!==1)throw Error("请核对封面上传框");
    guard();
    await good[0].setInputFiles(images[key]!,{timeout:7000});
    await pause(1000);
    if(!await until(async()=>!await root.getByText(/^(正在上传|上传中|处理中)/).filter({visible:true}).count(),20000))throw Error("封面仍在处理");
    if(red){
      const crop=root.getByText("裁剪",{exact:true}).filter({visible:true});
      if(await crop.count()===1){
        await clickControl(crop,guard);
        await clickControl(await one(root.getByText(/^3\s*[:：]\s*4$/).filter({visible:true})),guard);
      }
    }
  }
  const finish=root.getByText(wx?/^(确认|完成)$/:/^(完成|确认封面)$/).filter({visible:true});
  await clickControl(await one(finish),guard);
  if(hasDialog&&!await until(async()=>!await dialogs.count(),6000))throw Error("封面弹窗未关闭");
  if(!await until(async()=>{
    const changed=new Set((await previews(page)).filter(v=>!before.includes(v)));
    return changed.size>=requested.length;
  },4500))throw Error("未确认封面预览");
}

export async function fillExtras(page:Page,platform:Platform,plan:Plan,images:Pictures,timed:boolean,check:()=>void){
  const guard=()=>{check();requireComposer(page,platform)};
  const filled:string[]=[],warnings:string[]=[];
  const keys=aspects.filter(k=>images[k]);
  const expected=plan.date+" "+plan.time;
  if(!keys.length&&!timed)return {filled,warnings};
  guard();
  if(!await until(async()=>{
    guard();
    return !await page.getByText(/^(上传中|取消上传|上传过程中|正在上传视频)/).filter({visible:true}).count();
  },120000))return {filled,warnings:["视频上传进度",...(keys.length?["封面"]:[]),...(timed?["定时 "+expected]:[])]};
  let timeSet=false;
  if(timed){
    try{await setTime(page,platform,expected,guard);timeSet=true}catch{timeSet=false}
  }
  const groups=platform==="视频号"?keys.map(key=>[key]):keys.length?[keys]:[];
  for(const group of groups){
    const name=group.map(k=>k==="3x4"?"竖封面":"横封面").join("、");
    try{guard();await cover(page,platform,group,images,guard);filled.push(name)}
    catch{warnings.push(name+"（预览未确认）")}
  }
  if(timed){
    await pause(400);
    guard();
    if(timeSet&&Date.parse(plan.date+"T"+plan.time+":00+08:00")>Date.now()&&await matchesTime(page,platform,expected).catch(()=>false))filled.push("定时 "+expected);
    else warnings.push("定时 "+expected+"（请检查平台限制）");
  }
  return {filled,warnings};
}

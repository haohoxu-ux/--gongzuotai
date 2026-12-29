import type {Locator,Page} from "playwright-core";
import type {Account} from "./accounts.ts";
import type {Plan,Aspect} from "./local-report.ts";
import {busySelector,platforms,waitForVideo} from "./publish-platforms.ts";
import {requireComposer} from "./composer.ts";
type Covers=Partial<Record<Aspect,File>>;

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
  const area=page.locator(platforms[platform].schedule);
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
async function pickCalendar(page:Page,input:Locator,expected:string,guard:()=>void){
  guard();
  await input.click({timeout:2200});
  const popup=await one(page.locator('.semi-datepicker:visible,.el-picker-panel:visible,[role=dialog][aria-label*=日期]:visible,[class*=date-picker-panel]:visible'));
  const [date,time]=expected.split(" "),[hour,minute]=time.split(":");
  const day=popup.locator('[data-date="'+date+'"],[title="'+date+'"],[aria-label="'+date+'"]').filter({visible:true});
  if(await day.count()!==1||await day.evaluate(n=>!!n.closest('[aria-disabled=true],[disabled],[class*=disabled]')))throw Error("请手动核对日历日期");
  await clickControl(day,guard);
  for(const [unit,value] of [["hour",hour],["minute",minute]]){
    const col=popup.locator('[data-unit='+unit+'],[aria-label="'+(unit==="hour"?"小时":"分钟")+'"]');
    const item=col.getByText(value,{exact:true}).filter({visible:true});
    if(await item.count()!==1||await item.evaluate(n=>!!n.closest('[aria-disabled=true],[disabled],[class*=disabled]')))throw Error("请手动核对日历时间");
    await clickControl(item,guard);
  }
  const confirm=popup.getByText(/^(确定|确认)$/).filter({visible:true});
  if(await confirm.count()===1)await clickControl(confirm,guard);
}
async function pickChannelsTime(area:Locator,input:Locator,expected:string,guard:()=>void){
  const [date,time]=expected.split(" ");
  const [year,month,day]=date.split("-").map(Number);
  const calendar=area.locator(".weui-desktop-picker__panel_day:visible");
  const header=calendar.locator(".weui-desktop-picker__panel__hd");
  const clock=area.locator(".weui-desktop-picker__time input:visible");
  guard();
  if(!await calendar.count())await input.click({timeout:2500});
  await one(header,5000);
  // Exclude adjacent months' duplicate day links and disabled dates.
  for(let moves=0;;moves++){
    const label=await header.innerText({timeout:1500});
    const parts=label.match(/(\d{4})年\s*(\d{1,2})月/);
    if(!parts)throw Error("无法确认视频号日历月份");
    const delta=(year-Number(parts[1]))*12+month-Number(parts[2]);
    if(!delta)break;
    if(moves>=12)throw Error("超出视频号日历可选范围");
    const direction=delta>0?"right":"left";
    const arrow=header.locator("button.weui-desktop-btn__icon__"+direction+":visible");
    if(await arrow.count()!==1||!await arrow.isEnabled())throw Error("视频号不允许选择该月份");
    await clickControl(arrow,guard);
    if(!await until(async()=>await header.innerText({timeout:1000})!==label,2000))
      throw Error("视频号日历未切换月份");
  }
  const link=calendar.locator('.weui-desktop-picker__table td a:not([class*=faded]):not([class*=disabled]):not([aria-disabled=true])')
    .filter({hasText:new RegExp("^\\s*0?"+day+"\\s*$")});
  if(await link.count()!==1||await link.getAttribute("href")!=="javascript:;")
    throw Error("视频号日期不可选，请核对允许范围");
  guard();
  await link.click({timeout:2500});
  guard();
  await one(clock,3000);
  await clock.fill(time,{timeout:2500});
  await clock.blur({timeout:1500});
  guard();
  // The combined field is committed only after the picker loses focus.
  const label=area.locator("div.label").filter({hasText:/^\s*定时发表\s*$/});
  await one(label);
  if(await label.evaluate(el=>!!el.closest("button,a,[role=button],label")||el.childElementCount>0))
    throw Error("请手动收起视频号日历");
  await label.click({timeout:2500});
  if(!await until(async()=>!await clock.count(),2500))throw Error("视频号定时面板未关闭");
}

async function setTime(page:Page,platform:Platform,expected:string,guard:()=>void){
  const {field,area,option,red}=timing(page,platform);
  {
    const selector=await one(option,15000);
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
  if(!await until(async()=>!!await field.count(),12000))throw Error("没有时间输入框");
  const inputs=await field.all();
  if(inputs.length>2)throw Error("时间控件不明确");
  for(const [index,input] of inputs.entries()){
    guard();
    const type=await input.getAttribute("type");
    const value=inputs.length===2?expected.split(" ")[index]:type==="datetime-local"?expected.replace(" ","T"):expected;
    if(await input.inputValue()===value)continue;
    if(!await input.isEditable()){
      if(inputs.length!==1)throw Error("请在平台日历中选择时间");
      if(platform==="视频号"&&await area.locator(".weui-desktop-picker__date-time").count())
        await pickChannelsTime(area,input,expected,guard);
      else await pickCalendar(page,input,expected,guard);
      continue;
    }
    await input.fill(value,{timeout:3000});
    // Some date pickers commit on Enter. Never send Enter inside a form.
    if(type!=="datetime-local"&&await input.evaluate(n=>n.matches(":focus")&&!(n as HTMLInputElement).form)){
      guard();await input.press("Enter",{timeout:1500});
    }
    guard();
    await input.blur({timeout:2000});
  }
  await pause(450);
  guard();
}

async function coverBusy(root:Locator,platform:Platform){
  if(await root.getByText(/^(封面上传失败|上传失败|图片处理失败)/).filter({visible:true}).count())
    throw Error("封面上传失败");
  const processing=root.getByText(/^(正在上传|上传中|处理中|图片处理中|上传封面中|加载中|正在处理)/);
  return !!await processing.filter({visible:true}).count()
    ||!!await root.locator(busySelector(platform)).filter({visible:true}).count()
    ||await root.locator("progress:visible").evaluateAll(nodes=>nodes.some(node=>(node as HTMLProgressElement).position!==1));
}

const modalSelector='[role=dialog]:visible,.semi-modal-content:visible,.d-modal:visible,.weui-desktop-dialog:visible,[class*=cover-modal]:visible,[class*=cover-dialog]:visible';
const previewSelector='[class*=cover] canvas,img[class*=cover],[class*=cover] img,[class*=cover] [style*="background-image"],[class*=cover][style*="background-image"],img[alt*=封面]';
async function matchesCovers(page:Page,requested:Aspect[],images:Pictures,compare?:(a:Aspect,v:string)=>void){
  const controls=page.locator('[class*="coverControl-"]:visible');
  const nodes=page.locator(previewSelector).filter({visible:true});
  const used=new Set<number>();
  for(const aspect of requested){
    let found=false;
    const scope=await controls.count()
      ?controls.filter({hasText:aspect==="3x4"?/竖封面/:/横封面/}).locator("img:visible,canvas:visible")
      :nodes;
    for(const [index,node] of (await scope.all()).slice(0,8).entries()){
      if((scope===nodes&&used.has(index))||await node.evaluate(n=>!!n.closest('[role=dialog],.semi-modal-content,.d-modal,[class*=cover-modal],[class*=cover-dialog]')))continue;
      const box=await node.boundingBox({timeout:700});
      if(!box||box.width>box.height*1.1&&aspect==="3x4"||box.height>box.width*1.1&&aspect==="4x3")continue;
      const shot=await node.screenshot({timeout:1200,scale:"css"});
      const match=await page.evaluate(async ([target,actual])=>{
        async function pixels(data:string){
          const bmp=await createImageBitmap(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))]));
          const canvas=document.createElement("canvas");
          canvas.width=canvas.height=20;
          const ctx=canvas.getContext("2d")!;
          ctx.imageSmoothingQuality="high";
          ctx.drawImage(bmp,0,0,20,20);
          bmp.close();
          return ctx.getImageData(0,0,20,20).data;
        }
        const [a,b]=await Promise.all([pixels(target),pixels(actual)]);
        let error=0,outliers=0;
        for(let i=0;i<a.length;i+=4){
          const d=(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]))/3;
          error+=d;
          if(d>45)outliers++;
        }
        let grid="";
        for(let y=0;y<20;y+=5)for(let x=0;x<20;x+=5){
          let sum=0;
          for(let i=y;i<y+5;i++)for(let j=x;j<x+5;j++){
            const n=(20*i+j)*4;
            for(let c=0;c<3;c++)sum+=Math.abs(a[n+c]-b[n+c]);
          }
          grid+=sum/75>45?"■":sum/75>24?"▧":"□";
          if(x===15&&y<15)grid+="/";
        }
        return {ok:error/400<24&&outliers<72,grid};
      },[images[aspect]!.buffer.toString("base64"),shot.toString("base64")]);
      compare?.(aspect,match.grid);
      if(match.ok){if(scope===nodes)used.add(index);found=true;break}
    }
    if(!found)return false;
  }
  return true;
}
async function cover(page:Page,platform:Platform,requested:Aspect[],images:Pictures,guard:()=>void,compare?:(a:Aspect,v:string)=>void){
  const red=platform==="小红书",wx=platform==="视频号";
  const dialogs=page.locator(modalSelector);
  if(await dialogs.count())throw Error("请先处理已打开的弹窗");
  if(red){
    await page.locator(".cover .default").first().hover({timeout:2500}).catch(()=>{});
    await clickControl(await one(page.locator(".cover-edit-entry-text:visible").or(page.getByText("编辑封面",{exact:true}).filter({visible:true})).first(),20000),guard);
  }else if(wx){
    const area=requested[0]==="3x4"?".vertical-cover-wrap":".horizon-cover-wrap";
    const edit=await one(page.locator(area+" .edit-btn:visible"),20000);
    // Channels places a non-interactive Edit caption on the clickable image.
    const overlay=await edit.evaluate(el=>getComputedStyle(el).pointerEvents==="none");
    const image=page.locator(area+" img.cover-img-vertical:visible,"+area+" img.cover-img-horizontal:visible");
    await clickControl(overlay?await one(image,5000):edit,guard);
    const direct=page.getByText("直接编辑",{exact:true}).filter({visible:true});
    await until(async()=>!!await direct.count()||!!await dialogs.locator("input[type=file]").count(),12000);
    if(await direct.count()===1)await clickControl(direct,guard);
  }else{
    const aspect=requested[0]==="3x4"?/竖封面/:/横封面/;
    const controls=page.locator('[class*="coverControl-"]').filter({visible:true});
    const scope=await controls.count()?controls.filter({hasText:aspect}):page;
    const entry=scope.getByText(/^(选择封面|设置封面|编辑封面)$/).filter({visible:true});
    await clickControl(await one(entry,20000),guard);
  }
  const root=dialogs.filter({has:page.getByText(/^(上传封面|本地上传|上传图片|从本地上传|完成|确认封面|确认)$/)}).filter({
    hasNot:page.locator(modalSelector)
  });
  if(!await until(async()=>{guard();return await root.count()===1},30000))
    throw Error("封面弹窗未就绪或不唯一");
  for(const key of requested){
    guard();
    if(!red&&!wx){
      const vertical=key==="3x4";
      const tab=root.getByText(vertical?/^(设置竖封面|竖封面|竖版封面)(?:\s*[（(]?3\s*[:：∶]\s*4[）)]?)?$/:/^(设置横封面|横封面|横版封面)$/).filter({visible:true});
      if(await until(async()=>!!await tab.count(),vertical?15000:2500)){
        const header=tab.and(root.locator(":not(button):not(button *)"));
        await clickControl(await one(await header.count()===1?header:tab),guard);
        await pause(1750);
      }else if(vertical&&!await root.getByText(/竖封面|竖版封面|3\s*[:：∶]\s*4/).filter({visible:true}).count())throw Error("未定位竖封面页签");
    }
    const selector='input[type=file][accept*="image" i],input[type=file][accept*="jpg" i],input[type=file][accept*="png" i],input.semi-upload-hidden-input[type=file]';
    const upload=root.getByText(/^(上传封面|本地上传|上传图片|从本地上传)$/).filter({visible:true});
    await until(async()=>!!await root.locator(selector).count()||await upload.count()===1,12000);
    if(!await root.locator(selector).count()&&await upload.count()===1)await clickControl(upload,guard);
    const primary=root.locator(".semi-upload").filter({hasText:"点击上传文件"}).locator("input.semi-upload-hidden-input");
    const candidates=platform==="抖音"&&await primary.count()===1?primary:root.locator(selector);
    const good:Locator[]=[];
    if(!await until(async()=>{
      guard();
      good.length=0;
      for(const input of await candidates.all()){
      const valid=await input.evaluate(n=>{
        const file=n as HTMLInputElement;
        if(file.disabled||file.classList.contains("semi-upload-hidden-input-replace")||/video/i.test(file.accept)||file.parentElement?.closest('[role=tabpanel][aria-hidden=true],[role=tabpanel][hidden]'))return false;
        for(let p=file.parentElement;p&&p!==document.body;p=p.parentElement){
          if(p.matches('[role=tabpanel],[class*=tab-pane],[class*=tabPane]')&&!p.getClientRects().length)return false;
        }
        let el:Element|null=file;
        for(let i=0;i<6&&el&&el!==document.body;i++,el=el.parentElement){
          if(i>0&&getComputedStyle(el).display==="none"&&el.getAttribute("role")==="tabpanel")return false;
          const label=el.getAttribute("aria-label")||el.textContent||"";
          if(/参考图|上传正文图片/.test(label))return false;
          if(/上传封面|本地上传|封面图片/.test(label))return true;
        }
        return true;
      },undefined,{timeout:900}).catch(()=>false);
      if(valid)good.push(input);
      }
      return good.length===1;
    },25000))throw Error("请核对封面上传框");
    guard();
    await good[0].setInputFiles(images[key]!,{timeout:7000});
    await pause(red?2500:1900);
    let readySince=0;
    if(!await until(async()=>{
      guard();
      if(await coverBusy(root,platform)){readySince=0;return false}
      readySince||=Date.now();
      return Date.now()-readySince>=1150;
    },90000))throw Error("封面仍在处理");
    if(wx&&await root.locator(".single-cover-uploader-wrap").count()){
      const thumbnail=root.locator(".single-cover-uploader-wrap img.img-wrap:visible");
      if(!await until(async()=>{
        guard();
        return await thumbnail.count()===1&&await thumbnail.evaluate(el=>{
          const img=el as HTMLImageElement;
          return img.complete&&img.naturalWidth>0;
        },undefined,{timeout:1000}).catch(()=>false);
      },20000))throw Error("视频号封面缩略图未加载");
    }
    if(red){
      const crop=root.getByText("裁剪",{exact:true}).filter({visible:true});
      if(await until(async()=>await crop.count()===1,5000)){
        await clickControl(crop,guard);
        await clickControl(await one(root.getByText(/^3\s*[:：∶]\s*4$/).filter({visible:true})),guard);
        await pause(1200);
      }
    }
  }
  const finish=root.getByText(wx?/^(确认|完成)$/:/^(完成|确认封面)$/).filter({visible:true});
  await one(finish,15000);
  let enabledSince=0;
  if(!await until(async()=>{
    guard();
    if(await coverBusy(root,platform)||!await finish.isEnabled({timeout:1000}).catch(()=>false)){
      enabledSince=0;
      return false;
    }
    enabledSince ||= Date.now();
    return Date.now()-enabledSince>=800;
  },30000))throw Error("封面尚不能保存");
  await clickControl(finish,guard);
  let declinedHorizontal=false;
  if(!await until(async()=>{
    guard();
    if(!await dialogs.count())return true;
    if(platform==="抖音"&&!requested.includes("4x3")&&!declinedHorizontal){
      const suggestion=page.locator('[role=dialog]:visible').filter({hasText:"设置横封面获更多流量"});
      const skip=suggestion.getByText("暂不设置",{exact:true}).filter({visible:true});
      if(await skip.count()===1){
        await clickControl(skip,guard);
        declinedHorizontal=true;
      }
    }
    return false;
  },20000))throw Error("封面弹窗未关闭");
  if(!await until(async()=>{
    guard();
    return await matchesCovers(page,requested,images,compare).catch(()=>false);
  },20000))throw Error("未确认封面预览");
  await pause(1100);
  guard();
  if(!await matchesCovers(page,requested,images,compare))throw Error("平台封面已变化");
}

async function syncTime(page:Page,platform:Platform,expected:string,guard:()=>void){
  const {field,area}=timing(page,platform);
  const future=()=>Date.parse(expected.replace(" ","T")+":00+08:00")>Date.now();
  for(let attempt=0;attempt<2;attempt++){
    guard();
    if(!future())throw Error("计划时间已过");
    if(await page.locator(modalSelector).count())throw Error("请先完成封面编辑");
    await setTime(page,platform,expected,guard);
    const stableUntil=Date.now()+3000;
    do{
      await pause(250);
      guard();
      if(!future())throw Error("计划时间已过");
      if(!await matchesTime(page,platform,expected))break;
      if(Date.now()>=stableUntil)return;
    }while(true);
    const rejected=await area.locator('[aria-invalid=true]:visible,[role=alert]:visible,[class*=error]:visible').count();
    const blank=await field.evaluateAll(nodes=>nodes.length>0&&nodes.every(n=>!(n as HTMLInputElement).value.trim()));
    if(rejected)throw Error("平台未接受计划时间，请核对允许范围");
    if(!blank)break;
  }
  throw Error("平台清空或更改了定时，请检查允许的时间范围");
}

export async function fillExtras(page:Page,platform:Platform,plan:Plan,images:Pictures,timed:boolean,check:()=>void,compare?:(a:Aspect,v:string)=>void){
  const guard=()=>{check();requireComposer(page,platform)};
  const filled:string[]=[],warnings:string[]=[];
  const keys=aspects.filter(k=>images[k]);
  const expected=plan.date+" "+plan.time;
  if(!keys.length&&!timed)return {filled,warnings};
  guard();
  try{await waitForVideo(page,platform,guard)}
  catch(e){
    guard();
    return {filled,warnings:[e instanceof Error&&e.message.startsWith("视频")?e.message:"视频进度未确认",...(keys.length?["封面"]:[]),...(timed?["定时 "+expected]:[])]};
  }
  const groups=platform==="视频号"?keys.map(key=>[key]):keys.length?[keys]:[];
  const verified:Aspect[]=[];
  for(const group of groups){
    const name=group.map(k=>k==="3x4"?"竖封面":"横封面").join("、");
    try{guard();await cover(page,platform,group,images,guard,compare);verified.push(...group)}
    catch(e){
      guard();
      warnings.push(name+"（预览未确认，请核对平台封面）"+(e instanceof Error&&e.message.length<36?e.message:""));
      if(timed)warnings.push("定时 "+expected+"（封面未确认，暂停填写）");
      return {filled,warnings};
    }
  }
  // Saving a cover can remount the editor and discard a previously accepted schedule.
  let timeOK=false;
  if(timed){
    try{await syncTime(page,platform,expected,guard);timeOK=true}
    catch(e){
      guard();
      const cause=e instanceof Error&&/^[\u4e00-\u9fa5]/.test(e.message)&&e.message.length<45?e.message:"请检查平台时间控件和允许范围";
      warnings.push("定时 "+expected+"（"+cause+"）");
    }
  }
  guard();
  if(verified.length){
    const ok=await matchesCovers(page,verified,images,compare).catch(()=>false);
    for(const k of verified){
      const name=k==="3x4"?"竖封面":"横封面";
      if(ok)filled.push(name);else warnings.push(name+"（平台封面已变化，请重新核对）");
    }
  }
  if(timeOK){
    guard();
    if(Date.parse(plan.date+"T"+plan.time+":00+08:00")>Date.now()&&await matchesTime(page,platform,expected).catch(()=>false))filled.push("定时 "+expected);
    else warnings.push("定时 "+expected+"（最终核对未通过）");
  }
  return {filled,warnings};
}

export async function handoffInput(request:Request){
  if(!request.headers.get("content-type")?.startsWith("multipart/form-data"))return request.json();
  const length=Number(request.headers.get("content-length"));
  if(!length||length>11*1024*1024)throw Error("每张封面请控制在 5 MB 以内。");
  const form=await request.formData();
  const op=JSON.parse(String(form.get("meta")));
  if(op?.action!=="transfer"&&op?.action!=="prepare")throw Error("仅在确认上传时可以选择封面。");
  return {...op,covers:Object.fromEntries(aspects.filter(key=>form.has(key)).map(key=>[key,form.get(key)]))};
}

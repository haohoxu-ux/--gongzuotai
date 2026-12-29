import {existsSync} from "node:fs";
import {join} from "node:path";
import type {BrowserContext,Frame,Page,Locator} from "playwright-core";
import type {Account} from "./accounts.ts";
import {centers,profilePath} from "./connections.ts";
import {splitCaption} from "./topics.ts";
import {fillTopics,hasTopic} from "./publish-topics.ts";
import {waitForVideo,videoState} from "./publish-platforms.ts";

type Platform=Account["platform"];
const paths:Record<Platform,string>={
  "抖音":"creator-micro/content/upload",
  "小红书":"publish/publish?source=official&target=video",
  "视频号":"platform/post/create"
};
export function composerURL(platform:Platform){
  return new URL(paths[platform],centers[platform]).href;
}
export function isComposer(platform:Platform,location:string){
  try{
    const url=new URL(location);
    if(url.origin!==new URL(centers[platform]).origin)return false;
    const path=url.pathname.replace(/\/$/,"");
    if(platform==="抖音")return /^\/creator-micro\/content\/(upload|post\/video)$/.test(path);
    if(platform==="小红书")return path==="/publish/publish"&&(!url.searchParams.has("target")||url.searchParams.get("target")==="video");
    return path==="/platform/post/create";
  }catch{return false}
}
const app=globalThis as typeof globalThis & {orbitPages?:Map<string,Promise<BrowserContext>>};
const contexts:Map<string,Promise<BrowserContext>>=app.orbitPages??=new Map<string,Promise<BrowserContext>>();
async function browser(profile:string){
  // The Windows package ships this module under its original package name.
  const {chromium}=await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ "playwright-core");
  const bases=[process.env["ProgramFiles(x86)"],process.env.ProgramFiles,process.env.LOCALAPPDATA].filter(Boolean) as string[];
  const executablePath=["Microsoft/Edge/Application/msedge.exe","Google/Chrome/Application/chrome.exe"]
    .flatMap(name=>bases.map(base=>join(base,name))).find(file=>existsSync(/* turbopackIgnore: true */ file));
  if(!executablePath)throw Error("请先安装 Edge 或 Chrome。");
  const env={...process.env};
  for(const k of Object.keys(env))if(/^(ORBIT_|__NEXT_)/i.test(k))delete env[k];
  return chromium.launchPersistentContext(profilePath(profile),{
    executablePath,env,chromiumSandbox:true,headless:false,viewport:null,acceptDownloads:false,timeout:18000,
  });
}
export async function newDedicatedPage(profile:string){
  let pending=contexts.get(profile);
  if(!pending){
    pending=browser(profile);
    contexts.set(profile,pending);
    pending.then(context=>context.once("close",()=>contexts.delete(profile)),()=>contexts.delete(profile));
  }
  const context=await pending.catch(()=>{throw Error("专用窗口启动失败。请关闭该账号原有的登录窗口再试，并确认已安装 Edge 或 Chrome。")});
  const blank=context.pages().find(p=>p.url()==="about:blank");
  const page=blank??await context.newPage();
  return page;
}
export function requireComposer(page:Page,platform:Platform){
  if(page.isClosed())throw Error("发布窗口已关闭，请重新打开。");
  if(!isComposer(platform,page.url())){
    if(/login|passport|verify|signin|auth|captcha/i.test(page.url().split("?")[0]))
      throw Error("登录已失效或需要验证，请在官方窗口完成登录，再回来重新检查。");
    throw Error("尚未进入视频发布页，请检查专用窗口的登录状态，再回来重试。");
  }
}
export async function waitForComposer(page:Page,platform:Platform){
  // A valid SSO session can briefly pass through /login on initial navigation.
  if(!page.isClosed()&&!isComposer(platform,page.url())&&page.url().startsWith(centers[platform])){
    await page.waitForURL(url=>isComposer(platform,url.href),{timeout:5500,waitUntil:"domcontentloaded"}).catch(()=>{});
  }
  const end=Date.now()+18000;
  do{
    requireComposer(page,platform);
    try{
      await checkedVideo(page,platform);
      return;
    }catch(error){
      if(!(error as Error).message.startsWith("没有找到唯一"))throw error;
    }
    await new Promise(resolve=>setTimeout(resolve,350));
  }while(Date.now()<end);
  requireComposer(page,platform);
  throw Error("未找到空的视频上传框，请在专用窗口核对登录、已有草稿和发布类型后重试。");
}

// Read the account card in the same browser profile without replacing an editor.
export async function checkRedOwner(page:Page,handle:string){
  return checkPlatformOwner(page,"小红书",handle);
}
export async function checkPlatformOwner(page:Page,platform:Platform,handle:string,keepUnknown=false){
  const home=await page.context().newPage();
  let keep=false;
  try{
    const origin=centers[platform];
    const paths={"小红书":["new/home","home"],"抖音":["creator-micro/home"],"视频号":["platform","platform/home"]}[platform];
    const pattern={"小红书":/^小红书(?:账|帐)?号\s*[:：]\s*([\w.-]+)?$/,"抖音":/^抖音号\s*[:：]\s*([\w.-]+)?$/,"视频号":/^视频号\s*ID\s*[:：]\s*([\w.@-]+)?$/i}[platform];
    const landing=origin+paths[0];
    await home.goto(landing,{waitUntil:"domcontentloaded",timeout:25000});
    const deadline=Date.now()+(platform==="小红书"?18000:10000);
    const onHome=()=>paths.some(path=>home.url().split(/[?#]/)[0].replace(/\/$/,"")===origin+path);
    let cardWithoutId=false;
    let candidate="",since=0;
    do{
      if(home.isClosed())throw Error("账号核对窗口已关闭，请重新检查。");
      if(!onHome()){
        cardWithoutId=false;
        candidate="";
        await new Promise(resolve=>setTimeout(resolve,350));
        continue;
      }
      // Channels renders its shell and the active micro-frontend in separate bodies.
      const bodies=platform==="视频号"
        ?await home.locator("body").allInnerTexts()
        :[await home.locator("body").innerText({timeout:2000}).catch(()=>"")];
      const lines=bodies.flatMap(text=>text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean).slice(0,70));
      if(lines.some(s=>/^(扫码登录|验证码登录|请先登录|安全验证|请完成验证)$/.test(s))){
        cardWithoutId=false;
        candidate="";
        await new Promise(resolve=>setTimeout(resolve,350));
        continue;
      }
      const ids=lines.flatMap((s,i)=>{
        const match=s.match(pattern);
        return match?[match[1]||lines[i+1]]:[];
      });
      if(platform==="视频号"&&ids.length>1)throw Error("视频号首页出现多个账号 ID，请核对当前账号。");
      // The empty card can render a label before the account number arrives.
      const id=ids.length===1&&/^[\w.@-]{1,80}$/.test(ids[0]??"")&&/[a-z0-9]/i.test(ids[0])?ids[0]:"";
      cardWithoutId=ids.length===0&&lines.length>4;
      if(id!==candidate){candidate=id;since=Date.now()}
      if(onHome()&&candidate===handle&&Date.now()-since>=700)return true;
      if(candidate&&candidate!==handle&&Date.now()-since>=5000)break;
      await new Promise(resolve=>setTimeout(resolve,400));
    }while(Date.now()<deadline);
    if(platform!=="小红书"&&onHome()&&cardWithoutId){keep=keepUnknown;return false}
    keep=true;
    if(/\/login|\/verify/i.test(home.url()))throw Error(platform+"需要重新登录，请在官方窗口扫码后回来重新检查。");
    if(candidate&&candidate!==handle)throw Error(platform+"当前账号与计划不符，请核对首页账号后再切换。");
    throw Error("暂时无法核对"+platform+"账号，请确认创作者首页已登录并显示账号，再重新检查。");
  }catch(error){
    if(/^[\u4e00-\u9fa5]/.test((error as Error).message))throw error;
    throw Error(platform+"首页加载失败，请检查网络后重新核对。");
  }finally{
    if(!keep)await home.close().catch(()=>{});
    else await home.bringToFront().catch(()=>{});
  }
}

export async function openComposer(platform:Platform,profile:string,handle?:string){
  const page=await newDedicatedPage(profile);
  await page.bringToFront();
  await page.goto(composerURL(platform),{waitUntil:"domcontentloaded",timeout:25000}).catch(()=>{
    throw Error("发布页未加载，请检查网络和平台登录状态。");
  });
  await waitForComposer(page,platform);
  if(platform==="小红书"&&handle)await checkRedOwner(page,handle);
  await page.bringToFront();
  return page;
}

const videoSelector='input[type="file"][accept*="video" i], input[type="file"][accept*="mp4" i], input[type="file"][accept*="mov" i]';
const titleSelector='input[placeholder*="标题"], textarea[placeholder*="标题"], input[aria-label*="标题"], input[placeholder*="概括"],input[placeholder*="短标题"]';
const bodySelector='[contenteditable="true"].editor-kit-container,textarea[placeholder*="描述"],textarea[placeholder*="正文"],textarea[placeholder*="介绍"],[contenteditable="true"].ProseMirror,[contenteditable="true"].ql-editor,[contenteditable="true"][data-placeholder*="描述"],[contenteditable="true"][data-placeholder*="正文"],[contenteditable="true"][data-placeholder*="介绍"],[contenteditable="true"][data-placeholder*="作品"],[contenteditable="true"].input-editor,[contenteditable=""].input-editor';
async function unique(frames:Frame[],selector:string,visible:boolean){
  const found:Locator[]=[];
  for(const frame of frames){
    const fields=frame.locator(selector);
    const n=await fields.count();
    if(n>8)return;
    for(let i=0;i<n;i++){
      const field=fields.nth(i);
      if(!visible||await field.isVisible())found.push(field);
    }
  }
  return found.length===1?found[0]:undefined;
}
async function empty(field:Locator,value:string){
  return field.evaluate((node,v)=>{
    const current=node.matches("input,textarea")?(node as HTMLInputElement).value:node.textContent;
    const max=Number(node.getAttribute("maxlength")||"-1");
    return !(current||"").replace(/\u200b/g,"").trim()&&(max<0||v.length<=max);
  },value,{timeout:1500});
}
function allowedFrames(page:Page,platform:Platform){
    requireComposer(page,platform);
    return page.frames().filter(f=>f===page.mainFrame()||new URL(f.url(),page.url()).origin===new URL(centers[platform]).origin);
}
export async function checkedVideo(page:Page,platform:Platform){
  const frames=allowedFrames(page,platform);
  for(const frame of frames){
    if(await frame.getByText(/^(扫码登录|请先登录|验证码登录|登录视频号助手|安全验证|请完成验证|继续编辑草稿|恢复草稿|你还有上次未发布的视频，是否继续编辑？)$/).first().isVisible())
      throw Error("平台需要人工处理登录、验证或原有草稿，请先到平台核对。");
    const edits=frame.locator(titleSelector+","+bodySelector);
    if(await edits.filter({visible:true}).evaluateAll(nodes=>nodes.some(el=>(el.matches("input,textarea")?(el as HTMLInputElement).value:el.textContent)?.replace(/\u200b/g,"").trim())))
      throw Error("当前页面已有内容，请先处理原草稿。");
  }
  const input=await unique(frames,videoSelector,false);
  if(!input||!await input.isEnabled()||await input.evaluate(el=>!!(el as HTMLInputElement).files?.length,{},{timeout:2000}))
    throw Error("没有找到唯一的空视频上传框。请切到发布视频，或改为手动上传。");
  allowedFrames(page,platform);
  return input;
}
type PreparedFields={
  complete:boolean;
  filled:string[];
  warnings?:string[];
  verify?:()=>Promise<string[]>;
};

export async function prepareFields(page:Page,platform:Platform,file:string,title:string,body:string,begin:()=>void):Promise<PreparedFields>{
  const input=await checkedVideo(page,platform);
  begin();
  await input.setInputFiles(file,{timeout:30000});
  return fillUploadedFields(page,platform,title,body);
}

export async function fillUploadedFields(page:Page,platform:Platform,title:string,body:string):Promise<PreparedFields>{
  const caption=splitCaption(body);
  const native=caption.topics.length>0;
  if(native)body=caption.body;
  const allowed=()=>allowedFrames(page,platform);
  try{
    await waitForVideo(page,platform,()=>requireComposer(page,platform));
  }catch(error){
    requireComposer(page,platform);
    const cause=error instanceof Error&&error.message.startsWith("视频")?error.message:"视频进度未确认";
    return {complete:false,filled:[],warnings:[cause]};
  }
  let heading:Locator|undefined,description:Locator|undefined;
  const until=Date.now()+20000;
  do {
    const live=allowed();
    heading=await unique(live,titleSelector,true);
    description=body||native?await unique(live,bodySelector,true):undefined;
    if(heading&&(!(body||native)||description))break;
    await new Promise(resolve=>setTimeout(resolve,400));
  }while(Date.now()<until);
  const filled:string[]=[];
  for(const [field,value,name] of [[heading,title,"标题"],[description,body,"文案"]] as const){
    if(!value||!field)continue;
    allowed();
    if(!await empty(field,value))continue;
    allowed();
    await field.fill(value,{timeout:3500});
    const actual=await field.evaluate(node=>node.matches("input,textarea")?(node as HTMLInputElement).value:(node as HTMLElement).innerText,undefined,{timeout:1500});
    if(actual.replace(/\u200b/g,"").trim()===value.trim())filled.push(name);
  }
  const warnings:string[]=[];
  if(native){
    const canWrite=description&&(body?filled.includes("文案"):await empty(description,""));
    const missing=canWrite&&description
      ?await fillTopics(page,description,caption.topics,allowed,platform)
      :caption.topics.map(topic=>"#"+topic);
    if(missing.length)warnings.push("未选中平台话题 "+missing.join(" "));
    else filled.push("话题");
  }
  if(!filled.includes("标题"))warnings.push("标题未确认");
  if(body&&!filled.includes("文案"))warnings.push("文案未确认");

  // Re-locate after cover and calendar widgets have remounted the editor.
  async function verify(){
    const issues:string[]=[];
    const frames=allowed();
    if(!await videoState(page,platform))issues.push("视频处理状态已变化");
    const currentTitle=await unique(frames,titleSelector,true);
    if(!currentTitle||await currentTitle.inputValue({timeout:1500})!==title)issues.push("标题已变化");
    if(platform==="视频号"&&await page.locator(".post-short-title-wrap .error-title:visible").count())
      issues.push("视频号未接受短标题，请核对字符和长度");
    if(body||native){
      const current=await unique(frames,bodySelector,true);
      if(!current)return [...issues,"文案和话题无法核对"];
      const text=await current.evaluate(el=>el.matches("textarea")?(el as HTMLTextAreaElement).value:(el as HTMLElement).innerText);
      if(body&&!text.replace(/\u200b/g,"").trim().startsWith(body.trim()))issues.push("文案已变化");
      for(const topic of caption.topics){
        if(!await hasTopic(current,platform,"#"+topic))issues.push("话题未保留 #"+topic);
      }
    }
    return issues;
  }
  return {complete:!warnings.length,filled,warnings,verify};
}

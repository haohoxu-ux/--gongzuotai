import {readCenter,saveCenter} from "./douyin-center.ts";
import {visibleDays,storeDays,readChannelsDays} from "./studio-days.ts";
import {plusDays} from "./week-model.ts";
import type {Account} from "./accounts.ts";
import {parseHomepage,recordOverview,redMetrics} from "./studio-sync.ts";
import {centers,record} from "./connections.ts";
import {newDedicatedPage} from "./composer.ts";
import type {Work} from "./local-report.ts";

const studios={
  "抖音":["creator-micro/content/manage",'[class*="video-card-"],[class*="creator-work-card__body-"]'],
  "小红书":["new/note-manager",".note-card"],
  "视频号":["platform/post/list",".post-feed-item"]
} as const;

export function metric(raw:string){
  const m=raw.replace(/[,，\s]/g,"").match(/^(\d+(?:\.\d+)?)(万|亿|w|k)?$/i);
  if(!m)return null;
  const factor=m[2]?({万:1e4,亿:1e8,w:1e4,k:1000} as Record<string,number>)[m[2].toLowerCase()]:1;
  const value=Math.round(Number(m[1])*factor);
  return Number.isSafeInteger(value)?value:null;
}
type Card={title:string;text:string;stats:string[];labels:string[];url:string};
function publication(text:string,now:number){
  const today=new Date(now+28800000).toISOString().slice(0,10);
  const date=text.match(/(20\d\d)[年./-](\d{1,2})[月./-](\d{1,2})日?(?:\s+(\d\d?:\d\d))?/);
  if(date)return {date:date[1]+"-"+date[2].padStart(2,"0")+"-"+date[3].padStart(2,"0"),time:date[4]?.padStart(5,"0")};
  const rel=text.match(/(?:^|\n)\s*(?:发布于?\s*[:：]?\s*)?(今天|昨天|前天|刚刚|(\d+)\s*(分钟|小时)前)(?:\s+(\d\d?:\d\d))?\s*(?:发布)?(?:\n|$)/);
  if(rel){
    const elapsed=Number(rel[2]||0)*(rel[3]==="小时"?3600000:60000);
    const day=rel[2]?new Date(now+28800000-elapsed).toISOString().slice(0,10):plusDays(today,rel[1]==="昨天"?-1:rel[1]==="前天"?-2:0);
    return {date:day,time:rel[4]?.padStart(5,"0")};
  }
  const short=text.match(/(?:^|\n)\s*(?:发布于?\s*[:：]?\s*)?(\d{1,2})[月./-](\d{1,2})日?\s+(\d\d?:\d\d)(?:\s*发布)?(?:\n|$)/);
  if(short){
    const md=short[1].padStart(2,"0")+"-"+short[2].padStart(2,"0");
    return {date:(Number(today.slice(0,4))-(md>today.slice(5)?1:0))+"-"+md,time:short[3].padStart(5,"0")};
  }
}
export function normalizeCard(platform:Account["platform"],c:Card,now=Date.now()){
  if(/审核中|未通过|未发布|草稿|已删除|定时发布|将于/.test(c.text))return;
  const title=c.title.trim()||c.text.trim().split("\n")[0].trim();
  const date=publication(c.title?c.text.replace(c.title,""):c.text,now);
  if(!title||title.length>2000||(!date&&!c.url))return;
  const extract=(pattern:RegExp)=>{
    const lines=c.text.replace(c.title,"").split("\n");
    const pairs=lines.flatMap((line,i)=>/^(播放量?|浏览量?|观看量?|点赞数?|评论数?|收藏数?|分享数?|转发数?)$/.test(line.trim())?[line+(lines[i+1]??"")]:[]);
    for(const label of [...c.labels,...lines,...pairs]){
      if(!label||!pattern.test(label))continue;
      const count=metric(label.replace(pattern,"").replace(/[:：]/g,""));
      if(count!==null)return count;
    }
    return null;
  };
  const x=platform==="小红书"&&c.stats.length===5;
  const work:Work={title,date:date?.date??"",time:date?.time,
    views:x?metric(c.stats[0]):extract(/播放量?|观看量?|浏览量?/),
    likes:x?metric(c.stats[2]):extract(/点赞数?|喜欢|获赞/),
    comments:x?metric(c.stats[1]):extract(/评论数?/),
    saves:x?metric(c.stats[3]):extract(/收藏数?/),
    shares:x?metric(c.stats[4]):extract(/分享数?|转发数?/)};
  if(work.views===null&&!(platform==="抖音"&&date&&/播放\s*[-—]/.test(c.text)))return;
  return {work,key:c.url||JSON.stringify([work.date,work.time,title])};
}
export function visibleIdentity(text:string,id:string){
  const lines=text.split(/\n/).map(s=>s.trim());
  return lines.some(s=>s.replace(/^(抖音号|小红书(?:账|帐)?号|视频号(?:ID)?|账号ID|账号)\s*[:：]\s*/i,"")===id);
}
export async function readStudio(a:Account,from?:string,to?:string){
  const binding=record(a.id);
  if(!binding?.handle)throw Error("请先扫码登录并登记当前账号。");
  const origin=centers[a.platform];
  const [path,selector]=studios[a.platform];
  const page=await newDedicatedPage(binding.profile).catch(()=>{throw Error("请关闭原登录窗口，检查浏览器安装后重试。")});
  try{
    const home=origin+({"抖音":"creator-micro/home","小红书":"new/home","视频号":"platform"}[a.platform]);
    const wx=a.platform==="视频号",red=a.platform==="小红书";
    let verifiedName="",needsRecheck=false;
    let overview:ReturnType<typeof parseHomepage>;
    const textOfPage=async()=> (await page.locator("body").allInnerTexts()).join("\n");
    async function checkHome(){
      if(!binding)throw Error("请重新登录。");
      await page.goto(home,{waitUntil:"domcontentloaded",timeout:25000});
      const until=Date.now()+8000;
      do{
        const text=await textOfPage();
        if(/扫码登录|请先登录|安全验证|验证码登录/.test(text))throw Error("请先登录专用窗口并完成验证。");
        if(page.url().split(/[?#]/)[0].replace(/\/$/,"")===home){
          const snapshot=parseHomepage(a.platform,text);
          if(snapshot&&snapshot.handle!==binding.handle)throw Error("创作者首页账号不一致，停止读取。");
          if(snapshot&&(snapshot.weekly||wx&&snapshot.fans!=null||Date.now()+500>=until)){
            overview=snapshot;
            verifiedName=snapshot.nickname;
            recordOverview(a.id,binding.revision,snapshot);
            break;
          }
        }
        await page.waitForTimeout(350);
      }while(Date.now()<until);
    }
    await checkHome();
    if(!verifiedName)throw Error("请重新登录并核对创作者首页账号。");
    let redPeriod=overview?.weekly;
    if(red&&from&&to&&plusDays(from,29)===to){
      const month=page.getByText("近30日",{exact:true}).first();
      if(await month.isVisible()){
        await month.click({timeout:2200});
        await page.waitForTimeout(1400);
        const data=redMetrics((await textOfPage()).split("\n").map(s=>s.trim()).filter(Boolean),30);
        if(data?.from===from&&data.to===to)redPeriod=data;
      }
    }
    await page.goto(origin+path,{waitUntil:"domcontentloaded",timeout:30000});
    let scope=page.mainFrame();
    if(wx){
      const deadline=Date.now()+12000;
      while(Date.now()<deadline){
        const frame=page.frames().find(f=>f.url().split(/[?#]/)[0]===origin+"micro/content/post/list");
        if(frame){
          scope=frame;
          const ready=await frame.evaluate(sel=>!!document.querySelector(sel)||document.body.innerText.includes("你还没有发表过视频"),selector).catch(()=>false);
          if(ready)break;
        }
        await page.waitForTimeout(300);
      }
    }
    let cards=scope.locator(selector);
    if(!wx)await cards.first().waitFor({state:"visible",timeout:18000}).catch(()=>{});
    // New cards have both a legacy wrapper and a nested metrics body. Read only one.
    const bodies=page.locator('[class*="creator-work-card__body-"]');
    if(a.platform==="抖音"&&await bodies.count())cards=bodies;
    if(a.platform==="抖音")await cards.filter({hasText:/播放/}).first().waitFor({state:"visible",timeout:6000}).catch(()=>{});
    const verify=async()=>{
      if(!page.url().startsWith(origin+path)||record(a.id)?.revision!==binding.revision)throw Error("账号发生变化或登录已失效，请重新核对。");
      const body=await textOfPage();
      if(/扫码登录|请先登录|安全验证|验证码登录/.test(body))throw Error("登录或验证已过期，请在专用窗口处理。");
      const identity=await page.locator('header,nav,aside,[class*="account-info"],[class*="user-info"],[class*="profile-info"],[class*="author-info"]').allInnerTexts();
      if(wx){
        if(!verifiedName||identity.some(t=>/视频号\s*ID\s*[:：]/i.test(t)&&!visibleIdentity(t,binding.handle)))throw Error("视频号账号未核实。");
        needsRecheck=true;return;
      }
      if(identity.some(t=>visibleIdentity(t,binding.handle)))return;
      // Douyin v2 shows only the avatar. Verify the dedicated profile on home
      // before and after the scan and reject any conflicting visible account.
      if(a.platform==="抖音"&&verifiedName&&await page.locator('[class*="creator-work-card__body-"]').count()&&
        !identity.some(t=>/抖音号\s*[:：]/.test(t))){
        needsRecheck=true;
        return;
      }
      // Some management screens only show the nickname. Require an exact header match
      // bracketed by two independent ID checks on this same dedicated page.
      if(!verifiedName||identity.some(t=>/(抖音号|小红书(?:账|帐)?号|账号ID)\s*[:：]/i.test(t))||
        !identity.some(t=>t.split("\n").some(line=>line.trim()===verifiedName)))
        throw Error("页面未显示匹配的账号 ID，已停止读取。可改用 CSV。");
      needsRecheck=true;
    };
    await verify();
    const readCards=()=>cards.evaluateAll(items=>items.slice(0,500).map(item=>{
      const el=item as HTMLElement;
      const title=el.querySelector<HTMLElement>('[class*="creator-work-card__title-"],.note-card__title,[class*="video-title"],[class*="video-name"],[class*="post-title"]')?.innerText||"";
      const url=el.querySelector<HTMLAnchorElement>('a[href*="/video/"],a[href*="/explore/"]')?.pathname||"";
      const labels=Array.from(el.querySelectorAll<HTMLElement>('.data-item,[class*="stat"],[class*="count"],[class*="metric"]')).flatMap(n=>{
        const icon=n.querySelector("use")?.getAttribute("href")||n.querySelector("use")?.getAttribute("xlink:href")||n.querySelector("svg")?.getAttribute("class")||"";
        const label=n.getAttribute("aria-label")||n.getAttribute("title")||(/eyes|play|view/.test(icon)?"播放":/comment/.test(icon)?"评论":/share/.test(icon)?"分享":/like|digg/.test(icon)?"点赞":/favorite|collect/.test(icon)?"收藏":"");
        return [label+n.innerText,n.innerText];
      });
      return {text:el.innerText||"",title,url,labels,stats:Array.from(el.querySelectorAll<HTMLElement>(".note-card__stat")).map(n=>n.innerText)};
    }));
    await verify();
    const found=new Map<string,NonNullable<ReturnType<typeof normalizeCard>>>();
    const duplicates=new Set<string>();
    let previous="",expected=wx?overview?.videoCount??0:0;
    for(let pass=0;pass<14;pass++){
      let raw=await readCards();
      if(a.platform==="抖音"){
        const until=Date.now()+4000;
        while(Date.now()<until&&(!raw.length||raw.some(c=>!c.text.includes("播放")))){
          await page.waitForTimeout(300);
          raw=await readCards();
        }
      }
      const batch=raw.map(c=>normalizeCard(a.platform,c)).filter(r=>r!==undefined);
      const seen=new Set<string>();
      for(const row of batch){
        if(seen.has(row.key))duplicates.add(row.key);
        seen.add(row.key);found.set(row.key,row);
      }
      if(a.platform==="抖音"){
        const total=await page.locator('[class*="manage-v2-content-tabs-"]').first().innerText({timeout:500}).catch(()=>"");
        expected=Number(total.match(/作品\s*[(（](\d+)/)?.[1]);
        if(expected&&raw.length>=expected)break;
      }
      if(wx&&expected&&found.size>=expected)break;
      const marker=JSON.stringify(raw.slice(-3).map(c=>[c.url,c.title,c.text.slice(0,50)]));
      if(!raw.length||marker===previous||raw.length>=500||pass===13)break;
      if(red){
        expected=Number((await textOfPage()).match(/全部\s*(\d+)/)?.[1]);
        if(expected&&raw.length>=expected)break;
      }
      previous=marker;
      const last=cards.last();
      await last.scrollIntoViewIfNeeded({timeout:2000}).catch(()=>{});
      await cards.nth(raw.length).waitFor({state:"attached",timeout:3200}).catch(()=>{});
      if(await cards.count()===raw.length){
        const next=scope.locator('button[aria-label="下一页"],.el-pagination .btn-next,.semi-page-next,.weui-desktop-pagination__next').filter({visible:true});
        if(await next.count()===1&&await next.isEnabled()&&!await next.evaluate(el=>el.matches('[aria-disabled=true],[disabled],.disabled,[class*=disabled]'))){
          await next.click({timeout:2200}).catch(()=>{});
          await page.waitForTimeout(1100);
        }else await page.waitForTimeout(500);
      }
      await verify();
    }
    await verify();
    const safe=[...found.values()].filter(r=>!duplicates.has(r.key));
    let hasPeriod=false;
    if(found.size&&!safe.length)throw Error("作品标识重复，未覆盖历史。");
    const wxDays=wx?await readChannelsDays(page,origin).catch(()=>[]):[];
    const center=red&&redPeriod?{period:{...redPeriod,posts:undefined},audience:undefined}:a.platform==="抖音"&&verifiedName
      ?await readCenter(page,origin+"creator-micro/data-center/operation",from,to).catch(()=>undefined):undefined;
    if(needsRecheck||center||wx||red){
      const name=verifiedName;
      verifiedName="";
      await checkHome();
      if(verifiedName!==name||record(a.id)?.revision!==binding.revision)throw Error("未能再次核实账号，历史数据已保留。");
    }
    if(center){
      saveCenter(a.id,binding.revision,binding.handle,center);
      hasPeriod=!!center.period&&center.period.from===from&&center.period.to===to;
    }
    if(wxDays.length){
      storeDays(a.id,binding.handle,wxDays);
      if(from&&to)hasPeriod=wxDays.filter(d=>d.day>=from&&d.day<=to).length===1+(Date.parse(to)-Date.parse(from))/86400000;
    }
    if(from&&to&&red&&!hasPeriod){
      // Data pages are optional. Keep the verified work list if a platform has no daily table.
      const links=page.getByRole("link",{name:/^(账号分析|账号数据|数据概览|数据总览|数据中心)$/});
      const href=await links.first().getAttribute("href",{timeout:600}).catch(()=>null)??origin+"statistics/account/v2";
      if(href){
        const dest=new URL(href,page.url());
        if(dest.origin===new URL(origin).origin&&/^https:/.test(dest.protocol)){
          const days=await (async()=>{
            await page.goto(dest.href,{waitUntil:"domcontentloaded",timeout:12000});
            await page.locator("table:visible,input[placeholder='开始日期']:visible").first().waitFor({timeout:4500});
            const valid=async()=>page.url().startsWith(origin)&&
              (await page.locator('header,nav,aside,[class*="account-info"],[class*="user-info"],[class*="profile-info"]').allInnerTexts())
                .some(t=>visibleIdentity(t,binding.handle));
            if(!await valid())return [];
            const rows=await visibleDays(page,from,to);
            return await valid()?rows:[];
          })().catch(()=>[]);
          if(days.length&&record(a.id)?.revision===binding.revision){
            storeDays(a.id,binding.handle,days);
            hasPeriod=days.length===1+(Date.parse(to)-Date.parse(from))/86400000;
          }
        }
      }
    }
    if(!safe.length&&!hasPeriod&&!wxDays.length&&overview?.videoCount!==0&&overview?.fans==null)throw Error("未读到可核实的已发布作品或完整日表，历史数据已保留。");
    return {rows:safe,expected,hasPeriod,empty:overview?.videoCount===0,dayCount:wxDays.length};
  }finally{await page.close().catch(()=>{})}
}

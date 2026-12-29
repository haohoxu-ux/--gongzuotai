import type {Page} from "playwright-core";
import {z} from "zod";
import {database} from "./desktop-store.ts";

type Day={day:string;views:number;likes:number|null;comments:number|null};
function integer(s:string|undefined){
  const v=s?.trim().replace(/[,，]/g,"");
  return v&&/^\d+$/.test(v)&&Number.isSafeInteger(Number(v))?Number(v):null;
}
// Accept only calendar-day totals, never a table of posts or cumulative counters.
export function accountDays(tables:string[][][]){
  for(const [head,...body] of tables){
    if(!head||head.some(h=>/标题|作品名称|笔记名称|直播|广告|商品|视频名称|发布时间|账号名称/.test(h)))continue;
    const date=head.findIndex(h=>/^(统计日期|日期|数据日期)$/.test(h));
    const views=head.findIndex(h=>/^(视频|笔记|作品)?(播放量|观看量|浏览量)$/.test(h));
    const likes=head.findIndex(h=>/^(点赞数|点赞量|点赞)$/.test(h));
    const comments=head.findIndex(h=>/^(评论数|评论量|评论)$/.test(h));
    if(date<0||views<0)continue;
    const rows:Day[]=[];
    for(const cells of body){
      const m=cells[date]?.match(/^(20\d\d)[年./-](\d\d?)[月./-](\d\d?)日?$/);
      if(!m||cells.length!==head.length)continue;
      const day=m[1]+"-"+m[2].padStart(2,"0")+"-"+m[3].padStart(2,"0");
      const value=integer(cells[views]);
      if(value!==null&&z.iso.date().safeParse(day).success)
        rows.push({day,views:value,likes:integer(cells[likes]),comments:integer(cells[comments])});
    }
    if(rows.length&&new Set(rows.map(d=>d.day)).size===rows.length)return rows;
  }
  return [];
}
export async function visibleDays(page:Page,from:string,to:string){
  const inputs=page.locator('input[placeholder="开始日期"]:visible,input[placeholder="结束日期"]:visible');
  if(await inputs.count()===2&&await inputs.first().getAttribute("placeholder")==="开始日期"&&
    await inputs.first().isEditable()&&await inputs.last().isEditable()){
    await inputs.first().fill(from,{timeout:1500});
    await inputs.last().fill(to,{timeout:1500});
    await inputs.last().press("Tab",{timeout:1500});
    const apply=page.getByRole("button",{name:/^(查询|筛选)$/});
    if(await apply.count()===1)await apply.click({timeout:1500});
    await page.waitForTimeout(1200);
  }
  const tables=await page.locator("table:visible").evaluateAll(items=>items.map(t=>Array.from((t as HTMLTableElement).rows).slice(0,1000)
    .map(r=>Array.from(r.cells).map(c=>c.innerText.trim()))));
  return accountDays(tables).filter(d=>d.day>=from&&d.day<=to);
}
export function storeDays(slot:string,handle:string,rows:Day[]){
  const stmt=database().prepare("INSERT OR REPLACE INTO account_days VALUES(?,?,?,?,?,?,?)");
  const at=new Date().toISOString();
  for(const d of rows)stmt.run(slot,handle,d.day,d.views,d.likes,d.comments,at);
}
export function dayTotals(slot:string,handle:string,from:string,to:string){
  if(!handle)return;
  const row=database().prepare('SELECT COUNT(*) AS n,SUM(views) AS views,CASE WHEN COUNT(likes)=COUNT(*) THEN SUM(likes) END AS likes,CASE WHEN COUNT(comments)=COUNT(*) THEN SUM(comments) END AS comments,MIN(collected) AS collected FROM account_days WHERE slot=? AND handle=? AND day BETWEEN ? AND ?')
    .get(slot,handle,from,to) as {n:number;views:number;likes:number|null;comments:number|null;collected:string};
  if(row.n===1+(Date.parse(to)-Date.parse(from))/86400000)return row;
}

export function channelsDays(tables:string[][][]){
  // Only the all-video analytics table uses these short labels.
  return accountDays(tables.filter(([head])=>head?.[0]==="时间"&&head[1]==="播放"&&head.includes("评论")&&head.includes("关注"))
    .map(([head,...rows])=>[["日期","播放量",...head.slice(2)],...rows]));
}

export async function readChannelsDays(page:Page,origin:string){
  await page.goto(origin+"platform/statistic/post",{waitUntil:"domcontentloaded",timeout:20000});
  const deadline=Date.now()+13000;
  let requested=false,days:Day[]=[];
  while(Date.now()<deadline){
    await page.waitForTimeout(400);
    const frame=page.frames().find(f=>f.url().split(/[?#]/)[0]===origin+"micro/statistic/post");
    if(!frame||page.url().split(/[?#]/)[0]!==origin+"platform/statistic/post")continue;
    const result:{requested:boolean;tables:string[][][]}|undefined=await frame.evaluate((select:boolean)=>{
      if(!document.body.innerText.includes("数据详情"))return;
      const labels=Array.from(document.querySelectorAll("label")).filter(el=>el.innerText.trim()==="近30天"&&el.querySelector("input[type=radio]"));
      if(select&&labels.length===3)labels[2].click();
      return {requested:labels.length===3,tables:Array.from(document.querySelectorAll("table")).map(t=>Array.from(t.rows,r=>Array.from(r.cells,c=>c.innerText.trim())))};
    },!requested);
    if(!result)continue;
    requested||=result.requested;
    const current=channelsDays(result.tables);
    if(current.length>days.length)days=current;
    if(days.length>=30||days.length&&!requested)break;
  }
  return days;
}

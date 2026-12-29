import type {Page} from "playwright-core";
import {database} from "./desktop-store.ts";
import {record} from "./connections.ts";

function block(text:string,heading:string){
  const lines=text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const index=lines.findIndex((s,i)=>s===heading&&lines[i+1]?.startsWith("统计周期"));
  if(index<0)return;
  const dates=lines[index+1].match(/^统计周期[：:]\s*(\d{4}-\d\d-\d\d)\s*至\s*(\d{4}-\d\d-\d\d)/);
  if(!dates)return;
  function value(label:string){
    const pos=lines.indexOf(label,index+2);
    if(pos<0||pos>index+25)return;
    const raw=lines[pos+1]?.replace(/[,，]/g,"");
    if(raw&&/^\d+$/.test(raw)&&Number.isSafeInteger(Number(raw)))return Number(raw);
  }
  return {from:dates[1],to:dates[2],value};
}
export function parseCenter(text:string){
  const data=block(text,"作品数据"),fans=block(text,"粉丝数据");
  const views=data?.value("总播放量"),total=fans?.value("总粉丝量");
  return {
    period:data&&views!=null?{from:data.from,to:data.to,views,posts:data.value("投稿量"),likes:data.value("总点赞量"),comments:data.value("总评论量")}:undefined,
    audience:fans&&total!=null?{fans:total,asOf:fans.to}:undefined,
  };
}
type Center=ReturnType<typeof parseCenter>;
function table(){
  const db=database();
  db.exec("CREATE TABLE IF NOT EXISTS studio_ranges(slot TEXT,handle TEXT,scope TEXT,data TEXT,PRIMARY KEY(slot,handle,scope))");
  return db;
}
export function saveCenter(slot:string,revision:string,handle:string,data:Center){
  const current=record(slot);
  if(current?.revision!==revision||current.handle!==handle)throw Error("账号已变化，未保存数据中心记录。");
  const save=table().prepare("INSERT OR REPLACE INTO studio_ranges VALUES(?,?,?,?)");
  if(data.period)save.run(slot,handle,data.period.from+"/"+data.period.to,JSON.stringify(data.period));
  if(data.audience)save.run(slot,handle,"fans",JSON.stringify(data.audience));
}
export function centerStats(slot:string,handle:string,from:string,to:string):Center{
  const stmt=table().prepare("SELECT data FROM studio_ranges WHERE slot=? AND handle=? AND scope=?");
  const get=(key:string)=>JSON.parse(String(stmt.get(slot,handle,key)?.data??"null"));
  return {period:get(from+"/"+to),audience:get("fans")};
}

async function selectRange(page:Page,from:string,to:string){
  const picker=page.getByText(/^\d\d\.\d\d-\d\d\.\d\d$/);
  if(await picker.count()!==2)throw Error("日期控件未就绪");
  await picker.first().click({timeout:2500});
  const grid=page.locator(".douyin-creator-pc-datepicker-month-grid:visible");
  await grid.waitFor({timeout:2500});
  for(const day of [from,to]){
    const target=grid.locator('[role=gridcell][title="'+day+'"]');
    for(let moves=0;!await target.count()&&moves<18;moves++){
      const first=grid.locator("[role=gridcell][title]").first();
      const current=await first.getAttribute("title",{timeout:1000});
      if(!current)break;
      const direction=day<current?"Previous":"Next";
      const unit=Math.abs(Date.parse(day)-Date.parse(current))>366*86400000?"year":"month";
      await grid.getByRole("button",{name:direction+" "+unit,exact:true}).first().click({timeout:1200});
      await grid.locator('[title="'+current+'"]').first().waitFor({state:"detached",timeout:650}).catch(()=>{});
    }
    if(await target.count()!==1||await target.getAttribute("aria-disabled")==="true")throw Error("日期不可选");
    await target.click({timeout:1500});
  }
}
export async function readCenter(page:Page,url:string,from?:string,to?:string){
  await page.goto(url,{waitUntil:"domcontentloaded",timeout:16000});
  await page.getByText("总粉丝量",{exact:true}).first().waitFor({timeout:10000});
  const read=async()=>{
    if(page.url().split(/[?#]/)[0]!==url)throw Error("数据中心页面已变化");
    return parseCenter(await page.locator("body").innerText({timeout:2000}));
  };
  const initial=await read();
  if(!from||!to||initial.period?.from===from&&initial.period.to===to)return initial;
  try{
    await selectRange(page,from,to);
    const deadline=Date.now()+8000;
    let last="";
    while(Date.now()<deadline){
      await page.waitForTimeout(500);
      const {period}=await read();
      if(period?.from!==from||period.to!==to||await page.locator('[aria-busy=true]:visible,.douyin-creator-pc-spin-spinning:visible').count()){last="";continue}
      if(last===JSON.stringify(period))return {period,audience:initial.audience};
      last=JSON.stringify(period);
    }
  }catch{/* A disabled range must never inherit the default period's numbers. */}
  return initial;
}

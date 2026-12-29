import {test,expect} from "@playwright/test";

import {movie} from "./movie";
import {writeFileSync,mkdtempSync,mkdirSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {join} from "node:path";
mkdirSync(".local",{recursive:true});
const isolated=join(mkdtempSync(join(process.cwd(),".local","extras-test-")),"test.json");
process.env.WORKBENCH_STORE=isolated;
const {composerURL}=await import("../lib/composer.ts");
const {fillExtras,validatePictures}=await import("../lib/publish-extras.ts");

const png="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const start=new Date(Date.now()+9*3600000).toISOString();
const when={date:start.slice(0,10),time:start.slice(11,16)};
const plan={...when,title:"计划测试标题",id:"test",body:"用于模拟",accountId:"demo"};
function fixture(platform:string,reset=false,missing=false){
  const wx=platform==="视频号",red=platform==="小红书";
  const form='<input type="file" accept="video/mp4"><input placeholder="填写作品标题"><div contenteditable="true" class="editor-kit-container"></div>'+
    (red?'<div class="post-time-switch-container"><button class="d-switch-simulator" onclick="this.classList.add(\'checked\')">定时</button></div>':'')+
    '<div class="'+(red?"post-time-wrapper":wx?"post-time-wrap":"schedule-part")+'"><label><input type="radio">'+(wx?"定时":"定时发布")+'</label><input class="semi-input" type="text"></div>'+
    '<div class="vertical-cover-wrap cover"><img alt="封面"><button class="'+(wx?"edit-btn":red?"cover-edit-entry-text":"entry")+'" onclick="this.parentElement.nextElementSibling.hidden=false">'+(wx?"编辑":red?"编辑封面":"选择封面")+'</button></div>'+
    '<section role="dialog" hidden><div><label>参考图<input type=file accept="image/*"></label></div><button onclick="this.dataset.clicked=1">设置竖封面</button><div><label>上传封面<input type=file accept="image/*" id="correct"></label></div>'+
    '<button id="apply">'+(wx?"确认":"完成")+'</button></section><button type=submit onclick="document.title=\'submitted\'">发布</button>';
  return '<!doctype html><title>local</title>'+(wx?'<wujie-app><template shadowrootmode="open">'+form+'</template></wujie-app>':form)+
    '<script>const r=document.querySelector("wujie-app")?.shadowRoot||document; r.querySelector("#apply").onclick=()=>{r.querySelector("section").hidden=true;'+
    (missing?'':'r.querySelector("img").src=URL.createObjectURL(r.querySelector("#correct").files[0]);')+
    (reset?'r.querySelector(".semi-input").value="";':'')+'}</script>';
}
for(const platform of ["抖音","小红书","视频号"] as const){
  test("星舰内置 · "+platform+" 竖封面和一小时内定时回读，保留最终发布",async({page})=>{
    await page.route("**/*",r=>r.request().url()===composerURL(platform)?r.fulfill({contentType:"text/html; charset=utf-8",body:fixture(platform)}):r.abort());
    await page.goto(composerURL(platform));
    const pics=await validatePictures(platform,{"3x4":new File([Buffer.from(png,"base64")],"test.png")});
    const result=await fillExtras(page,platform,plan,pics,true,()=>{});
    expect(result.warnings).toEqual([]);
    await expect(page.locator("#correct")).toHaveValue(/cover-3x4.png$/);
    await expect(page.locator(".semi-input")).toHaveValue(when.date+" "+when.time);
    await expect(page.locator('input[accept="image/*"]').first()).toHaveValue("");
    await expect(page).toHaveTitle("local");
  });
}
test("抖音 · 已保存计划经过真实数据库和内置上传，平台清空定时或封面未生效时标出待补全",async({page,context})=>{
  test.setTimeout(60000);
  const {commitPlan,mediaPath,directory}=await import("../lib/desktop-store.ts");
  expect(directory).toBe(isolated+".desktop");
  const {updateConnection,connection}=await import("../lib/connections.ts");
  const {handoff}=await import("../lib/handoff.ts");
  const slot="sun-douyin",handle="sandbox01",url=composerURL("抖音");
  await updateConnection(slot,{action:"open"},"",async()=>{});
  const {revision}=await updateConnection(slot,{action:"confirm",verified:true,revision:connection(slot).revision,handle});
  let reset=false,missing=false;
  await context.route("**/*",r=>r.fulfill({contentType:"text/html; charset=utf-8",body:r.request().url()===url?fixture("抖音",reset,missing):"抖音号："+handle}));
  for(const mode of ["完整","清空时间","丢失封面"]){
    reset=mode==="清空时间";missing=mode==="丢失封面";
    const id=randomUUID(),media=randomUUID();
    writeFileSync(mediaPath(media),movie(id));
    commitPlan(slot,{...when,title:"真实计划测试",body:"测试正文",filename:"模拟.mp4",id,timed:true,coverChanges:{"3x4":"data:image/png;base64,"+png}},media);
    await page.goto(url);
    const result=await handoff(slot,{action:"prepare",confirmed:true,engine:"builtin",id,version:1,revision},"",async()=>page);
    const job=result.jobs.find(x=>x.id===id)!;
    expect(job.state,job.note).toEqual(mode==="完整"?"ready":"partial");
    expect(job.note).toContain(when.date+" "+when.time);
    if(missing)expect(job.note).toContain("预览未确认");
    await expect(page.locator('input[accept="video/mp4"]')).toHaveValue(/mp4$/);
    await expect(page.locator("#correct")).toHaveValue(/cover-3x4.png$/);
    await expect(page).toHaveTitle("local");
  }
});

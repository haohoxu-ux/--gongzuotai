import {test,expect} from "@playwright/test";

import {movie} from "./movie";
import {writeFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {isolated} from "./publish-store";
const {composerURL}=await import("../lib/composer.ts");
const {fillExtras,validatePictures}=await import("../lib/publish-extras.ts");

const png="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const start=new Date(Date.now()+9*3600000).toISOString();
const when={date:start.slice(0,10),time:start.slice(11,16)};
const plan={...when,title:"计划测试标题",id:"test",body:"用于模拟",accountId:"demo"};
function fixture(platform:string,reset=false,missing=false){
  const wx=platform==="视频号",red=platform==="小红书";
  const form='<span>视频上传成功</span><input type="file" accept="video/mp4"><input placeholder="填写作品标题"><div contenteditable="true" class="editor-kit-container"></div>'+
    (red?'<div class="post-time-switch-container"><button class="d-switch-simulator" onclick="this.classList.add(\'checked\')">定时</button></div>':'')+
    '<div class="'+(red?"post-time-wrapper":wx?"post-time-wrap":"schedule-part")+'"><label><input type="radio">'+(wx?"定时":"定时发布")+'</label><input class="semi-input" type="text"></div>'+
    '<div class="vertical-cover-wrap cover"><img alt="封面"><button class="'+(wx?"edit-btn":red?"cover-edit-entry-text":"entry")+'" onclick="this.parentElement.nextElementSibling.hidden=false">'+(wx?"编辑":red?"编辑封面":"选择封面")+'</button></div>'+
    '<section role="dialog" hidden><div><label>参考图<input type=file accept="image/*"></label></div><button onclick="this.dataset.clicked=1">设置竖封面</button><div><label>上传封面<input type=file accept="image/*" hidden aria-hidden="true" class="semi-upload-hidden-input" id="correct"></label></div>'+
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
    test.setTimeout(60000);
    await page.evaluate(()=>{
      const root=document.querySelector("wujie-app")?.shadowRoot||document;
      const entry=root.querySelector<HTMLButtonElement>(".cover button")!;
      const dialog=root.querySelector("section")!;
      entry.onclick=()=>setTimeout(()=>dialog.hidden=false,3100);
      if(document.querySelector(".schedule-part")){
        const vertical=entry.parentElement!;
        vertical.classList.add("coverControl-vertical");
        vertical.append("竖封面3:4");
        vertical.insertAdjacentHTML("beforebegin",'<div class="coverControl-horizontal">横封面4:3<button onclick="document.title=1">选择封面</button></div>');
        root.querySelector("#correct")!.insertAdjacentHTML("afterend",'<input class="semi-upload-hidden-input-replace" type="file" accept="image/*" hidden>');
        root.querySelector("#apply")!.addEventListener("click",()=>{
          const tip=document.createElement("div");
          tip.setAttribute("role","dialog");
          tip.innerHTML='设置横封面获更多流量<button type="button">暂不设置</button>';
          tip.querySelector("button")!.onclick=()=>tip.remove();
          document.body.append(tip);
        });
      }
      if(root.querySelector(".post-time-wrap")){
        entry.style.pointerEvents="none";
        const img=root.querySelector<HTMLImageElement>(".vertical-cover-wrap img")!;
        img.className="cover-img-vertical";
        img.style.cssText="display:block;width:90px;height:120px";
        img.onclick=()=>setTimeout(()=>dialog.hidden=false,3100);
        const input=root.querySelector<HTMLInputElement>("#correct")!;
        input.parentElement!.className="single-cover-uploader-wrap";
        input.addEventListener("change",()=>{
          const preview=document.createElement("img");
          preview.className="img-wrap";
          preview.src=URL.createObjectURL(input.files![0]);
          input.parentElement!.append(preview);
        });
      }
      const progress=document.createElement("span");
      progress.className="spinner";
      progress.textContent="加载中";
      root.querySelector("#correct")!.addEventListener("change",()=>{
        dialog.append(progress);
        setTimeout(()=>progress.remove(),4800);
      });
      root.querySelector("#apply")!.addEventListener("click",()=>{
        if(progress.isConnected)document.title="saved too early";
      });
    });
    const pics=await validatePictures(platform,{"3x4":new File([Buffer.from(png,"base64")],"test.png")});
    const result=await fillExtras(page,platform,plan,pics,true,()=>{});
    expect(result.warnings).toEqual([]);
    await expect(page.locator("#correct")).toHaveValue(/cover-3x4.png$/);
    await expect(page.locator(".semi-input")).toHaveValue(when.date+" "+when.time);
    await expect(page.locator('input[accept="image/*"]').first()).toHaveValue("");
    await expect(page).toHaveTitle("local");
  });
}
test("抖音 · 已保存计划经过真实数据库和内置上传，保存封面清空定时后重新填写，丢失封面标出待补全",async({page,context})=>{
  test.setTimeout(150000);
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
    const {snapshot}=await import("../lib/copilot.ts");
    const records=snapshot(slot,id).entries[0].steps;
    expect(records.find(s=>s.label==="竖封面")?.status).toBe(missing?"待核对":"通过");
    expect(records.find(s=>s.label==="定时")?.status).toBe(missing?"待核对":"通过");
    await expect(page.locator(".semi-input")).toHaveValue(missing?"":when.date+" "+when.time);
    expect(JSON.stringify(records)).not.toContain(handle);
    expect(JSON.stringify(records)).not.toContain("真实计划测试");
    expect(job.state,job.note).toEqual(missing?"partial":"ready");
    expect(job.note).toContain(when.date+" "+when.time);
    if(missing)expect(job.note).toContain("预览未确认");
    await expect(page.locator('input[accept="video/mp4"]')).toHaveValue(/mp4$/);
    await expect(page.locator("#correct")).toHaveValue(/cover-3x4.png$/);
    await expect(page).toHaveTitle("local");
  }
});
test("小红书只有标签时用标题作正文，保留话题及已有文案",async()=>{
  const {checkCaption}=await import("../lib/plan-check.ts");
  expect(checkCaption({...plan,body:"#留学 #本科"},"小红书")).toEqual({body:plan.title,topics:["留学","本科"]});
  expect(checkCaption(plan,"小红书").body).toBe(plan.body);
});
test("小红书平台换成另一张图片时，即使地址改变也不算成功",async({page})=>{
  test.setTimeout(50000);
  const url=composerURL("小红书");
  const html=fixture("小红书").replace('r.querySelector("#correct").files[0]','new Blob([Uint8Array.from(atob("'+png+'"),c=>c.charCodeAt(0))],{type:"image/png"})');
  await page.route("**/*",r=>r.fulfill({contentType:"text/html; charset=utf-8",body:html}));
  await page.goto(url);
  const image=await page.evaluate(()=>{const c=document.createElement("canvas");c.width=150;c.height=200;const ctx=c.getContext("2d")!;ctx.fillStyle="red";ctx.fillRect(0,0,150,200);return c.toDataURL().split(",")[1]});
  const pics=await validatePictures("小红书",{"3x4":new File([Buffer.from(image,"base64")],"actual.png")});
  const result=await fillExtras(page,"小红书",plan,pics,false,()=>{});
  expect(result.warnings.join("")).toContain("预览未确认");
  expect(result.filled).toEqual([]);
  await expect(page).toHaveTitle("local");
});
test("小红书延迟显示裁剪控件后确认3∶4并比对整张竖图",async({page})=>{
  const url=composerURL("小红书");
  const html=fixture("小红书").replace('<button id="apply">','<button id="crop" hidden onclick="document.querySelector(\'#ratio\').hidden=false">裁剪</button><button hidden id="ratio" onclick="this.dataset.selected=1">3∶4</button><button id="apply">')
    .replace('<script>','<script>document.querySelector("#correct").onchange=()=>setTimeout(()=>document.querySelector("#crop").hidden=false,2700);');
  await page.route("**/*",r=>r.fulfill({contentType:"text/html; charset=utf-8",body:html}));
  await page.goto(url);
  const image=await page.evaluate(()=>{
    const c=document.createElement("canvas");c.width=240;c.height=320;
    const ctx=c.getContext("2d")!;
    ctx.fillStyle="#8f2233";ctx.fillRect(0,0,240,130);
    ctx.fillStyle="#055da8";ctx.fillRect(0,130,240,190);
    return c.toDataURL().split(",")[1];
  });
  const pics=await validatePictures("小红书",{"3x4":new File([Buffer.from(image,"base64")],"portrait.png")});
  const result=await fillExtras(page,"小红书",plan,pics,false,()=>{});
  await expect(page.locator("#ratio")).toHaveAttribute("data-selected","1");
  expect(result.warnings).toEqual([]);
  await expect(page).toHaveTitle("local");
});
test("抖音 · 上传进度延迟显示，先等待上传稳定再填写，时间被页面清空仅补填一次",async({page})=>{
  const url=composerURL("抖音");
  const html=fixture("抖音").replace("<script>",`<div id="progress"></div><script>
    const field=document.querySelector(".semi-input");
    let writes=0;
    field.oninput=()=>{
      field.dataset.writes=String(++writes);
      if(!window.done)field.dataset.early="yes";
      if(writes===1)setTimeout(()=>field.value="",2400);
    };
    setTimeout(()=>document.querySelector("#progress").textContent="上传中 34%",400);
    setTimeout(()=>{document.querySelector("#progress").textContent="上传成功"; window.done=true},1700);
  `);
  await page.route("**/*",r=>r.fulfill({contentType:"text/html; charset=utf-8",body:html}));
  await page.goto(url);
  const result=await fillExtras(page,"抖音",plan,{},true,()=>{});
  await expect(page.locator(".semi-input")).not.toHaveAttribute("data-early","yes");
  await expect(page.locator(".semi-input")).toHaveValue(when.date+" "+when.time);
  await expect(page.locator(".semi-input")).toHaveAttribute("data-writes","2");
  expect(result.warnings).toEqual([]);
  await expect(page).toHaveTitle("local");
});
test("抖音 · 平台拒绝定时要提示，不能标为成功或点击发布",async({page})=>{
  const url=composerURL("抖音");
  const html=fixture("抖音").replace('class="semi-input"','aria-invalid="true" class="semi-input"');
  await page.route("**/*",r=>r.fulfill({contentType:"text/html; charset=utf-8",body:html}));
  await page.goto(url);
  const result=await fillExtras(page,"抖音",plan,{},true,()=>{});
  expect(result.warnings.join("")).toContain("定时");
  expect(result.filled).toEqual([]);
  await expect(page).toHaveTitle("local");
});
test("只读时间框只在明确的日期和时分列表内操作",async({page})=>{
  const url=composerURL("抖音");
  const [h,m]=when.time.split(":");
  const html=fixture("抖音").replace('class="semi-input"','readonly class="semi-input" onclick="document.querySelector(\'.semi-datepicker\').hidden=false"')+
    '<div class="semi-datepicker" hidden><span data-date="'+when.date+'">当天</span><div data-unit="hour"><span>'+h+'</span></div><div data-unit="minute"><span>'+m+'</span></div><button type="button" id="ok">确定</button></div>'+
    `<script>document.querySelector("#ok").onclick=()=>{document.querySelector(".semi-input").value="${when.date} ${when.time}";document.querySelector(".semi-datepicker").hidden=true}</script>`;
  await page.route("**/*",r=>r.fulfill({contentType:"text/html; charset=utf-8",body:html}));
  await page.goto(url);
  const result=await fillExtras(page,"抖音",plan,{},true,()=>{});
  expect(result.warnings).toEqual([]);
  await expect(page.locator(".semi-input")).toHaveValue(when.date+" "+when.time);
  await expect(page).toHaveTitle("local");
});

test("视频号封面持续转圈，超时保留原页面，不填定时也不点发布",async({page})=>{
  test.setTimeout(130000);
  const url=composerURL("视频号");
  const html=fixture("视频号").replace('<button id="apply">','<i class="spinner">等待</i><button id="apply">');
  await page.route("**/*",route=>route.fulfill({contentType:"text/html; charset=utf-8",body:html}));
  await page.goto(url);
  const pics=await validatePictures("视频号",{"3x4":new File([Buffer.from(png,"base64")],"test.png")});
  const result=await fillExtras(page,"视频号",plan,pics,true,()=>{});
  expect(result.warnings.join("")).toContain("封面仍在处理");
  expect(result.filled).toEqual([]);
  await expect(page.locator("#apply")).toBeVisible();
  await expect(page.locator(".semi-input")).toHaveValue("");
  await expect(page).toHaveTitle("local");
});

test("小红书定时反复被清空，只补填一次并停在待核对",async({page})=>{
  const url=composerURL("小红书");
  const html=fixture("小红书").replace("<script>",`<script>
    const field=document.querySelector(".semi-input");
    let writes=0;
    field.oninput=()=>{
      field.dataset.writes=String(++writes);
      setTimeout(()=>field.value="",700);
    };
  `);
  await page.route("**/*",route=>route.fulfill({contentType:"text/html; charset=utf-8",body:html}));
  await page.goto(url);
  const result=await fillExtras(page,"小红书",plan,{},true,()=>{});
  expect(result.filled).toEqual([]);
  expect(result.warnings.join("")).toContain("清空");
  await expect(page.locator(".semi-input")).toHaveAttribute("data-writes","2");
  await expect(page).toHaveTitle("local");
});

test("没有上传成功信号时，本地视频预览和消失的转圈不能证明处理完成",async({page})=>{
  const {videoState}=await import("../lib/publish-platforms.ts");
  await page.setContent('<div class="video-upload-wrap"><video src="blob:test"></video></div>');
  for(const platform of ["抖音","小红书","视频号"] as const){
    expect(await videoState(page,platform)).toBe(false);
    await page.setContent('<span>视频上传成功</span><div class="spinner">加载中</div>');
    expect(await videoState(page,platform)).toBe(false);
    await page.setContent('<div class="video-upload-wrap"><video src="blob:test"></video></div>');
  }
});

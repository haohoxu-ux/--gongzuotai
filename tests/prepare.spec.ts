import "./publish-store";
import {test,expect} from "@playwright/test";
import {mkdirSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {composerURL,prepareFields} from "../lib/composer.ts";

for(const platform of ["抖音","视频号","小红书"] as const){
  test(platform+" 本地模拟表单只填入标题、文案、视频，不提交",async({page})=>{
    const dir=resolve("test-results","upload-fixture");
    mkdirSync(dir,{recursive:true});
    const file=resolve(dir,platform+"-video.mp4");
    writeFileSync(file,"0000ftypisom-test");
    const url=composerURL(platform);
    const editor=platform==="抖音"?"editor-kit-container":platform==="小红书"?"tiptap ProseMirror":"input-editor";
    const replacement={
      抖音:'<div class="preview-button-test"><label class="upload-btn-test"></label><div>重新上传</div></div>',
      小红书:'<div class="video-plugin-title"><span class="video-plugin-title-action">重新上传</span></div>',
      视频号:'<div class="video-upload-wrap">更换视频</div>',
    };
    const form=`<div id="state">上传中 60%</div><div hidden id="complete">${replacement[platform]}</div><input type="file" accept="video/mp4"><input placeholder="填写作品标题"><div contenteditable="true" class="${editor}"></div><button onclick="document.title='submitted'">发布</button>`;
    await page.route("**/*",async route=>{
      if(route.request().url()!==url)return route.abort();
      await route.fulfill({contentType:"text/html; charset=utf-8",body:'<title>local</title>'+form});
    });
    await page.goto(url);
    await page.locator("input[type=file]").evaluate(input=>{
      input.addEventListener("change",()=>setTimeout(()=>{
        document.querySelector("#state")!.remove();
        document.querySelector<HTMLElement>("#complete")!.hidden=false;
      },500));
    });
    let n=0;
    await page.evaluate(platform=>{
      const list=document.createElement("div");
      list.className="topic-list";
      document.body.append(list);
      for(const name of ["#升学规划","#升学","#高考","#诺丁汉大学"]){
        const option=document.createElement("div");
        option.className=platform==="抖音"?"tag-hash-view-name-test":platform==="小红书"?"item":"weui-desktop-dropdown__list-ele";
        option.innerText=platform==="抖音"?name.slice(1):name;
        option.onmousedown=event=>event.preventDefault();
        option.onclick=()=>{
          const el=document.querySelector("[contenteditable=true]")!;
          if(!el.textContent?.endsWith(name))throw Error("wrong suggestion");
          const wrapper=document.createElement(platform==="小红书"?"a":"span");
          if(platform==="抖音")wrapper.dataset.mention="#";
          if(platform==="小红书"){
            wrapper.className="tiptap-topic";
            wrapper.dataset.topic=JSON.stringify({name:name.slice(1)});
          }
          if(platform==="视频号")wrapper.dataset.type="tag";
          wrapper.contentEditable="false";
          wrapper.textContent=name;
          if(platform==="小红书"){
            const suffix=document.createElement("span");
            suffix.hidden=true;
            suffix.textContent="[话题]#";
            wrapper.append(suffix);
          }
          const range=document.getSelection()!.getRangeAt(0);
          range.setStart(range.endContainer,range.endOffset-name.length);
          range.deleteContents();
          range.insertNode(wrapper);
          window.getSelection()!.collapse(el,0);
        };
        list.append(option);
      }
    },platform);
    const result=await prepareFields(page,platform,file,"作品标题测试","作品正文测试\n#升学 #高考 #诺丁汉大学",()=>{n++});
    expect(result.complete,JSON.stringify(result.warnings)).toBe(true);
    expect(n).toBe(1);
    await expect(page.getByPlaceholder("填写作品标题")).toHaveValue("作品标题测试");
    const written=await page.locator("[contenteditable=true]").innerText();
    expect(written.replace(/\s/g,"")).toBe("作品正文测试#升学#高考#诺丁汉大学");
    expect(await result.verify?.()).toEqual([]);
    await expect(page.locator("[contenteditable=true] [contenteditable=false]")).toHaveCount(3);
    await page.locator("[contenteditable=true] [contenteditable=false]").first().evaluate(node=>node.replaceWith(node.textContent!));
    await page.getByPlaceholder("填写作品标题").fill("平台改写标题");
    expect(await result.verify?.()).toEqual(["标题已变化","话题未保留 #升学"]);
    await expect(page.locator("input[type=file]")).toHaveValue(/video.mp4$/);
    await expect(page).toHaveTitle("local");
    await expect(prepareFields(page,platform,file,"替换","替换",()=>{n++})).rejects.toThrow(/已有内容/);
    expect(n).toBe(1);
  });
}

test("小红书同名候选未生效时保留文字并报出话题，不误点相似词和发布按钮",async({page})=>{
  const {fillRedTopics}=await import("../lib/red-topics.ts");
  await page.setContent(`<title>local</title><div contenteditable="true">升学</div>
    <div class="item" onclick="document.title='wrong'">#马诺大学</div>
    <div role="option" onclick="this.dataset.picked='true'">#马诺</div>
    <button type="submit" class="item" onclick="document.title='sent'">#马诺</button>`);
  const editor=page.locator("[contenteditable=true]");
  expect(await fillRedTopics(page,editor,["马诺"],()=>{})).toEqual(["#马诺"]);
  await expect(page.getByRole("option")).toHaveAttribute("data-picked","true");
  await expect(editor).toContainText("#马诺");
  await expect(page).toHaveTitle("local");
});

test("抖音和视频号仅在平台首页账号匹配时自动继续",async({page,context})=>{
  const {checkPlatformOwner}=await import("../lib/composer.ts");
  await context.route("**/*",route=>route.fulfill({contentType:"text/html; charset=utf-8",
    body:route.request().url().includes("douyin.com")?"抖音号：teacher01":"视频号 ID：teacher02"}));
  expect(await checkPlatformOwner(page,"抖音","teacher01")).toBe(true);
  expect(await checkPlatformOwner(page,"视频号","teacher02")).toBe(true);
  await expect(checkPlatformOwner(page,"抖音","teacher02")).rejects.toThrow(/不符/);
});

test("登录重定向、验证弹窗和小红书账号不匹配均阻断发布",async({page,context})=>{
  const {waitForComposer,checkRedOwner}=await import("../lib/composer.ts");
  const origin="https://creator.xiaohongshu.com/";
  await context.route("**/*",route=>route.fulfill({contentType:"text/html; charset=utf-8",body:route.request().url()===origin+"new/home"?"小红书账号: red-current":'<div>扫码登录</div><input type="file" accept="video/mp4">'}));
  await page.goto(origin+"login");
  await expect(waitForComposer(page,"小红书")).rejects.toThrow(/登录已失效/);
  await page.goto(composerURL("小红书"));
  await expect(waitForComposer(page,"小红书")).rejects.toThrow(/登录/);
  await expect(checkRedOwner(page,"old-account")).rejects.toThrow(/不符/);
  // A mismatch leaves the homepage in view for the user to resolve.
  const mismatch=context.pages().find(tab=>tab!==page)!;
  await expect(mismatch).toHaveURL(origin+"new/home");
  await expect(mismatch.getByText("小红书账号: red-current")).toBeVisible();
  await mismatch.close();
  await checkRedOwner(page,"red-current");
  expect(context.pages()).toHaveLength(1);
});

test("登录有效但经过短暂登录中转页时，等待小红书首页和发布页稳定",async({page,context})=>{
  const {waitForComposer,checkRedOwner}=await import("../lib/composer.ts");
  const origin="https://creator.xiaohongshu.com/",url=composerURL("小红书");
  let visited=false;
  await context.route("**/*",async route=>{
    const uri=route.request().url();
    let body="";
    if(uri===origin+"new/home"&&!visited){
      visited=true;
      body='<script>location.replace("/login?next=home")</script>';
    }else if(uri.includes("/login")){
      const next=uri.endsWith("home")?origin+"new/home":url;
      body='<script>setTimeout(()=>location.replace('+JSON.stringify(next)+'),300)</script>';
    }else if(uri===origin+"new/home")body='<body>小红书账号: <br>还没有简介<script>setTimeout(()=>document.body.innerText="小红书账号: red-current",850)</script></body>';
    else body='<input type="file" accept="video/mp4">';
    await route.fulfill({contentType:"text/html; charset=utf-8",body});
  });
  await page.goto(origin+"login?next=publish");
  await waitForComposer(page,"小红书");
  await checkRedOwner(page,"red-current");
  expect(context.pages()).toHaveLength(1);
});

test("视频号在嵌入页面核对 ID，拒绝冲突账号",async({page,context})=>{
  const {checkPlatformOwner}=await import("../lib/composer.ts");
  let shell="视频号助手";
  await context.route("**/*",route=>route.fulfill({contentType:"text/html; charset=utf-8",
    body:'<main>'+shell+'</main><wujie-app></wujie-app><script>const body=document.createElement("body"); body.innerHTML="账号信息<br>视频号ID:<br>teacher02";document.querySelector("wujie-app").attachShadow({mode:"open"}).append(body)</script>'}));
  expect(await checkPlatformOwner(page,"视频号","teacher02")).toBe(true);
  shell="视频号ID: other";
  await expect(checkPlatformOwner(page,"视频号","teacher02")).rejects.toThrow(/多个账号/);
});

test("视频号上传后自动识别两个话题、选择同月有效日期并关闭日历回读",async({page},info)=>{
  const {fillExtras}=await import("../lib/publish-extras.ts");
  const {titleCheck}=await import("../lib/plan-check.ts");
  const file=info.outputPath("channels.mp4");
  writeFileSync(file,"0000ftypisom-test");
  const url=composerURL("视频号");
  const html=`<!doctype html><title>local</title>
    <input type="file" accept="video/mp4">
    <div class="post-media-preview-wrap" hidden>
      <video></video><div class="upload-progress">80%</div>
      <div class="media-opr">删除</div>
    </div>
    <div class="post-desc-box"><div class="input-editor" contenteditable=""></div></div>
    <div class="post-short-title-wrap"><input placeholder="填写短标题有机会获得更多流量"></div>
    <div class="post-time-wrap">
      <div id="label" class="label">定时发表</div>
      <label><input type="radio" name="when" checked>不定时</label>
      <label><input type="radio" name="when" id="timed">定时</label>
      <div class="weui-desktop-picker__date-time" hidden>
        <input readonly value="2099-12-29 23:00">
        <div class="weui-desktop-picker__panel_day" hidden>
          <header class="weui-desktop-picker__panel__hd">2099年 12月</header>
          <table class="weui-desktop-picker__table"><tr>
            <td><a href="javascript:;" class="weui-desktop-picker__faded" onclick="document.title='wrong'">30</a></td>
            <td><a href="javascript:;" id="correct">30</a></td>
          </tr></table>
          <div class="weui-desktop-picker__time"><input value="23:00"></div>
        </div>
      </div>
    </div>
    <button onclick="document.title='submitted'">发表</button>
    <script>
      const $=selector=>document.querySelector(selector);
      $('input[type=file]').onchange=()=>{
        $('.post-media-preview-wrap').hidden=false;
        setTimeout(()=>$('.upload-progress').remove(),750);
      };
      $('input[placeholder]').oninput=()=>{if($('.upload-progress'))document.title='early'};
      const editor=$('.input-editor');
      editor.oninput=()=>{
        const tags=editor.innerText.trim().split(" ");
        editor.replaceChildren();
        for(const text of tags){
          const tag=document.createElement("span");
          tag.dataset.type="topic";
          tag.textContent=text;
          editor.append(tag," ");
        }
      };
      const panel=$('.weui-desktop-picker__panel_day');
      const value=$('input[readonly]');
      $('#timed').onchange=()=>$('.weui-desktop-picker__date-time').hidden=false;
      value.onclick=()=>panel.hidden=false;
      $('#correct').onclick=()=>value.value="2099-12-30 23:00";
      $('#label').onclick=()=>{
        value.value=value.value.slice(0,11)+$('.weui-desktop-picker__time input').value;
        panel.hidden=true;
      };
    </script>`;
  await page.route("**/*",r=>r.fulfill({contentType:"text/html; charset=utf-8",body:html}));
  await page.goto(url);
  const plan={id:"wx",accountId:"sun-wechat",date:"2099-12-30",time:"21:02",title:titleCheck("2月28日 (1)","视频号").suggestion,body:"#升学 #高考"};
  const result=await prepareFields(page,"视频号",file,plan.title,plan.body,()=>{});
  expect(result.filled).toEqual(["标题","话题"]);
  expect(await result.verify?.()).toEqual([]);
  const extra=await fillExtras(page,"视频号",plan,{},true,()=>{});
  expect(extra).toEqual({filled:["定时 2099-12-30 21:02"],warnings:[]});
  await expect(page.locator("input[readonly]")).toHaveValue("2099-12-30 21:02");
  await expect(page).toHaveTitle("local");
  await page.locator(".post-short-title-wrap").evaluate(n=>n.insertAdjacentHTML("beforeend",'<div class="error-title">标题包含特殊字符</div>'));
  expect(await result.verify?.()).toEqual(["视频号未接受短标题，请核对字符和长度"]);
});

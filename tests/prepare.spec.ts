import {test,expect} from "@playwright/test";
import {mkdirSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {composerURL,prepareFields} from "../lib/composer.ts";

for(const platform of ["抖音","视频号","小红书"] as const){
  test(platform+" 本地模拟表单只填入标题、文案、视频，不提交",async({page})=>{
    const dir=resolve("test-results","upload-fixture");
    mkdirSync(dir,{recursive:true});
    const file=resolve(dir,"video.mp4");
    writeFileSync(file,"0000ftypisom-test");
    const url=composerURL(platform);
    const editor=platform==="抖音"?"editor-kit-container":platform==="小红书"?"tiptap ProseMirror":"input-editor";
    const form=`<input type="file" accept="video/mp4"><input placeholder="填写作品标题"><div contenteditable="true" class="${editor}"></div><button onclick="document.title='submitted'">发布</button>`;
    await page.route("**/*",async route=>{
      if(route.request().url()!==url)return route.abort();
      await route.fulfill({contentType:"text/html; charset=utf-8",body:'<title>local</title>'+form});
    });
    await page.goto(url);
    let n=0;
    if(platform==="小红书")await page.evaluate(()=>{
      for(const name of ["#升学规划","#升学","#高考","#诺丁汉大学"]){
        const option=document.createElement("div");
        option.className="item";option.innerText=name;
        option.onclick=()=>{
          const el=document.querySelector(".ProseMirror")!;
          if(!el.textContent?.endsWith(name))throw Error("wrong suggestion");
          const wrapper=document.createElement("span");
          wrapper.textContent="[话题]#";
          (el.lastElementChild??el).append(wrapper);
          window.getSelection()!.collapse(el,0);
        };
        document.body.append(option);
      }
    });
    const result=await prepareFields(page,platform,file,"作品标题测试","作品正文测试\n#升学 #高考 #诺丁汉大学",()=>{n++});
    expect(result.complete).toBe(true);
    expect(n).toBe(1);
    await expect(page.getByPlaceholder("填写作品标题")).toHaveValue("作品标题测试");
    const written=await page.locator("[contenteditable=true]").innerText();
    if(platform==="小红书")expect(written.replace(/\s/g,"")).toBe("作品正文测试#升学[话题]##高考[话题]##诺丁汉大学[话题]#");
    else expect(written).toBe("作品正文测试\n#升学 #高考 #诺丁汉大学");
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

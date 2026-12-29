import {test,expect} from "@playwright/test";
import {writeFileSync} from "node:fs";
import {composerURL} from "../lib/composer.ts";
import {engineStatus,fillMaitian} from "../lib/maitian-engine.ts";

for(const platform of ["抖音","小红书","视频号"] as const){
  test(platform+" 麦田实际插件在本地表单填写，保留人工发布",async({page},testInfo)=>{
    test.skip(!engineStatus(platform).available,"本机没有兼容的麦田扩展");
    const file=testInfo.outputPath("example.mp4");
    writeFileSync(file,"0000ftypisom-test");
    const url=composerURL(platform);
    const wx=platform==="视频号",red=platform==="小红书";
    const placeholder=wx?"填写短标题有机会获得更多流量":red?"填写标题会有更多赞哦":"填写作品标题，为作品获得更多流量";
    const editor=wx?"input-editor":red?"tiptap ProseMirror":"editor-kit-container";
    const form='<input type="file" accept="video/mp4"><input placeholder="'+placeholder+'"><div contenteditable="true" class="'+editor+'"></div>'+
      '<div class="mention-suggest"><div class="tag-hash item" onclick="this.dataset.picked=1">#升学</div></div>'+
      '<button onclick="document.title=\'submitted\'">发布</button>'+
      '<div class="schedule-part"><label>定时发布</label><input type="text" class="semi-input"></div>'+
      '<div class="post-time-switch-container"><div class="d-switch-simulator checked"></div></div><div class="post-time-wrapper"><div class="d-datepicker-input-filter"><input type="text"></div></div>'+
      '<div class="cover"><span class="default">封面</span></div><button class="cover-edit-entry-text">编辑封面</button><input type="file" accept="image/*"><button>裁剪</button><div><span>3:4</span></div><button>完成</button>';
    await page.route("**/*",route=>route.request().url()===url&&route.request().method()==="GET"?
      route.fulfill({contentType:"text/html; charset=utf-8",body:'<title>local</title>'+(wx?'<wujie-app><template shadowrootmode="open">'+form+'</template></wujie-app>':form)}):route.abort());
    await page.goto(url);
    if(red)await page.locator(".item").evaluate(node=>{
      node.addEventListener("click",()=>{
        const body=document.querySelector(".ProseMirror")!;
        body.textContent=body.textContent+"[话题]#";
      });
    });
    const plan={accountId:"test",id:"demo",version:1,title:"测试升学指南",body:"测试正文\n#升学",filename:"example.mp4",
      timed:!wx,date:new Date(Date.now()+3*86400000).toISOString().slice(0,10),time:"18:00"};
    const image=new File([new Uint8Array([137,80,78,71,13,10,26,10,1])],"cover.png",{type:"image/png"});
    let n=0;
    const run=()=>fillMaitian(page,platform,file,plan,()=>{n++},!wx,red?{"3x4":image}:{});
    const result=await run();
    // The Channels fixture has no native topic highlighter, so prompt for verification.
    expect(result.warnings).toEqual(wx?["话题"]:[]);
    expect(result.complete).toBe(!wx);
    if(!wx)await expect(page.locator(".item")).toHaveAttribute("data-picked","1");
    expect(n).toBe(1);
    await expect(page.getByPlaceholder(placeholder)).toHaveValue(plan.title);
    await expect(page.locator("[contenteditable=true]")).toHaveText(/测试正文\s*#升学/);
    await expect(page.locator('input[accept="video/mp4"]')).toHaveValue(/example.mp4$/);
    if(!wx)await expect(page.locator(red?".post-time-wrapper input":".schedule-part input")).toHaveValue(plan.date+" 18:00");
    if(red)await expect(page.locator('input[accept="image/*"]')).toHaveValue(/cover.png$/);
    await expect(page).toHaveTitle("local");
    await expect(run()).rejects.toThrow(/已有内容/);
    expect(n).toBe(1);
  });
}


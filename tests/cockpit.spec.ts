import {movie} from "./movie";
import { test, expect } from "@playwright/test";

test("发布话题可手填、随标题匹配、移除、保存和再编辑",async({page})=>{
  await page.setViewportSize({width:963,height:909});
  await page.goto("/?account=sun-red");
  await page.getByText("新建发布",{exact:true}).click();
  const dialog=page.getByRole("dialog");
  const input=dialog.getByLabel("输入话题");
  const title=dialog.getByLabel("标题",{exact:true});
  await title.fill("马诺");
  await dialog.getByLabel("发布文案").fill("本期聊聊国际本科。");
  await input.fill("#升学咨询，#升学咨询");
  await input.press("Enter");
  await dialog.getByRole("button",{name:"AI 匹配"}).click();
  await expect(dialog.getByText("#马诺",{exact:true})).toBeVisible();
  await title.fill("高考志愿怎么填");
  await expect(dialog.getByText("#马诺",{exact:true})).toHaveCount(0);
  await expect(dialog.getByText("#升学咨询",{exact:true})).toHaveCount(1);
  await dialog.getByRole("button",{name:"移除话题 高考",exact:true}).click();
  await expect(dialog.getByText("#志愿填报",{exact:true})).toBeVisible();
  await page.screenshot({path:"test-results/topics.png"});
  await page.setViewportSize({width:390,height:844});
  expect(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth)).toBe(true);
  await input.fill("家长必看");
  await dialog.getByText("保存本机计划").click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await page.getByText("高考志愿怎么填",{exact:true}).click();
  await expect(dialog.getByText("#高考",{exact:true})).toHaveCount(0);
  await expect(dialog.getByText("#家长必看")).toBeVisible();
  await dialog.getByRole("button",{name:"编辑计划"}).click();
  await expect(dialog.getByLabel("发布文案")).toHaveValue("本期聊聊国际本科。");
  await expect(dialog.getByText("#志愿填报",{exact:true})).toHaveCount(1);
  await dialog.getByRole("button",{name:"移除话题 志愿填报"}).click();
  await dialog.getByText("保存本机计划").click();
  await page.getByText("高考志愿怎么填",{exact:true}).click();
  await expect(dialog.getByText("#志愿填报",{exact:true})).toHaveCount(0);
});

test("已到时间的计划可保留原时间补话题，抖音手工输入优先",async({page,request})=>{
  const plan={id:crypto.randomUUID(),title:"国际本科往期计划",body:"正文\n#甲 #乙 #丙 #丁",date:"2024-01-01",time:"08:00",migration:true};
  const data=Buffer.from(JSON.stringify(plan));
  const response=await request.post("/api/local/yang-douyin",{data,headers:{"x-orbit":"desktop","x-meta-length":String(data.length)}});
  expect(response.ok()).toBeTruthy();
  await page.goto("/?account=yang-douyin");
  await page.getByText(plan.title,{exact:true}).click();
  const dialog=page.getByRole("dialog");
  await dialog.getByRole("button",{name:"编辑计划"}).click();
  await dialog.getByRole("button",{name:"AI 匹配"}).click();
  await expect(dialog.locator(".topic-list button")).toHaveCount(5);
  await dialog.getByLabel("输入话题").fill("戊 己");
  await dialog.getByRole("button",{name:"添加话题"}).click();
  await expect(dialog.getByRole("alert")).toContainText("5 个话题");
  await dialog.getByRole("button",{name:"移除话题 己"}).click();
  await dialog.getByText("保存本机计划").click();
  await expect(dialog).toBeHidden();
  await page.getByText(plan.title,{exact:true}).click();
  await expect(dialog.getByText("#戊")).toBeVisible();
  await expect(dialog).toContainText("2024-01-01");
});

test("驾驶舱带入写稿身份，已审核文案进入原账号的发布计划",async({page})=>{
  await page.goto("/?account=yang-red");
  await page.getByText("写文案",{exact:true}).click();
  await expect(page.getByLabel("试用身份")).toHaveValue("yang");
  await expect(page.getByRole("combobox",{name:"账号",exact:true})).toHaveValue("yang-red");
  await page.getByRole("button",{name:"生成稿件"}).click();
  const title=await page.getByLabel("标题",{exact:true}).inputValue();
  await page.getByRole("button",{name:"审核通过"}).click();
  await page.getByRole("link",{name:"新建发布计划"}).click();
  const dialog=page.getByRole("dialog");
  await expect(dialog).toContainText("杨老师 · 小红书");
  await expect(dialog.getByLabel("标题")).toHaveValue(title);
  await expect(dialog.getByLabel("发布文案")).not.toHaveValue("");
  await page.screenshot({path:"test-results/compose.png"});
  await dialog.getByText("保存本机计划").click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(title,{exact:true})).toBeVisible();
});

test("独立驾驶舱只展示当前老师的一个账号，轨道和平台按钮联动", async({page})=>{
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.setViewportSize({width:1366,height:768});
  await page.goto("/");
  const teachers=page.getByRole("navigation",{name:"老师工作区"});
  const platforms=page.getByRole("navigation",{name:"切换平台"});
  await expect(teachers.getByRole("button")).toHaveCount(3);
  await expect(page.getByRole("link",{name:"学识教育 · 星舰驾驶舱"})).toBeVisible();
  await expect(teachers.getByRole("button",{name:"杨老师"}).locator("img")).toHaveAttribute("src","/orbits/cover-7.webp");
  await expect(platforms.getByRole("button")).toHaveCount(3);
  await page.getByRole("button",{name:"暂停公转"}).click();
  await page.screenshot({path:"test-results/cockpit.png",fullPage:true});
  for(const name of ["杨老师","徐老师","孙老师"]){
    await teachers.getByText(name).click();
    for(const platform of ["小红书","视频号","抖音"]){
      await page.getByRole("button",{name:"切换到"+platform+(name==="孙老师"&&platform!=="视频号"?" 1 号":""),exact:true}).click();
      await expect(platforms.getByRole("button",{name:platform,exact:true})).toHaveAttribute("aria-pressed","true");
      await expect(page.getByRole("main",{name:name+"的"+platform+"驾驶舱"})).toBeVisible();
    }
  }
  await page.setViewportSize({width:390,height:844});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
  await page.screenshot({path:"test-results/cockpit-mobile.png",fullPage:true});
  await page.getByText("全部计划").click();
  await expect(page.getByRole("link",{name:"返回驾驶舱"})).toBeVisible();
  await teachers.getByText("杨老师").click();
  await expect(page).toHaveURL(/yang-douyin\/publish/);
  await page.getByText("返回驾驶舱").click();
  await expect(teachers.getByText("杨老师")).toHaveAttribute("aria-pressed","true");
  expect(errors).toEqual([]);
});

test("本机发布计划按账号隔离，视频保留并可重新编辑删除", async({page})=>{
  await page.goto("/?account=xu-red");
  await page.getByText("新建发布",{exact:true}).click();
  const dialog=page.getByRole("dialog");
  await expect(dialog).toContainText("徐老师 · 小红书");
  await dialog.getByLabel("选择视频").setInputFiles({name:"example.mp4",mimeType:"video/mp4",buffer:movie("test")});
  await expect(dialog.getByText("example.mp4")).toBeVisible();
  await expect(dialog.getByLabel("标题")).toHaveValue("example");
  await dialog.getByLabel("竖封面 3∶4").setInputFiles({name:"竖.png",mimeType:"image/png",buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64")});
  await page.getByRole("dialog",{name:"裁剪封面"}).getByText("使用封面").click();
  await expect(dialog.getByLabel("移除竖封面 3∶4")).toBeVisible();
  await dialog.getByLabel("标题").fill("试验排期");
  await dialog.getByLabel("发布文案").fill("本机测试");
  await dialog.getByText("保存本机计划").click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(page.getByText("试验排期",{exact:true})).toBeVisible();
  await expect(page.locator(".launch-list")).toContainText("试验排期");
  await page.getByText("杨老师",{exact:true}).click();
  await expect(page.getByText("试验排期")).toHaveCount(0);
  await page.getByText("徐老师",{exact:true}).click();
  await page.getByRole("navigation",{name:"切换平台"}).getByText("视频号").click();
  await expect(page.getByText("试验排期")).toHaveCount(0);
  await page.getByRole("navigation",{name:"切换平台"}).getByRole("button",{name:"小红书",exact:true}).click();
  await page.getByText("试验排期",{exact:true}).click();
  await expect(dialog.getByText("example.mp4")).toBeVisible();
  await expect(dialog.getByText("上传与自动填写",{exact:true})).toHaveCount(0);
  const url=await dialog.getByRole("link",{name:"竖封面"}).getAttribute("href");
  expect((await page.request.get(url!)).ok()).toBeTruthy();
  await expect(dialog.getByText("按计划时间自动提交抖音")).toHaveCount(0);
  await dialog.getByText("编辑计划").click();
  await dialog.getByLabel("标题").fill("改后排期");
  await dialog.getByText("保存本机计划").click();
  await page.getByText("改后排期",{exact:true}).click();
  await expect(dialog.getByRole("link",{name:"竖封面"})).toBeVisible();
  await dialog.getByText("删除计划",{exact:true}).click();
  const removal=page.getByRole("dialog",{name:"删除计划"});
  await expect(removal).toContainText("改后排期");
  await removal.getByText("确认删除").click();
  await expect(page.getByText("改后排期")).toHaveCount(0);
});

test("待你发布的计划可从首页取消删除或在全部计划确认删除",async({page})=>{
  const id="740efb70-bdc9-45ca-b66a-4be205377aa0";
  const title="第一条";
  let count=0;
  await page.route(/\/api\/local\/sun-douyin(?:\?remove=.*)?$/,async route=>{
    if(route.request().method()==="POST"){
      const params=new URL(route.request().url()).searchParams;
      expect(params.get("state")).toBe("ready");
      expect(params.get("remove")).toBe(id);
      expect(params.get("version")).toBe("3");
      count++;
      await route.fulfill({json:{ok:true}});
      return;
    }
    const response=await route.fetch();
    await route.fulfill({response,json:{...await response.json(),
      plans:count?[]:[{id,title,accountId:"sun-douyin",time:"23:00",date:"2026-12-21",body:"",version:3}],
      jobs:count?[]:[{id,state:"ready",note:""}]}});
  });
  await page.setViewportSize({width:963,height:909});
  await page.goto("/?account=sun-douyin");
  const trash=page.getByRole("button",{name:"删除计划 第一条"});
  const dialog=page.getByRole("dialog",{name:"删除计划"});
  await expect(trash).toBeVisible();
  await expect(page.locator(".agenda")).toContainText("待你发布");
  await page.screenshot({path:"test-results/plan-buttons.png"});
  await trash.click();
  await expect(dialog).toContainText("第一条");
  await expect(dialog).toContainText("原视频");
  await expect(page.getByRole("dialog",{name:"计划详情"})).toBeHidden();
  await page.screenshot({path:"test-results/plan-delete.png"});
  await dialog.getByText("取消").click();
  await expect(trash).toBeVisible();
  expect(count).toBe(0);
  await page.getByText("全部计划").click();
  await expect(page).toHaveURL(/sun-douyin\/publish$/);
  await page.setViewportSize({width:390,height:844});
  await trash.click();
  await dialog.getByText("确认删除").click();
  await expect(trash).toHaveCount(0);
  expect(count).toBe(1);
});

test("保存投递规则并在独立账号导入分析报表",async({page})=>{
  await page.goto("/?account=xu-wechat");
  await expect(page.getByRole("button",{name:/投递规则与账号设置/})).toHaveCount(0);
  const button=page.getByRole("button",{name:"自动读取文件夹"});
  const create=page.getByRole("button",{name:"新建发布",exact:true});
  await create.click();
  await button.click();
  const dialog=page.getByRole("dialog",{name:"自动读取文件夹"});
  await expect(dialog.getByLabel("视频总目录")).not.toHaveValue("");
  await dialog.getByLabel("视频顺序").selectOption("new");
  await dialog.getByLabel("提前视频号").click();
  await dialog.getByText("添加时间").click();
  await dialog.getByLabel("时段1").fill("18:50");
  await dialog.getByText("保存规则").click();
  await expect(dialog.getByRole("status")).toContainText("已保存");
  await page.reload();
  await create.click();
  await button.click();
  await expect(dialog.getByLabel("时段1")).toHaveValue("18:50");
  await expect(dialog.getByLabel("视频顺序")).toHaveValue("new");
  await page.screenshot({path:"test-results/rules.png"});
  await expect(dialog.getByLabel("选择报表")).toHaveCount(0);
  await dialog.getByLabel("关闭").click();
  await page.getByRole("dialog",{name:"新建或修改发布计划"}).getByLabel("关闭").click();
  await page.getByRole("link",{name:"团队数据"}).click();
  await page.getByRole("button",{name:"账号概览"}).click();
  await expect(page.getByText("模拟数据",{exact:true})).toHaveCount(0);
  const team=page.locator(".stats-account").filter({hasText:"视频号"}).and(page.getByRole("region",{name:"徐老师"}).locator(".stats-account"));
  await team.getByRole("button",{name:"导入报表"}).click();
  const report=page.getByRole("dialog",{name:"导入报表"});
  await expect(report.getByText("打开视频号后台")).toHaveCount(0);
  const csv="平台,账号,昵称,发布日期,发布时间,标题,播放量,点赞,评论,分享,收藏,未读私信\n视频号,123,测试作者,2026-12-15,19:00,测试作品,123,2,3,4,5,6";
  await report.getByLabel("选择报表").setInputFiles({name:"sample.csv",mimeType:"text/csv",buffer:Buffer.from(csv)});
  await report.getByText(/确认导入到/).click();
  await expect(report).toBeHidden();
  await expect(team.locator("[data-inbox=true] strong")).toHaveText("6");
  await expect(team.locator("[data-comments=true] strong")).toHaveText("3");
  await team.getByRole("button",{name:"记录私信"}).click();
  await page.getByLabel("当前未读私信数").fill("7");
  await page.getByText("保存记录",{exact:true}).click();
  await expect(team.locator("[data-inbox=true] strong")).toHaveText("7");
  await page.setViewportSize({width:963,height:909});
  await page.getByRole("button",{name:/只看有互动/}).click();
  await expect(page.locator(".stats-account")).toHaveCount(1);
  await page.screenshot({path:"test-results/team.png"});
  await page.setViewportSize({width:390,height:844});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
  await page.setViewportSize({width:1280,height:800});
  await team.getByRole("link",{name:"作品复盘"}).click();
  await expect(page.getByText("自动分析")).toBeVisible();
  await page.getByText(/每日数据回传/).click();
  await expect(page.getByLabel("回传来源")).toHaveValue("csv");
  await expect(page.getByLabel("每日读取")).not.toBeChecked();
  await expect(page.locator(".day-table")).toContainText("123");
  await expect(page.getByLabel("回传来源").locator("option")).toHaveCount(2);
  await page.screenshot({path:"test-results/daily.png"});
  await expect(page.getByText(/播放中位数/)).toContainText("123");
});

test("每个账号位都有扫码入口，扫码登记与自动发布权限分离",async({page})=>{
  await page.setViewportSize({width:844,height:909});
  await page.goto("/?account=sun-red");
  for(const person of ["孙老师","徐老师","杨老师"]){
    await page.getByRole("navigation",{name:"老师工作区"}).getByText(person).click();
    for(const platform of ["小红书","视频号","抖音"]){
      await page.getByRole("navigation",{name:"切换平台"}).getByText(platform,{exact:true}).click();
      await expect(page.getByRole("button",{name:"扫码连接"+platform})).toBeVisible();
    }
  }
  await page.goto("/?account=sun-red");
  await page.screenshot({path:"test-results/login-entry.png"});
  let handle="";
  await page.route("**/api/local/sun-red?connection",async route=>{
    const req=route.request();
    if(req.method()==="POST"){
      const data=req.postDataJSON();
      if(data.action==="confirm"&&data.verified)handle=data.handle;
      if(data.action==="forget")handle="";
    }
    await route.fulfill({json:{opened:true,handle,revision:"revision",delivery:false,expected:"",confirmed:new Date().toISOString()}});
  });
  await page.getByRole("button",{name:"扫码连接小红书"}).click();
  const dialog=page.getByRole("dialog",{name:"连接账号"});
  await expect(dialog).toContainText("请在官方窗口扫码");
  await expect(dialog.getByRole("textbox")).toHaveCount(0);
  await dialog.getByRole("button",{name:"手动填写"}).click();
  const submit=dialog.getByRole("button",{name:"登记到孙老师 · 小红书"});
  await expect(submit).toBeDisabled();
  await dialog.getByLabel("小红书号").fill("测试 昵称");
  await dialog.getByRole("checkbox").check();
  await expect(submit).toBeDisabled();
  await dialog.getByLabel("小红书号").fill("test-red");
  await dialog.getByRole("checkbox").check();
  await page.screenshot({path:"test-results/login-modal.png"});
  await submit.click();
  await page.getByRole("button",{name:"已登记 · test-red"}).click();
  await expect(dialog.getByRole("button",{name:"切换账号"})).toBeVisible();
  await dialog.getByRole("button",{name:"更多操作"}).click();
  await dialog.getByText("解除登记",{exact:true}).click();
  await dialog.getByText("确认解除登记").click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button",{name:"扫码连接小红书"})).toBeVisible();
});

test("手动换号可用，扫码切换支持返回登录窗口和取消",async({page})=>{
  let handle="",expected="old-snapshot";
  const opened=true;
  const actions:string[]=[];
  await page.route("**/api/local/sun-douyin?connection",async route=>{
    const req=route.request();
    if(req.method()==="POST"){
      const op=req.postDataJSON();
      actions.push(op.action);
      if(op.action==="switch"&&op.verified)handle=expected=op.handle;
      if(op.action==="begin"||op.action==="resume")return route.fulfill({json:{opened,handle,revision:"test-revision",ticket:"trial"}});
    }
    await route.fulfill({json:{opened,handle,revision:"test-revision",delivery:false,expected,confirmed:new Date().toISOString()}});
  });
  await page.goto("/?account=sun-douyin");
  // Wait for the pre-existing dedicated session to be loaded before opening the form.
  await page.getByRole("button",{name:"扫码连接抖音"}).click();
  const dialog=page.getByRole("dialog",{name:"连接账号"});
  await dialog.getByRole("button",{name:"手动填写"}).click();
  const input=dialog.getByLabel("抖音号",{exact:true});
  await expect(input).toHaveValue("");
  await expect(input).toBeEditable();
  await expect(dialog).not.toContainText("old-snapshot");
  await input.fill("current-account");
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button",{name:"确认更换账号"}).click();
  await page.getByRole("button",{name:"已登记 · current-account"}).click();
  await expect(input).toHaveCount(0);
  await dialog.getByRole("button",{name:"切换账号"}).click();
  await expect(dialog.getByText("请在官方窗口扫码")).toBeVisible();
  await expect(input).toHaveCount(0);
  await dialog.getByRole("button",{name:"回到登录窗口"}).click();
  await dialog.getByRole("button",{name:"返回",exact:true}).click();
  await expect(dialog.getByText(/current-account/)).toBeVisible();
  await expect.poll(()=>actions.slice(-3)).toEqual(["begin","resume","cancel"]);
});

test("专用窗口换号后，首页昵称、周数据和计划同时切换",async({page})=>{
  let switched=false;
  const slot="yang-douyin";
  const state=()=>({opened:true,handle:switched?"account-B":"account-A",confirmed:"",expected:"",revision:switched?"rev-B":"rev-A",delivery:false});
  const profile=()=>({handle:state().handle,nickname:switched?"新昵称":"原昵称",observed:new Date().toISOString(),
    weekly:{from:"2026-12-14",to:"2026-12-20",views:switched?432:121,netFans:1,visits:10}});
  await page.route("**/api/local/"+slot+"*",async route=>{
    const query=new URL(route.request().url()).searchParams;
    if(query.has("connection"))return route.fulfill({json:state()});
    if(query.has("report"))return route.fulfill({json:{handle:state().handle,profile:profile(),report:null}});
    if(query.has("studio"))return route.fulfill({json:{detected:true,profile:profile(),connection:state(),report:null}});
    return route.fulfill({json:{connection:state(),jobs:[],plans:[{id:"plan",version:1,title:switched?"新号计划":"旧号计划",date:"2099-01-01",time:"10:00",body:"",accountId:slot}]}});
  });
  await page.goto("/?account="+slot);
  await expect(page.getByRole("heading",{name:"原昵称"})).toBeVisible();
  await expect(page.getByText("旧号计划",{exact:true})).toBeVisible();
  switched=true;
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await expect(page.getByRole("heading",{name:"新昵称"})).toBeVisible({timeout:12000});
  await expect(page.getByText("新号计划",{exact:true})).toBeVisible();
  await expect(page.getByText("旧号计划")).toHaveCount(0);
  await expect(page.locator(".launch-list")).toContainText("新号计划");
  await expect(page.getByText("数据概览",{exact:true})).toHaveCount(0);
  await expect(page.getByText("已登记 · account-B")).toBeVisible();
  await page.setViewportSize({width:963,height:909});
  await page.getByRole("button",{name:"已登记 · account-B"}).click();
  const dialog=page.getByRole("dialog",{name:"连接账号"});
  await expect(dialog.getByRole("heading",{name:"新昵称"})).toBeVisible();
  await expect(dialog.getByRole("textbox")).toHaveCount(0);
  await page.screenshot({path:"test-results/account-switch.png"});
  await page.setViewportSize({width:375,height:720});
  await expect(dialog.getByRole("button",{name:"切换账号"})).toBeInViewport();
  await page.screenshot({path:"test-results/account-switch-mobile.png"});
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("一键打开并上传填写，账号匹配后自动衔接，不触发平台发布",async({page})=>{
  const slot="yang-red",connection={opened:true,handle:"demo-red",revision:"test-rev",delivery:false};
  const calls:string[]=[];
  let showPlan=false;
  const plan={accountId:slot,id:"clip",title:"验证星舰上传",version:1,filename:"demo.mp4",body:"模拟正文",date:"2099-01-01",time:"10:00"};
  await page.route("**/api/local/"+slot+"*",async route=>{
    const req=route.request(),params=new URL(req.url()).searchParams;
    if(params.has("inspect"))return route.fulfill({json:{version:1,repeat:false}});
    if(params.has("video"))return route.abort();
    if(params.has("connection"))return route.fulfill({json:connection});
    if(params.has("handoff")){
      const op=req.postDataJSON();
      calls.push(op.action);
      expect(op.action).toBe("prepare");
      expect(op.engine).toBe("builtin");
      expect(op.revision).toBe(connection.revision);
      expect(req.headers()["x-orbit-build"]).toBeTruthy();
      expect(op.confirmed).toBe(true);
      return route.fulfill({json:{jobs:[{id:plan.id,state:"ready",note:"已选择模拟视频"}]}});
    }
    return route.fulfill({json:{handle:connection.handle,connection,jobs:[],plans:showPlan?[plan]:[]}});
  });
  await page.goto("/accounts/"+slot+"/publish");
  await expect(page.getByText("添加第一条发布计划")).toBeVisible();
  showPlan=true;
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await page.getByRole("button",{name:"发布检查 "+plan.title}).click();
  const modal=page.getByRole("dialog",{name:"计划详情"});
  await expect(modal.getByRole("group",{name:"填写方式"})).toHaveCount(0);
  await expect(modal.getByText(/添加封面/)).toBeVisible();
  await expect(modal.getByRole("button",{name:/仅查看|前往小红书|打开小红书发布页/})).toHaveCount(0);
  expect(calls).toEqual([]);
  await modal.getByRole("button",{name:"上传到小红书并自动填写"}).click();
  await expect(modal.getByText("我已在平台发布")).toBeVisible();
  await modal.getByText("补充话题").click();
  await modal.getByLabel("输入话题").fill("选校");
  await modal.getByLabel("输入话题").press("Enter");
  await expect(modal.getByText("#选校")).toBeVisible();
  await expect(modal.getByRole("button",{name:"复制话题"})).toBeEnabled();
  expect(calls).toEqual(["prepare"]);
});

test("旧版页面不能打开空白发布页，服务升级时在计划内提示刷新",async({page,request,baseURL})=>{
  const path="/api/local/sun-red";
  const release=(await (await request.get(path)).json()).release;
  expect(release).toBeTruthy();
  for(const build of ["","older-build",release]){
    const response=await request.post(path+"?handoff",{headers:{
      "x-orbit":"desktop",origin:new URL(baseURL!).origin,"sec-fetch-site":"same-origin",
      ...(build?{"x-orbit-build":build}:{})
    },data:{action:build===release?"preview":"prepare"}});
    expect(response.status()).toBe(409);
    expect((await response.json()).outdated).toBe(true);
  }
  const plan={id:"local",accountId:"sun-red",version:1,title:"待发布版本测试",body:"正文",filename:"local.mp4",date:"2020-01-01",time:"12:08"};
  let changed=false;
  await page.route("**/api/local/sun-red*",route=>{
    const params=new URL(route.request().url()).searchParams;
    if(params.has("inspect"))return route.fulfill({json:{version:1,release}});
    if(params.has("video"))return route.abort();
    if(params.size)return route.fulfill({json:{}});
    return route.fulfill({json:{release:changed?"upgraded":release,plans:[plan],jobs:[],connection:{handle:"red-test",revision:"r"}}});
  });
  await page.goto("/?account=sun-red");
  await page.getByRole("button",{name:"发布检查 待发布版本测试"}).click();
  await expect(page.getByRole("button",{name:"上传到小红书并自动填写"})).toBeEnabled();
  changed=true;
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await expect(page.getByRole("button",{name:"刷新工作台"})).toBeVisible();
  await expect(page.getByRole("button",{name:/上传到小红书/})).toHaveCount(0);
});

test("手动导入拦截伪装视频、重复视频，预览支持尾部读取",async({request})=>{
  const base="/api/local/xu-wechat";
  const submit=async(data:Buffer,filename:string)=>{
    const meta=Buffer.from(JSON.stringify({id:crypto.randomUUID(),date:"2099-01-01",time:"11:00",title:"手动导入回归测试",filename,body:"测试正文"}));
    return request.post(base,{headers:{"x-orbit":"desktop","x-meta-length":String(meta.length),"x-video-present":"1"},data:Buffer.concat([meta,data])});
  };
  for(const bytes of [Buffer.alloc(0),Buffer.from("not an mp4, only text"),movie("bad").subarray(0,-1)]){
    const invalid=await submit(bytes,"fake.mp4");
    expect(invalid.status()).toBe(400);
    expect((await invalid.json()).error).toMatch(/损坏|为空/);
  }
  const data=movie("regression");
  const result=await submit(data,"a.mp4");
  expect(result.status()).toBe(200);
  const id=(await result.json()).plan.id;
  const range=await request.get(base+"?video="+id,{headers:{range:"bytes=-4"}});
  expect(range.status()).toBe(206);
  expect(await range.body()).toEqual(data.subarray(-4));
  const duplicate=await submit(data,"b.mov");
  expect(duplicate.status()).toBe(400);
  expect((await duplicate.json()).error).toMatch(/相同视频/);
  expect((await request.post(base+"?remove="+id+"&version=1",{headers:{"x-orbit":"desktop"}})).ok()).toBeTruthy();
});

test("孙老师五个星球与账号切换条联动，副号独立进入发布计划和投递规则",async({page})=>{
  await page.setViewportSize({width:963,height:909});
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/?account=sun-douyin");
  const orbit=page.getByRole("group",{name:"平台轨道"});
  await expect(orbit.getByRole("button")).toHaveCount(5);
  for(const [platform,slug] of [["抖音","douyin"],["小红书","red"]]){
    const picker=page.getByRole("group",{name:platform+"账号切换"});
    await orbit.getByRole("button",{name:"切换到"+platform+" 2 号"}).click();
    await expect(page).toHaveURL(new RegExp("sun-"+slug+"-2$"));
    await expect(picker.getByRole("button",{name:platform+" 2 号"})).toHaveAttribute("aria-pressed","true");
    await expect(page.getByRole("button",{name:"扫码连接"+platform+" 2 号"})).toBeVisible();
    await picker.getByRole("button",{name:platform+" 1 号"}).click();
    await expect(orbit.getByRole("button",{name:"切换到"+platform+" 1 号"})).toHaveAttribute("aria-pressed","true");
    await expect(page).toHaveURL(new RegExp("sun-"+slug+"$"));
  }
  await page.getByRole("group",{name:"小红书账号切换"}).getByRole("button",{name:"小红书 2 号"}).click();
  await page.screenshot({path:"test-results/second-slot.png"});
  await page.getByText("全部计划").click();
  await expect(page).toHaveURL(/sun-red-2\/publish$/);
  await page.getByRole("button",{name:"新建发布"}).click();
  await page.getByRole("button",{name:"自动读取文件夹"}).click();
  const settings=page.getByRole("dialog",{name:"自动读取文件夹"});
  await expect(settings).toContainText("孙老师 · 小红书 2 号");
  await settings.getByRole("button",{name:"小红书 2 号",exact:true}).click();
  await expect(settings.getByLabel("移除小红书 2 号")).toBeVisible();
  await settings.getByLabel("关闭").click();
  await page.getByRole("dialog",{name:"新建或修改发布计划"}).getByLabel("关闭").click();
  await page.getByText("返回驾驶舱").click();
  await page.setViewportSize({width:390,height:844});
  await expect(page.getByRole("button",{name:"扫码连接小红书 2 号"})).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
  await page.screenshot({path:"test-results/second-slot-mobile.png"});
  await orbit.getByRole("button",{name:"切换到视频号"}).click();
  await expect(page.getByRole("group",{name:/账号切换/})).toHaveCount(0);
  for(const teacher of ["徐老师","杨老师"]){
    await page.getByRole("navigation",{name:"老师工作区"}).getByText(teacher).click();
    await expect(orbit.getByRole("button")).toHaveCount(3);
    await expect(page.getByRole("group",{name:/账号切换/})).toHaveCount(0);
  }
});

test("队列只在点击后上传一次，人工确认后计数完成",async({page})=>{
  const slot="sun-red-2";
  const plan={accountId:slot,id:"demo",version:1,title:"留学要不要读预科",body:"内容",date:"2099-01-01",time:"14:00",filename:"测试.mp4"};
  const calls:string[]=[];
  let state="";
  const conn={handle:"preview123",revision:"sample",opened:true};
  const jobs=()=>state?[{id:plan.id,state,note:"模拟"}]:[];
  await page.route("**/api/local/"+slot+"*",route=>{
    const params=new URL(route.request().url()).searchParams;
    if(params.has("inspect"))return route.fulfill({json:{version:1,repeat:false}});
    if(params.has("video"))return route.abort();
    if(params.has("connection"))return route.fulfill({json:conn});
    if(params.has("handoff")){
      calls.push(route.request().postDataJSON().action);
      state=calls.at(-1)==="done"?"manual":"ready";
      return route.fulfill({json:{jobs:jobs()}});
    }
    return route.fulfill({json:{handle:conn.handle,connection:conn,plans:[plan],jobs:jobs()}});
  });
  await page.goto("/?account="+slot);
  await expect(page.locator(".launch-ring")).toContainText("0%");
  await expect(page.getByRole("button",{name:"上传填写",exact:true})).toBeVisible();
  expect(calls).toEqual([]);
  await page.getByRole("button",{name:"上传填写",exact:true}).click();
  await page.getByText("我已在平台发布").click();
  expect(calls).toEqual(["prepare"]);
  await expect(page.locator(".launch-ring")).toHaveText("0%");
  await page.getByText("确认标记已发布").click();
  await expect(page.locator(".launch-ring")).toHaveText("100%");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.locator(".launch-empty")).toContainText("全部完成");
  expect(calls).toEqual(["prepare","done"]);
});

test("长封面拖到顶部、横图缩放、取消和重开后重新裁剪均使用原图",async({page})=>{
  const slot="sun-douyin-2";
  await page.setViewportSize({width:963,height:909});
  await page.goto("/?account="+slot);
  const art=await page.evaluate(()=>{
    const canvas=document.createElement("canvas");canvas.width=360;canvas.height=1440;
    const ctx=canvas.getContext("2d")!;
    ["#f05e42","#144c76","#29c89c"].forEach((color,i)=>{
      ctx.fillStyle=color;ctx.fillRect(0,i*480,360,480);
      ctx.fillStyle="white";ctx.font="bold 44px Arial";ctx.fillText(["TOP","MIDDLE","BOTTOM"][i],60,i*480+245);
    });
    return canvas.toDataURL().split(",")[1];
  });
  const file={name:"长封面.png",mimeType:"image/png",buffer:Buffer.from(art,"base64")};
  const form=page.getByRole("dialog",{name:"新建或修改发布计划"});
  const crop=page.getByRole("dialog",{name:"裁剪封面"});
  const preview=crop.getByRole("group");
  await page.getByRole("button",{name:"添加发布计划"}).click();
  await form.getByLabel("标题",{exact:true}).fill("长封面验证");
  await form.getByLabel("竖封面 3∶4",{exact:true}).setInputFiles(file);
  await expect(crop.getByRole("button",{name:"居中"})).toHaveAttribute("aria-pressed","true");
  const box=(await preview.boundingBox())!;
  expect(box.width/box.height).toBeCloseTo(.75,2);
  await page.mouse.move(box.x+50,box.y+10);
  await page.mouse.down();
  await page.mouse.move(box.x+50,box.y+box.height+45,{steps:10});
  await page.mouse.up();
  await expect(crop.getByRole("button",{name:"顶部"})).toHaveAttribute("aria-pressed","true");
  await page.screenshot({path:"test-results/crop-top.png"});
  await crop.getByText("使用封面").click();
  await form.getByLabel("横封面 4∶3",{exact:true}).setInputFiles(file);
  await crop.getByText("底部").click();
  await crop.getByRole("slider").press("ArrowRight");
  await expect(crop.getByText("101%")).toBeVisible();
  await crop.getByText("重置").click();
  await crop.getByText("底部").click();
  await crop.getByText("使用封面").click();
  await form.getByText("保存本机计划").click();
  await expect(form).toBeHidden();
  await page.reload();
  await page.getByText("长封面验证",{exact:true}).click();
  const detail=page.getByRole("dialog",{name:"计划详情"});
  async function pixel(name:string){
    const src=await detail.getByRole("link",{name}).getAttribute("href");
    return page.evaluate(async url=>{
      const image=new Image();image.src=url;await image.decode();
      const ctx=document.createElement("canvas").getContext("2d")!;
      ctx.drawImage(image,0,0);
      return [image.naturalWidth,image.naturalHeight,...ctx.getImageData(4,4,1,1).data];
    },src!);
  }
  expect(await pixel("竖封面")).toEqual([360,480,240,94,66,255]);
  expect(await pixel("横封面")).toEqual([360,270,41,200,156,255]);
  await detail.getByRole("button",{name:"编辑计划"}).click();
  await form.getByRole("button",{name:"裁剪竖封面 3∶4"}).click();
  await expect(crop.getByText("顶部")).toHaveAttribute("aria-pressed","true");
  await crop.getByText("底部").click();
  await page.keyboard.press("Escape");
  await expect(form).toBeVisible();
  await form.getByRole("button",{name:"裁剪竖封面 3∶4"}).click();
  await expect(crop.getByText("顶部")).toHaveAttribute("aria-pressed","true");
  await page.setViewportSize({width:375,height:667});
  await crop.getByText("底部").click();
  await expect(crop.getByText("使用封面")).toBeInViewport();
  await page.screenshot({path:"test-results/crop-mobile.png"});
  await crop.getByText("使用封面").click();
  await form.getByText("保存本机计划").click();
  await expect(form).toBeHidden();
  await page.getByText("长封面验证",{exact:true}).click();
  expect(await pixel("竖封面")).toEqual([360,480,41,200,156,255]);
});

test("周报登记评论和私信，暂存跨刷新、单次转化与导出",async({page})=>{
  await page.setViewportSize({width:963,height:909});
  await page.goto("/team?account=sun-douyin");
  await page.getByRole("button",{name:"每周统计"}).click();
  await expect(page.locator(".week-row")).toHaveCount(11);
  const first=page.locator(".week-row").first();
  const dialog=page.getByRole("dialog",{name:"核对周报"});
  await first.click();
  await dialog.getByLabel("账号名称").fill("测试账号");
  for(const [label,num] of Object.entries({"视频发布数量":3,"视频播放量":12345,"视频点赞量":126,"新增关注人数":7,"私信":1,"评论":2}))
    await dialog.getByLabel(label,{exact:true}).fill(String(num));
  await dialog.getByText("登记线索").click();
  await dialog.getByLabel("昵称或代号 1").fill("家长甲&乙");
  await dialog.getByLabel("线索来源 1").selectOption("评论和私信");
  await dialog.getByText("确认完成").click();
  await expect(dialog.getByRole("alert")).toContainText("需要确认");
  await dialog.getByText("暂存草稿").click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await page.getByRole("button",{name:"每周统计"}).click();
  await expect(first).toContainText("1 待确认");
  await page.screenshot({path:"test-results/weekly.png"});
  await page.getByText(/待核对互动/).click();
  await expect(page.locator(".week-row")).toHaveCount(1);
  await first.click();
  await dialog.getByLabel("微信状态 1").selectOption("已加微信");
  await dialog.getByLabel(/其余 1 次互动/).check();
  await page.screenshot({path:"test-results/week-editor.png"});
  await dialog.getByText("确认完成").click();
  await expect(first).toContainText("已核对");
  await expect(page.locator(".week-summary .week-green strong")).toHaveText("1");
  const download=page.waitForEvent("download");
  await page.getByText(/导出草稿/).click();
  const file=await download;
  expect(file.suggestedFilename()).toMatch(/草稿.xlsx/);
  await file.saveAs("test-results/week-sample.xlsx");
  await page.setViewportSize({width:390,height:850});
  await page.getByLabel("上一周").click();
  await expect(page.locator(".week-summary .week-green strong")).toHaveText("0");
  await page.getByText("最新一期").click();
  await expect(first).toContainText("已核对");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await first.click();
  expect(await dialog.evaluate(d=>d.scrollWidth-d.clientWidth)).toBeLessThanOrEqual(1);
});

test("数据监控按发布日期列作品、切换账号并直达同周线索登记",async({page})=>{
  await page.setViewportSize({width:963,height:909});
  await page.goto("/team?account=yang-wechat");
  await expect(page.getByLabel("监控账号")).toHaveValue("yang-wechat");
  await expect(page.getByText(/每日监控/)).toHaveCount(0);
  const data=await (await page.request.get("/api/local/yang-wechat?monitor=1")).json();
  await page.getByRole("button",{name:"导入报表"}).click();
  const report=page.getByRole("dialog",{name:"导入报表"});
  const csv="平台,账号,昵称,发布日期,发布时间,标题,播放量,点赞,评论,分享,收藏,未读私信\n视频号,8956691,测试作者,"+data.from+",19:00,测试周作品,123,2,3,4,5,6";
  await report.getByLabel("选择报表").setInputFiles({name:"sample.csv",mimeType:"text/csv",buffer:Buffer.from(csv)});
  await report.getByText(/确认导入到/).click();
  await expect(report).toBeHidden();
  await expect(page.locator(".mon-work").last()).toContainText("测试周作品");
  await expect(page.locator(".week-summary strong").nth(1)).toHaveText("—");
  await page.screenshot({path:"test-results/monitor.png"});
  await page.getByLabel("监控账号").selectOption("sun-douyin-2");
  await expect(page.locator(".mon-work")).toHaveCount(0);
  await page.getByRole("button",{name:/登记咨询与微信/}).click();
  await expect(page.getByRole("dialog",{name:"核对周报"})).toContainText("抖音 2 号");
  await page.getByLabel("关闭").click();
  await page.getByRole("button",{name:"数据监控"}).click();
  await page.setViewportSize({width:390,height:850});
  await page.getByLabel("统计周期").selectOption("0");
  await expect(page.locator(".mon-chart")).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("计划管理演练：从队列编辑、删除、刷新恢复、彻底删除都不触发上传",async({page})=>{
  await page.setViewportSize({width:963,height:909});
  let uploads=0;
  await page.route("**/api/local/*?handoff*",r=>{uploads++;return r.abort()});
  await page.goto("/?account=yang-douyin");
  const dialog=page.getByRole("dialog",{name:"新建或修改发布计划"});
  for(const name of ["第一条模拟","第二条模拟"]){
    await page.getByRole("button",{name:"添加发布计划"}).click();
    await dialog.getByLabel("选择视频").setInputFiles({name:name+".mp4",mimeType:"video/mp4",buffer:movie(name)});
    await dialog.getByLabel("发布文案").fill("测试文案");
    await dialog.locator('input[name="when"]').fill("2032-07-11T17:20");
    if(name==="第二条模拟")await expect(dialog.locator(".plan-clash")).toContainText("第一条模拟");
    await dialog.getByText("保存本机计划").click();
    await expect(dialog).toBeHidden();
  }
  const order=await page.locator(".launch-target span").allTextContents();
  await page.reload();
  await expect(page.locator(".launch-target span")).toHaveText(order);
  const queue=page.locator(".launch-row").filter({hasText:"第二条模拟"});
  await queue.hover();
  await expect(page.locator(".agenda-row[data-paired=true]")).toContainText("第二条模拟");
  await page.screenshot({path:"test-results/desk-pair.png"});
  await queue.locator(".launch-target").click();
  const details=page.getByRole("dialog",{name:"计划详情"});
  await details.getByText("编辑计划",{exact:true}).click();
  await dialog.getByLabel("标题").fill("改好的第二条模拟");
  await dialog.getByText("保存本机计划").click();
  await expect(queue).toContainText("改好的第二条模拟");
  await queue.locator(".launch-target").click();
  await details.getByText("删除计划",{exact:true}).click();
  const del=page.getByRole("dialog",{name:"删除计划"});
  await del.getByText("取消").click();
  await expect(details).toBeVisible();
  await details.getByText("删除计划",{exact:true}).click();
  await del.getByText("确认删除").click();
  await expect(queue).toHaveCount(0);
  await expect(page.locator(".agenda")).toContainText("第一条模拟");
  await page.reload();
  await page.getByRole("button",{name:/回收站与归档/}).click();
  const bin=page.getByRole("dialog",{name:"回收站与归档"});
  await page.screenshot({path:"test-results/desk-bin.png"});
  await bin.getByText("恢复",{exact:true}).click();
  await page.getByText("确认恢复",{exact:true}).click();
  await expect(queue).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  await page.getByRole("button",{name:"删除计划 改好的第二条模拟"}).click();
  await del.getByText("确认删除").click();
  await page.getByRole("button",{name:/回收站与归档/}).click();
  await bin.getByText("彻底删除",{exact:true}).click();
  await page.getByText("确认彻底删除").click();
  await expect(bin).toBeHidden();
  await expect(queue).toHaveCount(0);
  expect(uploads).toBe(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("已手动发布的计划可归档恢复，误标可撤销且不会再次上传",async({page})=>{
  const slot="sun-douyin-2",id=crypto.randomUUID();
  let archived=false,version=1,state="manual";
  const plan=()=>({id,accountId:slot,title:"已完成演示",body:"演示",date:"2030-01-01",time:"17:10",version,filename:"样本.mp4"});
  const result=()=>({connection:{handle:"abc123",revision:"test"},jobs:archived||!state?[]:[{id,state,note:""}],
    plans:archived?[]:[plan()],hidden:archived?[{...plan(),state}]:[]});
  await page.route("**/api/local/"+slot+"*",route=>{
    const params=new URL(route.request().url()).searchParams;
    if(params.has("video"))return route.abort();
    if(params.has("inspect"))return route.fulfill({json:{version,repeat:false}});
    if(params.has("handoff")){
      expect(route.request().postDataJSON().action).toBe("reset");
      state="";
    }
    if(params.has("remove")){
      expect(params.get("move")).toBe(archived?"restore":"remove");
      archived=!archived;version++;
    }
    return route.fulfill({json:result()});
  });
  await page.setViewportSize({width:963,height:909});
  await page.goto("/?account="+slot);
  await expect(page.locator(".launch-ring")).toContainText("100%");
  await page.screenshot({path:"test-results/desk-archive.png"});
  await page.getByRole("button",{name:"归档记录 已完成演示"}).click();
  await page.getByText("确认归档").click();
  await expect(page.locator(".agenda-row")).toHaveCount(0);
  await page.getByRole("button",{name:/回收站与归档/}).click();
  await expect(page.getByText("彻底删除",{exact:true})).toHaveCount(0);
  await page.getByText("恢复",{exact:true}).click();
  await page.getByText("确认恢复",{exact:true}).click();
  await expect(page.locator(".launch-ring")).toContainText("100%");
  await page.locator(".agenda-open").click();
  await page.getByText("误标完成？恢复待发布").click();
  await page.getByText("确认恢复待发布").click();
  await expect(page.locator(".launch-row")).toContainText("已完成演示");
  await expect(page.locator(".launch-ring")).toHaveText("0%");
});

test("视频号标题超长可预览精简建议，确认保存前不改计划或上传",async({page})=>{
  await page.setViewportSize({width:963,height:909});
  let uploads=0;
  await page.route("**/api/local/*?handoff*",r=>{uploads++;return r.abort()});
  await page.goto("/?account=sun-wechat");
  const original="去新加坡留学前，先要知道的几个阶段.",short="去新加坡留学前先要知道的几个阶段";
  const dialog=page.getByRole("dialog");
  await page.getByRole("button",{name:"添加发布计划"}).click();
  await dialog.getByLabel("选择视频").setInputFiles({name:original+".mp4",mimeType:"video/mp4",buffer:movie("wechat-title")});
  await expect(dialog.locator(".title-hint")).toContainText("超出 2 字");
  await dialog.getByLabel("发布文案").fill("非常棒");
  await dialog.locator('input[name="when"]').fill("2032-07-11T17:20");
  await dialog.getByText("保存本机计划").click();
  const queue=page.locator(".launch-row").filter({hasText:original});
  await expect(queue).toContainText("缩短标题");
  await queue.locator(".launch-target").click();
  await expect(dialog.locator(".inspection")).toContainText("当前 18 字，最多 16 字，超出 2 字");
  await page.screenshot({path:".local/title-check.png"});
  await dialog.getByText("采用建议并编辑").click();
  const title=dialog.getByLabel("标题",{exact:true});
  await expect(title).toHaveValue(short);
  await expect(dialog.getByLabel("发布文案")).toHaveValue("非常棒");
  await dialog.getByRole("button",{name:"关闭",exact:true}).click();
  await expect(queue).toBeVisible();
  await queue.getByText("缩短标题").click();
  await expect(title).toHaveValue(original);
  await dialog.getByText("精简标点").click();
  await expect(title).toHaveValue(short);
  await expect(dialog.locator(".title-hint")).toContainText("16 / 16 字");
  await dialog.getByText("保存本机计划").click();
  await expect(page.locator(".launch-row").filter({hasText:short})).toBeVisible();
  expect(uploads).toBe(0);
});

test("裁剪弹窗关闭后仍保留计划标题和封面",async({page})=>{
  await page.goto("/?account=sun-douyin");
  await page.getByRole("button",{name:"添加发布计划"}).click();
  const form=page.getByRole("dialog",{name:"新建或修改发布计划"});
  const crop=page.getByRole("dialog",{name:"裁剪封面"});
  const title=form.getByLabel("标题",{exact:true});
  await title.fill("封面弹窗回归检查");
  const buffer=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64");
  await form.getByLabel("竖封面 3∶4",{exact:true}).setInputFiles({name:"封面.png",mimeType:"image/png",buffer});
  await crop.getByText("使用封面").click({timeout:6000});
  await expect(title).toHaveValue("封面弹窗回归检查");
  await form.getByRole("button",{name:"裁剪竖封面 3∶4"}).click();
  await page.keyboard.press("Escape");
  await expect(crop).toBeHidden();
  await expect(title).toHaveValue("封面弹窗回归检查");
  await expect(form.getByRole("button",{name:"移除竖封面 3∶4"})).toBeVisible();
  await form.getByRole("button",{name:"关闭",exact:true}).click();
  await expect(form).toBeHidden();
});

test("视频号话题按写作意图和正文更新并保留手动选择",async({page})=>{
  await page.goto("/?account=sun-wechat");
  await page.getByText("新建发布",{exact:true}).click();
  const dialog=page.getByRole("dialog");
  await dialog.getByLabel("标题",{exact:true}).fill("ai能不能写文案");
  const toggle=dialog.getByRole("button",{name:"AI 匹配"});
  await toggle.click();
  const tags=dialog.locator(".topic-list button");
  await expect(tags).toHaveText(["#AI写作","#文案创作","#人工智能"]);
  await dialog.getByLabel("移除话题 AI写作").click();
  await dialog.getByLabel("输入话题").fill("实操分享");
  await dialog.getByLabel("输入话题").press("Enter");
  await dialog.getByLabel("发布文案").fill("用DeepSeek写口播文案");
  await expect(tags).toContainText(["#实操分享","#文案创作","#DeepSeek"]);
  await expect(dialog.getByText("#AI写作",{exact:true})).toHaveCount(0);
  await toggle.click();
  await expect(tags).toHaveText(["#实操分享"]);
});

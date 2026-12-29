import {movie} from "./movie.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
import {analyze,parseReport,columns} from "../lib/local-report.ts";

mkdirSync(".local",{recursive:true});
const dir=mkdtempSync(join(process.cwd(),".local","desktop-test-"));
process.env.WORKBENCH_STORE=join(dir,"tmp");
const {scan,configure,readRules,scanState}=await import("../lib/inbox.ts");
const {getPlan,listPlans,mediaPath,slotOf,saveReport}=await import("../lib/desktop-store.ts");
const T=Date.parse("2026-12-17T10:00:00+08:00");
const video=(who:string,name:string,content=name)=>writeFileSync(join(dir,who,name),movie(content));

test("原九个账号位默认由三个目录投递，同批次按老师顺序，稳定后复制，同老师按内容去重",async()=>{
  const cfg=readRules();
  cfg.priority=["yang","xu","sun"];
  cfg.root=dir;
  await configure(cfg);
  video("杨老师","10.mp4");
  video("杨老师","2.mp4");
  video("杨老师","11.mov","10.mp4");
  writeFileSync(join(dir,"杨老师","2.txt"),"配套说明");
  video("孙老师","2.mp4");
  video("徐老师","2.mp4");
  await scan(T);
  await scan(T+14000);
  assert.equal(listPlans("yang-red").length,0);
  await scan(T+16000);
  await scan(T+25000);
  const [first,last]=listPlans("yang-douyin").sort((a,b)=>a.time.localeCompare(b.time));
  assert.equal(first.title,"2");
  assert.equal(first.body,"配套说明");
  assert.equal(last.time,"10:31");
  assert.equal(listPlans("xu-red")[0].time,"11:11");
  assert.equal(listPlans("sun-wechat")[0].time,"11:51");
  assert.equal(listPlans("yang-red").length,2);
  const key=getPlan("yang-douyin",first.id)!.media!;
  assert.deepEqual(readFileSync(mediaPath(key)),movie("2.mp4"));
  assert.equal(readdirSync(dir+"/tmp.desktop").filter(n=>n.endsWith(".clip")).length,4);
  assert.equal(getPlan("xu-red",first.id),null);
});

test("新时段跨天、平台顺序、暂停、坏文件与路径校验",async()=>{
  const cfg=readRules();
  cfg.sun.times=["19:30"];
  cfg.sun.channels=["视频号","抖音"];
  cfg.sun.gap=5;
  cfg.xu.enabled=false;
  await configure(cfg);
  video("孙老师","a.mp4");video("孙老师","b.mp4");video("徐老师","c.mp4");
  writeFileSync(join(dir,"孙老师","broken.mov"),"bad");
  await scan(T+30000);await scan(T+50000);
  assert.equal(listPlans("sun-red").length,1);
  assert.equal(listPlans("xu-red").length,1);
  assert.equal(listPlans("sun-wechat").find(p=>p.title==="a")!.time,"19:30");
  const next=listPlans("sun-douyin").find(p=>p.title==="b")!;
  assert.equal(next.date,"2026-12-18");
  assert.equal(next.time,"19:35");
  assert.match(scanState(slotOf("sun-douyin")).error,/broken/);
  await assert.rejects(configure({...cfg,root:"../bad"}));
});

test("报表校验、空指标、账号隔离和跨次分析",()=>{
  const csv=columns.join(",")+'\n小红书,123,作者,2026/2/3,9:10,"主题,甲","1,235",10,2,3,4\n小红书,123,作者,2026-02-03,,乙,,,,,';
  const slot=slotOf("xu-red");
  const report=parseReport(csv,slot);
  const stats=analyze(report.works);
  assert.equal(stats.missing,1);
  assert.equal(stats.median,1235);
  assert.equal(stats.rate,"1.54%");
  assert.throws(()=>parseReport(csv,slotOf("xu-douyin")));
  assert.throws(()=>parseReport(csv,slot,"abc"));
  saveReport(slot.id,report);
  assert.throws(()=>saveReport("sun-red",report));
  assert.deepEqual(saveReport(slot.id,parseReport(csv.replace("1,235","1,240"),slot)).change,{matched:1,views:5});
});

const {connection,updateConnection,profilePath,record}=await import("../lib/connections.ts");
const {orderDispatch,runDue,dispatchList}=await import("../lib/delivery.ts");
const {randomUUID}=await import("node:crypto");
const {commitPlan,removePlan,database,readReport}=await import("../lib/desktop-store.ts");
test("仅允许删除已核对的未发布计划，状态、版本或账号变化时保留原记录",()=>{
  const slot="sun-douyin-2",db=database();
  for(const state of ["ready","partial","exported","failed","queued","preparing","sending","manual","sent","unknown"]){
    const id=randomUUID();
    commitPlan(slot,{id,title:"删除测试",date:"2099-03-21",time:"19:30",body:""});
    db.prepare("INSERT INTO dispatches VALUES(?,?,1,'',0,?,'')").run(slot,id,state);
    assert.throws(()=>removePlan(slot,id,1),/状态/);
    assert.throws(()=>removePlan(slot,id,2,state),/计划/);
    assert.throws(()=>removePlan(slot,id,1,state,"other"),/切换/);
    if(["ready","partial","exported","failed"].includes(state)){
      removePlan(slot,id,1,state,"");
      assert.equal(db.prepare("SELECT id FROM plans WHERE slot=? AND id=?").get(slot,id),undefined);
      assert.equal(dispatchList(slot).some(job=>job.id===id),false);
    }else{
      assert.throws(()=>removePlan(slot,id,1,state),/状态/);
      assert.ok(db.prepare("SELECT id FROM plans WHERE slot=? AND id=?").get(slot,id));
      assert.ok(dispatchList(slot).some(job=>job.id===id));
      db.prepare("DELETE FROM dispatches WHERE slot=? AND id=?").run(slot,id);
      removePlan(slot,id,1);
    }
  }
});

test("十一个登录资料独立，绑定需核对，禁止跨账号冲突，解除登记后更换资料",async()=>{
  const profiles=new Set<string>();
  const launch=async(_:unknown,id:string)=>{profiles.add(profilePath(id))};
  const {accounts}=await import("../lib/accounts.ts");
  for(const a of accounts)await updateConnection(a.id,{action:"open"},"pilot",launch);
  assert.equal(profiles.size,11);
  await updateConnection("sun-red",{action:"open"},"pilot",launch);
  assert.equal(profiles.size,11);
  const first=connection("sun-red");
  await assert.rejects(updateConnection("sun-red",{action:"confirm",verified:true,revision:first.revision,handle:"123"}));
  await updateConnection("sun-red",{action:"forget",revision:first.revision});
  await updateConnection("sun-red",{action:"open"},"pilot",launch);
  assert.equal(profiles.size,12);
  const revision=connection("sun-douyin").revision;
  await assert.rejects(updateConnection("sun-douyin",{action:"confirm",verified:false,revision,handle:"pilot"},"pilot"));
  await assert.rejects(updateConnection("sun-douyin",{action:"confirm",verified:true,revision,handle:"wrong"},"pilot"));
  const saved=await updateConnection("sun-douyin",{action:"confirm",verified:true,revision,handle:"pilot"},"pilot");
  assert.equal(saved.delivery,false);
  assert.equal(saved.handle,"pilot");
  await assert.rejects(updateConnection("xu-douyin",{action:"confirm",verified:true,revision:connection("xu-douyin").revision,handle:"pilot"}));
});

test("抖音定时提交需单条授权，确认回执、取消、账号变更及未知结果防重发",async()=>{
  const slot="sun-douyin",when="2099-02-01",time="14:30";
  const now=Date.parse(when+"T"+time+":00+08:00");
  const plan=()=>{
    const id=randomUUID(),media=randomUUID();
    writeFileSync(mediaPath(media),"0000ftypisomDATA");
    commitPlan(slot,{id,time,date:when,title:"短片",filename:"clip.mp4",body:"内容"},media);
    return {action:"schedule",id,version:1,consent:true,destination:connection(slot).destination};
  };
  assert.throws(()=>orderDispatch(slot,plan()));
  process.env.ORBIT_ALLOW_API="1";
  process.env.ORBIT_DOUYIN_SUN_OPEN_ID="fake-111111";
  process.env.ORBIT_DOUYIN_SUN_HANDLE="pilot";
  process.env.ORBIT_DOUYIN_SUN_ACCESS_TOKEN="mock-only";
  const op=plan();
  assert.throws(()=>orderDispatch(slot,{...op,consent:false}));
  assert.throws(()=>orderDispatch(slot,{...op,destination:"invalid"}));
  orderDispatch(slot,op);
  assert.throws(()=>removePlan(slot,op.id,1));
  const cancel=plan();
  orderDispatch(slot,cancel);
  orderDispatch(slot,{action:"cancel",id:cancel.id,version:1});
  const requests:string[]=[];
  const mock:typeof fetch=async (url,init)=>{
    requests.push(String(url));
    if(String(url).includes("/upload_video/")){
      assert.ok(init?.body instanceof FormData);
      return Response.json({data:{error_code:0,video:{video_id:"sample"}}});
    }
    assert.deepEqual(JSON.parse(String(init?.body)),{video_id:"sample",text:"短片\n内容"});
    return Response.json({data:{error_code:0,item_id:"receipt"}});
  };
  await runDue(now-1,mock);
  assert.equal(requests.length,0);
  await Promise.all([runDue(now,mock),runDue(now,mock)]);
  assert.equal(requests.length,2);
  assert.equal(dispatchList(slot)[0].state,"sent");
  const another=plan();orderDispatch(slot,another);
  await runDue(now,async (url,opts)=>{
    if(String(url).includes("create_video"))throw Error("timeout");
    return mock(url,opts);
  });
  assert.equal(dispatchList(slot).find(j=>j.id===another.id)?.state,"unknown");
  assert.throws(()=>orderDispatch(slot,another));
  const swapped=plan();orderDispatch(slot,swapped);
  process.env.ORBIT_DOUYIN_SUN_OPEN_ID="fake-222222";
  await runDue(now,mock);
  assert.equal(dispatchList(slot).find(j=>j.id===swapped.id)?.state,"failed");
  assert.equal(requests.length,3);
});

const {handoff}=await import("../lib/handoff.ts");
const {daily}=await import("../lib/daily.ts");
const {isComposer,composerURL}=await import("../lib/composer.ts");
const {normalizeCard,visibleIdentity}=await import("../lib/studio-reader.ts");
function testClip(slot:string){
  const media=randomUUID(),id=randomUUID();
  writeFileSync(mediaPath(media),movie(id));
  return commitPlan(slot,{id,date:"2099-01-01",time:"12:00",filename:"clip.mp4",title:"测试作品的标题",body:"测试正文\n#学业 #选校"},media).plan!;
}
test("准备与发布严格分离，重复提交、错误账号版本、未确认、非创作域均被阻止",async()=>{
  const slot="sun-douyin",plan=testClip(slot);
  const key={id:plan.id,version:1},revision=connection(slot).revision;
  const open=async()=>({isClosed:()=>false,url:()=>composerURL("抖音")} as import("playwright-core").Page);
  const preview=await handoff(slot,{...key,revision,action:"preview"},"pilot",open);
  const transfer={...key,action:"transfer",key:preview.key,confirmed:true};
  await assert.rejects(handoff(slot,{...transfer,confirmed:false}));
  await assert.rejects(handoff(slot,{...transfer,version:2}));
  const result=await handoff(slot,transfer,"pilot",open,async(page,platform,file,title,body,begin)=>{
    assert.deepEqual(readFileSync(file),movie(plan.id));
    begin();return {complete:true,filled:["标题","文案"]};
  });
  assert.equal(result.jobs.find(x=>x.id===plan.id)?.state,"ready");
  await assert.rejects(handoff(slot,transfer));
  await assert.rejects(handoff(slot,{...key,action:"done",confirmed:false}));
  const done=await handoff(slot,{...key,action:"done",confirmed:true});
  assert.equal(done.jobs.find(x=>x.id===plan.id)?.state,"manual");
  assert.ok(!isComposer("抖音","https://creator.douyin.com.fake.test/creator-micro/content/upload"));
  assert.ok(!isComposer("小红书","https://creator.xiaohongshu.com/publish/publish?target=image"));
  assert.ok(isComposer("视频号","https://channels.weixin.qq.com/platform/post/create"));
});
test("小红书一次请求核对账号并带入计划中的视频、标题和话题，重复请求不会再打开",async()=>{
  const slot="sun-red",plan=testClip(slot),handle="local-demo";
  const {revision}=await updateConnection(slot,{action:"confirm",verified:true,revision:connection(slot).revision,handle});
  const action={id:plan.id,version:plan.version,revision,action:"prepare",engine:"builtin",confirmed:true};
  let opened=0,filled=0;
  const home={isClosed:()=>false,url:()=>"https://creator.xiaohongshu.com/new/home",goto:async()=>{},
    locator:()=>({innerText:async()=>"小红书账号："+handle}),close:async()=>{}};
  const open=async()=>{
    opened++;
    return {isClosed:()=>false,url:()=>composerURL("小红书"),context:()=>({newPage:async()=>home})} as unknown as import("playwright-core").Page;
  };
  await assert.rejects(handoff(slot,{...action,confirmed:false},"",open));
  assert.equal(opened,0);
  const result=await handoff(slot,action,"",open,async(_,platform,file,title,body,begin)=>{
    assert.equal(platform,"小红书");
    assert.deepEqual(readFileSync(file),movie(plan.id));
    assert.equal(title,plan.title);
    assert.equal(body,plan.body);
    begin();filled++;
    return {complete:true,filled:["标题","文案","话题"]};
  });
  assert.equal(result.jobs.find(j=>j.id===plan.id)?.state,"ready");
  await assert.rejects(handoff(slot,action,"",open),/已有记录/);
  assert.equal(opened,1);
  assert.equal(filled,1);
});
test("后台可见数据以可核实 ID 为准，异常或未发布卡片不回传",()=>{
  const card={title:"作品",text:"作品\n2026-12-17 10:00",stats:["1.2万","10","200","3","2"],url:"",labels:[]};
  assert.ok(!visibleIdentity("小红书号：12345","1234"));
  assert.ok(visibleIdentity("小红书号：12345","12345"));
  assert.equal(normalizeCard("小红书",card)?.work.views,12000);
  assert.equal(normalizeCard("小红书",{...card,text:card.text+"审核中"}),undefined);
  assert.equal(normalizeCard("视频号",{...card,labels:["播放量5,432"]})?.work.views,5432);
  assert.equal(normalizeCard("抖音",{...card,labels:["播放 323"]})?.work.likes,null);
});

test("旧快照可换号，原账号的报表、计划和回传随账号恢复，重置可重新扫码",async()=>{
  const launch=async()=>{};
  for(const [slot,platform] of [["sun-douyin","抖音"],["xu-red","小红书"],["sun-wechat","视频号"]] as const){
    const pilot=slot==="sun-douyin"?"pilot":"";
    const original=connection(slot,pilot);
    const oldHandle=original.handle||original.expected||"old-"+slot;
    const register=async(handle:string,action:"confirm"|"switch")=>
      updateConnection(slot,{action,handle,verified:true,revision:connection(slot,pilot).revision},pilot,launch);
    if(!connection(slot,pilot).handle)await register(oldHandle,"confirm");
    const csv=(handle:string)=>`平台,账号,昵称,发布日期,发布时间,标题,播放量,点赞,评论,分享,收藏
${platform},${handle},测试作者,2026-12-15,19:00,测试作品,123,2,3,4,5`;
    const oldReport=readReport(slot)??saveReport(slot,parseReport(csv(oldHandle),slotOf(slot)));
    database().prepare("INSERT OR REPLACE INTO return_config VALUES(?,?)")
      .run(slot,JSON.stringify({web:false,enabled:true,time:"13:00",path:""}));
    const plan=testClip(slot);
    const before=record(slot)!;
    const next="new-"+slot;
    await assert.rejects(register(next,"confirm"),/不一致/);
    const changed=await register(next,"switch");
    assert.equal(changed.handle,next);
    assert.equal(changed.expected,next);
    assert.equal(record(slot)?.profile,before.profile);
    assert.notEqual(changed.revision,before.revision);
    assert.equal(getPlan(slot,plan.id),null);
    assert.equal(readReport(slot),null);
    assert.equal(daily(slot).settings.enabled,false);
    assert.throws(()=>saveReport(slot,oldReport),/不一致/);
    saveReport(slot,parseReport(csv(next),slotOf(slot)));
    await assert.rejects(updateConnection(slot,{action:"reset",revision:before.revision},pilot,launch),/已变化/);
    const reset=await updateConnection(slot,{action:"reset",revision:changed.revision},pilot,launch);
    assert.equal(reset.handle,"");
    assert.notEqual(record(slot)?.profile,before.profile);
    assert.equal(reset.delivery,false);
    await updateConnection(slot,{action:"open"},pilot,launch);
    await register(oldHandle,"switch");
    assert.equal(readReport(slot)?.handle,oldHandle);
    assert.equal(getPlan(slot,plan.id)?.plan.version,1);
    assert.equal(daily(slot).settings.enabled,false);
  }
});

test("有历史快照且未登记时，可以首次登记不同的抖音号",async()=>{
  // Isolate the unbound legacy state from the tests that exercise a registered slot.
  const slot="sun-douyin",db=database(),pilot="pilot";
  db.prepare("DELETE FROM connections WHERE slot=?").run(slot);
  db.prepare("DELETE FROM account_owners WHERE slot=?").run(slot);
  const state=await updateConnection(slot,{action:"open"},pilot,async()=>{});
  assert.equal(state.handle,"");
  assert.equal(state.expected,pilot);
  const updated=await updateConnection(slot,{action:"switch",revision:state.revision,handle:"test-first-new",verified:true},pilot);
  assert.equal(updated.handle,"test-first-new");
  assert.equal(readReport(slot),null);
});

test("从创作者首页识别账号，换号时恢复对应计划和概览，忽略过期窗口",async()=>{
  const {syncHomepage,studioProfile,parseHomepage}=await import("../lib/studio-sync.ts");
  const slot="sun-douyin";
  const original=record(slot)!;
  const plan=testClip(slot);
  const lines=["新昵称🔥","抖音号：","test-new","关注","7","粉丝指数","24","获赞","70",
    "统计周期：","2026.12.14-2026.12.20","最新作品","作品一 #测试","播放量","105","点赞量","5","评论量","1","分享量","0",
    "账号总览","近期作品","播放量","播放量","54","主页访问量","8","作品点赞","2","作品分享","0","作品评论","4","净增粉丝","-2"];
  const parse=(rows:string[])=>parseHomepage("抖音",rows.join("\n"));
  const first=parse(lines)!;
  assert.equal(parse([...lines,"未读私信","4"])?.unread,4);
  assert.equal(parse([...lines,"私信未读数：0"])?.unread,0);
  assert.equal(parse([...lines,"消息通知","51"])?.unread,undefined);
  assert.equal(first.nickname,lines[0]);
  assert.equal(first.weekly?.views,54);
  assert.equal(first.weekly?.netFans,-2);
  assert.equal(first.latest?.views,105);
  assert.equal(parse(["扫码登录",...lines]),undefined);
  assert.equal(parse([...lines,"抖音号：example"]),undefined);
  assert.equal(parse(["标题","抖音号：test"]),undefined);
  assert.equal(await syncHomepage(slot,"",async()=>first),true);
  assert.equal(studioProfile(slot)?.handle,"test-new");
  assert.equal(getPlan(slot,plan.id),null);
  const revision=record(slot)!.revision;
  await syncHomepage(slot,"",async()=>({...first,nickname:"更新昵称"}));
  assert.equal(record(slot)!.revision,revision);
  assert.equal(studioProfile(slot)?.nickname,"更新昵称");
  await syncHomepage(slot,"",async()=>({handle:original.handle,nickname:"原昵称"}));
  assert.equal(getPlan(slot,plan.id)?.plan.id,plan.id);
  assert.equal(studioProfile(slot)?.weekly,undefined);
  assert.equal(await syncHomepage(slot,"",async()=>{
    await updateConnection(slot,{action:"reset",revision:record(slot)!.revision});
    return first;
  }),false);
  assert.equal(studioProfile(slot),null);
});

test("扫码切换前保留当前账号，取消后忽略迟到的登录，重复首页按账号合并",async()=>{
  const {parseWindows,syncHomepage}=await import("../lib/studio-sync.ts");
  const slot="sun-douyin";
  const before=record(slot)!;
  const old=await updateConnection(slot,{action:"switch",revision:before.revision,handle:"account-old",verified:true});
  const pages=["昵称","抖音号：","account-next","关注","10","粉丝","12","获赞","70"].join("\n");
  const candidate=parseWindows("抖音",pages+"\x1e"+pages);
  assert.equal(candidate?.handle,"account-next");
  assert.throws(()=>parseWindows("抖音",pages+"\x1e"+pages.replace("account-next","other")),/不同账号/);
  const launched:string[]=[];
  const launch=async(_account:ReturnType<typeof slotOf>,profile:string)=>{launched.push(profile)};
  const begin=()=>updateConnection(slot,{action:"begin",revision:old.revision},"",launch);
  const first=await begin();
  assert.equal(first.handle,"account-old");
  assert.notEqual(launched[0],before.profile);
  await updateConnection(slot,{action:"resume",revision:old.revision,ticket:first.ticket},"",launch);
  assert.equal(launched[1],launched[0]);
  await updateConnection(slot,{action:"cancel",revision:old.revision,ticket:first.ticket});
  await assert.rejects(syncHomepage(slot,"",async()=>candidate,first.ticket),/过期/);
  assert.equal(record(slot)?.profile,before.profile);
  const second=await begin();
  await syncHomepage(slot,"",async()=>candidate,second.ticket);
  assert.equal(record(slot)?.profile,launched[2]);
  assert.equal(record(slot)?.handle,"account-next");
});

test("小红书创作服务平台兼容账号卡片、分行 ID 和零数据，隔离冲突窗口",async()=>{
  const {parseHomepage,parseWindows}=await import("../lib/studio-sync.ts");
  const card=["创作服务平台","测试老师","发布笔记","首页","笔记管理","收起侧边栏","测试老师",
    "0","获赞与收藏","小红书账号: red-test","还没有简介"].join("\n");
  const page=card+"\n"+["笔记数据总览","统计周期 12-30 至 01-05","近7日","近30日",
    "曝光数","1,234","环比","-","观看数","0","点赞数","0","评论数","0","收藏数","0",
    "分享数","0","净涨粉","-1","主页访客","0","创作话题","观看数","789"].join("\n");
  const parse=(text:string)=>parseHomepage("小红书",text);
  const info=parseWindows("小红书",["扫码登录",card,"",page].join("\x1e"))!;
  assert.equal(info.nickname,"测试老师");
  assert.equal(info.handle,"red-test");
  assert.equal(info.weekly?.views,0);
  assert.equal(info.weekly?.netFans,-1);
  assert.equal(info.weekly?.exposure,1234);
  assert.equal(info.weekly?.saves,0);
  assert.equal(Date.parse(info.weekly!.to)-Date.parse(info.weekly!.from),6*86400000);
  assert.equal(parse("笔记作者\n小红书号：\nred-test")?.nickname,"笔记作者");
  assert.equal(parse(card)?.weekly,undefined);
  assert.equal(parse(card.replace("测试老师","其他账号")),undefined);
  assert.equal(parse("0\n获赞与收藏\n小红书账号: red-test"),undefined);
  assert.equal(parse(page.replace("01-05","01-06"))?.weekly,undefined);
  assert.throws(()=>parseWindows("小红书",card+"\x1e"+page.replace("red-test","red-other")),/不同账号/);
  assert.ok(visibleIdentity(card,"red-test"));
  assert.ok(!visibleIdentity(card,"red"));
});

test("仅接受内置上传，上传前拒绝无效封面",async()=>{
  const {handoffInput}=await import("../lib/publish-extras.ts");
  const slot="sun-douyin",plan=testClip(slot);
  const op={action:"preview",id:plan.id,version:1,revision:connection(slot).revision};
    let opened=0;
    const open=async()=>{opened++;return {isClosed:()=>false,url:()=>composerURL("抖音")} as import("playwright-core").Page};
    await assert.rejects(handoff(slot,{...op,engine:"external"},"",open));
    assert.equal(opened,0);
    const preview=await handoff(slot,{...op,engine:"builtin"},"",open);
    const transfer={action:"transfer",id:plan.id,version:1,key:preview.key,confirmed:true};
    const form=new FormData();
    form.set("meta",JSON.stringify(transfer));
    form.set("3x4",new File(["test"],"cover.png"));
    const parsed=await handoffInput(new Request("http://localhost/",{method:"POST",body:form,headers:{"Content-Length":"600"}}));
    assert.equal(parsed.covers["3x4"].name,"cover.png");
    await assert.rejects(handoff(slot,parsed),/JPG 或 PNG/);
});

test("手动登记、报表、自动识别遵循同一账号格式，平台验证独立于登记",async()=>{
  const {syncHomepage}=await import("../lib/studio-sync.ts");
  const slot="yang-wechat",revision=connection(slot).revision;
  const op={action:"switch",verified:true,revision};
  for(const handle of ["测试昵称 张三","https://example.org","---"]){
    await assert.rejects(updateConnection(slot,{...op,handle}),/首页/);
    assert.throws(()=>parseReport(columns.join(",")+"\n视频号,"+handle+",作者,2026-01-01,,题目,,,,,",slotOf(slot)),/首页/);
  }
  const result=await updateConnection(slot,{...op,handle:"wx-hello"});
  assert.equal(result.identified,false);
  await syncHomepage(slot,"",async()=>({handle:"wx-hello",nickname:"作者"}));
  assert.equal(connection(slot).identified,true);
  await updateConnection(slot,{...op,revision:result.revision,handle:"wx-next"});
  assert.equal(connection(slot).identified,false);
});

test("过期登录不返回预览凭证，预览后跳登录页也不会开始上传",async()=>{
  const slot="sun-douyin",p=testClip(slot);
  const base={id:p.id,version:p.version},revision=connection(slot).revision;
  let url="https://creator.douyin.com/login";
  const open=async()=>({isClosed:()=>false,url:()=>url} as import("playwright-core").Page);
  const preview=()=>handoff(slot,{...base,action:"preview",revision},"",open);
  await assert.rejects(preview(),/登录已失效/);
  url=composerURL("抖音");
  const {key}=await preview();
  url="https://creator.douyin.com/login";
  await assert.rejects(handoff(slot,{...base,action:"transfer",key,confirmed:true}),/登录已失效/);
  assert.ok(!dispatchList(slot).some(j=>j.id===p.id));
});

test("新平台可补投，改名不重发，移除后仅手动恢复，换号后记录隔离",async()=>{
  const {addFromInbox}=await import("../lib/inbox.ts");
  const cfg=readRules(),a=slotOf("yang-red");
  cfg.yang.channels=["抖音"];
  await configure(cfg);
  video("杨老师","独立.mp4");
  await scan(T+80000);await scan(T+100000);
  cfg.yang.channels.push("小红书");
  await configure(cfg);
  video("杨老师","改名.mp4","独立.mp4");
  await scan(T+110000);await scan(T+130000);
  const plans=()=>listPlans(a.id).filter(p=>["独立","改名"].includes(p.title));
  assert.equal(plans().length,1);
  assert.equal(listPlans("yang-douyin").filter(p=>["独立","改名"].includes(p.title)).length,1);
  removePlan(a.id,plans()[0].id,1);
  await scan(T+150000);
  assert.equal(plans().length,0);
  const state=scanState(a);
  const item=state.items.find(p=>p.name==="独立.mp4")!;
  assert.equal(item.status,"已移除");
  const add=()=>addFromInbox(a,item.name,item.digest,state.revision);
  await add();
  await assert.rejects(add(),/相同/);
  assert.equal(plans().length,1);
  await updateConnection(a.id,{action:"confirm",revision:state.revision,handle:"old-yang",verified:true});
  await updateConnection(a.id,{action:"switch",revision:connection(a.id).revision,handle:"new-yang",verified:true});
  await assert.rejects(add(),/变化/);
  assert.equal(plans().length,0);
  await addFromInbox(a,item.name,item.digest,connection(a.id).revision);
  assert.equal(plans().length,1);
});

test("拒绝空文件、伪装视频、截断、音频及扩展名不匹配",async()=>{
  const {validateVideo}=await import("../lib/video.ts");
  const path=join(dir,"clip");
  for(const bytes of [Buffer.alloc(0),Buffer.from("0000ftypisom-fake"),movie("test").subarray(0,-1),Buffer.from(movie("test").toString("latin1").replace("vide","soun"),"latin1")]){
    writeFileSync(path,bytes);
    await assert.rejects(validateVideo(path,"test.mp4"),/损坏/);
  }
  writeFileSync(path,movie("test"));
  await validateVideo(path,"test.mov");
  await assert.rejects(validateVideo(path,"test.webm"),/损坏/);
});

test("孙老师两个新账号默认不接收成片，独立绑定、投递、去重和读取日报",async()=>{
  const cfg=readRules();
  const slots=["sun-red-2","sun-douyin-2"];
  for(const slot of slots){
    assert.equal(listPlans(slot).length,0);
    const first=slot.slice(0,-2);
    assert.notEqual(record(slot)?.profile,record(first)?.profile);
    assert.notEqual(daily(slot).csv,daily(first).csv);
    assert.match(daily(slot).csv,/2号\.csv$/);
    const revision=connection(slot).revision;
    const handle=connection(first).handle;
    assert.ok(handle);
    await assert.rejects(updateConnection(slot,{action:"confirm",verified:true,revision,handle}),/此账号已在/);
    await updateConnection(slot,{action:"confirm",verified:true,revision,handle:"second-"+slot});
    assert.equal(connection(first).handle,handle);
  }
  await assert.rejects(configure({...cfg,xu:{...cfg.xu,channels:["小红书2号"]}}));
  cfg.sun.channels=["小红书2号","抖音2号","抖音"];
  cfg.sun.enabled=true;
  await configure(cfg);
  video("孙老师","双账号.mp4");
  await scan(T+200000);await scan(T+220000);
  video("孙老师","重复投递.mp4","双账号.mp4");
  await scan(T+230000);await scan(T+250000);
  const copies=(slot:string)=>listPlans(slot).filter(p=>["双账号","重复投递"].includes(p.title));
  for(const slot of [...slots,"sun-douyin"])assert.equal(copies(slot).length,1);
  for(const slot of ["sun-red","sun-wechat","xu-red","yang-red"])assert.equal(copies(slot).length,0);
  removePlan(slots[0],copies(slots[0])[0].id,1);
  assert.equal(copies(slots[1]).length,1);
});

test("团队数据按账号独立展示未读私信，空值、冲突与人工校正",async()=>{
  const {teamData,recordInbox}=await import("../lib/team-data.ts");
  const account=slotOf("xu-red");
  const input=columns.join(",")+",未读私信\n小红书,123,作者,2026-12-01,10:00,第一条,12,0,2,0,1,7\n小红书,123,作者,2026-12-02,11:00,第二条,13,1,1,1,1,7";
  assert.throws(()=>parseReport(input.slice(0,-1)+"4",account),/私信/);
  const sample=parseReport(input,account);
  assert.equal(sample.unread,7);
  const id="yang-wechat",db=database();
  const old=connection(id);
  const handle=old.handle||old.expected;
  assert.throws(()=>recordInbox(id,{handle:"wrong",revision:"outdated",unread:6}),/变化/);
  const listing=teamData(null);
  assert.equal(listing.length,11);
  if(handle){
    recordInbox(id,{handle,revision:old.revision,unread:3});
    assert.equal(teamData(null).find(r=>r.slot===id)?.badge?.value,3);
    assert.deepEqual(teamData(null).filter(r=>r.slot!==id),listing.filter(r=>r.slot!==id));
    db.prepare("DELETE FROM inbox_counts WHERE slot=? AND handle=?").run(id,handle);
  }
});
test("封面保存在计划内，编辑保留、错误替换回滚、删除清理",async()=>{
  const {savedCover,getPlan}=await import("../lib/desktop-store.ts");
  const id=randomUUID(),slot="sun-red-2";
  const image="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const plan={id,title:"封面测试",date:"2099-01-01",time:"08:00",body:"测试正文",timed:true};
  commitPlan(slot,{...plan,coverChanges:{"3x4":image}});
  assert.equal(getPlan(slot,id)?.plan.timed,true);
  assert.equal(savedCover("sun-red",id,"3x4"),undefined);
  assert.equal(savedCover(slot,id,"3x4")?.mime,"image/png");
  assert.throws(()=>commitPlan(slot,{...plan,version:1,coverChanges:{"3x4":null,"4x3":image}}),/竖封面/);
  assert.ok(savedCover(slot,id,"3x4"));
  commitPlan(slot,{...plan,version:1,title:"改名"});
  assert.deepEqual(getPlan(slot,id)?.plan.coverKeys,["3x4"]);
  removePlan(slot,id,2);
  assert.equal(savedCover(slot,id,"3x4"),undefined);
});

test("周一统计按北京时间跨年，合并多渠道线索，周报隔离和审阅保护",async()=>{
  const {monday,progress}=await import("../lib/week-model.ts");
  const {weeklyReport,saveWeekly}=await import("../lib/weekly.ts");
  const {exportWeek}=await import("../lib/weekly-export.ts");
  assert.equal(monday(Date.parse("2027-01-03T15:59:59Z")),"2026-12-28");
  assert.equal(monday(Date.parse("2027-01-03T16:00:00Z")),"2027-01-04");
  assert.throws(()=>weeklyReport("2025-01-07"),/周一/);
  const w=weeklyReport("2025-01-06");
  assert.deepEqual([w.from,w.to,w.rows.length],["2024-12-30","2025-01-05",11]);
  const {slot,version,data}=w.rows[0];
  const d={...data,name:"测试作者",posts:1,views:300,likes:7,fans:2,messages:1,comments:2};
  d.leads.push({id:crypto.randomUUID(),source:"评论和私信",status:"待确认",alias:"同学甲",note:""});
  const req={slot,version,monday:w.monday,data:d,verified:true};
  assert.throws(()=>saveWeekly(req),/条线索/);
  d.leads[0].status="已加微信";
  assert.throws(()=>saveWeekly(req),/其余互动/);
  d.reviewed=true;
  assert.equal(progress(d).added,1);
  saveWeekly(req);
  assert.throws(()=>saveWeekly(req),/已更新/);
  assert.throws(()=>saveWeekly({...req,data:{...d,leads:[...d.leads,...d.leads]}}),/合并/);
  const saved=weeklyReport(w.monday);
  assert.equal(saved.rows[0].verified,true);
  assert.equal(weeklyReport("2025-01-13").rows[0].data.leads.length,0);
  assert.match(exportWeek(saved).name,/草稿/);
  for(const r of saved.rows.slice(1))saveWeekly({...req,slot:r.slot,version:r.version,data:{...d,leads:[]}});
  const file=exportWeek(weeklyReport(w.monday));
  assert.equal(file.name,"数据统计2025年1月6日.xlsx");
  assert.equal(file.bytes.readUInt32LE(),0x04034b50);
});

test("周报只带入同账号同周期的数据，不混淆未读、净增或累计量",async()=>{
  const {weeklyReport}=await import("../lib/weekly.ts");
  const db=database(),slot="sun-douyin-2",handle="test001";
  db.exec("SAVEPOINT weekly_sample");
  try{
    db.prepare("INSERT OR REPLACE INTO connections VALUES(?,?,?,?,?)").run(slot,"weekly-sample",handle,"","abc");
    db.prepare("INSERT OR REPLACE INTO studio_profiles VALUES(?,?,?)").run(slot,handle,JSON.stringify({handle,nickname:"示例",unread:10,
      weekly:{from:"2025-02-03",to:"2025-02-09",views:600,likes:7,comments:5,netFans:3}}));
    db.prepare("INSERT OR REPLACE INTO reports VALUES(?,?,?)").run(slot,handle,JSON.stringify({handle,works:[
      {date:"2025-02-09",title:"本周视频",views:90},{date:"2025-01-01",title:"过往视频",views:720}]}));
    const row=(day:string)=>weeklyReport(day).rows.find(r=>r.slot===slot)!;
    const r=row("2025-02-10"),d=r.data;
    assert.deepEqual([d.views,d.likes,d.comments,d.fans,d.messages,d.posts],[600,7,5,null,null,1]);
    assert.deepEqual(r.works.map(w=>w.title),["本周视频"]);
    assert.equal(row("2025-02-17").data.views,null);
    assert.equal(row("2025-02-10").version,r.version);
    db.prepare("UPDATE connections SET handle='different' WHERE slot=?").run(slot);
    assert.equal(row("2025-02-10").owner,handle);
  }finally{db.exec("ROLLBACK TO weekly_sample; RELEASE weekly_sample")}
});

test("本机错过周一，启动补齐各周的 11 个账号且不重复",async()=>{
  const {monday,plusDays}=await import("../lib/week-model.ts");
  const {startWeekly}=await import("../lib/weekly.ts");
  const db=database(),today=monday();
  db.prepare("INSERT OR REPLACE INTO configuration VALUES(2,?)").run(plusDays(today,-21));
  startWeekly();startWeekly();
  const weeks=db.prepare("SELECT monday,COUNT(*) AS total FROM weekly_stats WHERE monday>=? GROUP BY monday ORDER BY monday").all(plusDays(today,-14));
  assert.deepEqual(weeks.map(r=>[r.monday,r.total]),[-14,-7,0].map(offset=>[plusDays(today,offset),11]));
  assert.equal(db.prepare("SELECT data FROM configuration WHERE id=2").get()?.data,today);
});

test("监控只比较同来源同作品，跨日缺口留空，周报按发布日期归类",async()=>{
  const {trend}=await import("../lib/monitor.ts");
  const {weeklyReport}=await import("../lib/weekly.ts");
  const days=trend([10,14,22,50].map((views,i)=>({views,day:"2025-03-0"+(2+i),work:i===3?"b":"a",source:i>=2?"csv":"studio",comments:i})),"2025-03-03","2025-03-09");
  assert.deepEqual(days.map(d=>d.views),[4,null,null,null,null,null,null]);
  const slot="yang-wechat",db=database();
  db.prepare("INSERT INTO work_dates VALUES(?,?,?,?)").run(slot,"studio","test","2025-03-03");
  db.prepare("INSERT INTO returns_daily VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(slot,"studio","2025-03-11","test","测试标题",20,2,3,0,0,"2025-03-11T12:00:00Z");
  assert.equal(weeklyReport("2025-03-10").rows.find(r=>r.slot===slot)?.works[0]?.views,20);
  assert.equal(weeklyReport("2025-03-17").rows.find(r=>r.slot===slot)?.works.length,0);
});

test("回收站与归档保留状态、版本、视频防重，禁止还原同一视频的第二个待发布计划",async()=>{
  const {relocatePlan,hiddenPlans,duplicate,slotOf}=await import("../lib/desktop-store.ts");
  const db=database(),slot=slotOf("xu-wechat").id;
  const revision=String(db.prepare("SELECT revision FROM connections WHERE slot=?").get(slot)?.revision??"");
  const create=()=>({id:randomUUID(),title:"归档演练",filename:"试验.mp4",date:"2030-10-01",time:"11:11",body:""});
  for(const state of ["","ready","manual","sent","sending"]){
    const plan=create(),id=plan.id,media=randomUUID(),digest=randomUUID();
    commitPlan(slot,plan,media,digest);
    if(state)db.prepare("INSERT INTO dispatches VALUES(?,?,1,'',0,?,'')").run(slot,id,state);
    assert.throws(()=>relocatePlan(slot,id,1,state,"changed","remove"),/切换/);
    if(state==="sending"){
      assert.throws(()=>relocatePlan(slot,id,1,state,revision,"remove"),/状态/);
      continue;
    }
    relocatePlan(slot,id,1,state,revision,"remove");
    assert.equal(getPlan(slot,id),null);
    assert.ok(hiddenPlans(slot).some(p=>p.id===id&&p.version===2));
    assert.throws(()=>relocatePlan(slot,id,1,state,revision,"restore"),/变化/);
    if(state==="manual"||state==="sent"){
      assert.equal(duplicate(slot,digest)?.id,id);
      assert.throws(()=>relocatePlan(slot,id,2,state,revision,"purge"),/状态/);
    }else{
      const other=create();
      commitPlan(slot,other,randomUUID(),digest);
      assert.throws(()=>relocatePlan(slot,id,2,state,revision,"restore"),/同一视频/);
      removePlan(slot,other.id,1);
    }
    relocatePlan(slot,id,2,state,revision,"restore");
    assert.equal(getPlan(slot,id)?.plan.version,3);
    assert.equal(getPlan(slot,id)?.media,media);
    assert.equal(dispatchList(slot).find(j=>j.id===id)?.state??"",state);
    if(!state){
      relocatePlan(slot,id,3,state,revision,"remove");
      assert.equal(relocatePlan(slot,id,4,state,revision,"purge"),media);
      assert.ok(!hiddenPlans(slot).some(p=>p.id===id));
    }
  }
});

test("区间统计按北京时间识别相对发布时间及跨年短日期",()=>{
  const now=Date.parse("2025-01-01T00:20:00+08:00");
  const day=(text:string)=>normalizeCard("小红书",{title:"12-30 10:00",text:"12-30 10:00\n"+text,stats:["100","10","2","1","0"],labels:[],url:""},now)?.work.date;
  assert.equal(day("今天 00:10"),"2025-01-01");
  assert.equal(day("发布于 昨天 17:00"),"2024-12-31");
  assert.equal(day("1小时前"),"2024-12-31");
  assert.equal(day("12-31 15:20"),"2024-12-31");
});
test("区间抓取独立保存单日、整周复用并区分累计播放与可比作品",async()=>{
  const {reportKey,weeklyView,saveWeekly}=await import("../lib/weekly.ts");
  const {exportWeek}=await import("../lib/weekly-export.ts");
  const key=reportKey("2025-04-30","2025-05-01"),single=reportKey("2025-05-01","2025-05-01");
  assert.equal(reportKey("2025-04-28","2025-05-04"),"2025-05-05");
  for(const [a,b] of [["2025-04-31","2025-05-01"],["2025-05-02","2025-05-01"],["2025-02-01","2999-01-01"]])assert.throws(()=>reportKey(a,b));
  const db=database(),slot="yang-wechat";
  const row=(k:string)=>weeklyView(k,null).rows.find(r=>r.slot===slot)!;
  for(const [day,views] of [["2025-04-29",45],["2025-05-01",61]] as const)
    db.prepare("INSERT INTO returns_daily VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(slot,"studio",day,"old","旧作品",views,2,3,0,0,day+"T12:00:00Z");
  db.prepare("INSERT INTO work_dates VALUES(?,?,?,?)").run(slot,"studio","new","2025-04-30");
  db.prepare("INSERT INTO returns_daily VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(slot,"studio","2025-05-01","new","新作品",99,2,3,0,0,"2025-05-01T12:00:00Z");
  const r=row(key);
  assert.equal(r.capture?.delta?.views,16);
  assert.equal(r.capture?.works[0].views,99);
  assert.equal(r.data.views,null);
  assert.equal(row(single).capture?.works.length,0);
  saveWeekly({slot,monday:key,version:r.version,data:{...r.data,views:120},verified:false});
  assert.equal(row(key).data.views,120);
  assert.equal(row(single).data.views,null);
  assert.match(exportWeek(weeklyView(key,null)).name,/2025-04-30至2025-05-01/);
});

test("后台日表只汇总完整日期，空白、累计和重复日期不混入统计",async()=>{
  const {accountDays,storeDays,dayTotals}=await import("../lib/studio-days.ts");
  const head=["日期","播放量","点赞数","评论量"],one=["2025/5/1","1,020","5","—"],two=["2025-05-02","0","3","0"];
  assert.deepEqual(accountDays([[head,one,one]]),[]);
  assert.deepEqual(accountDays([[["日期","累计播放量"],["2025-05-01","100"]]]),[]);
  const rows=accountDays([[head,one,two]]);
  storeDays("yang-wechat","test",rows);
  const totals=dayTotals("yang-wechat","test","2025-05-01","2025-05-02");
  assert.deepEqual([totals?.views,totals?.likes,totals?.comments],[1020,8,null]);
  assert.equal(dayTotals("yang-wechat","test","2025-05-01","2025-05-03"),undefined);
  assert.equal(dayTotals("yang-wechat","other","2025-05-01","2025-05-02"),undefined);
});

test("标题检查按平台区分过短和过长，不截断正文或数字",async()=>{
  const {titleCheck}=await import("../lib/plan-check.ts");
  const title="去新加坡留学前，先要知道的几个阶段.";
  assert.equal(titleCheck(title,"视频号").suggestion,"去新加坡留学前先要知道的几个阶段");
  assert.equal(titleCheck(title,"小红书").issue,"");
  assert.match(titleCheck("留学","视频号").issue,/还差 4 字/);
  assert.equal(titleCheck("英语成绩6.5分如何申请国外的本科院校","视频号").suggestion,"");
  assert.match(titleCheck("2月28日 (1)","视频号").issue,/括号/);
  assert.equal(titleCheck("2月28日 (1)","视频号").suggestion,"2月28日 1");
  assert.equal(titleCheck("2月28日 (1)","抖音").issue,"");
  assert.equal(titleCheck("🎓".repeat(30),"抖音").issue,"");
  assert.match(titleCheck("🎓".repeat(31),"抖音").issue,/超出 1 字/);
});

test("抖音按作品区间和粉丝截止日分别取数，不把指数或净增当总量",async()=>{
  const {parseCenter}=await import("../lib/douyin-center.ts");
  const data=parseCenter(["粉丝指数","149","作品数据","统计周期：2026-12-21 至 2026-12-27","投稿量","0","总播放量","37","总点赞量","0","总评论量","0",
    "粉丝数据","统计周期：2026-12-22 至 2026-12-28","总粉丝量","148","粉丝净增","1"].join("\n"));
  assert.deepEqual(data.audience,{fans:148,asOf:"2026-12-28"});
  assert.deepEqual(data.period,{from:"2026-12-21",to:"2026-12-27",posts:0,views:37,likes:0,comments:0});
  assert.equal(parseCenter("粉丝指数\n149").audience,undefined);
  const card={title:"作品",text:"作品\n2026年12月03日 23:22\n播放\n836",labels:["播放\n836","点赞\n10"],stats:[],url:""};
  assert.equal(normalizeCard("抖音",card)?.work.views,836);
  assert.equal(normalizeCard("抖音",{...card,text:card.text.replace("836","-"),labels:[]})?.work.views,null);
});

test("监控自定日期含首尾，作品累计与区间播放分开，禁止倒序",async()=>{
  const {monitor}=await import("../lib/monitor.ts");
  const slot="yang-wechat",range={from:"2025-03-03",to:"2025-03-03"};
  const db=database();
  db.prepare("INSERT OR REPLACE INTO work_dates VALUES(?,?,?,?)").run(slot,"studio","test",range.from);
  db.prepare("INSERT OR REPLACE INTO returns_daily VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(slot,"studio","2025-03-11","test","测试标题",20,2,3,0,0,"2025-03-11T12:00:00Z");
  const d=monitor(slot,1,null,range);
  assert.equal(d.days.length,1);
  assert.equal(d.workViews,20);
  assert.ok(d.stats.views==null);
  assert.equal(monitor(slot,1,null,{...range,to:"2025-03-15"}).days.length,13);
  assert.throws(()=>monitor(slot,1,null,{...range,to:"2025-03-02"}),/起止日期/);
});

test("新账号识别读取卡片真实昵称及粉丝，零和缺失分别保留",async()=>{
  const {parseHomepage}=await import("../lib/studio-sync.ts");
  const wx=parseHomepage("视频号",["视频号 · 助手","新作者","申请认证","视频号ID:","wx_new","视频0","关注者12"].join("\n"));
  assert.equal(wx?.nickname,"新作者");
  assert.equal(wx?.videoCount,0);
  assert.equal(wx?.fans,12);
  const red=parseHomepage("小红书",["创作服务平台","新作者","收起侧边栏","新作者","8","关注数","0","粉丝数","33","获赞与收藏","小红书账号: red_new"].join("\n"));
  assert.equal(red?.fans,0);
  assert.equal(parseHomepage("视频号","作者\n视频号ID: wx_new")?.fans,undefined);
});

test("视频号非空作品与每日数据分开解析，日表去重，忽略累计播放列",async()=>{
  const {channelsDays}=await import("../lib/studio-days.ts");
  const result=normalizeCard("视频号",{text:"测试视频\n2026年12月01日 10:00\n播放\n1,205\n点赞\n7\n评论\n4",title:"测试视频",stats:[],labels:[],url:""});
  assert.equal(result?.work.views,1205);
  assert.equal(result?.work.comments,4);
  const head=["时间","播放","","","评论","分享","关注"],row=["2026/12/01","106","2","1","3","0","0"];
  assert.deepEqual(channelsDays([[head,row]]),[{day:"2026-12-01",views:106,likes:null,comments:3}]);
  assert.deepEqual(channelsDays([[head,row,row]]),[]);
  assert.deepEqual(channelsDays([[["时间","累计播放","评论","关注"],row]]),[]);
});

import assert from "node:assert/strict";
import test from "node:test";
import {joinCaption,parseTopics,splitCaption} from "../lib/topics.ts";
import {trainTopics} from "../lib/topic-model.ts";

test("话题去重并兼容旧文案，正文中的井号不改动",()=>{
  assert.deepEqual(parseTopics(" #升学，＃志愿填报#升学、ABC abc"),["升学","志愿填报","ABC"]);
  const old="正文 #保留 介绍\r\n#甲#乙\n#丙";
  assert.deepEqual(splitCaption(old),{body:"正文 #保留 介绍",topics:["甲","乙","丙"]});
  assert.equal(joinCaption(old,["乙","丁"]),"正文 #保留 介绍\n#甲 #乙 #丙 #丁");
  assert.equal(joinCaption("",["升学"]),"#升学");
  assert.equal(joinCaption("正文",[]),"正文");
});

test("本地话题分类使用标题与当前账号示例，空标题不补标签",()=>{
  const match=trainTopics([]);
  assert.deepEqual(match(""),[]);
  assert.ok(match("高考400多分为什么选择了马诺").includes("马诺"));
  assert.ok(match("马来西亚本科申请攻略").includes("马来西亚留学"));
  assert.ok(!match("马来西亚本科申请攻略").includes("马诺"));
  assert.ok(match("2027中外合办报名时间").includes("中外合作办学"));
  assert.ok(match("高考志愿怎么填").includes("志愿填报"));
  const custom=trainTopics([{title:"星光讲堂",body:"简介\n#每周问答"}]);
  assert.ok(custom("星光讲堂第二集").includes("每周问答"));
  assert.ok(!match("星光讲堂第二集").includes("每周问答"));
});
import { createStore, generate, approve, revise, deliver, draftsFor, DomainError, type DraftInput } from "../lib/content.ts";
import { accounts, platforms, teachers, rangeDates, postsInRange, reviewEvidence } from "../lib/accounts.ts";

const input: DraftInput = { teacherId: "sun", accountId: "sun-douyin", projectId: "malaysia", intakeYear: 2027, type: "script", brief: "" };

test("有效事实与两个账号自己的范文共同决定稿件", () => {
  const store = createStore();
  const a = generate(store, "sun", input).draft;
  const b = generate(store, "yang", { ...input, teacherId: "yang", accountId: "yang-red" }).draft;
  assert.deepEqual(a.revisions[0].claims, b.revisions[0].claims);
  assert.notEqual(a.revisions[0].hook, b.revisions[0].hook);
  assert.notEqual(a.revisions[0].styleSource, b.revisions[0].styleSource);
  assert.ok(a.revisions[0].claims.length >= 2);
});

test("过期事实不会进入稿件，缺依据的稿件不能审批", () => {
  const store = createStore();
  const { draft } = generate(store, "sun", { ...input, intakeYear: 2026 });
  const [revision] = draft.revisions;
  assert.deepEqual(revision.claims, []);
  assert.match(revision.warnings.join(" "), /过期/);
  assert.throws(() => approve(store, "sun", draft.id, revision.id), /核验/);
});

test("无资料年份可生成待核验草稿", () => {
  const store = createStore();
  const { draft } = generate(store, "sun", { ...input, projectId: "pathway", intakeYear: 2028 });
  assert.deepEqual(draft.revisions[0].claims, []);
  assert.match(draft.revisions[0].warnings.join(" "), /缺少/);
});

test("推送按稿件版本幂等，正文修改后须重新审核", () => {
  const store = createStore();
  const { draft } = generate(store, "sun", input);
  const original = draft.revisions[0];
  assert.throws(() => deliver(store, "sun", draft.id, original.id), /审核/);
  approve(store, "sun", draft.id, original.id);
  const first = deliver(store, "sun", draft.id, original.id);
  assert.deepEqual(first, deliver(store, "sun", draft.id, original.id));
  assert.equal(Object.keys(store.receipts).length, 1);
  const next = revise(store, "sun", draft.id, original.id, { title: original.title, body: original.body + "\n补充一个问题。" });
  assert.throws(() => deliver(store, "sun", draft.id, next.id), /审核/);
  assert.throws(() => approve(store, "sun", draft.id, original.id), /最新版本/);
  approve(store, "sun", draft.id, next.id);
  assert.notEqual(first.id, deliver(store, "sun", draft.id, next.id).id);
});

test("跨账号访问无法生成、审批、修改，也看不到私有稿件", () => {
  const store = createStore();
  const { draft } = generate(store, "sun", input);
  const id = draft.revisions[0].id;
  const forbidden = (e: unknown) => e instanceof DomainError && e.status === 403;
  assert.deepEqual(draftsFor(store, "yang"), []);
  assert.throws(() => generate(store, "yang", input), forbidden);
  assert.throws(() => approve(store, "yang", draft.id, id), forbidden);
  assert.throws(() => revise(store, "yang", draft.id, id, { title: "越权", body: "越权" }), forbidden);
  assert.throws(() => deliver(store, "yang", draft.id, id), forbidden);
});

test("北京演示日期、账号筛选和同龄期依据使用相同范围", () => {
  const dates = rangeDates("7", "", "");
  assert.deepEqual(dates, { from: "2026-12-01", to: "2026-12-07" });
  assert.deepEqual(rangeDates("custom", "bad", "2026-12-05"), dates);
  const posts = postsInRange("sun-douyin", dates);
  assert.equal(posts.length, 7);
  assert.equal(postsInRange("xu-red", dates).length, 0);
  const result = reviewEvidence(posts[4], posts);
  assert.equal(result.samples.length, 4);
  assert.equal(result.median, 8650);
  assert.equal(reviewEvidence(posts[0], posts).median, null);
});

test("孙老师五个账号、徐老师和杨老师各三个，试点前全部待授权", () => {
  assert.deepEqual(teachers.map((teacher) => teacher.name), ["孙老师", "徐老师", "杨老师"]);
  for (const teacher of teachers) {
    const assigned = accounts.filter((account) => account.teacherId === teacher.id);
    assert.deepEqual(assigned.map((account) => account.platform).sort(), (teacher.id==="sun"?[...platforms,"抖音","小红书"]:[...platforms]).sort());
    assert.ok(assigned.every((account) => account.status === "待授权"));
  }
});

test("徐老师可使用自己的演示账号，其他老师仍无法访问其稿件", () => {
  const store = createStore();
  const { draft } = generate(store, "xu", { ...input, teacherId: "xu", accountId: "xu-douyin" });
  assert.match(draft.revisions[0].styleSource, /徐老师/);
  assert.throws(() => approve(store, "sun", draft.id, draft.revisions[0].id), /账号权限/);
});


import { publicProfile, verifyProfile, verifyReport, verifySnapshot } from "../lib/douyin-snapshot.ts";
test("真实抖音与模拟样本隔离，拒绝账号不一致及无效计数", () => {
  const identity = {accountId:"sun-douyin", douyinId:"test_id", nickname:"测试", capturedAt:"2026-12-14T12:00:00+08:00"};
  const profile = publicProfile.parse({...identity, source:"public-profile", shareUrl:"https://v.douyin.com/test/", profileUrl:"https://www.douyin.com/user/test", likes:0, followers:0, works:1, following:0});
  const report = {...identity, source:"creator-center", works:[{title:"测试",date:"2026-12-01",views:null, likes:0, comments:0, shares:null, saves:null}]};
  assert.throws(() => verifyProfile("wrong",profile), /不一致/);
  assert.equal(verifyReport(profile, report).works[0].views,null);
  assert.throws(() => verifyReport(profile, {...report,douyinId:"another"}), /不一致/);
  assert.throws(() => publicProfile.parse({...profile, followers:-1}));
  assert.throws(() => publicProfile.parse({...profile, profileUrl:"https://example.org/user/test"}));
});

test("一次性导入分别核对作品、排期和受限记录，保留空值和负增长", () => {
  const identity = {accountId:"sun-douyin",douyinId:"fixture",nickname:"测试",capturedAt:"2026-12-14T12:00:00+08:00",source:"creator-center"};
  const profile = {...identity,likes:0,followers:null,fanIndex:5,following:2,works:3};
  const row = {date:"2026-12-01",time:"19:00",title:"示例"};
  const weekly = {from:"2026-12-07",to:"2026-12-13",views:1,visits:1,likes:0,comments:0,shares:0,netFans:-1,changes:[0,1,0,0,0,-2]};
  const report = {...identity, weekly, works:[{...row,views:null,likes:0,comments:0,shares:null,saves:null}],
    restricted:[{...row,title:"另一条同时间作品"}],scheduled:[{...row,date:"2026-12-15"}]};
  const verify = (updates = {}) => verifySnapshot("fixture",{profile,report:{...report,...updates}});
  const data = verify();
  const second={profile:{...profile,accountId:"sun-douyin-2"},report:{...report,accountId:"sun-douyin-2"}};
  assert.equal(verifySnapshot("fixture",second,"sun-douyin-2").profile.accountId,"sun-douyin-2");
  assert.throws(()=>verifySnapshot("fixture",second),/不一致/);
  assert.throws(()=>verifySnapshot("fixture",{...second,report},"sun-douyin-2"),/不一致/);
  assert.equal(data.profile.followers,null);
  assert.equal(data.report.weekly?.netFans,-1);
  assert.equal(data.report.works[0].views,null);
  assert.throws(()=>verify({restricted:[row]}),/重复/);
  assert.throws(()=>verify({weekly:{...weekly,to:"2026-12-14"}}));
  assert.throws(()=>verify({scheduled:[...report.scheduled,{...row,title:"新增"}]}),/超过/);
  assert.throws(()=>verify({douyinId:"other"}),/不一致/);
});

test("拒绝仅凭 AI 或相同标题搬运历史话题",()=>{
  const match=trainTopics(["未来AI私有化部署","ai能不能写文案"].map(title=>({title,body:"#未来 #ai #私有"})));
  assert.deepEqual(match("ai能不能写文案"),["AI写作","文案创作","人工智能"]);
  assert.deepEqual(match("ＡＩ能不能剪视频"),["AI剪辑","视频剪辑","人工智能"]);
  assert.deepEqual(match("怎么做","用DeepSeek写口播文案\n#未来"),["AI写作","DeepSeek","文案创作","口播"]);
  for(const title of ["今天聊聊这个","email怎么设置","3月18日 (1)"])assert.deepEqual(match(title),[]);
});

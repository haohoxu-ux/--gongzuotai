import { expect, test } from "@playwright/test";

test("轨道图例、快捷账号中心和每日数据切换", async ({page}) => {
  await page.setViewportSize({width: 690, height: 900});
  await page.goto("/demo");
  await page.getByRole("button", {name:"筛选徐老师"}).click();
  await expect(page.getByLabel("老师筛选")).toHaveValue("xu");
  await expect(page.getByRole("region",{name:"团队指标"})).toContainText("—");
  await page.getByText("清除筛选").click();
  await page.keyboard.press("Control+k");
  const picker = page.getByRole("dialog");
  await expect(picker).toBeVisible();
  await picker.getByLabel("查找账号").fill("孙老师 抖音");
  await picker.getByText("私信与线索").click();
  await expect(picker.getByRole("link")).toHaveCount(2);
  await picker.getByRole("link",{name:/抖音 1 号/}).click();
  await page.getByRole("link",{name:"查看演示样本"}).click();
  await expect(page.getByLabel("每日新增私信").getByRole("listitem")).toHaveCount(3);
  await page.getByRole("button",{name:"已确认添加"}).click();
  await expect(page.getByLabel("每日确认添加")).toBeVisible();
  await page.screenshot({path:"test-results/inbox.png"});
  await page.getByRole("link",{name:"发布计划"}).click();
  await expect(page.getByText("待发布", {exact:false}).first()).toBeVisible();
  await page.screenshot({path:"test-results/plan.png"});
  await page.getByRole("link",{name:/国际本科怎么选/}).click();
  await expect(page.getByRole("heading",{name:"国际本科怎么选"})).toBeVisible();
  await page.getByRole("button",{name:"查看最高播放"}).click();
  await expect(page.getByRole("button",{name:"查看最高播放"})).toHaveAttribute("aria-pressed","true");
});

test("从任务写稿、保存修订、载入旧版和搜索", async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto("/accounts/sun-douyin/publish?demo=1");
  await page.getByRole("link",{name:"去写稿"}).first().click();
  await expect(page.getByLabel(/创作重点/)).toHaveValue("升学规划内容");
  await page.getByRole("button",{name:/家长收藏清单/}).click();
  await expect(page.getByLabel("内容类型")).toHaveValue("note");
  await page.getByRole("button",{name:"生成稿件"}).click();
  const title = page.getByLabel("标题",{exact:true});
  await expect(title).toBeVisible();
  const previous = await title.inputValue();
  await title.fill("新版本试稿");
  await page.getByRole("button",{name:"保存新版本"}).click();
  await page.getByText(/历史版本 ·/).click();
  await page.locator(".versions details summary").click();
  await page.getByRole("button",{name:"载入编辑区"}).click();
  await expect(title).toHaveValue(previous);
  await expect(page.getByRole("button",{name:"审核通过"})).toBeDisabled();
  await page.getByLabel("搜索稿件").fill("没有匹配");
  await expect(page.getByText("没有匹配的稿件")).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
  await page.screenshot({path:"test-results/revision.png",fullPage:true});
});


test("复盘指标紧凑，手机自定义日期与账号中心保持在屏幕内", async ({page}) => {
  await page.setViewportSize({width: 1366, height: 768});
  await page.goto("/accounts/sun-douyin/review?demo=1");
  const stats = page.getByRole("region", {name:"账号指标"});
  await expect(stats).toBeVisible();
  expect((await stats.boundingBox())!.height).toBeLessThan(120);
  await page.screenshot({path:"test-results/desk-review.png",fullPage:true});
  await page.setViewportSize({width: 360, height: 800});
  await page.getByLabel("统计周期").selectOption("custom");
  await page.getByLabel("开始日期").fill("2026-12-01");
  await page.getByLabel("结束日期").fill("2026-12-07");
  await expect(page.getByRole("region",{name:"作品太阳系"})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);
  await page.getByRole("button",{name:/账号中心/}).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("link",{name:"返回团队总览"}).click();
  await expect(page.getByLabel("统计周期")).toHaveValue("custom");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);
});


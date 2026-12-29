import {test,expect} from "@playwright/test";
test("区间抓取单日、跨月、失败隔离、指定账号及导出",async({page})=>{
  await page.setViewportSize({width:963,height:909});
  const requests:string[]=[];
  await page.route("**/api/local/weekly?from=*",async route=>{
    const result=await (await route.fetch()).json();
    for(const [i,row] of result.rows.entries())row.capture.revision=i<2?"test":"";
    if(requests.length){
      result.rows[1].capture.works=[{date:result.from,title:"测试作品",views:345,likes:5,comments:2}];
      result.rows[1].capture.period={views:100,likes:3,comments:1};
      Object.assign(result.rows[1].data,result.rows[1].capture.period,{posts:1});
    }
    await route.fulfill({json:result});
  });
  await page.route("**/api/local/*?daily&*",async route=>{
    requests.push(route.request().url());
    await route.fulfill(requests.length===1?{status:400,json:{error:"请重新登录"}}:{json:{notice:"已读取后台"}});
  });
  await page.goto("/team?account=sun-red");
  await page.getByRole("button",{name:"每周统计"}).click();
  const from=page.getByLabel("开始日期"),to=page.getByLabel("结束日期");
  const grab=page.getByRole("button",{name:"抓取数据"});
  await page.getByRole("button",{name:"今天",exact:true}).click();
  await expect(grab).toBeEnabled();
  await expect(from).toHaveValue(await to.inputValue());
  await from.fill("2025-04-30");
  await to.fill("2025-04-29");
  await expect(grab).toBeDisabled();
  await to.fill("2025-05-01");
  await expect(grab).toBeEnabled();
  expect(requests).toHaveLength(0);
  await grab.click();
  await expect(page.locator(".capture-feedback")).toContainText("成功 1 / 2");
  await expect(page.locator(".range-captures")).toContainText("请重新登录");
  await expect(page.locator(".range-captures")).toContainText("345");
  expect(requests[1]).toContain("?daily&from=2025-04-30&to=2025-05-01");
  await page.screenshot({path:".local/qa-week.png"});
  await page.getByLabel("抓取账号").selectOption({index:2});
  await grab.click();
  await expect(page.locator(".capture-feedback")).toContainText("成功 1 / 1");
  expect(requests).toHaveLength(3);
  const download=page.waitForEvent("download");
  await page.locator(".week-tools a").click();
  expect((await download).suggestedFilename()).toContain("2025-04-30至2025-05-01");
  await page.setViewportSize({width:390,height:850});
  await page.screenshot({path:".local/qa-week-mobile.png"});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
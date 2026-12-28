import { expect, test } from "@playwright/test";

test("键盘预览、账号深链接、作品三处联动及筛选恢复", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/demo");
  await expect(page.getByRole("region", { name: "团队账号太阳系" }).getByRole("button", { name: /待授权/ })).toHaveCount(11);
  const pilot = page.getByRole("region", { name: /抖音接入试点/ });
  await expect(pilot.getByRole("link", { name: "查看接入状态" })).toHaveAttribute("href", "/accounts/sun-douyin/review");
  await page.screenshot({ path: "test-results/overview.png" });
  await page.getByLabel("平台筛选").selectOption("抖音");
  await expect(page.getByRole("button", { name: /孙老师.*抖音/ })).toHaveCount(2);
  const account = page.getByRole("button", { name: /孙老师.*抖音 1 号/ });
  await account.focus();
  await expect(page.getByTestId("account-preview")).toContainText("孙老师");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/accounts\/sun-douyin\/review/);
  await page.getByRole("link", {name:"查看演示样本"}).click();
  const post = page.getByRole("button", { name: "时间线作品：国际本科怎么选" });
  await post.click();
  await expect(page.getByRole("heading", { name: "国际本科怎么选", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "趋势" }).click();
  await expect(page.getByRole("button", { name: "趋势作品：国际本科怎么选" })).toHaveAttribute("aria-pressed", "true");
  await expect(post).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(post).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "趋势" }).click();
  await page.getByRole("button", { name: /趋势作品：做留学预算/ }).click();
  await expect(page.getByRole("heading", { name: "做留学预算要算哪些费用", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /时间线作品：做留学预算/ })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(1440);
  await page.screenshot({ path: "test-results/review.png" });
  await page.getByRole("link", { name: "返回团队总览" }).click();
  await expect(page.getByLabel("平台筛选")).toHaveValue("抖音");
});

test("窄屏可查全部账号，无数据账号有明确提示，页面无横向溢出", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo");
  await page.getByRole("button", { name: "列表", exact: true }).click();
  await expect(page.getByTestId("account-list").getByRole("link")).toHaveCount(11);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.screenshot({ path: "test-results/mobile-overview.png" });
  await page.getByLabel("搜索账号").fill("徐老师");
  await expect(page.getByTestId("account-list").getByRole("link")).toHaveCount(3);
  await page.getByTestId("account-list").getByRole("link", { name: /徐老师.*小红书/ }).click();
  await expect(page.getByText("这个账号暂无可复盘作品")).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.screenshot({ path: "test-results/mobile.png" });
});

test("生成、事实出处、审批、推送重试和服务端权限", async ({ page }) => {
  await page.goto("/content");
  await page.getByRole("button", { name: "生成稿件" }).click();
  await expect(page.getByText("模拟飞书 · 马来西亚本科申请流程")).toBeVisible();
  await page.getByRole("button", { name: "审核通过" }).click();
  await expect(page.getByText("已审核", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "模拟飞书推送" }).click();
  const receipt = page.getByTestId("receipt");
  await expect(receipt).toContainText("mock-");
  const previous = await receipt.locator("code").innerText();
  await Promise.all([
    page.waitForResponse((response) => response.url().endsWith("/deliver") && response.ok()),
    page.getByRole("button", { name: "模拟飞书推送" }).click(),
  ]);
  await expect(receipt.locator("code")).toHaveText(previous);
  const draftId = await page.getByTestId("draft-editor").getAttribute("data-draft-id");
  const saved = await page.request.get("/api/drafts/" + draftId);
  const { draft } = await saved.json();
  const current = draft.revisions.at(-1);
  const concurrent = await Promise.all([1, 2].map(() => page.request.post("/api/drafts/" + draftId + "/deliver", { data: { revisionId: current.id } })));
  const results = await Promise.all(concurrent.map((response) => response.json()));
  expect(results[0].receipt.id).toBe(results[1].receipt.id);
  expect(previous).toContain(results[0].receipt.id);
  await page.screenshot({ path: "test-results/content.png" });
  await page.reload();
  await page.getByRole("button", { name: /马来西亚本科申请，从哪里开始/ }).click();
  await expect(page.getByTestId("receipt")).toContainText(results[0].receipt.id);
  // 徐老师在本套件没有创建文案，杨老师则可能已有驾驶舱测试保存的稿件。
  await page.getByLabel("试用身份").selectOption("xu");
  await expect(page.getByText("当前身份还没有稿件")).toBeVisible();
  await page.getByLabel("试用身份").selectOption("yang");
  await expect(page.getByRole("combobox",{name:"账号",exact:true})).toHaveValue("yang-red");
  await expect(page.getByRole("button",{name:/马来西亚本科申请，从哪里开始/})).toHaveCount(0);
  const denied = await page.request.get("/api/drafts/" + draftId);
  expect(denied.status()).toBe(403);
  await page.getByLabel("招生年份").selectOption("2026");
  await page.getByRole("button", { name: "生成稿件" }).click();
  await expect(page.getByText("缺少该项目和年份的有效已审事实，请补充资料后重新生成。")).toBeVisible();
  await expect(page.getByRole("button", { name: "审核通过" })).toBeDisabled();
});


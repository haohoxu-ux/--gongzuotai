import { expect, test } from "@playwright/test";

test("每位老师的全部账号固定在一圈，筛选后仍沿原轨道", async ({ page }) => {
  const hydrationErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && /hydrat/i.test(message.text())) hydrationErrors.push(message.text());
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/demo");
  const stage = page.getByRole("region", { name: "团队账号太阳系" });
  const owners = ["孙老师", "徐老师", "杨老师"];
  for (const [ring, owner] of owners.entries()) {
    const planets = stage.getByRole("button", { name: new RegExp("^" + owner) });
    await expect(planets).toHaveCount(ring===0?5:3);
    for (const planet of await planets.all()) await expect(planet).toHaveAttribute("data-orbit-ring", String(ring));
  }
  const sun = stage.getByRole("button", { name: /孙老师.*抖音 1 号/ });
  await page.screenshot({ path: "test-results/three-orbits.png" });
  const position = await sun.getAttribute("style");
  await page.getByLabel("老师筛选").selectOption("sun");
  await expect(stage.getByRole("button")).toHaveCount(5);
  await expect(sun).toHaveAttribute("style", position!);
  await sun.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("尚未绑定账号")).toBeVisible();
  await expect(page.getByRole("link", {name:"打开抖音创作者中心"})).toHaveAttribute("href","https://creator.douyin.com/");
  await expect(page.getByTestId("post-timeline")).toHaveCount(0);
  await page.getByRole("link", {name:"查看演示样本"}).click();
  await expect(page.getByText("账号待授权，当前显示演示样本。")).toBeVisible();
  expect(hydrationErrors).toEqual([]);
});

test("账号星球公转、暂停、滚轮和拖动", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/demo");
  const stage = page.getByRole("region", { name: "团队账号太阳系" });
  const account = stage.getByRole("button", { name: /孙老师.*抖音 1 号/ });
  await expect(account).toBeVisible();
  const location = () => account.evaluate((element) => (element as HTMLElement).style.left);
  const initial = await location();
  await expect.poll(location).not.toBe(initial);
  await page.getByRole("button", { name: "暂停公转" }).click();
  await expect(page.getByRole("button", { name: "开始公转" })).toBeVisible();
  const paused = await location();
  await stage.hover({ position: { x: 12, y: 110 } });
  await page.mouse.wheel(0, 180);
  await expect.poll(location).not.toBe(paused);
  const afterWheel = await location();
  const bounds = (await stage.boundingBox())!;
  await page.mouse.move(bounds.x + 12, bounds.y + 66);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 132, bounds.y + 66, { steps: 5 });
  await page.mouse.up();
  await expect.poll(location).not.toBe(afterWheel);
  await expect(page).toHaveURL(/\/demo$/);
  const target = (await account.boundingBox())!;
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2 - 74, target.y + target.height / 2 + 15, { steps: 5 });
  await page.mouse.up();
  await expect(page).toHaveURL(/\/demo$/);
  await page.screenshot({ path: "test-results/solar-overview.png" });
});

test("作品星球与详情、时间线联动，趋势仍可选，时间线可滚动", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/accounts/sun-douyin/review?period=30&demo=1");
  const stage = page.getByRole("region", { name: "作品太阳系" });
  const work = stage.getByRole("button", { name: "作品星球：国际本科怎么选" });
  await work.focus();
  await page.keyboard.press("Enter");
  const timelineButton = page.getByRole("button", { name: "时间线作品：国际本科怎么选" });
  await expect(work).toHaveAttribute("aria-pressed", "true");
  await expect(timelineButton).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: "国际本科怎么选", exact: true })).toBeVisible();
  await expect(page).toHaveURL(/post=sun-douyin-2026-12-05/);
  await page.screenshot({ path: "test-results/solar-review.png" });
  const track = page.getByTestId("post-timeline");
  const right = await track.evaluate((element) => element.scrollLeft);
  await page.getByRole("button", { name: "向前滚动时间线" }).click();
  await expect.poll(async () => track.evaluate((element) => element.scrollLeft)).toBeLessThan(right);
  await page.getByRole("button", { name: "趋势" }).click();
  await expect(page.getByRole("button", { name: "趋势作品：国际本科怎么选" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "太阳系" }).click();
  await expect(work).toHaveAttribute("aria-pressed", "true");
});

test("减少动态效果时保持静止，键盘可切角度，手机可进入太阳系", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo");
  const stage = page.getByRole("region", { name: "团队账号太阳系" });
  const account = stage.getByRole("button", { name: /孙老师.*抖音 1 号/ });
  await expect(page.getByRole("button", { name: "开始公转" })).toBeDisabled();
  const location = () => account.evaluate((element) => (element as HTMLElement).style.left);
  await expect.poll(location).not.toBe("");
  const initial = await location();
  await stage.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(location).not.toBe(initial);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.screenshot({ path: "test-results/solar-mobile.png" });
});


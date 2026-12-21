const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const { mkdirSync } = require("node:fs");
const dir = process.env.WF_SHOTS || "tmp/layout";
const base = process.env.TEST_URL || "http://127.0.0.1:3082";
mkdirSync(dir, { recursive: true });
(async () => {
  const browser = await chromium.launch({ channel: "msedge" });
  const p = await browser.newPage({
    viewport: { width: 1440, height: 940 },
    locale: "zh-CN",
  });
  const errors = [];
  p.on("pageerror", (err) => errors.push(err.message));
  p.setDefaultTimeout(4500);
  const btn = (name) => p.getByRole("button", { name, exact: true });
  const shot = async (name) => {
    await p.waitForTimeout(530);
    await p.screenshot({ path: dir + "/" + name + ".png" });
  };
  const layout = async () =>
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
      p.url() + " overflow at " + p.viewportSize().width,
    );
  try {
    await p.route("**/api/workbench/weather*", (r) =>
      r.fulfill({ json: { locationKey: "sample" } }),
    );
    await p.route("**/api/workbench/assistant*", (r) => r.abort());
    await p.goto(base);
    await p.waitForSelector(".outfit-grid");
    await shot("desktop");
    await p.setViewportSize({ width: 1366, height: 768 });
    await shot("laptop");
    const footer = await p.locator(".look-footer").boundingBox();
    assert(footer.y + footer.height <= 768, "main actions below laptop fold");
    for (const width of [1440, 1024, 880, 768, 701, 640, 390, 360, 320]) {
      await p.setViewportSize({ width, height: 844 });
      await layout();
      if ([768, 390, 320].includes(width)) await shot("home-" + width);
    }
    await p.setViewportSize({ width: 390, height: 844 });
    assert.equal(await p.locator(".today-page input").count(), 1);
    const composer = p.getByLabel("输入穿搭需求");
    await composer.fill("明天和朋友吃饭");
    const gridY = async () => (await p.locator(".outfit-grid").boundingBox()).y;
    const top = await gridY();
    await btn("锁定黑色皮质乐福鞋").click();
    await p.locator(".outfit-grid .garment-card").first().waitFor();
    await p.waitForTimeout(550);
    assert(Math.abs((await gridY()) - top) < 2, "grid jumped on lock");
    await p.evaluate(() => {
      window.incoming = [];
      document.addEventListener("animationstart", (e) => {
        if (e.animationName === "piece-in")
          window.incoming.push(e.target.innerText);
      });
    });
    const before = await p.locator(".outfit-grid strong").allInnerTexts();
    await btn("只换上装").click();
    await shot("swap");
    assert(Math.abs((await gridY()) - top) < 2, "grid jumped on swap");
    const after = await p.locator(".outfit-grid strong").allInnerTexts();
    assert.equal(after.filter((s, i) => s !== before[i]).length, 1);
    assert.equal(await p.evaluate(() => window.incoming.length), 1);
    await btn("撤销").click();
    assert.deepEqual(
      await p.locator(".outfit-grid strong").allInnerTexts(),
      before,
    );
    assert.equal(await composer.inputValue(), "明天和朋友吃饭");
    await composer.clear();
    await btn("更多").click();
    await shot("tools");
    await p.keyboard.press("Escape");
    await p.locator(".sky-toggle").click();
    await shot("forecast");
    await btn("更换地点").click();
    await p.keyboard.press("Escape");
    await btn("新对话").click();
    let release;
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    await p.route("**/api/workbench/assistant", async (route) => {
      await pending;
      await route.abort();
    });
    await composer.fill("明天约会穿什么");
    await btn("发送穿搭问题").click();
    await btn("使用本地建议").waitFor();
    await btn("撤销").click();
    release();
    await p.locator(".consult .thinking-dots").waitFor({ state: "detached" });
    assert.deepEqual(
      await p.locator(".outfit-grid strong").allInnerTexts(),
      before,
    );
    await p.emulateMedia({ reducedMotion: "reduce" });
    await p.waitForTimeout(380);
    await p.evaluate(() => (window.incoming = []));
    await btn("只换上装").click();
    await p.waitForTimeout(400);
    assert.equal(await p.evaluate(() => window.incoming.length), 0);
    for (const [label, name] of [
      ["我的衣橱", "wardrobe"],
      ["日程计划", "schedule"],
      ["待购清单", "wishlist"],
      ["穿搭偏好", "settings"],
    ]) {
      await p.getByRole("link", { name: label, exact: true }).click();
      await p.waitForTimeout(200);
      await layout();
      await shot(name);
      for (const width of [320, 390, 768, 1024, 1440]) {
        await p.setViewportSize({ width, height: 844 });
        await layout();
        if (name === "settings")
          assert(
            await p
              .locator(".preference-panel h2")
              .evaluateAll((nodes) => nodes.every((n) => n.offsetWidth >= 88)),
          );
        if (name === "wardrobe")
          assert(
            await p
              .locator(".wardrobe-fit")
              .evaluateAll((nodes) =>
                nodes.every(
                  (n) =>
                    n.scrollWidth <= n.clientWidth + 1 && n.offsetHeight <= 48,
                ),
              ),
          );
      }
      await p.setViewportSize({ width: 390, height: 844 });
    }
    assert.deepEqual(errors, []);
    console.log(
      "Layout, keyboard dismissal, single-piece motion, undo and reduced motion passed.",
    );
  } catch (e) {
    await shot("failure");
    console.log(errors);
    throw e;
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

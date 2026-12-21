// Browser contract for the explicit add-one entry. Uses an isolated guest and synthetic model replies.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const dir = process.env.WF_SHOTS;
const base = process.env.TEST_URL || "http://127.0.0.1:3082";
(async () => {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
  });
  try {
    const p = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
      locale: "zh-CN",
      reducedMotion: "reduce",
    });
    p.setDefaultTimeout(12000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    const btn = (name) => p.getByRole("button", { name, exact: true });
    const panel = p.locator(".offers");
    const cards = panel.locator(".offer-cards article");
    const input = p.getByLabel("描述加一件的穿搭需求");
    const wait = async () => {
      await cards.first().waitFor();
      await p.waitForTimeout(280);
    };
    const shot = async (name) => {
      if (dir) {
        fs.mkdirSync(dir, { recursive: true });
        await panel.screenshot({ path: dir + "/" + name + ".png" });
      }
    };
    const send = async (message) => {
      await input.fill(message);
      await btn("推荐搭配").click();
    };
    const names = () =>
      cards
        .locator("a.text-button")
        .evaluateAll((els) => els.map((e) => e.href));
    const checkLayout = async () =>
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        String(p.viewportSize().width),
      );
    let model = "offline",
      release,
      active,
      requests = 0;
    const gate = new Promise((r) => (release = r));
    await p.route("**/api/workbench/weather*", (r) =>
      r.fulfill({ json: { locationKey: "test" } }),
    );
    await p.route("**/api/workbench/assistant", async (r) => {
      const data = r.request().postDataJSON();
      requests++;
      active = data;
      if (model === "offline") return r.abort();
      if (model === "slow") await gate;
      await r.fulfill({
        json: {
          source: "shuai",
          plan: {
            category: "上装",
            kind: "衬衫",
            occasion: "日常通勤",
            reason: "推荐衬衫与西裤搭配。",
            tip: "把衣角收进腰头。",
          },
        },
      });
    });
    await p.goto(base);
    await p.waitForTimeout(600);
    await btn("衣橱加一件").click();
    await wait();
    assert.equal(requests, 0);
    await send("下周面试，想买件外套，预算300元");
    await p.getByText("本地搭配建议").waitFor();
    await wait();
    assert.equal(active.mode, "shop");
    assert.equal(active.shopping.budget, 300);
    assert(
      !JSON.stringify(active).match(
        /image|data:|https?:|sourceUrl|measurements/,
      ),
    );
    assert.equal(await p.getByLabel("预算上限（元）").inputValue(), "300");
    assert.equal(await cards.count(), 3);
    await shot("shop-desktop");
    const first = await names();
    const seen = new Set(first);
    for (const n of [2, 3]) {
      await btn("换一批").click();
      await wait();
      assert.match(
        await panel.locator(".batch-controls").innerText(),
        new RegExp("第 " + n + " 批"),
      );
      for (const url of await names()) {
        assert(!seen.has(url));
        seen.add(url);
      }
      for (const price of await cards.locator(".offer-price").allTextContents())
        assert(Number(price.match(/¥([\d.]+)/)[1]) <= 300);
    }
    assert.equal(requests, 1);
    await btn("上一批").click();
    await wait();
    await btn("上一批").click();
    await wait();
    assert.deepEqual(await names(), first);
    await cards.first().getByRole("button", { name: "用我的衣服试搭" }).click();
    await panel.locator(".look-option").first().waitFor();
    await p.waitForTimeout(280);
    if (dir)
      await panel
        .locator(".offer-preview")
        .screenshot({ path: dir + "/outfit-trial.png" });
    await btn("返回对比其他商品 ↑").click();
    await btn("换一批").click();
    await wait();
    assert.equal(await panel.locator(".offer-preview").count(), 0);
    await send("想搭我的黑色西裤，换件衬衫，预算两百元");
    await wait();
    assert.equal(await p.getByLabel("预算上限（元）").inputValue(), "200");
    assert.equal(await panel.locator("select").first().inputValue(), "上装");
    await p.getByLabel("购物平台").selectOption("淘宝");
    await panel.locator(".search-stores a").first().waitFor();
    assert.equal(await panel.locator(".search-stores a").count(), 1);
    assert.equal(await cards.count(), 0);
    await p.getByLabel("购物平台").selectOption("");
    await wait();
    model = "online";
    await send("通勤推荐一件衬衫，预算300元");
    await p.getByText("AI 搭配建议", { exact: true }).waitFor();
    await wait();
    assert.match(await panel.locator(".shopping-plan").innerText(), /推荐衬衫/);
    model = "slow";
    await send("通勤想买衬衫");
    await panel.locator(".shopping-plan .thinking-dots").waitFor();
    await p.getByLabel("预算上限（元）").fill("180");
    release();
    await wait();
    assert.equal(await p.getByLabel("预算上限（元）").inputValue(), "180");
    assert.equal(await p.getByText("AI 搭配建议", { exact: true }).count(), 0);
    model = "offline";
    await send("周末出游，想买一双运动鞋，预算三百元");
    await wait();
    for (const width of [320, 360, 390, 768, 1024]) {
      await p.setViewportSize({ width, height: 880 });
      await p.waitForTimeout(180);
      await checkLayout();
      if (width === 390) {
        await p.setViewportSize({ width, height: 2100 });
        await shot("shop-mobile");
      }
    }
    await send("不要了，穿旧的");
    await panel.waitFor({ state: "detached" });
    assert.deepEqual(errors, []);
    console.log(
      "PASS: shopping brief, privacy, source switching, " +
        seen.size +
        " distinct links in 3 batches, undo page, trial, validated model reply, stale response, 5 widths.",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

// Fresh guest session. Simulated quote failure and isolated clipboard, no reports or checkout.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const { items } = require("../shared/brand-products.json");
const assert = require("node:assert/strict");
const { join } = require("node:path");
const base = process.env.TEST_URL || "http://127.0.0.1:3060";
const dir = process.env.WF_SHOTS;
(async () => {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  try {
    const p = await browser.newPage({
      viewport: { width: 1360, height: 950 },
      reducedMotion: "reduce",
      locale: "zh-CN",
    });
    p.setDefaultTimeout(12000);
    const errors = [];
    let queries = 0;
    const inputs = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.addInitScript(() =>
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: async (s) => (window.copy = s) },
      }),
    );
    await p.route(/\/api\/(?:workbench\/)?assistant/, (r) => r.abort());
    p.on("request", (r) => {
      if (r.url().includes("/offers?")) queries++;
      if (r.url().endsWith("/product")) inputs.push(r.postData());
    });
    const response = await p.goto(base + "/?test=1#today", {
      waitUntil: "domcontentloaded",
    });
    console.log("build", response.headers()["x-weatherfit-version"]);
    const button = (name) =>
      p.getByRole("button", { name, exact: true }).first();
    const nav = (name) =>
      p.getByRole("link", { name, exact: true }).first().click();
    const cards = p.locator(".offer-cards article");
    const ask = async (q) => {
      await p.getByLabel("输入穿搭需求").fill(q);
      await button("发送穿搭问题").click();
      await p.waitForTimeout(450);
    };
    await p.waitForTimeout(850);
    await button("下周面试，想买件外套，预算300元").click();
    await cards.first().waitFor();
    await p.locator(".source-switch").waitFor();
    await p.locator(".shop-search summary").click();
    await p.locator(".query-options button").nth(1).click();
    await button("复制关键词").click();
    const query = await p.evaluate(() => window.copy);
    assert.ok(query.includes("外套") || query.includes("西装"));
    assert.equal(await p.locator(".search-stores a").count(), 4);
    for (const link of await p.locator(".search-stores a").all())
      assert.ok(
        decodeURIComponent(await link.getAttribute("href")).includes(query),
      );
    console.log("query selection", query);
    if (dir) {
      await p.waitForTimeout(3600);
      await p
        .locator(".offers")
        .screenshot({ path: join(dir, "WeatherFit-2.8-Online.png") });
    }
    const store = p.getByRole("combobox", { name: /购物平台/ });
    await store.selectOption("淘宝");
    await p.locator(".search-stores a").first().waitFor();
    assert.equal(await cards.count(), 0);
    assert.equal(await p.locator(".search-stores a").count(), 1);
    assert.match(
      await p.locator(".search-stores a").first().innerText(),
      /淘宝/,
    );
    await store.selectOption("H&M");
    await p.getByLabel("预算上限（元）").fill("200");
    await cards.first().waitFor();
    const first = cards.first();
    assert.ok((await cards.allTextContents()).every((s) => s.includes("H&M")));
    for (const value of await cards.locator(".offer-price").allTextContents())
      assert.ok(Number(value.match(/¥(\d+(\.\d+)?)/)[1]) <= 200);
    const url = await first
      .locator("a.text-button")
      .first()
      .getAttribute("href");
    assert.ok(url.startsWith("https://www.hm.com.cn/"));
    await first.getByText("用我的衣服试搭").click();
    await button("选定这套并存入待购").click();
    await nav("待购清单");
    await p.getByRole("link", { name: "打开商品" }).first().waitFor();
    assert.equal(
      await p.locator(".wish-card a").first().getAttribute("href"),
      url,
    );
    console.log("brand + budget + outfit + wish", url);
    await button("导入商品链接").click();
    const dialog = p.getByRole("dialog");
    const field = dialog.getByPlaceholder("粘贴商品链接或分享文案");
    await field.fill("￥ABCDEF98765￥");
    await dialog.getByText("复制淘口令").click();
    assert.equal(await p.evaluate(() => window.copy), "￥ABCDEF98765￥");
    assert.ok(await button("加入待购").isDisabled());
    const other = items.find((o) => o.brand === "ZARA");
    await field.fill(
      "DEMO-PERSONAL 13811112222 " + url + " 另一款 " + other.url,
    );
    await dialog.locator("select").first().selectOption("1");
    await button("识别").click();
    await dialog.getByText(/已匹配在册/).waitFor();
    assert.equal(
      await dialog.getByPlaceholder("请输入单品名称").inputValue(),
      other.name,
    );
    await button("加入待购").click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await p.locator(".wish-card").count(), 2);
    assert.ok(
      !JSON.stringify(inputs).match(/PERSONAL|13811112222|ABCDEF98765/),
    );
    console.log("local-only code + multiple links + name + privacy OK");
    await nav("今日穿搭");
    await p.route(/\/offers\?/, (r) => r.abort());
    await ask("下周面试，不限平台，想买一件西装，预算三百元");
    await p
      .locator(".source-switch")
      .filter({ hasText: "已切换来源" })
      .waitFor();
    assert.ok((await cards.allTextContents()).every((s) => s.includes("ZARA")));
    await ask("不要了，穿旧的");
    assert.equal(await cards.count(), 0);
    const before = queries;
    await ask("今天就要出门，想买件外套，预算300元");
    assert.equal(await cards.count(), 0);
    await ask("下周面试想买西装，最晚周三送到");
    assert.equal(await cards.count(), 0);
    assert.equal(queries, before);
    await ask("下周想买H&M的开衫，预算一百元");
    assert.equal(await cards.count(), 0);
    await ask("下周想买H&M的开衫，预算两百元");
    await cards.first().waitFor();
    await p.setViewportSize({ width: 390, height: 844 });
    await p.waitForTimeout(500);
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    if (dir) {
      await p.setViewportSize({ width: 390, height: 2550 });
      await p.waitForTimeout(3500);
      await p
        .locator(".offers")
        .evaluate((e) =>
          e.scrollIntoView({ block: "center", behavior: "instant" }),
        );
      await p
        .locator(".offers")
        .screenshot({ path: join(dir, "WeatherFit-2.8-Mobile.png") });
    }
    assert.deepEqual(errors, []);
    console.log("fallback, refusal, urgent, delivery, 100/200, mobile OK");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

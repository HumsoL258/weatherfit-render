const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
async function verify(base) {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  try {
    const p = await browser.newPage({
      viewport: { width: 1300, height: 960 },
      locale: "zh-CN",
      reducedMotion: "reduce",
    });
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.setDefaultTimeout(50000);

    p.setDefaultTimeout(28000);
    await p.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: async (v) => (window.copiedSku = v) },
      });
    });
    let calls = 0;
    p.on("request", (r) => {
      if (r.url().includes("/offers?")) calls++;
    });
    await p.route(/\/api\/(?:workbench\/)?assistant(?:\?|$)/, (r) => r.abort());
    const response = await p.goto(base, { waitUntil: "load" });
    console.log("version", response.headers()["x-weatherfit-version"]);
    const btn = (name) => p.getByRole("button", { name, exact: true }).first();
    const nav = async (name) =>
      p.getByRole("link", { name, exact: true }).first().click();
    await p.waitForTimeout(700);
    await btn("灵感提问").click();
    await btn("下周面试，想买件外套，预算300元").click();
    const cards = p.locator(".offer-cards article");
    await cards.first().waitFor();
    console.log(
      "cards",
      await cards.count(),
      await cards.locator("h3").allTextContents(),
    );
    // This flow specifically exercises the JD SKU clipboard and return path.
    await p.getByRole("combobox", { name: /购物平台/ }).selectOption("京东");
    await cards.first().locator(".product-number code").waitFor();
    const name = await cards.first().locator("h3").innerText();
    await cards.first().locator("summary").click();
    console.log("details", await cards.first().locator("details").innerText());
    await cards.first().locator("summary").click();
    await btn("用我的衣服试搭").click();
    await p.locator(".look-option").nth(1).click();
    const selected = await p.locator(".look-option").nth(1).innerText();
    console.log("selected", selected);
    await btn("分享搭配").click();
    const share = await p.locator(".share-card").innerText();
    console.log("share", share);
    assert.ok(
      !share.includes("¥") && !share.includes("300") && !share.includes("京东"),
    );
    await p.keyboard.press("Escape");
    await p
      .locator(".offer-cards .product-photo img")
      .first()
      .evaluate((im) => im.decode());
    await p.waitForTimeout(450);
    await p.locator(".offers").screenshot({
      path: require("node:path").join(folder, "desktop.png"),
      animations: "disabled",
    });
    await btn("复制商品编号").click();
    const sku = await cards.first().locator(".product-number code").innerText();
    assert.match(sku, /^\d{10,15}$/);
    assert.equal(await p.evaluate(() => window.copiedSku), sku);
    console.log("copied", sku);
    await btn("选定这套并存入待购").click();
    await btn("已存入待购").waitFor();
    await nav("待购清单");
    await btn("复制商品编号").click();
    assert.equal(
      await p.locator(".wish-card .product-number code").innerText(),
      sku,
    );
    await btn("先试搭").click();
    const compare = await p.getByRole("dialog").innerText();
    assert.ok(compare.includes("浅蓝") || compare.includes("牛仔"));
    await p.keyboard.press("Escape");
    await btn("加入衣橱").click();
    await btn("确认加入衣橱").click();
    await nav("我的衣橱");
    await p
      .locator(".wardrobe-grid article")
      .filter({ hasText: name })
      .locator("button")
      .first()
      .click();
    await btn("退回待购").click();
    await btn("先试搭").waitFor();
    console.log("returned", await p.locator(".wish-card").innerText());
    await nav("今日穿搭");
    await btn("灵感提问").click();
    await btn("从一件常穿单品开始").click();
    await p
      .getByRole("dialog")
      .locator("select")
      .first()
      .selectOption("slacks");
    await btn("开始搭配").click();
    await btn("解锁深色直筒西裤").waitFor();
    console.log("locked trousers");
    const ask = async (msg) => {
      await p.getByLabel("输入穿搭需求").fill(msg);
      await btn("发送穿搭问题").click();
      await p.waitForTimeout(400);
    };
    await ask("下周面试，想买件外套，预算300元");
    await cards.first().waitFor();
    const prev = calls;
    for (let q of [
      "不要了，穿旧的",
      "今天就要出门，想买件外套，预算300元",
      "下周面试想买西装，最晚周三送到",
    ]) {
      await ask(q);
      assert.equal(await cards.count(), 0);
      assert.equal(calls, prev);
      console.log(q, "no quotes");
    }
    await ask("下周面试想买外套，预算一百块");
    await cards.first().waitFor();
    assert.equal(await cards.count(), 1);
    console.log(
      "budget",
      await cards.locator(".offer-price").allTextContents(),
    );
    await p.setViewportSize({ width: 390, height: 844 });
    await p.waitForTimeout(400);
    console.log(
      "mobile",
      await p.evaluate(() => [
        innerWidth,
        document.documentElement.scrollWidth,
      ]),
    );
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    await cards
      .first()
      .locator("img")
      .first()
      .evaluate((im) => im.decode());
    await cards
      .first()
      .screenshot({ path: require("node:path").join(folder, "mobile.png") });
    assert.deepEqual(errors, []);
    console.log("QA OK");
  } finally {
    await browser.close();
  }
}
const folder = require("node:fs").mkdtempSync(
  require("node:path").join(require("node:os").tmpdir(), "wf-ui-"),
);
console.log("Test images", folder);
verify("http://127.0.0.1:" + (Number(process.env.TEST_PORT) || 3060)).catch(
  (e) => {
    console.error(e);
    process.exitCode = 1;
  },
);

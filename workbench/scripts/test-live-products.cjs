const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.TEST_URL || "http://127.0.0.1:3082";
const real = process.env.LIVE_PRODUCTS === "1";
const catalog = require("../shared/brand-products.json").items;
const reviewed = require("../shared/offers.json").items;
const fixture = (i) => {
  const sku = String(9912345600 + i);
  return {
    id: "hm-" + sku,
    sku,
    category: "上装",
    kind: "针织衫",
    fit: "女",
    market: "H&M",
    color: "黑色",
    shop: "H&M 中国官网",
    price: 120 + i,
    url: "https://www.hm.com.cn/items/espier-detail?article_number=" + sku,
    image: "https://asset.hm.com.cn/media/catalog/product/test" + sku + ".jpg",
    checked: new Date().toISOString(),
    variant: "圆领 · 长袖",
    name: "圆领针织衫 " + i,
  };
};
async function run(p) {
  const errors = [],
    queries = [];
  let mode = "ok",
    delayed;
  p.setDefaultTimeout(22000);
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route("**/api/workbench/weather*", (r) =>
    r.fulfill({ json: { locationKey: "sample" } }),
  );
  await p.route("**/api/workbench/assistant", (r) =>
    r.fulfill({ json: { source: "rules" } }),
  );
  if (!real) {
    await p.route("**/api/workbench/offers?**", (r) => r.fulfill({ json: [] }));
    await p.route("**/api/workbench/shop-control*", (r) =>
      r.fulfill({
        json: {
          brands: catalog
            .filter((o) => !o.unavailable)
            .map((o) => ({ ...o, market: o.brand, shop: o.brand })),
          approved: [],
          blocked: [],
          pilot: 0,
          publicImages: true,
          disabled: false,
        },
      }),
    );
    await p.route(/^https:\/\//, (r) =>
      r.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
      }),
    );
  }
  await p.route("**/api/workbench/live-products?**", async (r) => {
    const params = new URL(r.request().url()).searchParams;
    queries.push(Object.fromEntries(params));
    if (real) return r.continue();
    const status = mode;
    const start = queries.length * 10;
    if (status === "delay")
      await new Promise((resolve) => {
        delayed = resolve;
      });
    const success = status === "ok" || status === "delay";
    const items = success
      ? Array.from({ length: 7 }, (_, i) => fixture(start + i))
      : [];
    const data = {
      items,
      checked: new Date().toISOString(),
      sources: ["H&M"],
      status: success ? "ok" : status,
      message: success
        ? ""
        : status === "empty"
          ? "没有核实到符合条件的商品。"
          : "商家页面暂时无法核实。",
    };
    await r.fulfill({ json: data }).catch(() => {});
  });
  if (!real) await p.clock.install();
  await p.goto(base + "/?test=1#today");
  const button = (name) => p.getByRole("button", { name, exact: true }).first();
  const online = p.locator('.offers[data-source="live"]');
  const panel = p.locator(".offers");
  const cards = panel.locator(".offer-cards article");
  const links = () =>
    cards
      .locator(".product-visit a")
      .evaluateAll((list) => list.map((a) => a.href));
  const ask = async (text) => {
    await p.getByLabel("输入穿搭需求").fill(text);
    await button("发送穿搭问题").click();
  };
  const clothes = () => p.locator(".outfit-grid strong").allTextContents();
  await p.locator(".outfit-grid").waitFor();
  await p.getByLabel("穿搭场景", { exact: true }).selectOption("正式会面");
  const before = await clothes();
  await ask("有没有什么好的黑色毛衣");
  await cards.first().waitFor();
  if (!real) await panel.locator(".batch-controls").getByText("换一批").click();
  const original = await links();
  assert.equal(queries.length, 0);
  await button("实时搜索").click();
  await online.locator("article").first().waitFor();
  assert.deepEqual(queries[0], {
    category: "上装",
    kind: "针织衫",
    color: "黑",
  });
  const first = await links();
  assert.ok(first.length && !first.some((url) => original.includes(url)));
  assert.match(await panel.locator(".chat-answer").textContent(), /联网找到/);
  if (real) {
    const known = [...catalog, ...reviewed].map((o) => o.sku);
    assert.ok(first.some((url) => !known.some((sku) => url.includes(sku))));
    await p.waitForFunction(() =>
      Array.from(document.querySelectorAll(".offer-cards article img")).some(
        (img) => img.naturalWidth > 120,
      ),
    );
    console.log(
      "Merchant results",
      await panel.locator(".live-search").innerText(),
      first,
    );
  }
  await panel
    .getByRole("button", { name: "用我的衣服试搭", exact: true })
    .first()
    .click();
  await panel.locator(".offer-preview").waitFor();
  assert.deepEqual(await clothes(), before);
  await panel.locator(".batch-controls").getByText("换一批").click();
  assert.ok(!(await links()).some((url) => first.includes(url)));
  assert.equal(queries.length, 1);
  await button("返回目录").click();
  await cards.first().waitFor();
  assert.deepEqual(await links(), original);
  await p.setViewportSize({ width: 390, height: 844 });
  await ask("实时搜索黑色毛衣");
  await online.locator("article").first().waitFor();
  const old = await links();
  await ask("只看女款，预算200元以内");
  await online.locator("article").first().waitFor();
  assert.deepEqual(queries.at(-1), {
    category: "上装",
    kind: "针织衫",
    color: "黑",
    fit: "女",
    budget: "200",
  });
  for (const card of await cards.all()) {
    assert.match(await card.innerText(), /女款 · 黑/);
    assert.ok(
      Number(
        (await card.locator(".offer-price").innerText()).match(/[\d.]+/)[0],
      ) <= 200,
    );
  }
  assert.ok(
    await p.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  );
  if (!real) {
    assert.notDeepEqual(old, await links());
    const prior = await links();
    await button("重新搜索").click();
    await online.waitFor();
    assert.notDeepEqual(prior, await links());
    mode = "delay";
    await ask("实时搜索");
    await button("取消搜索").waitFor();
    for (let tries = 0; !delayed && tries < 120; tries++)
      await p.waitForTimeout(25);
    assert.ok(delayed);
    await button("取消搜索").click();
    await cards.first().waitFor();
    const fallback = await links();
    delayed();
    await p.waitForTimeout(250);
    assert.deepEqual(await links(), fallback);
    for (const state of ["empty", "unavailable"]) {
      mode = state;
      await button(state === "empty" ? "实时搜索" : "重新搜索").click();
      await panel
        .locator(".live-search")
        .getByText(/下方为目录推荐/)
        .waitFor();
      assert.deepEqual(await links(), fallback);
      assert.equal(await panel.getAttribute("data-source"), "catalog");
    }
    mode = "ok";
    await button("重新搜索").click();
    await online.waitFor();
    await panel
      .getByRole("button", { name: "存入待购", exact: true })
      .first()
      .click();
    await panel
      .getByText("已存入待购", { exact: true })
      .first()
      .waitFor({ timeout: 4000 });
    const count = queries.length;
    await p.clock.fastForward(305000);
    await panel.getByText(/联网结果已超过/).waitFor({ timeout: 4000 });
    assert.equal(queries.length, count);
    await button("重新搜索").click();
    await online.waitFor();
    await p.getByLabel("预算上限（元）").first().fill("100");
    await button("实时搜索").waitFor();
    assert.equal(await panel.getAttribute("data-source"), "catalog");
  }
  assert.deepEqual(await clothes(), before);
  assert.deepEqual(errors, []);
  console.log(
    "PASS live search, product links, separate batches, try-on, structured follow-up, budget and responsive layout. Real=" +
      real,
  );
}
(async () => {
  const b = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
  });
  try {
    await run(
      await b.newPage({
        viewport: { width: 1320, height: 900 },
        locale: "zh-CN",
        reducedMotion: "reduce",
      }),
    );
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

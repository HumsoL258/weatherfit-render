// Standalone Edge guest. LIVE_PRODUCTS=1 checks the running catalogue and image CDNs.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const jd = require("../shared/offers.json").items;
const brands = require("../shared/brand-products.json").items;
const live = process.env.LIVE_PRODUCTS === "1";
const base = process.env.TEST_URL || "http://127.0.0.1:3082";

async function run(page) {
  const errors = [];
  const questions = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(16000);
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== new URL(base).origin) {
      if (req.resourceType() === "image")
        return live
          ? route.continue()
          : route.fulfill({
              contentType: "image/svg+xml",
              body: '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"/>',
            });
      return route.abort();
    }
    const send = (json) => route.fulfill({ json });
    if (url.pathname === "/api/workbench/weather") return send({ locationKey: "sample" });
    if (url.pathname === "/api/workbench/assistant") {
      const body = req.postDataJSON();
      questions.push(body);
      return send({
        source: "shuai",
        plan: {
          category: "上装",
          kind: "衬衫",
          occasion: "正式会面",
          reason: "换成浅蓝棉质衬衫。",
          tip: "搭配裤装。",
        },
      });
    }
    if (!live && url.pathname === "/api/workbench/shop-control")
      return send({
        disabled: false,
        approved: [],
        blocked: [],
        publicImages: true,
        pilot: 0,
        brands: brands
          .filter((o) => !o.unavailable)
          .map((o) => ({ ...o, market: o.brand, shop: o.brand + " 中国官网" })),
      });
    if (!live && url.pathname === "/api/workbench/offers")
      return send(
        jd
          .filter((o) => url.searchParams.getAll("id").includes(o.id))
          .map((o) => ({
            id: o.id,
            price: o.price,
            images: o.images,
            imageUse: "reference",
            checked: new Date().toISOString(),
          })),
      );
    return route.continue();
  });
  await page.goto(base + "/?test=1#today");
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const panel = page.locator('.offers[data-direct="true"]');
  const cards = panel.locator(".offer-cards article");
  const input = page.getByLabel("输入穿搭需求");
  const clothes = () => page.locator(".outfit-grid strong").allTextContents();
  await page.locator(".outfit-grid").waitFor();
  await page.getByLabel("穿搭场景", { exact: true }).selectOption("正式会面");
  const before = await clothes();
  async function ask(text) {
    await input.fill(text);
    await button("发送穿搭问题").click();
    await panel.locator(".chat-question").filter({ hasText: text }).waitFor();
    await panel.locator(".reply-text").waitFor();
    assert.deepEqual(await clothes(), before);
    assert(!/浅蓝棉质衬衫/.test(await panel.innerText()));
  }
  const links = () =>
    cards
      .locator(".product-visit a")
      .evaluateAll((items) => items.map((i) => i.href));
  const original = "有没有什么好的黑色毛衣";
  await ask(original);
  assert.match(await panel.locator(".chat-answer").innerText(), /黑色毛衣/);
  assert.equal(await cards.count(), 3);
  assert.equal(
    (await panel.boundingBox()).y <
      (await page.locator(".outfit-section").boundingBox()).y,
    true,
  );
  assert.equal(questions[0].mode, "shop");
  assert.equal(questions[0].shopping.kind, "针织衫");
  assert.equal(questions[0].shopping.color, "黑");
  const seen = new Set();
  let batches = 0;
  while (true) {
    batches++;
    const urls = await links();
    assert(urls.length);
    for (const [i, url] of urls.entries()) {
      assert(!seen.has(url), "duplicate link");
      seen.add(url);
      const item =
        jd.find(
          (o) => url === "https://item.m.jd.com/product/" + o.sku + ".html",
        ) || brands.find((o) => o.url === url);
      assert.equal(item?.kind, "针织衫", url);
      assert.match(item.color, /黑/);
      const card = cards.nth(i);
      assert.equal(await card.locator("h3").innerText(), item.name);
      assert.match(await card.locator(".offer-price").innerText(), /¥[\d.]+/);
      const image = card.locator(".product-photo img");
      if (live) await image.evaluate((el) => el.decode());
      const src = await image.getAttribute("src");
      assert(item.images?.includes(src) || item.image === src);
    }
    const next = panel.getByRole("button", { name: "换一批", exact: true });
    if (!(await next.count())) break;
    if (batches === 1) {
      await input.fill("换一批");
      await button("发送穿搭问题").click();
    } else await next.click();
    await panel
      .locator(".batch-controls")
      .filter({ hasText: "第 " + (batches + 1) + " 批" })
      .waitFor();
    assert(batches < 10);
  }
  assert(seen.size >= 4);
  await page.setViewportSize({ width: 390, height: 844 });
  await ask("只看女款，预算150元以内");
  assert((await cards.count()) > 0);
  for (const card of await cards.all()) {
    assert.match(await card.innerText(), /女款 · 黑色/);
    assert(
      Number(
        (await card.locator(".offer-price").innerText()).match(/[\d.]+/)[0],
      ) <= 150,
    );
  }
  await button("用我的衣服试搭").click();
  await panel.locator(".offer-preview").waitFor();
  assert.deepEqual(await clothes(), before);
  await ask("预算改成30元");
  assert.equal(await cards.count(), 0);
  assert.match(await panel.locator(".chat-answer").textContent(), /没有找到/);
  await panel.locator(".search-stores a").first().waitFor();
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  );
  await button("撤销").click();
  await cards.first().waitFor();
  assert.deepEqual(await clothes(), before);
  await input.fill("不买了，穿原来的衣服");
  await button("发送穿搭问题").click();
  await panel.waitFor({ state: "detached" });
  assert.deepEqual(errors, []);
  console.log(
    "PASS: direct product cards, " +
      seen.size +
      " unique black knits over " +
      batches +
      " batches, exact image URLs, follow-ups, budget, trial, undo and refusal. Live=" +
      live,
  );
}
(async () => {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
  });
  try {
    await run(
      await browser.newPage({
        viewport: { width: 1320, height: 920 },
        locale: "zh-CN",
        reducedMotion: "reduce",
      }),
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

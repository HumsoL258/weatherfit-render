// Independent guest context. Never forward generation requests or send real photos.
const assert = require("node:assert/strict");
const { join } = require("node:path");
const { mkdirSync, readFileSync } = require("node:fs");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const sharp = require("sharp");
const base = new URL(process.env.TEST_URL || "http://127.0.0.1:3060");
const shots = process.env.WF_SHOTS;
const target = {
  id: "wish-blazer",
  market: "淘宝",
  name: "黑色西装外套",
  color: "黑色",
  category: "外套",
  url: "https://item.taobao.com/item.htm?id=721340001001",
  price: 259,
};
const wishes = [
  {
    id: "wish-shirt",
    market: "天猫",
    name: "浅色通勤衬衫",
    color: "浅色",
    category: "上装",
    price: 129,
    url: "https://detail.tmall.com/item.htm?id=721340001002",
    image:
      "data:image/webp;base64," +
      readFileSync(join(__dirname, "../public/fashion/shirt.webp")).toString(
        "base64",
      ),
  },
  target,
];
const solid = (background, width, height) =>
  sharp({ create: { width, height, channels: 3, background } })
    .png()
    .toBuffer();

async function verify() {
  const [person, garment, result] = await Promise.all([
    solid("#d8bc92", 240, 400),
    solid("#202530", 280, 280),
    solid("#d2d5d9", 600, 400),
  ]);
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  try {
    const context = await browser.newContext({
      serviceWorkers: "block",
      viewport: { width: 1360, height: 980 },
      reducedMotion: "reduce",
      locale: "zh-CN",
    });
    const p = await context.newPage();
    p.setDefaultTimeout(12000);
    const errors = [];
    const requests = [];
    let failStatus = false;
    p.on("pageerror", (e) => errors.push(e.message));
    // Chromium can omit file parts from intercepted POST bodies. Inspect the
    // actual FormData locally and match it to each mocked HTTP request.
    await p.addInitScript((wishes) => {
      localStorage.setItem("weatherfit-web:v1", JSON.stringify({ wishes }));
      const original = window.fetch.bind(window);
      window.fittingForms = [];
      window.fetch = (input, init) => {
        if (init?.body instanceof FormData) {
          window.fittingForms.push(
            Array.from(init.body, ([key, value]) => [
              key,
              typeof value === "string"
                ? value
                : { size: value.size, type: value.type },
            ]),
          );
        }
        return original(input, init);
      };
    }, wishes);
    await context.route("**/*", async (route) => {
      const req = route.request();
      const { pathname, origin } = new URL(req.url());
      if (origin !== base.origin) return route.abort();
      if (/^\/api\/(?:workbench\/)?studio\/?$/.test(pathname)) {
        if (req.method() === "GET")
          return failStatus
            ? route.fulfill({ status: 503, json: { configured: false } })
            : route.fulfill({ json: { configured: true } });
        if (req.method() === "POST") {
          requests.push(req.headers()["content-type"]);
          return route.fulfill({ contentType: "image/png", body: result });
        }
        return route.abort();
      }
      if (
        /^\/api\/(?:workbench\/)?product$/.test(pathname) &&
        req.method() === "POST"
      ) {
        const { link } = req.postDataJSON();
        return route.fulfill({
          json: {
            url: link,
            title: "浅灰色针织开衫",
            category: "外套",
            color: "浅灰色",
            image: "https://merchant.invalid/only-for-reference.jpg",
            imageUse: "reference",
            tryOnAllowed: false,
          },
        });
      }
      if (req.method() !== "GET") {
        errors.push("Unexpected " + req.method() + " " + pathname);
        return route.abort();
      }
      return route.continue();
    });
    const response = await p.goto(new URL("/?test=1#wishlist", base).href, {
      waitUntil: "domcontentloaded",
    });
    console.log("build", response.headers()["x-weatherfit-version"]);
    const dialog = p.getByRole("dialog");
    const button = (scope, name) =>
      scope.getByRole("button", { name, exact: true });
    const cards = p.locator(".wish-grid .wish-card");
    const card = cards.filter({ hasText: target.name });
    const choices = dialog.getByLabel("选择单品", { exact: true });
    const image = dialog.getByAltText("试穿三视图", { exact: true });
    const upload = (label, buffer) =>
      dialog.getByLabel(label, { exact: true }).setInputFiles({
        name: "sample.png",
        mimeType: "image/png",
        buffer,
      });
    const close = async () => {
      await p.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
    };
    const assertSelected = async () => {
      await choices.waitFor();
      assert.ok(
        (await choices.locator("option:checked").innerText()).includes(
          target.name,
        ),
        "The selected item must be the requested blazer, not another candidate",
      );
    };
    const checkWidth = async () => {
      await p.waitForFunction(() => {
        const nodes = [
          document.documentElement,
          ...document.querySelectorAll(
            "dialog[open], dialog[open] .dialog-body",
          ),
        ];
        return (
          innerWidth === 390 &&
          nodes.every((n) => n.scrollWidth <= n.clientWidth + 1)
        );
      });
    };
    const forms = () => p.evaluate(() => window.fittingForms);
    const state = () =>
      p.evaluate(
        () =>
          new Promise((resolve, reject) => {
            const open = indexedDB.open("weatherfit", 1);
            open.onsuccess = () => {
              const read = open.result
                .transaction("workspace")
                .objectStore("workspace")
                .get("weatherfit-web:v1");
              read.onsuccess = () => {
                open.result.close();
                resolve(read.result);
              };
              read.onerror = () => reject(read.error);
            };
            open.onerror = () => reject(open.error);
          }),
      );
    const generate = async (caption, mode, fields, count) => {
      await button(dialog, caption).click();
      await image.waitFor();
      await image.evaluate((el) => el.decode());
      const recorded = await forms();
      assert.equal(recorded.length, count);
      assert.equal(requests.length, count);
      assert.match(requests.at(-1), /^multipart\/form-data; boundary=/);
      const entries = recorded.at(-1);
      assert.deepEqual(entries.map(([k]) => k).sort(), fields.sort());
      const sent = Object.fromEntries(entries);
      assert.equal(sent.mode, mode);
      for (const key of fields.filter(
        (k) => k === "person" || k === "garment",
      )) {
        assert.ok(sent[key].size > 0);
        assert.match(sent[key].type, /^image\/(webp|png|jpeg)$/);
      }
      return sent;
    };

    await card.waitFor();
    assert.equal(await cards.count(), 2);
    if (shots) {
      mkdirSync(shots, { recursive: true });
      await p.locator(".main-content.secondary-page").screenshot({
        path: join(shots, "WeatherFit-2.8.2-Wishes.png"),
        animations: "disabled",
      });
    }
    const before = await state();
    assert.equal(before.wishes.length, 2);
    await button(card, "真人试穿").click();
    await assertSelected();
    const estimate = button(dialog, "生成近似款试穿");
    await estimate.waitFor();
    assert.ok(await estimate.isDisabled());
    if (shots)
      await dialog.screenshot({
        path: join(shots, "WeatherFit-2.8.2-Fitting.png"),
        animations: "disabled",
      });
    await p.setViewportSize({ width: 390, height: 844 });
    await checkWidth();
    await choices.selectOption({ label: wishes[0].name });
    await button(dialog, "生成试穿三视图").waitFor();
    await choices.selectOption({ label: target.name });
    await estimate.waitFor();
    await upload("上传本人正面全身照", person);
    await estimate.click({ trial: true });
    assert.equal(requests.length, 0);
    assert.deepEqual(await forms(), []);
    const first = await generate(
      "生成近似款试穿",
      "estimate",
      ["mode", "person", "kind", "color", "category"],
      1,
    );
    assert.equal(first.category, target.category);
    assert.match(first.kind, /西装/);
    assert.match(first.color, /黑/);
    await checkWidth();

    await upload("上传单品照片", garment);
    await image.waitFor({ state: "hidden" });
    assert.equal(requests.length, 1);
    const exact = await generate(
      "生成试穿三视图",
      "views",
      ["mode", "person", "garment"],
      2,
    );
    assert.deepEqual(exact.person, first.person);
    await upload("上传本人正面全身照", await solid("#c6a682", 220, 410));
    await image.waitFor({ state: "hidden" });
    await close();
    await card.waitFor();
    await checkWidth();
    assert.equal(await cards.count(), 2);
    assert.equal(await card.locator(".wish-photo img").count(), 0);
    console.log(
      "No automatic upload; estimate, garment, reset and mobile layout OK",
    );

    assert.deepEqual(await state(), before);
    await button(card, "先试搭").click();
    await button(dialog, "真人试穿").click();
    await assertSelected();
    await close();
    await button(card, "加入衣橱").click();
    await checkWidth();
    await dialog.getByLabel("类别", { exact: true }).selectOption("鞋履");
    assert.equal(await button(dialog, "加入衣橱并试穿").count(), 0);
    await dialog.getByLabel("类别", { exact: true }).selectOption("外套");
    if (shots)
      await p.screenshot({
        path: join(shots, "WeatherFit-2.8.2-Transfer.png"),
        animations: "disabled",
      });
    await button(dialog, "加入衣橱并试穿").click();
    await assertSelected();
    assert.equal(await image.count(), 0);
    assert.equal(
      await dialog.getByLabel("上传本人正面全身照").inputValue(),
      "",
    );
    await close();
    await p.setViewportSize({ width: 1360, height: 980 });
    const nav = (name) =>
      p.getByRole("link", { name, exact: true }).first().click();
    await nav("待购清单");
    await cards.first().waitFor();
    assert.equal(await cards.count(), 1);
    assert.equal(await card.count(), 0);
    await nav("我的衣橱");
    const added = p
      .locator(".wardrobe-grid article")
      .filter({ hasText: target.name });
    await added.waitFor();
    assert.equal(await added.count(), 1);
    await button(added, "真人试穿").click();
    await assertSelected();
    assert.equal(
      await dialog.locator(".fit-heading span").innerText(),
      "我的衣橱",
    );
    await close();
    const after = await state();
    assert.equal(after.wardrobe.length, before.wardrobe.length + 1);
    assert.equal(after.wishes.length, 1);
    assert.equal(
      after.wardrobe.find((g) => g.sourceUrl === target.url).image,
      undefined,
    );
    await added.locator(".garment-target").click();
    await button(dialog, "退回待购").click();
    await card.waitFor();
    assert.equal(await cards.count(), 2);
    assert.equal(await card.count(), 1);
    assert.equal(
      await card.getByRole("link", { name: "打开商品" }).getAttribute("href"),
      target.url,
    );
    const addLink = async () => {
      await button(p, "导入商品链接").first().click();
      await dialog
        .getByPlaceholder("粘贴商品链接或分享文案")
        .fill("https://item.taobao.com/item.htm?id=721340001003");
      await button(dialog, "识别").click();
      await dialog.getByText(/已识别商品/).waitFor();
      await button(dialog, "加入待购并试穿").click();
      await estimate.waitFor();
      assert.equal(
        await choices.locator("option:checked").innerText(),
        "浅灰色针织开衫",
      );
      assert.equal(
        await dialog.locator('img[src*="merchant.invalid"]').count(),
        0,
      );
      await close();
    };
    await addLink();
    await addLink();
    assert.equal(await cards.count(), 3);
    console.log(
      "Storage, comparison, wardrobe, reference-only link import and deduplication OK",
    );
    failStatus = true;
    const statusFailed = p.waitForResponse(
      (r) => r.url().includes("/studio") && r.status() === 503,
    );
    await button(card, "真人试穿").click();
    await statusFailed;
    await assertSelected();
    await upload("上传本人正面全身照", person);
    await dialog.getByAltText("已选照片").first().waitFor();
    assert.ok(await estimate.isDisabled());
    await close();
    assert.equal(requests.length, 2);
    assert.equal((await forms()).length, 2);
    assert.deepEqual(errors, []);
    console.log("Own + try on, preselection, return, and offline studio OK");
  } finally {
    await browser.close();
  }
}

verify().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

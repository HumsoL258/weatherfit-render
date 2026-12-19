// Run in a fresh guest context. Only the app and its static assets reach TEST_URL.
const assert = require("node:assert/strict");
const { mkdirSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const sharp = require("sharp");
const base = new URL(process.env.TEST_URL || "http://127.0.0.1:3060");
base.searchParams.set("test", "1");
base.hash = "wishlist";
const shots = process.env.WF_SHOTS;
const sample = (id) =>
  "data:image/webp;base64," +
  readFileSync(join(__dirname, "../public/fashion", id + ".webp")).toString(
    "base64",
  );
const wishes = [
  {
    id: "mock-blazer",
    market: "淘宝",
    name: "黑色西装外套",
    color: "黑色",
    category: "外套",
    url: "https://item.taobao.com/item.htm?id=721340002001",
    price: 259,
  },
  {
    id: "mock-coat",
    market: "淘宝",
    name: "驼色系带风衣",
    color: "驼色",
    category: "外套",
    url: "https://item.taobao.com/item.htm?id=721340002002",
    price: 319,
    image: sample("trench"),
  },
  {
    id: "mock-knit",
    market: "淘宝",
    name: "燕麦色针织衫",
    color: "燕麦色",
    category: "上装",
    url: "https://item.taobao.com/item.htm?id=721340002003",
    price: 100,
    image: sample("knit"),
  },
];
const item = (id, category, name, color, image) => ({
  id,
  category,
  name,
  color,
  image,
  warmth: 2,
  style: "简约",
  available: true,
});
const pieces = [
  item("test-shirt", "上装", "浅蓝棉质衬衫", "浅蓝色", sample("shirt")),
  item("test-pants", "下装", "直筒西裤", "深灰色", sample("slacks")),
  item("test-shoes", "鞋履", "皮质乐福鞋", "黑色", sample("loafers")),
  item("test-bag", "配饰", "皮质斜挎包", "棕色", sample("bag")),
];
const missing = item("test-no-photo", "鞋履", "无图白色跑鞋", "白色");
const wardrobe = [...pieces, missing];
const solid = (background, width, height) =>
  sharp({ create: { width, height, channels: 3, background } })
    .png()
    .toBuffer();

async function verify() {
  const [person, first, second] = await Promise.all([
    solid("#b9aa99", 240, 400),
    solid("#e0ded8", 600, 400),
    solid("#ccd6e0", 600, 400),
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
    const requests = [];
    const errors = [];
    await context.route("**/*", (route) => {
      const req = route.request();
      const { origin, pathname } = new URL(req.url());
      if (origin !== base.origin) return route.abort();
      if (/\/api\/(?:workbench\/)?studio\/?$/.test(pathname)) {
        if (req.method() === "GET")
          return route.fulfill({ json: { configured: true } });
        if (req.method() !== "POST") return route.abort();
        requests.push(req.headers());
        return route.fulfill({
          contentType: "image/png",
          body: requests.length === 1 ? first : second,
        });
      }
      if (pathname.includes("/api/"))
        return route.fulfill({ status: 503, json: {} });
      if (req.method() !== "GET") return route.abort();
      return route.continue();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(
      (data) => {
        const key = "weatherfit-web:v1";
        localStorage.setItem(key, JSON.stringify(data));
        window.readWorkspaceForTest = () =>
          new Promise((resolve, reject) => {
            const open = indexedDB.open("weatherfit", 1);
            open.onerror = () => reject(open.error);
            open.onsuccess = () => {
              const request = open.result
                .transaction("workspace")
                .objectStore("workspace")
                .get(key);
              request.onsuccess = () => resolve(request.result);
              request.onerror = () => reject(request.error);
              open.result.close();
            };
          });
        // Chromium can omit multipart files from intercepted HTTP payloads.
        const original = window.fetch.bind(window);
        window.studioForms = [];
        window.fetch = (input, init) => {
          if (init?.body instanceof FormData)
            window.studioForms.push(init.body);
          return original(input, init);
        };
      },
      { wishes, wardrobe },
    );

    const response = await page.goto(base.href, {
      waitUntil: "domcontentloaded",
    });
    assert.ok(response.ok());
    console.log("build", response.headers()["x-weatherfit-version"]);
    const dialog = page.getByRole("dialog");
    // Other cards may mention this blazer in their saved outfit.
    const card = page.locator(".wish-grid .wish-card").filter({
      has: page.getByRole("heading", { name: wishes[0].name, exact: true }),
    });
    const button = (name, root = dialog) =>
      root.getByRole("button", { name, exact: true });
    const select = (name) =>
      dialog.getByRole("combobox", { name, exact: true });
    const main = select("选择单品");
    const whole = button("整套试穿");
    const generate = button("生成整套三视图");
    const result = dialog.getByAltText("试穿三视图", { exact: true });
    const upload = dialog.getByLabel("上传本人正面全身照", { exact: true });
    const snapshot = () => page.evaluate(() => window.readWorkspaceForTest());
    const close = async () => {
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
    };
    async function screenshot(name) {
      if (!shots) return;
      mkdirSync(shots, { recursive: true });
      await dialog.screenshot({
        path: join(shots, name + ".png"),
        animations: "disabled",
      });
    }
    async function checkWidth() {
      await page.waitForFunction(() =>
        [
          document.documentElement,
          ...document.querySelectorAll(
            "dialog[open], dialog[open] .dialog-body",
          ),
        ].every((el) => el.scrollWidth <= el.clientWidth + 1),
      );
    }
    async function checkRequests(count) {
      assert.equal(requests.length, count);
      assert.equal(await page.evaluate(() => window.studioForms.length), count);
    }
    async function chooseSet(wish) {
      await main.selectOption("wish:" + wish.id);
      if ((await whole.getAttribute("aria-pressed")) !== "true")
        await whole.click();
      assert.equal(await whole.getAttribute("aria-pressed"), "true");
      for (const piece of pieces) {
        const input = select("搭配" + piece.category);
        await input.selectOption(piece.id);
        assert.equal(await input.inputValue(), piece.id);
      }
    }
    async function generateSet(index, coat, top = pieces[0]) {
      await generate.click({ trial: true });
      await checkRequests(index);
      await generate.click();
      await result.waitFor();
      await result.evaluate((image) => image.decode());
      await checkRequests(index + 1);
      const headers = requests[index];
      assert.equal(headers["x-weatherfit-studio"], "1");
      assert.match(headers["content-type"], /^multipart\/form-data; boundary=/);
      const entries = await page.evaluate(() =>
        Array.from(window.studioForms.at(-1), ([key, value]) => [
          key,
          typeof value === "string"
            ? value
            : { size: value.size, type: value.type },
        ]),
      );
      const sent = Object.fromEntries(entries);
      assert.equal(sent.mode, "outfit");
      assert.ok(sent.person.size > 0);
      const rows = JSON.parse(sent.pieces);
      const categories = ["外套", ...pieces.map((piece) => piece.category)];
      assert.deepEqual(
        rows.map((row) => row.category).sort(),
        categories.sort(),
      );
      const expected = ["mode", "person", "pieces"];
      rows.forEach((row, i) => {
        if (!coat.image && row.category === "外套") {
          assert.deepEqual(row, {
            category: "外套",
            kind: "西装",
            color: "黑色",
          });
          return;
        }
        assert.deepEqual(row, { category: row.category });
        const field = "piece" + i;
        expected.push(field);
        assert.ok(sent[field].size > 0);
        assert.match(sent[field].type, /^image\/(png|webp|jpeg)$/);
        if (row.category === "上装")
          assert.equal(
            sent[field].size,
            Buffer.from(top.image.split(",")[1], "base64").length,
          );
      });
      assert.deepEqual(entries.map(([key]) => key).sort(), expected.sort());
      return result.getAttribute("src");
    }

    await card.waitFor();
    await page.waitForFunction(
      async () => (await window.readWorkspaceForTest())?.wishes.length === 3,
    );
    const before = await snapshot();
    await button("购买建议", card).click();
    await dialog.getByText(wishes[0].name, { exact: true }).waitFor();
    const amount = dialog.getByPlaceholder("选填", { exact: true });
    await amount.fill("200");
    await dialog.getByText(/参考价比预算高 ¥59/).waitFor();
    await screenshot("purchase-advice");
    await button("试穿这套").first().click();
    await main.waitFor();
    assert.equal(await dialog.getByLabel("本次预算（元）").inputValue(), "200");
    assert.equal(await main.inputValue(), "wish:" + wishes[0].id);
    assert.equal(await whole.getAttribute("aria-pressed"), "true");
    for (const piece of pieces.slice(0, 3))
      assert.equal(
        await select("搭配" + piece.category).inputValue(),
        piece.id,
      );
    await close();
    await checkRequests(0);
    console.log(
      "Budget feedback and wardrobe pairing from purchase advice passed",
    );

    await button("真人试穿", card).click();
    assert.equal(await main.inputValue(), "wish:" + wishes[0].id);
    await chooseSet(wishes[0]);
    assert.ok(await generate.isDisabled());
    await upload.setInputFiles({
      name: "sample.png",
      mimeType: "image/png",
      buffer: person,
    });
    await generate.click({ trial: true });
    const shoes = select("搭配鞋履");
    await shoes.selectOption(missing.id);
    await dialog.getByText(/请为无图白色跑鞋补一张照片/).waitFor();
    assert.ok(await generate.isDisabled());
    await shoes.selectOption(pieces[2].id);
    await screenshot("fitting-set");
    const sources = [await generateSet(0, wishes[0])];
    await page.setViewportSize({ width: 390, height: 844 });
    await checkWidth();
    await main.selectOption("wish:" + wishes[1].id);
    for (const piece of pieces)
      assert.equal(
        await select("搭配" + piece.category).inputValue(),
        piece.id,
      );
    await result.waitFor({ state: "hidden" });
    sources.push(await generateSet(1, wishes[1]));
    assert.notEqual(sources[0], sources[1]);
    const samePerson = await page.evaluate(async () => {
      const [a, b] = await Promise.all(
        window.studioForms.map(
          async (form) =>
            new Uint8Array(await form.get("person").arrayBuffer()),
        ),
      );
      return a.length === b.length && a.every((byte, i) => byte === b[i]);
    });
    assert.ok(samePerson);
    assert.deepEqual(await snapshot(), before);
    await checkWidth();
    console.log(
      "Mixed and photo-only sets, same-person reuse and no automatic uploads passed",
    );

    await button("对比试穿").click();
    const a = select("方案 A");
    const b = select("方案 B");
    await a.waitFor();
    const label = (input) => input.locator("option:checked").innerText();
    const aValue = await a.inputValue();
    const bValue = await b.inputValue();
    assert.notEqual(aValue, bValue);
    await a.selectOption(bValue);
    assert.equal(await b.inputValue(), aValue);
    await b.selectOption(bValue);
    assert.equal(await a.inputValue(), aValue);
    const chosen = 0;
    assert.ok((await label(a)).includes(wishes[chosen].name));
    assert.ok((await label(b)).includes(wishes[1 - chosen].name));
    for (const [i, mark] of ["A", "B"].entries()) {
      const image = dialog.getByAltText("方案 " + mark + " 试穿效果", {
        exact: true,
      });
      assert.equal(await image.getAttribute("src"), sources[i]);
    }
    for (const view of ["正面", "侧面", "背面", "三视图"]) {
      await button(view).click();
      assert.equal(await button(view).getAttribute("aria-pressed"), "true");
      await checkWidth();
    }
    await screenshot("fitting-compare-mobile");
    await checkRequests(2);
    await button("选定 A").click();
    await dialog.getByText(/已在待购清单标记.*黑色西装外套.*未下单/).waitFor();
    await page.waitForFunction(async () =>
      (await window.readWorkspaceForTest()).wishes.some((w) => w.chosen),
    );
    const saved = await snapshot();
    const selected = saved.wishes[chosen];
    assert.equal(selected.chosen, true);
    assert.deepEqual(
      [...selected.trialIds].sort(),
      pieces.map((piece) => piece.id).sort(),
    );
    assert.deepEqual(
      selected.trial,
      selected.trialIds.map(
        (id) => pieces.find((piece) => piece.id === id).name,
      ),
    );
    const expected = structuredClone(before);
    Object.assign(expected.wishes[chosen], {
      chosen: true,
      trial: selected.trial,
      trialIds: selected.trialIds,
    });
    assert.deepEqual(saved, expected);
    await button("查看方案 A").click();
    assert.equal(await main.inputValue(), "wish:" + wishes[chosen].id);
    await result.waitFor();
    assert.equal(await result.getAttribute("src"), sources[chosen]);
    await button("移除本人照").click();
    await result.waitFor({ state: "hidden" });
    assert.equal(await upload.inputValue(), "");
    assert.ok(await generate.isDisabled());
    await button("对比试穿").click();
    await button("去试第一套").waitFor();
    assert.equal(await a.count(), 0);
    assert.equal(await b.count(), 0);
    await checkRequests(2);
    await close();
    assert.deepEqual(await snapshot(), saved);
    assert.deepEqual(errors, []);
    console.log(
      "A/B views, selected wish metadata, cached result and clearing personal photo passed",
    );

    // Replace only the owned top in the saved outfit with a second wishlist item.
    const knit = wishes[2];
    const top = select("搭配上装");
    const total = dialog.locator(".studio-total");
    const combinedPrice = total.getByText("待购 2 件 · 合计参考 ¥359", {
      exact: true,
    });
    const openBlazer = async () => {
      await button("真人试穿", card).click();
      assert.equal(await main.inputValue(), "wish:" + wishes[0].id);
      await whole.click();
      assert.equal(await whole.getAttribute("aria-pressed"), "true");
      for (const piece of pieces.slice(1))
        assert.equal(
          await select("搭配" + piece.category).inputValue(),
          piece.id,
        );
    };
    await openBlazer();
    assert.equal(await top.inputValue(), pieces[0].id);
    await top.selectOption("wish:" + knit.id);
    await combinedPrice.waitFor();
    const budget = total.getByLabel("整套预算（元）", { exact: true });
    await budget.fill("300");
    await total.getByText(/高出预算 ¥59/).waitFor();
    if (shots) {
      await total.locator("summary").click();
      await total.screenshot({ path: join(shots, "multi-budget.png") });
    }
    await budget.fill("400");
    await total.getByText(/预算还剩 ¥41/).waitFor();
    await select("逐件看建议").selectOption(knit.id);
    await checkWidth();
    await checkRequests(2);
    await upload.setInputFiles({
      name: "sample.png",
      mimeType: "image/png",
      buffer: person,
    });
    await generateSet(2, wishes[0], knit);
    assert.deepEqual(await snapshot(), saved);
    await button("选定这套").click();
    await page.waitForFunction(async (id) => {
      const data = await window.readWorkspaceForTest();
      return data.wishes.find((wish) => wish.id === id)?.chosen === true;
    }, knit.id);
    const paired = await snapshot();
    const expectedPair = structuredClone(saved);
    for (const [index, other] of [
      [0, knit],
      [2, wishes[0]],
    ]) {
      const wish = paired.wishes[index];
      assert.equal(wish.chosen, true);
      const companions = new Map(
        pieces.slice(1).map((piece) => [piece.id, piece.name]),
      );
      companions.set("wish:" + other.id, other.name);
      assert.deepEqual(
        [...wish.trialIds].sort(),
        [...companions.keys()].sort(),
      );
      assert.deepEqual(
        wish.trial,
        wish.trialIds.map((id) => companions.get(id)),
      );
      Object.assign(expectedPair.wishes[index], {
        chosen: true,
        trialIds: wish.trialIds,
        trial: wish.trial,
      });
    }
    // No new photos, previews or budget values should be persisted.
    assert.deepEqual(paired, expectedPair);
    await close();
    await openBlazer();
    assert.equal(await top.inputValue(), "wish:" + knit.id);
    await combinedPrice.waitFor();
    assert.equal(await upload.inputValue(), "");
    assert.equal(await result.count(), 0);
    assert.ok(await generate.isDisabled());
    await close();
    await checkRequests(3);
    assert.deepEqual(await snapshot(), paired);
    assert.deepEqual(errors, []);
    const knitCard = page
      .locator(".wish-card")
      .filter({
        has: page.getByRole("heading", { name: knit.name, exact: true }),
      });
    await button("加入衣橱", knitCard).click();
    await button("确认加入衣橱").click();
    await page.waitForFunction(
      async (id) =>
        !(await window.readWorkspaceForTest()).wishes.some((w) => w.id === id),
      knit.id,
    );
    const updated = await snapshot();
    const ownedKnit = updated.wardrobe.find((g) => g.sourceUrl === knit.url);
    assert.ok(ownedKnit);
    assert.ok(updated.wishes[0].trialIds.includes(ownedKnit.id));
    await page
      .getByRole("link", { name: "待购清单", exact: true })
      .first()
      .click();
    await openBlazer();
    assert.equal(await top.inputValue(), ownedKnit.id);
    await close();
    await page
      .getByRole("link", { name: "我的衣橱", exact: true })
      .first()
      .click();
    await page
      .locator(".wardrobe-grid article")
      .filter({ hasText: knit.name })
      .locator(".garment-target")
      .click();
    await button("退回待购").click();
    await openBlazer();
    assert.equal(await top.inputValue(), "wish:" + knit.id);
    await combinedPrice.waitFor();
    await close();
    await checkRequests(3);
    assert.deepEqual(errors, []);
    console.log("Mixed set survived receive and return.");
    console.log(
      "Two wishlist items, combined budget, reciprocal links and restoring the set passed",
    );
  } finally {
    await browser.close();
  }
}

verify().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

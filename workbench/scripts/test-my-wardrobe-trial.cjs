// Isolated guests and local catalogue fixtures. No real AI, offers or tracking calls.
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const { items } = require("../shared/offers.json");

const base = process.env.TEST_URL || "http://127.0.0.1:3082";
const owned = [
  ["上装", "我的白衬衫", "白"],
  ["下装", "我的灰西裤", "灰"],
  ["鞋履", "我的皮鞋", "黑"],
  ["外套", "我的风衣", "棕"],
  ["上装", "我的条纹衬衫", "蓝"],
  ["上装", "我的条纹衬衫", "蓝"],
  ["下装", "我的牛仔裤", "黑"],
  ["鞋履", "送洗的鞋", "白"],
].map(([category, name, color], i) => ({
  id: "personal-" + i,
  name,
  color,
  category,
  style: "正式",
  warmth: i === 3 ? 2 : 1,
  available: i !== 7,
}));

async function guest(browser, wardrobe, width) {
  const p = await browser.newPage({
    viewport: { width, height: 860 },
    locale: "zh-CN",
    reducedMotion: "reduce",
  });
  p.setDefaultTimeout(7000);
  const errors = [];
  p.on("pageerror", (err) => errors.push(err.message));
  await p.addInitScript((wardrobe) => {
    localStorage.setItem("weatherfit-web:v1", JSON.stringify({ wardrobe }));
  }, wardrobe);
  await p.route("**/*", async (r) => {
    const url = new URL(r.request().url());
    if (url.origin !== new URL(base).origin) return r.abort();
    if (!url.pathname.startsWith("/api/")) return r.continue();
    if (url.pathname === "/api/workbench/shop-control")
      return r.fulfill({
        json: {
          disabled: false,
          pilot: 0,
          blocked: [],
          approved: items.map((x) => x.id),
          images: [],
          publicImages: false,
        },
      });
    if (url.pathname === "/api/workbench/offers") {
      const ids = url.searchParams.getAll("id");
      return r.fulfill({
        json: items
          .filter((x) => ids.includes(x.id))
          .map((x) => ({
            ...x,
            source: "licensed",
            imageUse: "none",
            checked: new Date().toISOString(),
          })),
      });
    }
    return r.abort();
  });
  await p.goto(base + "/?test=1#today", { waitUntil: "domcontentloaded" });
  const button = (name) => p.getByRole("button", { name, exact: true }).first();
  await p.getByLabel("输入穿搭需求").waitFor();
  const ask = async () => {
    await p.getByLabel("输入穿搭需求").fill("下周面试，想买件外套，预算300元");
    await button("发送穿搭问题").click();
    await p.locator(".offers").waitFor();
  };
  const cards = p.locator(".offer-cards article");
  const preview = p.locator(".offer-preview");
  const options = preview.locator(".look-option");
  const open = async (index = 0) => {
    await cards
      .nth(index)
      .getByRole("button", { name: "用我的衣服试搭", exact: true })
      .click();
    await preview.waitFor();
    await p.waitForFunction(() => {
      const rect = document
        .querySelector(".offer-preview")
        ?.getBoundingClientRect();
      return rect && rect.top < innerHeight - 90 && rect.bottom > 80;
    });
  };
  const done = async () => {
    assert.deepEqual(errors, []);
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    await p.close();
  };
  return { p, ask, cards, preview, options, open, done, button };
}

async function inspect(browser, width) {
  const { p, ask, cards, preview, options, open, button, done } = await guest(
    browser,
    owned,
    width,
  );
  await button("锁定我的灰西裤").click();
  await ask();
  await open();
  const before = await p.locator(".outfit-grid strong").allTextContents();
  const looks = await options.allTextContents();
  assert.equal(looks.length, 2, JSON.stringify(looks));
  assert.equal(
    new Set(looks.map((x) => x.replace(/^方案\s*\d+\s*✓?/, ""))).size,
    looks.length,
  );
  for (const look of looks) {
    assert(look.includes("我的灰西裤") && look.includes("我的皮鞋"), look);
    assert.doesNotMatch(look, /示例|我的风衣|我的牛仔裤|送洗/);
  }
  await options.nth(1).click();
  assert.equal(await options.nth(1).getAttribute("aria-pressed"), "true");
  await preview.locator(".back-to-cards").click();
  await p.waitForFunction(() => {
    const el = document.activeElement;
    const rect = el.getBoundingClientRect();
    return (
      el.closest(".offer-cards article.active") &&
      rect.top >= 0 &&
      rect.bottom <= innerHeight - 64
    );
  });
  await open(1);
  assert.equal(await options.first().getAttribute("aria-pressed"), "true");
  assert.equal(await cards.locator("button[aria-pressed='true']").count(), 1);
  const links = () =>
    cards.locator("a[href]").evaluateAll((els) => els.map((el) => el.href));
  const first = await links();
  assert(first.length >= 2);
  await button("换一批").click();
  await cards.first().waitFor();
  assert.equal(await preview.count(), 0);
  assert((await links()).every((url) => !first.includes(url)));
  await button("上一批").click();
  await cards.first().waitFor();
  assert.deepEqual(await links(), first);
  await open(1);
  assert.equal(await options.first().getAttribute("aria-pressed"), "true");
  const selected = await cards.nth(1).locator("h3").innerText();
  assert((await preview.innerText()).includes(selected));
  await options.nth(1).click();
  const chosen = await options.nth(1).innerText();
  await button("选定这套并存入待购").click();
  await button("已存入待购").waitFor();
  assert.deepEqual(
    await p.locator(".outfit-grid strong").allTextContents(),
    before,
  );
  await p.getByRole("link", { name: "待购清单", exact: true }).click();
  const wish = p.locator(".wish-card");
  await wish.waitFor();
  assert.equal(await wish.count(), 1);
  assert((await wish.innerText()).includes(selected));
  await button("先试搭").click();
  const detail = await p.getByRole("dialog").innerText();
  for (const name of [
    "我的灰西裤",
    "我的皮鞋",
    chosen.includes("我的白衬衫") ? "我的白衬衫" : "我的条纹衬衫",
  ])
    assert(detail.includes(name), detail);
  await p.keyboard.press("Escape");
  await p.getByRole("link", { name: "今日穿搭", exact: true }).click();
  await button("解锁我的灰西裤").waitFor();
  await done();
  console.log(
    width,
    "lock, distinct choices, return, refresh, switch item, save and reopen passed",
  );
}

(async () => {
  const { seedGarments } = await import("../src/lib/weatherfit.ts");
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
  });
  try {
    await inspect(browser, 1280);
    await inspect(browser, 390);
    for (const [label, wardrobe] of [
      ["empty", []],
      ["locked", owned],
      ["demo", seedGarments],
      ["mixed", [...seedGarments, ...owned]],
    ]) {
      const { p, ask, open, preview, options, button, done } = await guest(
        browser,
        wardrobe,
        390,
      );
      if (label === "locked") await button("锁定我的风衣").click();
      await ask();
      if (label === "locked") {
        await p
          .locator(".offers")
          .getByText(/已锁定这件单品/)
          .waitFor();
        assert.equal(await p.locator(".offer-cards article").count(), 0);
      } else {
        await open();
        if (label === "empty") {
          assert.equal(await options.count(), 0);
          assert.equal(
            await preview.getByText("选定这套并存入待购").count(),
            0,
          );
          assert.match(await preview.innerText(), /还缺|衣橱|补录/);
        }
        if (label === "demo") assert.match(await preview.innerText(), /示例/);
        if (label === "mixed") {
          assert((await options.count()) > 0);
          assert.doesNotMatch(await preview.innerText(), /示例|送洗/);
          for (const look of await options.allTextContents())
            assert(look.includes("我的皮鞋"));
        }
      }
      await done();
      console.log(label, "passed");
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

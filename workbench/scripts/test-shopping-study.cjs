const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const { items } = require("../shared/offers.json");
async function verify(base) {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  try {
    for (const arm of ["A", "B", "example", "test", "declined", "offline"]) {
      const page = await browser.newPage({
        viewport: { width: 1230, height: 950 },
        locale: "zh-CN",
        reducedMotion: "reduce",
      });
      const events = [];
      let queries = 0;
      page.setDefaultTimeout(8000);
      await page.addInitScript((arm) => {
        const wardrobe = ["下装", "鞋履", "上装", "外套"].map(
          (category, i) => ({
            category,
            id: "own-" + i,
            available: true,
            name: ["灰色西裤", "黑色皮鞋", "白色衬衫", "棕色风衣"][i],
            color: ["灰", "黑", "白", "棕"][i],
            style: "正式",
            warmth: 2,
          }),
        );
        localStorage.setItem(
          "weatherfit-web:v1",
          JSON.stringify({
            wardrobe: arm === "example" ? undefined : wardrobe,
            preferences: { shopStudy: arm !== "declined" },
          }),
        );
        localStorage.setItem(
          "wf-study-visitor",
          "00000001-2222-4444-8666-00000000000" + (arm === "A" ? "1" : "2"),
        );
      }, arm);
      await page.route("**/api/**", async (r) => {
        const url = new URL(r.request().url());
        if (url.pathname.endsWith("/shop-control"))
          return r.fulfill({
            json: {
              disabled: false,
              pilot: 10,
              approved: items.map((x) => x.id),
              blocked: [],
              images: [],
              publicImages: false,
            },
          });
        if (url.pathname.endsWith("/shop-events")) {
          events.push(r.request().postDataJSON());
          return r.fulfill({ status: 204 });
        }
        if (url.pathname.endsWith("/offers")) {
          queries++;
          if (arm === "offline") return r.abort();
          return r.fulfill({
            json: items
              .filter((x) => url.searchParams.getAll("id").includes(x.id))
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
      await page.goto(
        base + "/?source=campus" + (arm === "test" ? "&test=1" : ""),
        { waitUntil: "domcontentloaded" },
      );
      const btn = (name) =>
        page.getByRole("button", { name, exact: true }).first();
      await page.waitForTimeout(550);
      await btn("灵感提问").click();
      await btn("下周面试，想买件外套，预算300元").click();
      const cards = page.locator(".offer-cards article");
      await page.locator(".offers").waitFor();
      if (arm === "A" || arm === "offline") {
        await page.waitForTimeout(450);
        assert.equal(await cards.count(), 0);
        assert.equal(queries, arm === "A" ? 0 : 1);
        await btn("就穿原来这套").click();
      } else {
        await cards.first().waitFor();
        assert.equal(await cards.locator("img").count(), 0);
        await btn("用我的衣服试搭").click();
        await btn("选定这套并存入待购").click();
      }
      await page.waitForTimeout(350);
      const names = events.map((e) => e.type);
      console.log(arm, queries, names.join(","));
      if (["test", "example", "declined"].includes(arm))
        assert.equal(events.length, 0);
      else {
        assert.ok(names.includes("eligible"));
        assert.ok(
          names.includes(arm === "B" ? "decide_new" : "decide_original"),
        );
        if (arm === "B")
          assert.ok(names.includes("trial") && names.includes("show"));
        if (arm === "offline") assert.ok(names.includes("fail"));
        assert.ok(
          events.every(
            (e) =>
              e.channel === "campus" &&
              e.group === (arm === "offline" ? "B" : arm),
          ),
        );
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
verify("http://127.0.0.1:" + (Number(process.env.TEST_PORT) || 3060)).catch(
  (e) => {
    console.error(e);
    process.exitCode = 1;
  },
);

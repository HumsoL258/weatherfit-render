import "./offer-modules.mjs";
import assert from "node:assert/strict";
import test, { after } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dbDir = mkdtempSync(join(tmpdir(), "wf-live-"));
process.env.WEATHERFIT_DATA = dbDir;
for (const name of [
  "OFFERS_DISABLED",
  "OFFER_DISABLED_IDS",
  "GRANTS",
  "BRANDS_DISABLED",
  "LIVE_DISABLED",
])
  delete process.env["WEATHERFIT_" + name];
const { shopDb, recentLiveId } = await import("../src/lib/shop-store.ts");
after(() => {
  shopDb().close();
  rmSync(dbDir, { recursive: true, force: true });
});
const { GET } = await import("../src/app/api/workbench/live-products/route.ts");
const { POST } = await import("../src/app/api/workbench/shop-control/route.ts");
const { readLiveQuery, liveParams, asksLive } =
  await import("../src/lib/live-query.ts");
const { initialShop } = await import("../src/lib/shopping.ts");
const { isProductRequest, describeShop } =
  await import("../src/lib/shop-planner.ts");
const route = "http://localhost/api/workbench/live-products?";
const query = {
  category: "上装",
  kind: "针织衫",
  fit: "女",
  color: "黑",
  market: "ZARA",
};
const get = (extra = {}) =>
  GET(new Request(route + new URLSearchParams({ ...query, ...extra })));
const request = async (extra) => (await get(extra)).json();
const detail = "https://www.zara.cn/cn/zh/test-p09999123.html";
const item = "zara-9999123800";
const name = "高领针织衫";
const listing =
  '<article><a href="' +
  detail +
  '"><h3>' +
  name +
  '</h3></a><span title="黑色"></span></article>';
function mockStore(t) {
  const seen = [];
  const offer = {
    url: detail + "?v1=123",
    price: 169,
    priceCurrency: "CNY",
    availability: "https://schema.org/InStock",
  };
  const variant = { color: "黑色", sku: "123-800-2", offers: offer };
  const group = {
    "@type": "ProductGroup",
    name,
    productGroupID: "09999123",
    brand: { name: "ZARA" },
    hasVariant: [variant],
  };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    seen.push({ url, options });
    if (!url.startsWith("https://www.zara.cn/")) throw Error("offline");
    const html =
      url === detail
        ? '<script type="application/ld+json">' +
          JSON.stringify(group) +
          "</script>"
        : listing + listing;
    return new Response(html, { headers: { "Content-Type": "text/html" } });
  });
  return { offer, variant, seen };
}
test("explicit live intent retains item and constraints without passing free text", () => {
  const words = "帮我联网找女款黑色毛衣，200元以内";
  assert.ok(isProductRequest(words) && asksLive(words));
  assert.equal(asksLive("不用联网搜索黑色毛衣"), false);
  assert.equal(asksLive("帮我搜衣橱里的黑色毛衣"), false);
  assert.equal(asksLive("帮我搜一下白衬衫"), true);
  const shop = describeShop(words, initialShop);
  const params = liveParams(
    { ...shop, direct: words, brief: { message: "我的私人备注" } },
    "上装",
  );
  assert.deepEqual(Object.fromEntries(params), {
    category: "上装",
    kind: "针织衫",
    fit: "女",
    color: "黑",
    budget: "200",
  });
  assert.equal(readLiveQuery(params).budget, 200);
});
test("reject arbitrary terms, mismatched filters, duplicates, nonpositive limits and cross-site queries", async (t) => {
  const { seen } = mockStore(t);
  for (const extra of [
    { q: "私人对话" },
    { url: "https://example.org" },
    { kind: "运动鞋" },
    { fit: "儿童" },
    { category: "包" },
    { budget: "NaN" },
    { budget: "0" },
    { avoid: "外部关键词" },
    { market: "未知" },
  ]) {
    assert.equal((await get(extra)).status, 400);
  }
  assert.equal(
    readLiveQuery(new URLSearchParams("category=上装&category=下装")),
    undefined,
  );
  assert.equal(
    (
      await GET(
        new Request(route + new URLSearchParams(query), {
          headers: { "Sec-Fetch-Site": "cross-site" },
        }),
      )
    ).status,
    400,
  );
  assert.equal(seen.length, 0);
});
test("each search verifies new listing and variant price, deduplicates and never mixes local entries", async (t) => {
  const { offer, seen } = mockStore(t);
  const response = await get();
  assert.match(response.headers.get("Cache-Control"), /no-store/);
  const first = await response.json();
  assert.equal(first.status, "ok");
  assert.deepEqual(
    first.items.map((o) => o.id),
    [item],
  );
  assert.equal(first.items[0].url, offer.url);
  assert.equal(first.items[0].price, 169);
  assert.equal(first.items[0].image, undefined);
  offer.price = 119;
  const second = await request({ client: "android" });
  assert.equal(second.items[0].price, 119);
  assert.ok(
    seen.every(
      (r) => r.options.cache === "no-store" && r.options.redirect === "error",
    ),
  );
  assert.equal(seen.filter((r) => r.url !== detail).length, 2);
  assert.ok(recentLiveId(item));
});
test("reject unsuitable variants, stale product links and unsupported markets", async (t) => {
  const { offer, variant } = mockStore(t);
  assert.equal((await request({ market: "淘宝" })).status, "unsupported");
  assert.equal((await request({ budget: "150" })).status, "empty");
  variant.color = "红色";
  assert.equal((await request()).status, "empty");
  variant.color = "黑色";
  offer.availability = "https://schema.org/OutOfStock";
  assert.equal((await request()).items.length, 0);
  offer.availability = "https://schema.org/InStock";
  offer.url = "https://www.zara.cn.example.org/p09999123.html";
  assert.equal((await request()).items.length, 0);
});
test("partial failure retains verified results and total failure returns no catalogue fallback", async (t) => {
  mockStore(t);
  const some = await request({ market: "" });
  assert.deepEqual(some.sources, ["ZARA"]);
  assert.equal(some.items.length, 1);
  assert.match(some.message, /H&M/);
  const failed = await request({ market: "H&M" });
  assert.equal(failed.status, "unavailable");
  assert.deepEqual(failed.items, []);
});
test("disable switches, source blocks and user reports apply to live-only products", async (t) => {
  const { seen } = mockStore(t);
  process.env.WEATHERFIT_LIVE_DISABLED = "1";
  assert.equal((await request()).status, "disabled");
  delete process.env.WEATHERFIT_LIVE_DISABLED;
  process.env.WEATHERFIT_BRANDS_DISABLED = "1";
  assert.equal((await request()).status, "disabled");
  delete process.env.WEATHERFIT_BRANDS_DISABLED;
  assert.equal(seen.length, 0);
  process.env.WEATHERFIT_OFFER_DISABLED_IDS = item;
  assert.deepEqual((await request()).items, []);
  delete process.env.WEATHERFIT_OFFER_DISABLED_IDS;
  assert.equal((await request()).items[0].id, item);
  const report = (product) =>
    POST(
      new Request("http://localhost/api/workbench/shop-control", {
        method: "POST",
        body: JSON.stringify({ type: "report", product }),
        headers: { "Content-Type": "application/json" },
      }),
    );
  assert.equal((await report("zara-9999999999")).status, 400);
  assert.equal((await report(item)).status, 200);
  assert.deepEqual((await request()).items, []);
});

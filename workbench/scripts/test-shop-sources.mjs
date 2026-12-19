import "./offer-modules.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, existsSync, unlinkSync, rmdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import seed from "../shared/brand-products.json" with { type: "json" };
import { searchTaobao } from "./taobao-source.mjs";
const location = mkdtempSync(join(tmpdir(), "wf-sources-"));
process.env.WEATHERFIT_DATA = location;
for (const k of [
  "WEATHERFIT_PARTNER_CATALOG",
  "WEATHERFIT_BRANDS_DISABLED",
  "WEATHERFIT_OFFERS_DISABLED",
  "WEATHERFIT_OFFER_ADS",
  "WEATHERFIT_OFFER_GRANTS",
  "WEATHERFIT_OFFER_DISABLED_IDS",
])
  delete process.env[k];
const { shopDb } = await import("../src/lib/shop-store.ts");
const { catalogRows, authorizedFeed, brands } =
  await import("../src/lib/shop-sources.ts");
const { parseShop } = await import("../src/lib/shopping.ts");
const { sameProduct } = await import("../src/lib/product-key.ts");
const api = existsSync(
  new URL("../src/app/api/workbench/shop-control/route.ts", import.meta.url),
)
  ? "workbench/"
  : "";
const { GET, POST } = await import(
  "../src/app/api/" + api + "shop-control/route.ts"
);
const { POST: preview } = await import(
  "../src/app/api/" + api + "product/route.ts"
);
const request = (body) =>
  new Request("https://example.org/", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
const now = Math.max(...seed.items.map((row) => Date.parse(row.checked))) + 500;
const clock = Date.now;
try {
  Date.now = () => now;
  const rows = catalogRows("web", now, [
    {
      items() {
        throw Error();
      },
    },
    brands,
    brands,
  ]);
  assert.equal(rows.length, seed.items.length);
  assert.equal(catalogRows("web", now + 7 * 86400000).length, 0);
  const first = rows[0],
    other = rows[1];
  assert.ok(sameProduct(first.url, first.url + "?utm_source=test"));
  assert.equal(
    (await (await preview(request({ link: first.url }))).json()).externalId,
    first.id,
  );
  const req = parseShop("下周想买H&M的开衫，预算两百元");
  assert.equal(req.market, "H&M");
  assert.equal(req.strict, false);
  assert.equal(req.budget, 200);
  assert.ok(parseShop("下周想买H&M开衫，必须有M码").strict);
  assert.ok(parseShop("H&M开衫 M码").strict);
  assert.equal(parseShop("京东打不开，换个平台", req).skipMarket, "京东");
  assert.equal(parseShop("不买了", req).open, false);
  const status = async (client) =>
    (await GET(new Request("https://example.org/?client=" + client)).json())
      .brands;
  assert.equal((await status("android")).length, rows.length);
  assert.equal(
    (await POST(request({ type: "report", product: first.id }))).status,
    200,
  );
  for (const c of ["android", "web"])
    assert.ok(!(await status(c)).some((i) => i.id === first.id));
  assert.equal((await preview(request({ link: first.url }))).status, 410);
  process.env.WEATHERFIT_OFFER_DISABLED_IDS = other.id;
  assert.equal((await preview(request({ link: other.url }))).status, 410);
  process.env.WEATHERFIT_OFFERS_DISABLED = "1";
  assert.equal((await status("web")).length, 0);
  const row = {
    ...other,
    market: "淘宝",
    url: "https://item.taobao.com/item.htm?id=12345",
    id: "partner-test",
    scopes: ["link", "price", "recommend"],
    evidence: "internal-reference",
    clients: ["web"],
    expires: new Date(now + 30000).toISOString(),
    available: true,
    priceType: "standard",
  };
  const feed = (patch = {}, client = "web") =>
    authorizedFeed({ version: 1, items: [{ ...row, ...patch }] }, client, now);
  assert.equal(feed().length, 1);
  assert.equal(feed({}, "android").length, 0);
  assert.equal(JSON.stringify(feed()).includes("internal-reference"), false);
  for (const patch of [
    { evidence: "" },
    { scopes: [] },
    { priceType: "coupon" },
    { checked: "2000-01-01" },
    { expires: "2000-01-01" },
    { price: -1 },
    { url: "https://item.taobao.com.example.org/" },
    { ad: true },
    { commission: true },
    { available: false },
  ])
    assert.equal(feed(patch).length, 0);
  let sends = 0;
  await assert.rejects(searchTaobao("interview", {}, () => sends++));
  assert.equal(sends, 0);
  const draft = await searchTaobao(
    "interview",
    {
      WEATHERFIT_TBK_APP_KEY: "test",
      WEATHERFIT_TBK_APP_SECRET: "demo-not-live",
      WEATHERFIT_TBK_ADZONE_ID: "123",
    },
    async (url, args) => {
      assert.equal(new URL(url).host, "eco.taobao.com");
      assert.equal(
        args.body.get("method"),
        "taobao.tbk.dg.material.optional.upgrade",
      );
      return Response.json({
        tbk_dg_material_optional_upgrade_response: {
          result_list: {
            map_data: [
              {
                item_id: "test",
                item_basic_info: { title: "通勤西装", shop_title: "示例" },
                publish_info: {
                  click_url: "//item.taobao.com/item.htm?id=123",
                },
              },
            ],
          },
        },
      });
    },
  );
  assert.equal(draft.length, 1);
  assert.equal(
    authorizedFeed({ version: 1, items: draft }, "web", now).length,
    0,
  );
  console.log(
    "Verified",
    rows.length,
    "brand records, dual-client suspension, domain, deadlines, price, permission, unpublishable draft and search safeguards.",
  );
} finally {
  Date.now = clock;
  shopDb().close();
  for (const suffix of ["", "-wal", "-shm"]) {
    const file = join(location, "shopping.sqlite" + suffix);
    if (existsSync(file)) unlinkSync(file);
  }
  rmdirSync(location);
}

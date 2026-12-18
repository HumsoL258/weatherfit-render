import "./offer-modules.mjs";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  writeFileSync,
  unlinkSync,
  rmdirSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import catalog from "../shared/offers.json" with { type: "json" };
const dir = mkdtempSync(join(tmpdir(), "wf-offers-"));
const originalFetch = globalThis.fetch;
const granted = join(dir, "grants.json");
for (const key of [
  "WEATHERFIT_OFFERS_DISABLED",
  "WEATHERFIT_PUBLIC_IMAGES_DISABLED",
  "WEATHERFIT_OFFER_ADS",
  "WEATHERFIT_OFFER_DISABLED_IDS",
  "WEATHERFIT_OFFER_GRANTS",
])
  delete process.env[key];
process.env.WEATHERFIT_DATA = dir;
const { flagOffer, shopDb } = await import("../src/lib/shop-store.ts");
try {
  const api = existsSync(
    new URL("../src/app/api/workbench/offers/route.ts", import.meta.url),
  )
    ? "workbench/"
    : "";
  const { GET } = await import("../src/app/api/" + api + "offers/route.ts");
  const { POST } = await import("../src/app/api/" + api + "product/route.ts");
  const { offerStatus, parseGrants, applyPolicy, detailFor } =
    await import("../src/lib/offer-policy.ts");
  const { offlineQuote, readQuote } =
    await import("../src/lib/offer-source.ts");
  const { auditResult } = await import("../src/lib/offer-audit-state.ts");
  const o = catalog.items[1];
  const html =
    "<title>" +
    o.match.join(" ") +
    "</title><script>var pageConfig = { product:{ skuid:" +
    o.sku +
    ",shopId:'" +
    o.shopId +
    "' } }</script>" +
    '<span class="sku-name-title">sample</span><div class="price-seo"><div class="value">99.90</div></div>' +
    '<img id="spec-img" src="' +
    o.images[0] +
    '">';
  assert.equal(readQuote(o, html.replace(o.sku, "100000")), null);
  assert.equal(readQuote(o, html.replace(o.shopId, "100000")), null);
  assert.equal(readQuote(o, html.replace("99.90", "0.00")), null);
  assert.equal(
    readQuote(
      o,
      html.replace('<div class="value">', '会员专享价<div class="value">'),
    ),
    null,
  );
  const q = readQuote(o, html);
  assert.equal(q.price, 99.9);
  assert.equal(q.images.length, 1);
  const last = auditResult(o, q);
  assert.equal(offlineQuote(o, last).snapshot, true);
  assert.equal(
    offlineQuote(o, last, Date.parse(q.checked) + 7 * 86400000),
    null,
  );
  assert.equal(
    offlineQuote(o, auditResult(o, undefined, auditResult(o, null, last))),
    null,
  );
  const grant = {
    id: o.id,
    sku: o.sku,
    shopId: o.shopId,
    evidence: "test-only-in-memory-record",
    expires: new Date(Date.now() + 600000).toISOString(),
    clients: ["web"],
    scopes: ["price", "link", "recommend"],
  };
  const grants = (...rows) => JSON.stringify({ version: 1, grants: rows });
  assert.equal(parseGrants(grants(grant)).size, 1);
  for (const patch of [
    { shopId: "0" },
    { sku: "0" },
    { evidence: "" },
    { clients: [] },
    { scopes: ["recommend"] },
    { expires: "2026-00-00" },
    { scopes: [...grant.scopes, "commission"] },
    { scopes: [...grant.scopes, "tryOn"] },
  ]) {
    assert.throws(() => parseGrants(grants({ ...grant, ...patch })));
  }
  assert.throws(() => parseGrants(grants(grant, grant)));
  const licensed = detailFor(o, grant, true, Date.now());
  assert.equal(applyPolicy({ ...q, snapshot: true }, licensed, true), null);
  assert.equal(applyPolicy(q, licensed, true).images.length, 0);
  const quote = async (params = "") =>
    (
      await GET(new Request("http://localhost/api/offers?id=" + o.id + params))
    ).json();
  const preview = async () =>
    POST(
      new Request("http://localhost/api/product", {
        method: "POST",
        body: JSON.stringify({
          link: "https://item.m.jd.com/product/" + o.sku + ".html?from=share",
        }),
      }),
    );
  let requests = 0;
  globalThis.fetch = async (url, options) => {
    requests++;
    assert.equal(url, "https://item.jd.com/product/" + o.id + ".html");
    assert.equal(options.redirect, "manual");
    return new Response(html);
  };
  assert.deepEqual(await quote("&auto=1"), []);
  assert.equal(requests, 0);
  const [manual] = await quote();
  assert.equal(manual.shop, o.shop);
  assert.equal(manual.variant, o.variant);
  assert.equal(manual.source, "public");
  assert.equal(manual.imageUse, "reference");
  assert.equal(manual.tryOnAllowed, false);
  assert.equal((await (await preview()).json()).title, o.name);
  process.env.WEATHERFIT_PUBLIC_IMAGES_DISABLED = "1";
  assert.deepEqual((await quote())[0].images, []);
  assert.equal((await (await preview()).json()).image, undefined);
  delete process.env.WEATHERFIT_PUBLIC_IMAGES_DISABLED;
  const put = (patch) =>
    writeFileSync(granted, grants({ ...grant, ...patch }), { mode: 0o600 });
  process.env.WEATHERFIT_OFFER_GRANTS = granted;
  assert.equal(offerStatus().enabled, false);
  put({});
  assert.deepEqual(offerStatus().licensed, [o.id]);
  assert.equal((await quote("&auto=1"))[0].source, "licensed");
  assert.equal((await quote())[0].images.length, 0);
  assert.equal(JSON.stringify(await quote()).includes(grant.evidence), false);
  assert.deepEqual(await quote("&client=android"), []);
  put({ expires: "2020-01-01T00:00:00Z" });
  assert.deepEqual(await quote(), []);
  put({ availability: { stock: "unavailable", checked: q.checked } });
  assert.deepEqual(await quote(), []);
  put({
    availability: { stock: "available", checked: q.checked, dispatchDays: 1 },
  });
  assert.match((await quote())[0].delivery, /1 天内发货/);
  put({
    availability: {
      stock: "available",
      checked: "2020-01-01T00:00:00Z",
      dispatchDays: 1,
    },
  });
  assert.match((await quote())[0].stock, /待确认/);
  put({ scopes: [...grant.scopes, "ad", "commission", "images", "tryOn"] });
  assert.deepEqual(await quote(), []);
  process.env.WEATHERFIT_OFFER_ADS = "1";
  assert.equal((await quote())[0].commission, true);
  assert.deepEqual(offerStatus().tryOnImages, [o.id]);
  assert.deepEqual(offerStatus().displayImages, [o.id]);
  process.env.WEATHERFIT_OFFERS_DISABLED = "1";
  assert.deepEqual(await quote(), []);
  delete process.env.WEATHERFIT_OFFERS_DISABLED;
  process.env.WEATHERFIT_OFFER_DISABLED_IDS = o.id;
  assert.deepEqual(await quote(), []);
  delete process.env.WEATHERFIT_OFFER_DISABLED_IDS;
  flagOffer(o.id);
  assert.deepEqual(await quote(), []);
  assert.equal((await preview()).status, 410);
  assert.equal(requests, 1);
  console.log(
    "商品标识、报价降级、授权范围、库存时效、图片停用、举报与跳转拦截通过",
  );
} finally {
  globalThis.fetch = originalFetch;
  shopDb().close();
  for (const path of [
    granted,
    ...["shopping.sqlite", "shopping.sqlite-shm", "shopping.sqlite-wal"].map(
      (x) => join(dir, x),
    ),
  ]) {
    if (existsSync(path)) unlinkSync(path);
  }
  rmdirSync(dir);
}

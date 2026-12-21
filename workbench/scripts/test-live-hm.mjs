// Run with node --test scripts/test-live-hm.mjs. All responses stay local.
import "./offer-modules.mjs";
import assert from "node:assert/strict";
import test from "node:test";
const { searchHm } = await import("../src/lib/live-hm.ts");

const query = {
  category: "上装",
  kind: "针织衫",
  color: "黑",
  fit: "女",
  avoid: [],
  budget: 300,
};
const sku = "9900000001";
const picture = "https://asset.hm.com.cn/media/catalog/product/3/a/example.jpg";
const base = "https://www.hm.com.cn/items";
const row = (id = sku, name = "纯棉针织套衫") =>
  '<div class="hm-good__item"><a href="/items/espier-detail?article_number=' +
  id +
  '">' +
  '<div class="sp-hm-good-name">' +
  name +
  '</div><div class="hm-price-font">¥299.00</div></a></div>';

// A reduced public SSR page, including repeated literal aliases and
// escaped slashes. One size out of stock must not hide another valid size.
const detail = (id = sku) =>
  "<title>纯棉针织套衫-黑色| H&amp;M CN</title><script>" +
  "window.__NUXT__=(function(a,b,c,d){return {info:{productCollection:null," +
  'main_category:"ladies_cardigansjumpers_jumpers",main_dep:a,imgs:[{url:d}],' +
  'variant:[{item_bn:"' +
  id +
  '001",store:0,is_show:"1",instock:"0",approve_status:"onsale"},' +
  '{item_bn:"' +
  id +
  '002",store:b,is_show:"1",instock:"1",approve_status:"onsale"}],' +
  'productCareInstructionsWashing:null,productFit:"合身版"},' +
  'pdpTrackerInfo:{commodity_colour:c,commodity_id:"' +
  id +
  '",commodity_name:"纯棉针织套衫",' +
  'sales_price:299,sales_price_type:"原价"}}}("ladies",9,"黑色","' +
  picture.replaceAll("/", "\\u002F") +
  '"));</script>';

function stub(t, response) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    calls.push({ url, opts });
    opts.signal.throwIfAborted();
    const text = response(new URL(url).searchParams.get("article_number"));
    return typeof text === "string"
      ? new Response(text, { headers: { "content-type": "text/html" } })
      : text;
  });
  return calls;
}
const search = (overrides = {}, signal = new AbortController().signal) =>
  searchHm({ ...query, ...overrides }, signal);

test("discovers and verifies a previously unseen SKU only once", async (t) => {
  const calls = stub(t, (id) =>
    id ? detail(id) : row() + row() + row("9900000002", "针织开衫"),
  );
  const signal = new AbortController().signal;
  const products = await search({}, signal);
  assert.equal(products.length, 1);
  const [item] = products;
  assert.equal(item.id, "hm-" + sku);
  assert.equal(item.price, 299);
  assert.equal(item.fit, "女");
  assert.equal(item.color, "黑色");
  assert.equal(item.variant, "合身版");
  assert.equal(item.image, picture);
  assert.equal(item.url, base + "/espier-detail?article_number=" + sku);
  assert.deepEqual(
    calls.map((call) => decodeURIComponent(call.url)),
    [base + "?keyword=女装 黑色毛衣", item.url],
  );
  for (const { opts } of calls) {
    assert.equal(opts.cache, "no-store");
    assert.equal(opts.redirect, "error");
    assert.equal(opts.signal, signal);
  }
});

test("respects filters before requesting product pages", async (t) => {
  const calls = stub(t, () => row());
  for (const condition of [{ market: "淘宝" }, { skipMarket: "H&M" }])
    assert.deepEqual(await search(condition), []);
  assert.equal(calls.length, 0);
  assert.deepEqual(await search({ budget: 298 }), []);
  assert.equal(calls.length, 1);
});

test("ignores dresses and jackets returned for short-sleeved tops", async (t) => {
  const calls = stub(
    t,
    () => row(sku, "短袖T恤裙") + row("9900000002", "短袖夹克"),
  );
  assert.deepEqual(await search({ kind: "短袖" }), []);
  assert.equal(calls.length, 1);
});

test("drops mismatched, sold out and unverified products", async (t) => {
  let html;
  stub(t, (id) => (id ? html : row()));
  for (const [from, to] of [
    ['"ladies"', '"men"'],
    ["黑色", "白色"],
    ["sales_price:299", "sales_price:199"],
    ['"原价"', '"会员价"'],
    ['"' + sku + '"', '"9900000010"'],
    ['"onsale"', '"offsale"'],
    ["store:b", "store:0"],
    ['instock:"1"', 'instock:"0"'],
    ["asset.hm.com.cn", "example.com"],
    ["ladies_cardigansjumpers_jumpers", "ladies_dresses"],
  ]) {
    html = detail().replaceAll(from, to);
    assert.deepEqual(await search(), [], from);
  }
  html = detail();
  assert.deepEqual(await search({ fit: "", avoid: ["女款"] }), []);
});

test("bounds detail requests and accepts verified items after a partial failure", async (t) => {
  const calls = stub(t, (id) =>
    !id
      ? Array.from({ length: 12 }, (_, index) =>
          row(String(Number(sku) + index)),
        ).join("")
      : id === sku
        ? new Response(null, { status: 503 })
        : detail(id),
  );
  const items = await search();
  assert.equal(calls.length, 7);
  assert.equal(items.length, 5);
});

test("distinguishes true empty results from errors and stops on cancellation", async (t) => {
  let list = "未找到匹配商品，以下是为您推荐的其他商品。" + row();
  const calls = stub(t, (id) => (id ? "页面暂不可用" : list));
  assert.deepEqual(await search(), []);
  assert.equal(calls.length, 1);
  for (list of ["验证后继续", row(), new Response(null, { status: 403 })])
    await assert.rejects(search(), /H&M/);
  await assert.rejects(search({}, AbortSignal.abort()), { name: "AbortError" });
});

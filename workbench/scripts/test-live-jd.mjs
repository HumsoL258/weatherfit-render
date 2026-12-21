import test from "node:test";
import assert from "node:assert/strict";
import { searchJd, supportsJd } from "../src/lib/live-jd.ts";

const q = {
  category: "上装",
  kind: "针织衫",
  color: "黑",
  fit: "女",
  avoid: [],
};
const run = (changes = {}, signal = new AbortController().signal) =>
  searchJd({ ...q, ...changes }, signal);

// Small synthetic fragments of the retail listing and mobile item page.
// No live network or changing real product identifiers in the default tests.
function fixture(index, changes = {}) {
  const sku = String(800000000000 + index);
  return {
    sku,
    spu: sku,
    name: "圆领女款毛衣",
    variant: "经典黑色",
    price: "89.40",
    path: "jfs/test/" + sku + ".jpg",
    stock: "1",
    ...changes,
  };
}
function card({ sku, spu, name, variant, price, path, stock }) {
  return `<li data-sku="${sku}" data-spu="${spu}">
   <div class="p-img"><a href="//item.jd.com/${sku}.html"><img src="//img14.360buyimg.com/n8/${path}"></a></div>
   <li class="ps-item"><a class="curr" title="${variant}"><img data-sku="${sku}" data-lazy-img="//img14.360buyimg.com/n9/${path}"/></a></li>
   <strong class="J_${sku}" data-price="${price}"></strong>
   <div class="p-name p-name-type-2"><a><em>${name}</em></a></div>
   <a data-stock="${sku}" data-stock-val="${stock}" data-presale="0"></a>
 </li>`;
}
function detail({ sku, name, variant, path }, swatch = true) {
  return `<div id="itemName"><span>${name}</span></div>
 <img id="firstImg" src="//m.360buyimg.com/mobilecms/s750x750_${path}!q80.dpg"/>
 <ul id="colorList">${swatch ? `<li class="current" data-sku="${sku}"><img src="//m.360buyimg.com/mobilecms/s80x80_${path}!q80.jpg"/><p style="display:none;">${variant}</p></li>` : ""}</ul>
 <div report-pageparam="${sku}">商品介绍</div>`;
}
function stub(t, items, render = detail, summary = card) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, options });
    if (url.startsWith("https://www.jd.com/chanpin/"))
      return new Response(
        '<div id="J-goods-list">' + items.map(summary).join("") + "</div>",
      );
    const item = items.find(
      (item) => url === "https://item.m.jd.com/product/" + item.sku + ".html",
    );
    assert.ok(item);
    return new Response(render(item));
  });
  return calls;
}

test("only supported categories and public markets are queried", async (t) => {
  const calls = stub(t, []);
  assert.ok(supportsJd(q));
  for (const query of [
    { market: "H&M" },
    { skipMarket: "京东" },
    { kind: "手表", category: "配饰" },
    { category: "鞋履" },
    { category: "下装", kind: "连衣裙", fit: "男" },
  ]) {
    assert.equal(supportsJd({ ...q, ...query }), false);
    assert.deepEqual(await run(query), []);
  }
  assert.equal(calls.length, 0);
});

test("a change of retail cards yields a new SKU with a matched price, photo and link", async (t) => {
  const items = [fixture(1)];
  const calls = stub(t, items);
  for (const i of [1, 2]) {
    const item = fixture(i);
    items[0] = item;
    const results = await run({ budget: 89.4, avoid: ["白", "男款"] });
    assert.equal(results.length, 1);
    const { checked, ...product } = results[0];
    assert.ok(Number.isFinite(Date.parse(checked)));
    assert.deepEqual(product, {
      id: "jd-" + item.sku,
      sku: item.sku,
      market: "京东",
      shop: "京东商品页",
      url: "https://item.m.jd.com/product/" + item.sku + ".html",
      image: "https://img14.360buyimg.com/n1/s720x720_" + item.path,
      name: item.name,
      fit: "女",
      category: "上装",
      kind: "针织衫",
      color: "黑色",
      price: 89.4,
      variant: item.variant,
    });
  }
  assert.equal(calls.length, 4);
  for (const { url, options } of calls) {
    assert.match(
      url,
      /^https:\/\/(?:www\.jd\.com\/chanpin|item\.m\.jd\.com\/product)\/\d+\.html$/,
    );
    assert.equal(options.redirect, "manual");
    assert.equal(options.cache, "no-store");
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.headers, undefined);
    assert.equal(options.body, undefined);
  }
});

test("wrong kind, fit, price, colour and unavailable stock never reach detail fetch", async (t) => {
  const items = [
    { name: "女款开衫毛衣" },
    { name: "女款针织衫两件套" },
    { name: "男款毛衣" },
    { variant: "男女同款黑白拼色" },
    { variant: "黑/白" },
    { variant: "黑科技" },
    { variant: "蓝色" },
    { variant: "" },
    { name: "白色女款毛衣" },
    { name: "男童毛衣" },
    { name: "女士连衣裙" },
    { name: "女士毛衣预售" },
    { price: "0" },
    { price: "99.01" },
    { price: "待定" },
    { stock: "0" },
  ].map((item, i) => fixture(i, item));
  const calls = stub(t, items);
  assert.deepEqual(await run({ budget: 99 }), []);
  assert.equal(calls.length, 1);
});

test("exclusions and mismatched card SKU, image or price are rejected", async (t) => {
  const items = Array.from({ length: 4 }, (_, i) => fixture(i));
  const calls = stub(t, items, detail, (item, i) => {
    const html = card(item);
    return [
      html.replace("/n9/" + item.path, "/n9/jfs/other.jpg"),
      html.replace("J_" + item.sku, "J_900000000000"),
      html.replace("item.jd.com/" + item.sku, "item.jd.com/900000000000"),
      html,
    ][i];
  });
  assert.deepEqual(await run({ avoid: ["女款"] }), []);
  assert.equal(calls.length, 1);
  assert.deepEqual(
    (await run()).map((i) => i.sku),
    [items[3].sku],
  );
  assert.equal(calls.length, 3);
});

test("changed detail data never produces a guessed image, variant or SKU", async (t) => {
  const items = Array.from({ length: 7 }, (_, i) => fixture(i));
  const changes = [
    (o) => detail({ ...o, name: "其他款" }),
    (o) => detail({ ...o, variant: "黑色" }),
    (o) => detail({ ...o, sku: "900000000000" }),
    (o) => detail(o).replace("s750x750_" + o.path, "s750x750_jfs/other.jpg"),
    (o) => detail(o).replace("s80x80_" + o.path, "s80x80_jfs/other.jpg"),
    (o) => detail(o, false),
    (o) => detail(o) + "商品已下架",
  ];
  stub(t, items, (o) => changes[items.indexOf(o)](o));
  assert.deepEqual(await run(), []);
});

test("clothing needs a selected detail swatch and a picture unique to the shade", async (t) => {
  const items = [fixture(1, { name: "女士黑色毛衣" }), fixture(2)];
  const calls = stub(
    t,
    items,
    (o) => detail(o, o === items[1]),
    (o) => {
      if (o === items[0]) return card(o);
      return card(o).replace(
        "<strong",
        '<li class="ps-item"><a title="米色"><img data-sku="900000000000" data-lazy-img="//img14.360buyimg.com/n9/' +
          o.path +
          '"/></a></li><strong',
      );
    },
  );
  assert.deepEqual(await run(), []);
  assert.equal(calls.length, 2);
});

test("shoes without a colour picker require explicit matching shade and SKU in detail", async (t) => {
  const items = [
    fixture(1, { name: "女士黑色运动鞋" }),
    fixture(2, { name: "女款运动鞋" }),
    fixture(3, { name: "女士黑色运动鞋" }),
  ];
  stub(
    t,
    items,
    (o) => detail(o, false).replace(items[2].sku + '"', "0" + '"'),
    (o) => card(o).replace("/n8/", "/n7/"),
  );
  const products = await run({ category: "鞋履", kind: "运动鞋" });
  assert.deepEqual(
    products.map((o) => o.sku),
    [items[0].sku],
  );
});

test("the same style on two pages is only verified once, with bounded requests", async (t) => {
  const items = [
    fixture(1),
    fixture(2, { spu: fixture(1).spu }),
    fixture(3, { path: fixture(1).path }),
    ...Array.from({ length: 12 }, (_, i) => fixture(4 + i)),
  ];
  const calls = stub(t, items);
  const products = await run({ fit: "" });
  assert.equal(calls.length, 10);
  assert.equal(products.length, 8);
  assert.deepEqual(
    products.slice(0, 2).map((o) => o.sku),
    [items[0].sku, items[3].sku],
  );
});

test("blocked or unknown pages are reported as failures, cancellation is honoured", async (t) => {
  let count = 0;
  t.mock.method(globalThis, "fetch", async () => {
    count++;
    if (count === 1) return Response.redirect("https://example.com/redirect");
    if (count === 2) return new Response("Verification");
    throw new Error("network");
  });
  for (let i = 1; i <= 3; i++) {
    await assert.rejects(run(), /实时搜索暂不可用/);
    assert.equal(count, i);
  }
  await assert.rejects(run({}, AbortSignal.abort()), { name: "AbortError" });
  assert.equal(count, 3);
});

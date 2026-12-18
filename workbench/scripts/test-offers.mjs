// Node 24. Resolve the same extensionless TS imports and JSON used by Next.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import catalog from "../shared/offers.json" with { type: "json" };

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith(".") && specifier.endsWith(".json"))
      return {
        ...next(specifier, context),
        importAttributes: { type: "json" },
      };
    if (specifier.startsWith("./") && !specifier.endsWith(".ts"))
      return next(specifier + ".ts", context);
    return next(specifier, context);
  },
});
const { parseShop, productUrl, rankOffers, trialLooks } =
  await import("../src/lib/shopping.ts");
const { readQuote, fetchQuote } = await import("../src/lib/offer-source.ts");
const {
  buildOutfit,
  localIntent,
  localDate,
  defaultPreferences,
  seedGarments,
  sampleWeather,
} = await import("../src/lib/weatherfit.ts");
const { interpret } = await import("../src/lib/stylist.ts");

const q = "下周五见客户，保留深灰西裤，不急用，可以买件外套，预算300元";
const req = parseShop(q);
assert.equal(req.open, true);
assert.equal(req.blocked, false);
assert.equal(req.formal, true);
assert.equal(req.category, "外套");
assert.equal(req.budget, 300);
assert.equal(req.color, "");
assert.equal(localIntent(q).lock, "下装");
const intent = interpret(q, localIntent(""));
assert.equal(new Date(localDate(intent.dayOffset)).getUTCDay(), 5);
assert.ok(intent.dayOffset >= 5);
assert.equal(parseShop("下周参加面试，不着急").open, false);
for (const message of [
  "马上出门，想买西装",
  "急用",
  "只穿我有的",
  "只用衣橱",
  "不想买",
  "不用买",
  "这次不买",
  "不要给我购物链接",
  "别给链接",
  "我不急着买",
  "今天就穿，预算300",
]) {
  assert.equal(parseShop(message, req).blocked, true, message);
}
const second = parseShop("只看200以内，女款，京东", req);
assert.equal(second.fit, "女");
assert.equal(second.budget, 200);
assert.equal(second.formal, true);
assert.equal(parseShop("换个颜色", second).market, "京东");
assert.equal(parseShop("换个颜色", second).budget, 200);
assert.equal(parseShop("不急，想买条西装裤").category, "下装");
const outfit = buildOutfit({
  garments: seedGarments,
  date: localDate(),
  weather: sampleWeather("test", localDate()),
  preferences: defaultPreferences,
  intent,
  plans: [],
  locked: [],
});
const rank = (r) => rankOffers(r, "外套", outfit, seedGarments, "");
assert.ok(rank(req).length >= 3);
assert.ok(
  rank(second)
    .slice(0, 2)
    .every((o) => o.fit === "女" && o.kind === "西装"),
);
assert.ok(rank(parseShop("只看天猫", req)).length === 0);
assert.ok(rank(parseShop("只看M码有货", req)).length === 0);
assert.ok(rank(parseShop("包邮，必须周五前到", req)).length === 0);
assert.ok(
  rank(parseShop("不要黑色", req)).every((o) => !o.color.includes("黑")),
);
const pin = outfit.items.find((g) => g.category === "下装");
const variants = trialLooks(outfit, "外套", [pin.id]);
assert.ok(
  variants.length > 0 &&
    variants.every(
      (group) =>
        group.includes(pin) &&
        group.every((g) => g.available && g.category !== "外套"),
    ),
);
assert.deepEqual(trialLooks({ ...outfit, missing: ["鞋履"] }, "外套", []), []);
const { jdGallery } = await import("../src/lib/product-images.ts");
const main =
  '<img id="spec-img" src="//img11.360buyimg.com/n4/s114x114_jfs/t1/front.jpg">';
const side = '<img src="https://img10.360buyimg.com/n4/jfs/t1/side.jpg">';
const gallery =
  main +
  '<div id="spec-list"><ul>' +
  main +
  side +
  "</ul></div>" +
  side.replace("side", "advert");
assert.deepEqual(jdGallery(gallery), [
  "https://img11.360buyimg.com/n1/s720x720_jfs/t1/front.jpg",
  "https://img10.360buyimg.com/n1/s720x720_jfs/t1/side.jpg",
]);
for (const invalid of [
  side,
  main.replace("spec-img", "related"),
  main.replace("360buyimg.com", "360buyimg.com.example.org"),
  main.replace("front.jpg", "../invalid.svg"),
  main.replace("src=", "data-src="),
]) {
  assert.deepEqual(jdGallery(invalid), []);
}
const rows = catalog.items;
assert.equal(new Set(rows.map((o) => o.id)).size, rows.length);
for (const o of rows) {
  assert.match(
    productUrl(o),
    /^https:\/\/item\.jd\.com\/product\/[\w-]+\.html$/,
  );
  assert.ok(o.price > 0);
  assert.ok(o.images.length > 0 && o.images.length <= 3);
  assert.equal(new Set(o.images).size, o.images.length);
  for (const image of o.images)
    assert.match(
      image,
      /^https:\/\/img\d+\.360buyimg\.com\/n1\/s720x720_jfs\/[\w/-]+\.(?:png|webp|jpe?g)$/i,
    );
  const html =
    "<title>" +
    o.match.join(" ") +
    '</title><span class="sku-name-title">x</span><div class="price-seo"><div class="value"> 119.80 </div>';
  assert.equal(readQuote(o, html).price, 119.8);
  assert.equal(readQuote(o, html + "商品已下架"), null);
  assert.equal(readQuote(o, html.replace("119.80", "")), null);
  assert.equal(readQuote(o, html.replace(o.match[0], "")), null);
  assert.equal(readQuote(o, "请登录"), undefined);
}
console.log(
  "Shopping rules, pinned outfits, price extraction and " +
    rows.length +
    " catalogue rows passed",
);
if (process.argv.includes("--live")) {
  let ok = 0;
  for (let i = 0; i < rows.length; i += 3) {
    await Promise.all(
      rows.slice(i, i + 3).map(async (o) => {
        const q = await fetchQuote(o);
        if (!q)
          console.warn(
            o.name,
            q === null ? "unavailable or changed" : "check failed",
          );
        else {
          if (q.images?.length !== o.images.length) {
            console.warn(o.name, "gallery changed. Review the product photos.");
            return;
          }
          ok++;
          if (q.price !== o.price) console.warn(o.name, "updated", q.price);
        }
      }),
    );
  }
  console.log("Verified live " + ok + "/" + rows.length);
  assert.equal(ok, rows.length);
}

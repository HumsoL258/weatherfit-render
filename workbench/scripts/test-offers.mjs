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
  "不要了，穿旧的",
  "算了，先穿自己的衣服就好",
  "今天就要出门，想买件外套，预算300元",
  "十分钟后出门，穿什么？",
  "一会儿就得出门，可以买件外套吗",
  "急需一件衬衫",
  "想买西装，预算零元",
]) {
  const result = parseShop(message, req);
  assert.equal(result.blocked, true, message);
  assert.equal(result.open, false, message);
}
const declined = parseShop("不要了，穿旧的", req);
for (const message of ["换个颜色", "便宜点", "只看黑色", "预算100元", "男款"]) {
  const follow = parseShop(message, declined);
  assert.equal(follow.blocked, true, message);
  assert.equal(follow.open, false, message);
}
assert.equal(parseShop("还是想买一件外套", declined).open, true);
assert.equal(parseShop("不着急用，可以提前买件外套").open, true);
const deferred = parseShop("现在就要出门，另外周末想买件西装");
assert.equal(deferred.blocked, true);
assert.equal(deferred.open, false);
assert.equal(deferred.deferred, true);
assert.equal(deferred.kind, "西装");
for (const [message, budget] of [
  ["下周面试想买外套，预算一百块", 100],
  ["预算一百", 100],
  ["别超过100", 100],
  ["一百元以内", 100],
  ["只看２００以内", 200],
  ["控制在 99.90 元以内", 99.9],
  ["最高两百五", 250],
  ["一百零九块", 109],
  ["预算一百二十三点五元", 123.5],
  ["预算100到200元", 200],
]) {
  const result = parseShop(message, req);
  assert.equal(result.budget, budget, message);
  assert.equal(result.open, true, message);
  assert.equal(result.strict, false, message);
}
assert.equal(parseShop("预算不限", req).budget, undefined);
assert.equal(parseShop("预算几百块", req).strict, true);
assert.equal(parseShop("下周五见客户，想买件外套").budget, undefined);
assert.equal(parseShop("下周想买个包，预算300元").category, "配饰");
assert.equal(parseShop("下周想买个包，预算300元").kind, "包");
assert.equal(parseShop("帮我买个双肩包").kind, "双肩包");
assert.equal(parseShop("想买瑜伽垫").strict, true);
assert.equal(parseShop("想买条牛仔裤").kind, "牛仔裤");
assert.equal(parseShop("想买件卫衣").category, "上装");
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
for (const message of [
  "下周面试想买西装，最晚周三送到",
  "周三之前一定要送到",
  "含邮费100元内",
  "快递费也算在内",
  "只要XL码",
  "有库存吗",
  "保证明天拿到",
]) {
  const result = parseShop(message, req);
  assert.equal(result.strict, true, message);
  assert.ok(result.strictReason, message);
  assert.equal(rank(result).length, 0, message);
  assert.equal(parseShop("换个颜色", result).strict, true, message);
  assert.equal(parseShop("放宽条件", result).strict, false, message);
}
const black = parseShop("下周面试想买黑色西装，京东，300元以内");
const changeColor = parseShop("换个颜色", black);
assert.equal(changeColor.color, "");
assert.ok(changeColor.avoid.includes("黑"));
assert.ok(rank(changeColor).every((o) => !o.color.includes("黑")));
assert.equal(parseShop("还是黑色吧", changeColor).avoid.includes("黑"), false);
assert.equal(parseShop("不要黑色", black).blocked, false);
assert.equal(parseShop("不要黑色", black).open, true);
assert.equal(parseShop("不要黑色", black).color, "");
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
const personal = {
  ...outfit,
  items: outfit.items.map((g) => ({
    ...g,
    id: "mine-" + g.id,
    image: undefined,
  })),
};
const personalTrials = trialLooks(personal, "外套", []);
assert.equal(personalTrials.length, 1);
assert.ok(personalTrials.flat().every((g) => g.id.startsWith("mine-")));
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

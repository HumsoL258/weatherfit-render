import "./offer-modules.mjs";
import assert from "node:assert/strict";
import test from "node:test";

const { advisePurchase } = await import("../src/lib/purchase-advisor.ts");
const { seedGarments } = await import("../src/lib/weatherfit.ts");

const wish = {
  id: "new",
  category: "外套",
  name: "灰色西装",
  color: "灰色",
  market: "淘宝",
  url: "https://item.taobao.com/item.htm?id=120045",
  checked: "2026-12-16T18:40:00.000Z",
  price: 139.9,
  warmth: 2,
  style: "正式",
};

function garment(id, category, name, patch) {
  return {
    id,
    category,
    name,
    color: "黑色",
    warmth: 1,
    style: "简约",
    available: true,
    ...patch,
  };
}

const shirt = garment("a", "上装", "白衬衫", { color: "白色" });
const knit = garment("b", "上装", "米色针织衫", { color: "米色", warmth: 2 });
const pants = garment("c", "下装", "直筒裤");
const shoes = garment("d", "鞋履", "乐福鞋");
const coat = garment("e", "外套", "灰色西服", { color: "灰", warmth: 2 });
const bag = garment("f", "配饰", "斜挎包");
const dress = garment("g", "下装", "连衣裙");
const owned = [shirt, knit, pants, shoes];

test("只返回列出的实际搭配，每套都可还原到衣橱，不修改输入", () => {
  const saved = { ...wish, trialIds: [knit.id, pants.id, shoes.id, "deleted"] };
  const before = structuredClone(owned);
  const result = advisePurchase(saved, owned, 200);
  assert.equal(result.verdict, "buy");
  assert.deepEqual(result.looks, [
    [knit, pants, shoes],
    [shirt, pants, shoes],
  ]);
  assert.ok(result.looks.flat().every((item) => owned.includes(item)));
  assert.deepEqual(owned, before);
  assert.deepEqual(advisePurchase(saved, owned, 200), result);
  assert.match(result.priceLabel, /139\.9.*2026-12-17/);
  assert.match(result.budgetNote, /低 ¥60\.1，/);
});

test("示例、不可穿衣物和失效的收藏描述都不会参与搭配或查重", () => {
  const unavailable = [coat, shirt, shoes].map((g) => ({
    ...g,
    available: false,
  }));
  const result = advisePurchase(
    {
      ...wish,
      trialIds: ["shirt", "a", "d"],
      trial: ["已删除的衬衫"],
      companions: ["旧西装"],
    },
    [...seedGarments, ...unavailable, pants],
  );
  assert.equal(result.verdict, "check");
  assert.deepEqual(result.looks, []);
  assert.deepEqual(result.similar, []);
  assert.match(result.lookHint, /上装/);
  assert.match(result.lookHint, /鞋履/);
});

test("一套不因重复 ID、描述、商品分享链接或换包而变成多套", () => {
  const linked = {
    ...shirt,
    sourceUrl: "https://item.taobao.com/item.htm?id=123&spm=abc",
  };
  const result = advisePurchase({ ...wish, trialIds: [bag.id] }, [
    linked,
    { ...shirt, name: "同 ID" },
    { ...shirt, id: "copy", color: "白" },
    {
      ...shirt,
      id: "share",
      name: "同一商品",
      sourceUrl: "https://detail.tmall.com/item.htm?id=123",
    },
    pants,
    shoes,
    bag,
    { ...bag, id: "tote", name: "托特包" },
  ]);
  assert.equal(result.verdict, "check");
  assert.deepEqual(result.looks, [[linked, pants, shoes, bag]]);
});

test("大量候选最多展示三套，候选数不当成可搭套数", () => {
  const tops = Array.from({ length: 40 }, (_, i) =>
    garment("top" + i, "上装", "衬衫" + i),
  );
  const result = advisePurchase(wish, [...tops, pants, shoes]);
  assert.equal(result.looks.length, 3);
  assert.equal(new Set(result.looks.map((look) => look[0].id)).size, 3);
  assert.match(result.reason, /3 套/);
});

test("季节无交集和内厚外薄的组合不推荐", () => {
  const summer = { ...pants, seasons: ["夏"] };
  const winter = { ...shirt, seasons: ["冬"] };
  const thick = { ...knit, warmth: 3 };
  const result = advisePurchase(wish, [summer, winter, shoes, thick]);
  assert.deepEqual(result.looks, []);
  assert.match(result.lookHint, /季节/);
  const overlapping = { ...winter, seasons: ["秋", "冬"] };
  assert.deepEqual(
    advisePurchase(wish, [overlapping, pants, { ...shoes, seasons: ["秋"] }])
      .looks[0][0],
    overlapping,
  );
});

test("连衣裙和背心裙独立成件，不和上装或下装叠加，半身裙仍需上装", () => {
  for (const category of ["上装", "下装"]) {
    for (const name of ["连衣裙", "背心裙"]) {
      const onePiece = { ...dress, category, name };
      const shopping = { ...wish, category, name };
      assert.deepEqual(advisePurchase(shopping, owned).looks, [[shoes]]);
      assert.deepEqual(advisePurchase(wish, [onePiece, pants, shoes]).looks, [
        [onePiece, shoes],
      ]);
      assert.deepEqual(
        advisePurchase({ ...wish, category: "上装", name: "T恤" }, [
          onePiece,
          shoes,
        ]).looks,
        [],
      );
      assert.deepEqual(
        advisePurchase({ ...wish, category: "下装", name: "半身裙" }, [
          onePiece,
          shoes,
        ]).looks,
        [],
      );
    }
  }
  const skirt = {
    ...wish,
    category: "下装",
    name: "半身裙",
    trialIds: [coat.id],
  };
  assert.deepEqual(advisePurchase(skirt, [shirt, coat, shoes]).looks, [
    [coat, shirt, shoes],
  ]);
});

test("鞋履和配饰也能补全整套，不会把同品类旧衣当成配套衣物", () => {
  const sneaker = { ...wish, category: "鞋履", name: "运动鞋" };
  assert.deepEqual(
    advisePurchase(sneaker, [shirt, pants, shoes, dress]).looks,
    [[shirt, pants], [dress]],
  );
  const scarf = { ...wish, category: "配饰", name: "围巾" };
  assert.deepEqual(advisePurchase(scarf, [dress, shoes, bag]).looks, [
    [dress, shoes],
  ]);
});

test("同款同色和相同商品链接优先提示不买，仅同类同色提示对比", () => {
  const unrelated = { ...coat, id: "trench", name: "灰风衣" };
  const result = advisePurchase(wish, [...owned, unrelated, coat]);
  assert.equal(result.verdict, "skip");
  assert.equal(result.similar[0].item, coat);
  assert.match(result.similar[0].reason, /西装.*颜色相同/);
  assert.equal(advisePurchase(wish, [...owned, unrelated]).verdict, "check");
  const exact = { ...pants, purchase: { ...wish, url: wish.url + "&spm=123" } };
  const duplicate = advisePurchase(wish, [shirt, shoes, exact]);
  assert.match(duplicate.reason, /同一商品链接/);
  assert.equal(duplicate.verdict, "skip");
  assert.deepEqual(duplicate.looks, []);
});

test("预算按分比较，零预算直接不买，无效预算不会变成不设上限", () => {
  assert.equal(advisePurchase(wish, owned, 0).verdict, "skip");
  const over = advisePurchase(wish, owned, 139.89);
  assert.equal(over.verdict, "skip");
  assert.match(over.budgetNote, /高 ¥0\.01。/);
  assert.match(advisePurchase(wish, owned, 139.9).budgetNote, /刚好/);
  assert.doesNotMatch(advisePurchase(wish, owned).budgetNote, /预算/);
  for (const limit of [-1, 123.456, NaN, Infinity]) {
    assert.equal(advisePurchase(wish, owned, limit).verdict, "check");
  }
});

test("缺价、无效价格和搜索收藏不推算价格，手填价明确标记", () => {
  for (const price of [undefined, 0, -2, NaN, Infinity, 3.456]) {
    const result = advisePurchase({ ...wish, price }, owned, 180);
    assert.equal(result.verdict, "check");
    assert.doesNotMatch(
      result.priceLabel + result.budgetNote,
      /¥|NaN|Infinity/,
    );
  }
  const manual = advisePurchase({ ...wish, checked: undefined }, owned, 180);
  assert.match(manual.priceLabel, /手填参考价 ¥139\.9/);
  assert.equal(manual.verdict, "check");
  const search = advisePurchase({ ...wish, isSearch: true }, owned, 180);
  assert.deepEqual(search.looks, []);
  assert.equal(search.verdict, "check");
  assert.doesNotMatch(search.priceLabel, /¥/);
});

import "./offer-modules.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const { nextTurn } = await import("../src/lib/conversation.ts");
const { isProductRequest, describeShop, localShopPlan, validShopPlan } =
  await import("../src/lib/shop-planner.ts");
const { initialShop, parseShop, rankOffers, productUrl } =
  await import("../src/lib/shopping.ts");
const {
  buildOutfit,
  defaultPreferences,
  localDate,
  localIntent,
  sampleWeather,
  seedGarments,
} = await import("../src/lib/weatherfit.ts");
const date = localDate();
const intent = localIntent("正式会面");
const outfit = buildOutfit({
  garments: seedGarments,
  preferences: defaultPreferences,
  date,
  weather: sampleWeather("test", date),
  plans: [],
  locked: [],
  intent,
});
const question = "有没有什么好的黑色毛衣";
const request = describeShop(question, initialShop);

test("商品询问不把“有没有”当作缺失衣物，也不解锁或替换现有上装", () => {
  const knit = {
    ...outfit.items.find((g) => g.category === "上装"),
    name: "燕麦色针织衫",
  };
  const turn = (text) =>
    nextTurn(text, intent, initialShop, [knit], [knit.id], [knit]);
  const answer = turn(question);
  assert.equal(answer.shopping.open, true);
  assert.equal(answer.intent.change, null);
  assert.deepEqual(answer.intent.blockedIds, []);
  assert.deepEqual(answer.pins, [knit.id]);
  assert.equal(answer.clarify, "");
  const followUp = nextTurn(
    "换成白色毛衣",
    answer.intent,
    answer.shopping,
    [knit],
    [knit.id],
    [knit],
  );
  assert.equal(followUp.shopping.color, "白");
  assert.equal(followUp.intent.change, null);
  assert.equal(followUp.clarify, "");
  assert.equal(turn("我没有这件毛衣").intent.change, "上装");
  assert.equal(turn("我没有这件毛衣").conflict?.id, knit.id);
  const local = localShopPlan(question, request, outfit);
  assert.match(local.reason, /黑色毛衣/);
  assert.doesNotMatch(local.reason, /换成|衬衫/);
});

test("首页和衣橱加一件归一化不同商品问法及简称", () => {
  for (const message of [
    question,
    "推荐几件黑毛衣",
    "有没有好看的黑色针织套衫？",
    "想要一件黑色套头毛衣",
    "黑色毛衣",
    "女款黑色圆领针织衫",
    "帮我找件黑毛衣",
    "黑色毛衣在哪里买？",
    "给我黑色毛衣的链接和图片",
    "搭配我的灰色西裤，推荐一件黑色毛衣",
    "推荐一件能搭配我的白衬衫的黑色毛衣",
    "有适合男生穿的黑毛衣吗",
    "推荐一件黑色毛衣来搭配灰色西装",
  ]) {
    assert(isProductRequest(message, initialShop), message);
    const r = describeShop(message, initialShop);
    assert.deepEqual(
      [r.open, r.category, r.kind, r.color],
      [true, "上装", "针织衫", "黑"],
      message,
    );
  }
  assert.equal(parseShop(question).open, true);
  assert.equal(describeShop("帮我找双白色运动鞋", initialShop).kind, "运动鞋");
  assert.equal(describeShop("推荐条黑色西装裤", initialShop).kind, "西裤");
});

test("追问时保留目标、款别和预算，排除颜色不再推荐", () => {
  const male = describeShop("改成男款", request);
  const limit = describeShop("预算改成200", male);
  for (const text of [
    "改成男款",
    "预算改成200",
    "只看200元以内",
    "换个颜色",
    "换成白色",
    "给我链接",
  ]) {
    assert(isProductRequest(text, request), text);
  }
  assert.deepEqual(
    [limit.fit, limit.color, limit.kind, limit.budget],
    ["男", "黑", "针织衫", 200],
  );
  const white = describeShop("不要黑色，换成白色", limit);
  assert.deepEqual(
    [white.fit, white.color, white.kind, white.budget],
    ["男", "白", "针织衫", 200],
  );
  assert(white.avoid.includes("黑"));
  assert.equal(describeShop("不要毛衣", request).kind, "");
  assert.equal(
    describeShop("下周面试，想买件外套，预算300元", initialShop).formal,
    true,
  );
});

test("仅限衣橱、拒购、急用、穿搭与换装不触发商品搜索", () => {
  for (const message of [
    "我衣橱里有没有黑色毛衣",
    "我没有黑色毛衣",
    "有没有更好的黑色毛衣穿法",
    "黑色毛衣怎么搭",
    "我的黑色毛衣有没有更好的搭配",
    "只换上衣",
    "不买了",
    "推荐毛衣但只用我的衣橱",
    "现在就要出门，推荐毛衣",
    "黑色毛衣值得买吗",
    "上班穿白衬衫怎么样",
    "给我推荐毛衣，预算0元",
  ]) {
    for (const context of [initialShop, request]) {
      assert.equal(isProductRequest(message, context), false, message);
    }
  }
  assert.equal(isProductRequest("预算三百元", initialShop), false);
  assert.equal(isProductRequest("换成黑色毛衣", initialShop), false);
  assert.equal(isProductRequest("我不想要黑色毛衣", initialShop), false);
});

test("同一款名下，离题的模型文案不能覆盖本地推荐", () => {
  const plan = localShopPlan(question, request, outfit);
  assert.deepEqual(validShopPlan(plan, request), plan);
  for (const reason of [
    "把燕麦色针织衫换成浅蓝棉质衬衫。",
    "推荐黑色衬衫。",
    "推荐白色针织衫搭配黑色西裤。",
    "把黑色毛衣换成浅蓝色衬衫。",
  ])
    assert.equal(
      validShopPlan({ ...plan, reason }, request),
      undefined,
      reason,
    );
});

test("目录按颜色和品类精确检索，匹配的黑色针织衫附带商品链接和图片", () => {
  const matches = rankOffers(request, "上装", outfit, [], "");
  assert(matches.length > 0, "缺少黑色毛衣商品");
  for (const item of matches) {
    assert.equal(item.kind, "针织衫");
    assert.match(item.color, /黑/);
    assert.match(productUrl(item), /^https:\/\//);
    assert.match(item.images[0], /^https:\/\//);
    assert(item.price > 0);
  }
});

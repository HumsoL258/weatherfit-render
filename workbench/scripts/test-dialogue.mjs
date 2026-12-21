import "./offer-modules.mjs";
import test from "node:test";
import assert from "node:assert/strict";
const { draftWeek, colorAdvice, nextTurn, variations, withMemory, explain } =
  await import("../src/lib/conversation.ts");
const {
  seedGarments,
  buildOutfit,
  defaultPreferences,
  localIntent,
  sampleWeather,
  localDate,
} = await import("../src/lib/weatherfit.ts");
const { initialShop } = await import("../src/lib/shopping.ts");
const { validateAdvice, stylistContext } =
  await import("../src/lib/stylist.ts");
const day = localDate();
const clothes = seedGarments.map((g) => ({
  ...g,
  image: undefined,
  id: "user-" + g.id,
}));
const base = {
  garments: clothes,
  preferences: defaultPreferences,
  date: day,
  weather: sampleWeather("loc", day),
  plans: [],
  locked: [],
  intent: localIntent(""),
};
const generate = (patch = {}) => buildOutfit({ ...base, ...patch });
const turn = (q, old = base.intent, locked = []) =>
  nextTurn(q, old, initialShop, generate().items, locked, clothes);
test("Five turns preserve the day, scene, locked shoe and exclusions", () => {
  let conditions = base.intent,
    pins = [],
    look = generate();
  for (const q of [
    "明天约会穿什么",
    "只用我的衣橱",
    "锁定这双鞋",
    "不穿牛仔裤",
    "只换上衣",
    "更休闲一点",
  ]) {
    const t = nextTurn(q, conditions, initialShop, look.items, pins, clothes);
    assert(!t.clarify, t.clarify);
    conditions = t.intent;
    pins = t.pins;
    const updated = generate({
      current: look.items,
      intent: conditions,
      locked: pins,
    });
    if (q === "只换上衣")
      assert.deepEqual(
        updated.items
          .filter((i) => !look.items.includes(i))
          .map((g) => g.category),
        ["上装"],
      );
    look = updated;
  }
  assert.equal(conditions.dayOffset, 1);
  assert.equal(conditions.occasion, "约会聚餐");
  assert.equal(conditions.tone, "休闲");
  assert(conditions.onlyOwned);
  assert.deepEqual(pins, ["user-loafers"]);
  assert(!look.items.some((g) => g.name.includes("牛仔")));
});
test("Ambiguous color and conflict require clarification", () => {
  assert(turn("换个颜色，其他不变").clarify);
  assert.equal(turn("上衣换个颜色").intent.change, "上装");
  assert(turn("这双鞋磨脚", base.intent, ["user-loafers"]).conflict);
  assert(
    !turn("解锁鞋履，这双鞋磨脚", base.intent, ["user-loafers"]).pins.length,
  );
  const old = generate();
  const intent = turn("换双鞋").intent;
  assert.match(
    explain(generate({ intent, current: old.items }), old.items, intent),
    /没有其他/,
  );
});
test("Strict mode, laundry and memory stay out of candidates", () => {
  const intent = turn("只用我的衣橱，预算三百").intent;
  assert.equal(intent.budget, 300);
  assert.equal(intent.shopping, false);
  assert.equal(generate({ intent, garments: seedGarments }).items.length, 0);
  const garments = clothes.map((g) =>
    g.category === "鞋履" ? { ...g, available: false } : g,
  );
  const prefs = {
    enabled: true,
    entries: [{ scene: "日常通勤", kind: "避开", term: "牛仔" }],
  };
  const active = withMemory(intent, prefs, garments, "日常通勤");
  const look = generate({ garments, intent: active });
  assert(look.missing.includes("鞋履"));
  assert(!look.options.flat().some((g) => g.name.includes("牛仔")));
  assert.deepEqual(
    withMemory(intent, { ...prefs, enabled: false }, garments, "日常通勤")
      .excludes,
    [],
  );
  assert.deepEqual(
    withMemory(intent, prefs, garments, "约会聚餐").excludes,
    [],
  );
});
test("Budget alone never opens shopping, explicit shopping retains the ceiling", () => {
  const t = turn("预算控制在300元以内");
  assert.equal(t.shopping.open, false);
  assert.equal(t.intent.budget, 300);
  const buy = nextTurn(
    "下周想买一件开衫",
    t.intent,
    t.shopping,
    [],
    [],
    clothes,
  );
  assert.equal(buy.shopping.budget, 300);
  assert.equal(buy.shopping.open, true);
  assert.equal(turn("预算不限", buy.intent).intent.budget, null);
});
test("Anchor and alternate looks retain a locked bag, dress covers both slots", () => {
  const variants = variations(generate({ locked: ["user-bag"] }), ["user-bag"]);
  assert.equal(variants.length, 3);
  assert(variants.every((group) => group.some((g) => g.id === "user-bag")));
  const dress = { ...clothes[2], name: "吊带连衣裙", id: "dress" };
  const look = generate({ garments: [...clothes, dress], locked: ["dress"] });
  assert(!look.items.some((g) => g.category === "上装"));
  assert(!look.missing.includes("上装"));
  assert(!look.options.flat().some((g) => g.category === "上装"));
});
test("Provider cannot invent an ID or forecast, and an unavailable lock is rejected", () => {
  const context = stylistContext(base, []);
  assert.deepEqual(context.forecast, []);
  assert.equal(
    validateAdvice(
      {
        ids: context.slots.map(() => "fake"),
        reason: "test",
        replacement: "a",
      },
      context,
    ),
    undefined,
  );
  const t = nextTurn(
    "只换上衣",
    base.intent,
    initialShop,
    generate().items,
    ["user-loafers"],
    clothes.map((g) => ({ ...g, available: false })),
  );
  assert(t.conflict);
});

test("A week uses real inventory, honors reservations and flags repetitions", () => {
  const days = Array.from({ length: 7 }, (_, n) => ({
    ...base,
    date: localDate(n),
    garments: [...clothes, ...seedGarments],
    locked: n === 1 ? ["user-jeans"] : [],
  }));
  const results = draftWeek(days);
  assert(
    results.every(
      (r) => !r.hasForecast && r.items.every((g) => g.id.startsWith("user-")),
    ),
  );
  assert(results[1].items.some((g) => g.id === "user-jeans"));
  assert(results.some((r) => r.repeated));
  const broken = draftWeek([{ ...days[0], locked: ["gone"] }])[0];
  assert.equal(broken.valid, false);
  assert.match(colorAdvice(["棕色", "黑色"]), /偏深/);
  assert.match(colorAdvice(["米色", "黑色"]), /上浅下深/);
});

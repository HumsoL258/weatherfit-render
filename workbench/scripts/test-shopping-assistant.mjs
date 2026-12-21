import "./offer-modules.mjs";
import test from "node:test";
import assert from "node:assert/strict";
const { describeShop, localShopPlan, validShopPlan } =
  await import("../src/lib/shop-planner.ts");
const { initialShop } = await import("../src/lib/shopping.ts");
const { POST } = await import("../src/app/api/workbench/assistant/route.ts");
const { nextTurn } = await import("../src/lib/conversation.ts");
const { localIntent } = await import("../src/lib/weatherfit.ts");
const outfit = {
  occasion: "日常通勤",
  items: [
    { category: "上装", name: "米白针织衫", color: "白" },
    { category: "下装", name: "黑西裤", color: "黑" },
  ],
};
const plan = {
  category: "外套",
  kind: "开衫",
  occasion: "约会聚餐",
  reason: "开衫配黑西裤，颜色呼应。",
  tip: "袖口挽一圈。",
};
test("购物入口识别需求、现有衣物与预算", () => {
  const a = describeShop(
    "搭配我的黑色西裤，帮我挑一件白色衬衫，预算两百元",
    initialShop,
  );
  assert.deepEqual(
    [a.color, a.kind, a.category, a.budget, a.open],
    ["白", "衬衫", "上装", 200, true],
  );
  const b = describeShop("改成女款，别超过一百五", a);
  assert.deepEqual(
    [b.fit, b.budget, b.color, b.category],
    ["女", 150, "白", "上装"],
  );
  assert.match(localShopPlan("通勤", b, outfit).reason, /白色衬衫，搭配黑西裤/);
  const c = describeShop("下周末想买运动鞋", b);
  assert.deepEqual(
    [c.color, c.category, c.kind, c.budget],
    ["", "鞋履", "运动鞋", 150],
  );
  const d = nextTurn(
    "衣橱加一件外套，预算三百元",
    localIntent(""),
    initialShop,
    [],
    [],
    [],
  );
  assert.equal(d.shopping.open, true);
});
test("拒购、急用和硬约束不能绕过筛选", () => {
  const r = describeShop("下周面试买件外套", initialShop);
  for (const msg of [
    "现在就要出门，买件外套",
    "不要了",
    "只用我的衣服",
    "预算0元",
  ])
    assert.equal(describeShop(msg, r).blocked, true, msg);
  for (const msg of ["必须明天到货", "要求包邮", "只要纯羊毛"])
    assert.equal(describeShop(msg, r).strict, true, msg);
});
test("模型不能覆盖明确条件或捏造报价和链接", () => {
  assert.deepEqual(validShopPlan(plan, { category: "外套" }), plan);
  for (const req of [
    { category: "鞋履" },
    { kind: "风衣" },
    { avoid: ["开衫"] },
  ])
    assert.equal(validShopPlan(plan, req), undefined);
  for (const bad of [
    { kind: "运动鞋" },
    { tip: "售价99元" },
    { reason: "https://test.invalid/" },
    { occasion: "促销" },
  ])
    assert.equal(validShopPlan({ ...plan, ...bad }, {}), undefined);
});
test("购物模型接口仅发送必要标签，验证输出，无密钥或无效回答回退", async (t) => {
  const previous = process.env.SHUAI_API_KEY;
  t.after(() => {
    if (previous === undefined) delete process.env.SHUAI_API_KEY;
    else process.env.SHUAI_API_KEY = previous;
  });
  let result = plan;
  const stub = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://api.shuaiapi.com/v1/chat/completions");
    const payload = JSON.parse(init.body);
    assert.doesNotMatch(init.body, /DO_NOT_SEND/);
    assert.equal(
      JSON.parse(payload.messages[1].content).context.items.length,
      2,
    );
    return Response.json({
      choices: [{ message: { content: JSON.stringify(result) } }],
    });
  });
  const send = async () =>
    (
      await POST(
        new Request("http://localhost/api/workbench/assistant", {
          method: "POST",
          body: JSON.stringify({
            mode: "shop",
            message: "聚餐想加一件外套",
            shopping: {
              category: "外套",
              address: "DO_NOT_SEND",
              items: outfit.items.map((i) => ({
                ...i,
                image: "DO_NOT_SEND",
                id: "DO_NOT_SEND",
              })),
            },
          }),
        }),
      )
    ).json();
  delete process.env.SHUAI_API_KEY;
  assert.equal((await send()).source, "rules");
  assert.equal(stub.mock.callCount(), 0);
  process.env.SHUAI_API_KEY = "mock";
  assert.deepEqual(await send(), { source: "shuai", plan });
  result = { ...plan, category: "配饰" };
  assert.equal((await send()).source, "rules");
});

// Isolated browser guest. Hold each synthetic model response until the waiting UI is verified.
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.TEST_URL || "http://127.0.0.1:3082";
const home = ".consult .chat-turn";
const shop = ".shopping-plan .chat-turn";

function mockReply(payload, reason) {
  const tip = "袖口稍微挽起，露出一点手腕。";
  if (payload.mode === "shop")
    return {
      source: "shuai",
      plan: {
        category: "上装",
        kind: "衬衫",
        occasion: "日常通勤",
        reason,
        tip,
      },
    };
  return {
    source: "shuai",
    advice: {
      ids: payload.context.slots.map((slot) => slot[0].id),
      reason,
      replacement: tip,
      alternative: null,
      keyword: "",
    },
  };
}

async function verify(page) {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.setDefaultTimeout(12000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.route("**/*", async (route) => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== new URL(base).origin) return route.abort();
    if (!pathname.includes("/api/")) return route.continue();
    if (pathname.endsWith("/weather"))
      return route.fulfill({ json: { locationKey: "sample" } });
    if (pathname.endsWith("/shop-control"))
      return route.fulfill({
        json: { approved: [], blocked: [], pilot: 0, disabled: false },
      });
    return route.fulfill({ json: [] });
  });
  await page.goto(base);
  await page.locator(".outfit-grid").waitFor();

  async function ask(
    scope,
    question,
    reply,
    { reduced = false, cancel = false, local = false } = {},
  ) {
    const isHome = scope === home;
    const turn = page.locator(scope);
    const prompt = page.getByLabel(
      isHome ? "输入穿搭需求" : "描述加一件的穿搭需求",
    );
    const pending = Promise.withResolvers();
    await page.route("**/api/workbench/assistant", pending.resolve, { times: 1 });
    await prompt.fill(question);
    await Promise.all([
      page.waitForRequest("**/api/workbench/assistant"),
      button(isHome ? "发送穿搭问题" : "推荐搭配").click(),
    ]);
    const route = await pending.promise;
    const sent = turn.locator(".chat-question").filter({ hasText: question });
    const dots = turn.locator(".chat-answer .thinking-dots > i");
    await sent.waitFor();
    await dots.first().waitFor();
    assert.equal(await dots.count(), 3);
    assert.equal(await page.locator(".thinking-dots:visible").count(), 1);
    assert.equal(
      await page
        .locator(".chat-question:visible")
        .filter({ hasText: question })
        .count(),
      1,
    );
    assert.equal(await prompt.inputValue(), "");
    assert.equal(await turn.getByRole("status").textContent(), "正在思考");
    if (reduced) {
      assert(
        await dots.evaluateAll((nodes) =>
          nodes.every((node) =>
            node
              .getAnimations()
              .every((a) => a.effect.getTiming().duration <= 1),
          ),
        ),
      );
    } else {
      await page.waitForFunction((scope) => {
        const dots = [
          ...document.querySelectorAll(scope + " .thinking-dots > i"),
        ];
        const ys = dots.map((dot) => dot.getBoundingClientRect().y);
        return (
          dots.length === 3 &&
          dots.every((dot) => dot.getAnimations().length) &&
          Math.max(...ys) - Math.min(...ys) > 1
        );
      }, scope);
    }
    if (cancel) await button("新对话").click();
    if (local) await turn.getByRole("button", { name: "使用本地建议" }).click();
    await route.fulfill({
      json: mockReply(route.request().postDataJSON(), reply),
    });
    await dots.first().waitFor({ state: "detached" });
    if (cancel) {
      await sent.waitFor({ state: "detached" });
      assert(
        !(await page.locator(".consult").innerText()).includes(reply),
        "cancelled reply leaked",
      );
      return;
    }
    if (!reduced) {
      await page.waitForFunction((scope) => {
        const letters = [
          ...document.querySelectorAll(scope + " .chat-answer .reply-glyph"),
        ];
        const opacity = (el) => Number(getComputedStyle(el).opacity);
        return (
          letters.length > 2 &&
          opacity(letters[0]) > 0.6 &&
          opacity(letters.at(-1)) < 0.3
        );
      }, scope);
    }
    const answer = turn.locator(".chat-answer");
    await answer.waitFor();
    await page.waitForFunction(
      ({ scope, reply, local }) => {
        const bubble = document.querySelector(scope + " .chat-answer");
        return (
          bubble?.textContent &&
          (local || bubble.textContent.includes(reply)) &&
          [...bubble.querySelectorAll(".reply-glyph")].every(
            (el) => Number(getComputedStyle(el).opacity) === 1,
          )
        );
      },
      { scope, reply, local },
    );
    if (local)
      assert(
        !(await answer.textContent()).includes(reply),
        "late reply replaced local advice",
      );
    assert.equal(await sent.textContent(), question);
    const requestBox = await sent.boundingBox();
    const replyBox = await answer.boundingBox();
    assert(
      requestBox.y + requestBox.height <= replyBox.y &&
        requestBox.x > replyBox.x,
      "expected a right-aligned question above a separate reply",
    );
    if (reduced)
      assert(
        await answer.evaluate(
          (node) =>
            !node
              .getAnimations({ subtree: true })
              .some((a) => a.effect.getTiming().duration > 1),
        ),
      );
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      "horizontal overflow at " + page.viewportSize().width,
    );
  }

  await ask(
    home,
    "明天约会穿什么",
    "针织衫搭配直筒长裤，走路和坐下时都会更自在。",
  );
  // Resending the same question must restart the animation.
  await ask(home, "明天约会穿什么", "不应覆盖本地回复。", { local: true });
  await page.locator(".consult-head summary").click();
  const previous = page.locator(".past .chat-answer");
  assert.match(await previous.innerText(), /直筒长裤/);
  const original = await previous.innerText();
  await button("撤销").click();
  const restored = page.locator(home);
  assert.equal(await restored.locator(".chat-answer").innerText(), original);
  assert.equal(
    await restored.locator(".chat-caption span").first().innerText(),
    "AI 助手",
  );
  assert.equal(
    await restored.locator(".reply-glyph, .thinking-dots").count(),
    0,
  );
  await ask(home, "后天去面试怎么穿", "已取消的回答不应恢复。", {
    cancel: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await button("衣橱加一件").click();
  await ask(
    shop,
    "通勤推荐一件衬衫",
    "米色衬衫搭配深色直筒长裤，明暗对比更利落。",
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 840 });
  await ask(shop, "衬衫预算改成两百元", "保留西裤，可以试试浅蓝色衬衫。", {
    reduced: true,
  });
  await button("新对话").click();
  await ask(home, "今天见客户穿什么", "西裤配素色衬衫，领口不需要过多装饰。", {
    reduced: true,
  });
  assert.deepEqual(errors, []);
}

(async () => {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
  });
  try {
    const page = await browser.newPage({
      locale: "zh-CN",
      viewport: { width: 1366, height: 768 },
    });
    await verify(page);
    console.log(
      "PASS: home and shop chat bubbles, three bouncing dots, sequential reveal, cancellation, reduced motion and narrow layouts.",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

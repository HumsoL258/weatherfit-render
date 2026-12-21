const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const dir = process.env.WF_SHOTS || "tmp/assistant-shots";
const url = process.env.TEST_URL || "http://127.0.0.1:3077";
fs.mkdirSync(dir, { recursive: true });
(async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const p = await browser.newPage({
    reducedMotion: "reduce",
    viewport: { width: 1440, height: 940 },
  });
  const errors = [],
    sent = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("request", (r) => {
    if (r.method() === "POST") sent.push([r.url(), r.postDataBuffer()?.length]);
  });
  const button = (name) => p.getByRole("button", { name, exact: true }).first();
  const shot = (name) => p.screenshot({ path: dir + "/" + name + ".png" });
  const ask = async (msg) => {
    await p.getByLabel("输入穿搭需求").fill(msg);
    await button("发送穿搭问题").click();
    await p.locator(".consult-query").filter({ hasText: msg }).waitFor();
  };
  const clothes = () =>
    p.locator(".outfit-grid .garment-text strong").allTextContents();
  p.setDefaultTimeout(6500);
  try {
    await p.route("**/*", (r) =>
      r.request().url().startsWith(url) ? r.continue() : r.abort(),
    );
    await p.route("**/api/workbench/weather*", (r) =>
      r.fulfill({ json: { locationKey: "test" } }),
    );
    await p.route("**/api/workbench/assistant", (r) => r.abort());
    await p.route("**/api/workbench/offers*", (r) => r.abort());
    await p.goto(url);
    await p.waitForTimeout(450);
    await shot("home");
    await ask("只用我的衣橱");
    assert.equal((await clothes()).length, 0);
    await button("新对话").click();
    await button("看我这身").click();
    const n = sent.length;
    await p
      .getByLabel("上传穿搭照")
      .setInputFiles("public/fashion/editorial.webp");
    await p.locator(".mirror .stylist-reply").waitFor({ timeout: 18000 });
    await shot("mirror");
    assert.deepEqual(sent.slice(n), []);
    await p.keyboard.press("Escape");
    const { seedGarments } = await import("../src/lib/weatherfit.ts");
    const wardrobe = seedGarments.map((g) => ({
      ...g,
      id: "my-" + g.id,
      image:
        "data:image/webp;base64," +
        fs.readFileSync("public/fashion/" + g.id + ".webp").toString("base64"),
    }));
    wardrobe.push({
      ...wardrobe[3],
      id: "alternate",
      name: "白色运动鞋",
      image: undefined,
      color: "白色",
      style: "休闲",
    });
    await p.evaluate(async (wardrobe) => {
      const db = await new Promise((r) => {
        let q = indexedDB.open("weatherfit");
        q.onsuccess = () => r(q.result);
      });
      await new Promise((r) => {
        const t = db.transaction("workspace", "readwrite");
        t.objectStore("workspace").put({ wardrobe }, "weatherfit-web:v1");
        t.oncomplete = r;
      });
    }, wardrobe);
    await p.reload();
    await p.waitForTimeout(350);
    await ask("明天约会穿什么");
    await ask("只用我的衣橱");
    await ask("保留这双鞋");
    await ask("不想穿牛仔裤");
    const prev = await clothes();
    await ask("只换上衣");
    const after = await clothes();
    assert.equal(prev.filter((s, i) => s !== after[i]).length, 1);
    assert(!after.join("").includes("牛仔"));
    const labels = await p.locator(".filters").innerText();
    for (const t of ["明天", "约会聚餐", "锁定", "仅本人衣橱"])
      assert(labels.includes(t), labels);
    await button("撤销").click();
    assert.deepEqual(await clothes(), prev);
    await button("对比方案").click();
    for (const width of [1440, 1024, 768, 390]) {
      await p.setViewportSize({ width, height: 930 });
      await p.locator(".outfit-section").evaluate((el) => el.scrollIntoView());
      await p.waitForTimeout(200);
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
      await shot("turns-" + width);
    }
    await button("新对话").click();
    await ask("锁定这双鞋");
    await p.getByLabel("输入穿搭需求").fill("这双鞋磨脚");
    await button("发送穿搭问题").click();
    await button("解锁这件并继续调整").click();
    assert((await clothes()).includes("白色运动鞋"));
    await button("新对话").click();
    await p.getByLabel("输入穿搭需求").fill("黑色西装怎么搭");
    await button("发送穿搭问题").click();
    await button("我有这件，加入衣橱并试搭").click();
    await p.locator(".look-options").waitFor();
    assert((await clothes()).includes("黑色西装"));
    await p.locator(".look-options button").nth(1).click();
    assert((await clothes()).includes("黑色西装"));
    await button("新对话").click();
    await ask("以后通勤不穿牛仔裤");
    await button("确认要记住的偏好").click();
    await button("开启并保存这条偏好").click();
    await p.reload();
    await p.waitForTimeout(400);
    await button("更多").click();
    await button("偏好记忆").click();
    assert.match(await p.locator(".memory-list").innerText(), /牛仔裤/);
    await p.locator(".memory-list").getByText("删除", { exact: true }).click();
    await p.keyboard.press("Escape");
    await button("今天穿这套").click();
    await button("确认实际穿了").click();
    await button("已记录实穿").waitFor();
    await ask("只换鞋");
    await button("今天穿这套").click();
    await button("更正今日实穿").click();
    await button("已记录实穿").waitFor();
    const final = await clothes();
    await p.waitForTimeout(300);
    const data = await p.evaluate(
      () =>
        new Promise((res) => {
          const q = indexedDB.open("weatherfit");
          q.onsuccess = () => {
            let r = q.result
              .transaction("workspace")
              .objectStore("workspace")
              .get("weatherfit-web:v1");
            r.onsuccess = () =>
              res({ logs: r.result.logs, entries: r.result.journal.entries });
          };
        }),
    );
    assert.equal(data.logs.length, 1);
    assert.equal(data.entries.length, 0);
    assert.deepEqual(data.logs[0].names, final);
    assert.equal(data.logs[0].itemIds.length, final.length);
    await p.getByLabel("输入穿搭需求").fill("规划一周穿搭");
    await button("发送穿搭问题").click();
    await p.locator(".week-day").first().waitFor();
    assert.equal(await p.locator(".week-day").count(), 7);
    await button("存入计划").click();
    await button("解除预选").waitFor();
    await p.locator(".week-plan").evaluate((el) => el.scrollIntoView());
    await shot("week");
    await button("解除预选").click();
    assert.deepEqual(errors, []);
    console.log(
      "PASS: sample isolation, local photo without upload, five turns, undo, four widths, memory deletion, wear correction, lock conflict, anchor, week",
    );
  } catch (e) {
    await shot("error");
    console.log(
      errors,
      await p
        .locator("body")
        .innerText()
        .then((s) => s.slice(0, 640)),
    );
    throw e;
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

// node scripts/check-brand-products.mjs [--offline | --refresh] [商品 ID ...]
// 仅 --refresh 写回官网核验结果。网络故障不续期，明确失效的单品立即暂停。
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const { items } = JSON.parse(
  readFileSync(
    new URL("../shared/brand-products.json", import.meta.url),
    "utf8",
  ),
);
const requested = process.argv
  .slice(2)
  .filter((arg) => arg !== "--offline" && arg !== "--refresh");
const ids = new Set();
const urls = new Set();

// Public product photos are references for an explicit lookup only. Keep
// the merchant URL, never a cached copy or a gallery/recommendation URL.
function productImage(brand, value) {
  if (typeof value !== "string" || value.length > 600) return false;
  const path =
    brand === "ZARA"
      ? /^https:\/\/static\.zara\.cn\/assets\/public\/[a-zA-Z0-9_\/-]+\.jpe?g(?:\?[a-zA-Z0-9_=&-]+)?$/
      : /^https:\/\/asset\.hm\.com\.cn\/media\/catalog\/product\/[a-zA-Z0-9_\/-]+\.jpe?g(?:\?[a-zA-Z0-9_/=,&-]+)?$/;
  return path.test(value);
}

assert(Array.isArray(items) && items.length > 0, "目录为空");
for (const row of items) {
  const { id, brand, sku, url, price, name, color, checked } = row;
  assert(!ids.has(id) && !urls.has(url), "重复商品 " + id);
  assert(
    name?.trim() && color?.trim() && Number.isFinite(price) && price > 0,
    "缺少名称、颜色或价格 " + id,
  );
  assert(
    Number.isFinite(Date.parse(checked)) && Date.parse(checked) <= Date.now(),
    "核验时间错误 " + id,
  );
  if (brand === "ZARA") {
    assert.match(sku, /^\d{4}\/\d{3}\/\d{3}$/);
    const code = sku.replaceAll("/", "");
    assert.equal(id, "zara-" + code);
    assert.match(
      url,
      /^https:\/\/www\.zara\.cn\/cn\/zh\/[^/?#\\]+-p\d{8}\.html$/,
    );
    // Footwear and bags use a leading 1 in place of the apparel prefix 0.
    assert(
      new RegExp("-p[01]" + code.slice(0, 7) + "\\.html$").test(url),
      "货号与链接不符 " + id,
    );
  } else {
    assert.equal(brand, "H&M");
    assert.match(sku, /^\d{10}$/);
    assert.equal(id, "hm-" + sku);
    assert.equal(
      url,
      "https://www.hm.com.cn/items/espier-detail?article_number=" + sku,
    );
  }
  assert.equal(new URL(url).href, url);
  if (row.image) assert(productImage(brand, row.image), "商品图来源错误 " + id);
  ids.add(id);
  urls.add(url);
}
for (const id of requested) assert(ids.has(id), "未知商品 " + id);
console.log("本地目录校验通过，共 " + ids.size + " 款");

function loadBrowser() {
  const require = createRequire(import.meta.url);
  try {
    return require(process.env.PLAYWRIGHT_MODULE || "playwright").chromium;
  } catch {
    // 兼容本地 Codex 环境的独立工具目录，无需给生产应用引入浏览器依赖。
    const fallback = join(
      homedir(),
      ".cache",
      "codex-runtimes",
      "codex-primary-runtime",
      "dependencies",
      "node",
      "node_modules",
      "playwright",
    );
    try {
      return require(fallback).chromium;
    } catch {
      throw new Error(
        "请先安装 playwright 及 Chromium，或加 --offline 仅检查本地数据",
      );
    }
  }
}

// 只处理这两个官网公开目录的通用规则。有访问限制或规则不可读就停止该站核验。
async function rulesFor(origin) {
  const response = await fetch(origin + "/robots.txt", {
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 404) return [];
  assert(response.ok, "robots.txt HTTP " + response.status);
  const patterns = [];
  let applies = false;
  for (const line of (await response.text()).split(/\r?\n/)) {
    const [key, value] = line
      .split("#")[0]
      .toLowerCase()
      .split(":")
      .map((s) => s.trim());
    if (key === "user-agent") applies = value === "*";
    if (!applies || !value) continue;
    if (key === "crawl-delay") assert(Number(value) <= 2, "需延长巡检间隔");
    if (key === "disallow") {
      const escaped = value
        .replace(/[.+?^{}()|[\]\\]/g, "\\$&")
        .replaceAll("*", ".*");
      patterns.push(new RegExp("^" + escaped, "i"));
    }
  }
  return patterns;
}

function readDetail() {
  const zara = location.hostname === "www.zara.cn";
  const text = (document.querySelector("main") || document.body).innerText;
  const detail = text.split(zara ? "\n描述" : "\n商品详情")[0];
  const sku = zara
    ? detail.match(/\d{4}\/\d{3}\/\d{3}/)?.[0]
    : new URL(location.href).searchParams.get("article_number");
  const [name, color] = zara
    ? document.title.split(" | ZARA")[0].split(" - ")
    : [document.title.split("-")[0], detail.match(/颜色-([^\n]+)/)?.[1]];
  const header = detail.split(zara ? sku : "颜色-")[0];
  const prices = [...header.matchAll(/¥\s*([\d,]+\.\d\d)/g)];
  // H&M 的折扣价在吊牌价之前，ZARA 的现价在所有历史价之后。
  const price = Number(prices.at(zara ? -1 : 0)?.[1].replaceAll(",", ""));
  const button = document.querySelector(
    zara
      ? "button.product-detail-cart-buttons__add-to-cart"
      : "button.actions__add",
  );
  const purchase = Boolean(
    button?.offsetWidth &&
    button.offsetHeight &&
    button.textContent.trim() === (zara ? "添加" : "加入购物袋") &&
    !button.matches(":disabled,[aria-disabled=true]"),
  );
  const stock = zara
    ? [...document.querySelectorAll('script[type="application/ld+json"]')].some(
        (script) => {
          try {
            const group = JSON.parse(script.textContent);
            return group.hasVariant?.some(
              (v) =>
                v.color === color &&
                v.offers?.priceCurrency === "CNY" &&
                Number(v.offers.price) === price &&
                v.offers.availability === "https://schema.org/InStock",
            );
          } catch {
            return false;
          }
        },
      )
    : [
        ...document.querySelectorAll(".pdp-size-section-item:not(.with-line)"),
      ].some(
        (el) =>
          el.offsetWidth &&
          !el.matches(".disabled,[aria-disabled=true]") &&
          // Apparel uses letter or numeric sizes, shoes use millimetres and EU sizes.
          /^(?:1[5-9]\d\/\d{2,3}[AB]\s*\((?:[XSML]+|[3-6]\dT?)\)|2[2-9]\d\(\d(?:\.\d)?\)\s*\((?:3[5-9]|4\d)\))$/.test(
            el.textContent.trim(),
          ),
      );
  const unavailable =
    /售罄|已下架|商品不存在|已售完|通知我|到货通知|coming soon/i.test(detail);
  // The first full-size H&M product image belongs to the selected article.
  // Only use the selected colour's own gallery or its social preview on ZARA.
  const image = zara
    ? document.querySelector('meta[property="og:image"]')?.content
    : document.querySelector(".goods-img img.foreground-image")?.currentSrc;
  return {
    sku,
    name,
    color,
    price,
    purchase,
    stock,
    unavailable,
    image,
    identity: detail.includes(name) && detail.includes(color),
  };
}

async function verifyImage(page, url) {
  return page.evaluate(async (src) => {
    const image = new Image();
    image.referrerPolicy = "no-referrer";
    image.src = src;
    const decoded = await Promise.race([
      image.decode().then(() => true, () => false),
      new Promise((resolve) => setTimeout(() => resolve(false), 6500)),
    ]);
    return decoded && image.naturalWidth >= 240 && image.naturalHeight >= 240;
  }, url);
}

async function checkOnline(rows) {
  const browser = await loadBrowser().launch({
    channel: process.platform === "win32" ? "msedge" : undefined,
  });
  const blocked = new Set();
  const rules = new Map();
  let good = 0,
    modified = false;
  try {
    const page = await browser.newPage({ locale: "zh-CN" });
    const preview = await browser.newPage();
    for (const row of rows) {
      const { origin, pathname, search } = new URL(row.url);
      try {
        if (blocked.has(origin)) continue;
        if (!rules.has(origin)) rules.set(origin, await rulesFor(origin));
        assert(
          !rules.get(origin).some((r) => r.test(pathname + search)),
          "站点规则限制访问",
        );
        const response = await page.goto(row.url, {
          waitUntil: "domcontentloaded",
          timeout: 18000,
        });
        if ([401, 403, 429].includes(response?.status())) blocked.add(origin);
        if (response?.status() === 404 || response?.status() === 410) {
          row.unavailable = true;
          modified = true;
        }
        assert(response?.ok(), "HTTP " + response?.status());
        await wait(2000);
        if (
          /验证码|安全验证|access denied|captcha/i.test(await page.title()) ||
          /\/(?:login|captcha|challenge)/i.test(page.url())
        ) {
          blocked.add(origin);
          throw new Error("出现登录或验证，暂停该站点");
        }
        assert.equal(page.url(), row.url, "发生跳转，需人工复核");
        const current = await page.evaluate(readDetail);
        // A timeout or an empty page is not evidence of a delisting. Only
        // suspend an identified listing, with no changes to the stored price.
        if (
          current.unavailable ||
          (current.identity &&
            current.sku &&
            current.price > 0 &&
            (current.sku !== row.sku ||
              current.name !== row.name ||
              current.color !== row.color ||
              current.price !== row.price ||
              !current.stock ||
              !current.purchase))
        ) {
          row.unavailable = true;
          modified = true;
        }
        assert(!current.unavailable, "售罄、下架或待补货");
        for (const key of ["sku", "name", "color", "price"]) {
          assert.equal(
            current[key],
            row[key],
            key + " 已变化或无法核实，页面值 " + current[key],
          );
        }
        assert(
          current.identity && current.purchase && current.stock,
          "商品、可选尺码或购买入口未核实",
        );
        if (
          productImage(row.brand, current.image) &&
          (await verifyImage(preview, current.image))
        ) {
          row.image = current.image;
        } else {
          delete row.image;
          console.warn("官网主图暂不可用", row.id);
        }
        console.log("通过", row.id, row.name, row.color, "¥" + row.price);
        good++;
        row.checked = new Date().toISOString();
        delete row.unavailable;
        modified = true;
      } catch (error) {
        if (!rules.has(origin)) blocked.add(origin);
        console.error(
          "待复核",
          row.id,
          error.message.split("\n")[0].slice(0, 180),
        );
        process.exitCode = 1;
        await wait(2000);
      }
    }
  } finally {
    await browser.close();
  }
  console.log(
    new Date().toISOString(),
    "官网核验通过 " + good + "/" + rows.length + "，仅反映核验时页面状态",
  );
  return modified;
}

const refresh = process.argv.includes("--refresh");
const offline = process.argv.includes("--offline");
assert(!(refresh && offline), "更新时间需要联网核验");
const modified =
  !offline &&
  (await checkOnline(
    items.filter((row) => !requested.length || requested.includes(row.id)),
  ));
if (refresh && modified) {
  const path = new URL("../shared/brand-products.json", import.meta.url);
  const tmp = new URL("./brand-products-" + process.pid + ".tmp", path);
  writeFileSync(
    tmp,
    JSON.stringify(
      {
        checked: new Date(
          Math.max(...items.map((row) => Date.parse(row.checked))) +
            8 * 3600_000,
        )
          .toISOString()
          .slice(0, 10),
        items,
      },
      null,
      2,
    ) + "\n",
    { flag: "wx" },
  );
  renameSync(tmp, path);
}

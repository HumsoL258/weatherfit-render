import type { LiveQuery } from "./live-query";
import type { ExternalProduct } from "./shopping";
import seed from "../../shared/brand-products.json";
import rules from "../../shared/shopping-rules.json";

// Only the public Chinese storefront is queried. The local catalogue is used
// for novelty ordering and takedowns, never to construct a live result.
const catalogue = new Map<string, { id: string; unavailable?: boolean }>(
  seed.items.map((item) => [item.id, item]),
);
const storefront = "https://www.hm.com.cn/items";
const photo =
  /^https:\/\/asset\.hm\.com\.cn\/media\/catalog\/product\/[\w/-]+\.jpe?g(?:\?[\w/=,&-]+)?$/;
const labels = {
  上装: "上衣",
  下装: "裤子",
  鞋履: "鞋子",
  外套: "外套",
  配饰: "配饰",
};
const terms: Record<string, RegExp> = {
  针织衫: /套衫|毛衣|针织衫|针织上衣|jumper/i,
  西装: /西装外套|西装夹克|西装上衣|西装$|西服/,
  西裤: /西裤|西装裤|西服裤/,
  衬衫: /衬[衫衣](?!裙|式|外套|夹克)/,
  T恤: /t恤/i,
  卫衣: /卫衣|连帽衫/,
  夹克: /夹克|茄克/,
  运动鞋: /运动鞋|跑鞋/,
  双肩包: /双肩包|双肩背包/,
  手提包: /手提包|手提袋/,
};
const broad = Object.entries(rules.categories).map(([pattern, category]) => ({
  pattern: new RegExp(pattern),
  category,
}));
function matchKind(name: string, query: LiveQuery) {
  if (/童装|儿童|婴儿|女童|男童|宝宝|宠物/.test(name)) return false;
  // The storefront also returns e.g. short-sleeved dresses for 短袖.
  if (
    query.category === "上装" &&
    /裙|裤|外套|夹克|风衣|大衣|开衫|套装|睡衣|泳衣|内衣/.test(name)
  )
    return false;
  if (query.kind) {
    if (query.kind === "针织衫" && /马甲|背心/.test(name)) return false;
    if (query.kind === "包" && /钱包|包装|包边|包臀|挂件/.test(name))
      return false;
    return terms[query.kind]?.test(name) ?? name.includes(query.kind);
  }
  return (
    broad.find((rule) => rule.pattern.test(name.replace(/套衫/g, "针织衫")))
      ?.category === query.category
  );
}
function decode(value: string) {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .trim();
}

async function page(url: string, signal: AbortSignal) {
  const result = await fetch(url, {
    cache: "no-store",
    redirect: "error",
    signal,
  });
  if (
    !result.ok ||
    !result.body ||
    !result.headers.get("content-type")?.includes("text/html")
  ) {
    await result.body?.cancel();
    throw new Error("H&M 商品页暂不可用");
  }
  const stream = result.body.getReader(),
    decoder = new TextDecoder();
  let html = "",
    bytes = 0;
  try {
    while (true) {
      const part = await stream.read();
      if (part.done) return html + decoder.decode();
      bytes += part.value.byteLength;
      if (bytes > 1_500_000) throw new Error("H&M 页面超出限制");
      html += decoder.decode(part.value, { stream: true });
    }
  } finally {
    await stream.cancel().catch(() => {});
  }
}

type Candidate = { sku: string; name: string; price: number };
function candidates(html: string, query: LiveQuery) {
  // H&M may show unrelated suggestions below the no-results message.
  if (/未找到匹配商品|没有找到相关|暂无搜索结果/.test(html)) return [];
  const cards = html.split(/<div class="hm-good__item[ "]/).slice(1);
  if (!cards.length && !html.includes("goodList:[]"))
    throw new Error("H&M 搜索结果不可读");
  const found = new Map<string, Candidate>();
  let valid = 0;
  for (const card of cards) {
    const sku = card.match(
      /href="\/items\/espier-detail\?article_number=(\d{10})"/,
    )?.[1];
    const name = decode(
      card.match(/sp-hm-good-name[^>]*>\s*([^<]{1,100})</)?.[1] ?? "",
    );
    const price = Number(
      card
        .match(/hm-price-font[^>]*>\s*¥\s*([\d,]+\.\d\d)\s*</)?.[1]
        ?.replaceAll(",", ""),
    );
    if (!sku || !name || name.length > 70 || !(price > 0 && price < 100000))
      continue;
    valid++;
    if (
      !matchKind(name, query) ||
      price > (query.budget ?? Infinity) ||
      query.avoid.some((term) => name.includes(term))
    )
      continue;
    if (catalogue.get("hm-" + sku)?.unavailable) continue;
    found.set(sku, { sku, name, price });
  }
  if (cards.length && !valid) throw new Error("H&M 搜索字段不可读");
  return [...found.values()]
    .sort(
      (a, b) =>
        Number(catalogue.has("hm-" + a.sku)) -
        Number(catalogue.has("hm-" + b.sku)),
    )
    .slice(0, 6);
}

// The storefront's server-rendered page uses short aliases for repeated
// literals. Only read strings and numbers. Never run merchant JavaScript.
function reader(html: string) {
  const keys = html
    .match(/window\.__NUXT__=\(function\(([\w$,]+)\)\{/)?.[1]
    .split(",");
  const start = html.lastIndexOf("}("),
    end = html.lastIndexOf("));</script>");
  if (!keys || start < 0 || end <= start || keys.length > 2500)
    throw new Error("H&M 详情不可读");
  const args = html.slice(start + 2, end);
  const token =
    /(?:"(?:[^"\\]|\\.)*"|void 0|true|false|null|-?[\d.]+|\{\}|\[\]|Array\(\d+\))(?:,|$)/y;
  const refs = new Map<string, string>();
  for (const key of keys) {
    const value = token.exec(args)?.[0];
    if (!value) throw new Error("H&M 商品字段不可读");
    refs.set(key, value.replace(/,$/, ""));
  }
  if (token.lastIndex !== args.length) throw new Error("H&M 商品字段数不符");
  return (block: string, key: string): string => {
    const match = new RegExp(
      "(?:^|[,{])" + key + ':("(?:[^"\\\\]|\\\\.)*"|[.\\w$-]+)(?=,|}|$)',
    ).exec(block)?.[1];
    const raw = match && (refs.get(match) ?? match);
    if (!raw) return "";
    if (raw.startsWith('"')) return JSON.parse(raw);
    return /^\d+(?:\.\d+)?$/.test(raw) ? raw : "";
  };
}

function item(
  html: string,
  card: Candidate,
  query: LiveQuery,
  url: string,
): ExternalProduct | undefined {
  if (/商品已下架|商品不存在|该商品已售罄/.test(html)) return;
  const field = reader(html);
  const tracker = html.match(/pdpTrackerInfo:\{([^{}]{1,2400})\}/)?.[1];
  const info = html.split("info:{productCollection:")[1];
  if (!tracker || !info) throw new Error("H&M 无法核对商品详情");
  const { sku, name, price } = card;
  const color = field(tracker, "commodity_colour");
  const dept = field(info, "main_dep");
  const fit = dept === "men" ? "男" : dept === "ladies" ? "女" : "";
  const title = decode(html.match(/<title>([^<]{1,180})<\/title>/)?.[1] ?? "");
  if (
    field(tracker, "commodity_id") !== sku ||
    field(tracker, "commodity_name") !== name ||
    !title.startsWith(name + "-" + color + "|") ||
    Number(field(tracker, "sales_price")) !== price ||
    /会员|预售|券/.test(field(tracker, "sales_price_type")) ||
    !fit ||
    (query.fit && query.fit !== fit) ||
    !color ||
    color.length > 24 ||
    (query.color && !color.split("/")[0].includes(query.color)) ||
    query.avoid.some((term) =>
      (color + name + query.kind + fit + "装" + fit + "款").includes(term),
    )
  )
    return;
  const group = field(info, "main_category");
  if (query.kind === "针织衫" && !/jumpers|knitwear/.test(group)) return;
  const variants = info.match(/,variant:\[([^\]]+)\]/)?.[1];
  if (!variants) throw new Error("H&M 无法核对尺码");
  if (
    !variants
      .split("},{")
      .some(
        (size) =>
          field(size, "item_bn").startsWith(sku) &&
          field(size, "approve_status") === "onsale" &&
          field(size, "is_show") === "1" &&
          field(size, "instock") === "1" &&
          Number(field(size, "store")) > 0,
      )
  )
    return;
  const image = field(info.match(/,imgs:\[\{([^}]+)\}/)?.[1] ?? "", "url");
  if (!photo.test(image) || image.length > 600) return;
  const details = info.slice(
    info.lastIndexOf("productCareInstructionsWashing:"),
  );
  const variant = [
    "productNecklineStyle",
    "productFit",
    "productGarmentLength",
    "productSleeveLength",
  ]
    .map((k) => field(details, k))
    .filter(Boolean)
    .join(" · ");
  if (/[<>\u0000-\u001f]/.test(name + color + variant)) return;
  return {
    id: "hm-" + sku,
    sku,
    name,
    price,
    color,
    fit,
    category: query.category,
    kind: query.kind || query.category,
    market: "H&M",
    shop: "H&M 中国官网",
    variant: variant || color + " · 规格请在店内核对",
    url,
    checked: new Date().toISOString(),
    image:
      process.env.WEATHERFIT_PUBLIC_IMAGES_DISABLED === "1" ? undefined : image,
  };
}
export async function searchHm(
  query: LiveQuery,
  signal: AbortSignal,
): Promise<ExternalProduct[]> {
  if (
    (query.market && query.market !== "H&M") ||
    query.skipMarket === "H&M" ||
    process.env.WEATHERFIT_BRANDS_DISABLED === "1" ||
    process.env.WEATHERFIT_OFFERS_DISABLED === "1"
  )
    return [];
  const term =
    query.kind === "针织衫" ? "毛衣" : query.kind || labels[query.category];
  const keyword =
    (query.fit ? query.fit + "装 " : "") +
    (query.color ? query.color + "色" : "") +
    term;
  const list = await page(
    storefront + "?keyword=" + encodeURIComponent(keyword),
    signal,
  );
  const picks = candidates(list, query);
  const results: ExternalProduct[] = [];
  let failed = 0;
  for (let i = 0; i < picks.length; i += 3) {
    signal.throwIfAborted();
    const batch = await Promise.allSettled(
      picks.slice(i, i + 3).map(async (card) => {
        const url = storefront + "/espier-detail?article_number=" + card.sku;
        return item(await page(url, signal), card, query, url);
      }),
    );
    signal.throwIfAborted();
    for (const result of batch) {
      if (result.status === "rejected") failed++;
      else if (result.value) results.push(result.value);
    }
  }
  if (failed && !results.length) throw new Error("H&M 暂时未能核对商品详情");
  return results;
}

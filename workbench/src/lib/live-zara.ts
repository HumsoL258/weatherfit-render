import type { LiveQuery } from "./live-query";
import type { ExternalProduct } from "./shopping";

// Public collections, never individual catalogue entries. Refresh both the
// listing and its ProductGroup markup for each new search.
const collections: Record<string, [string, string, RegExp]> = {
  针织衫: [
    "woman-knitwear-l1152",
    "man-knitwear-l681",
    /针织衫|针织套衫|毛衣|套头衫/,
  ],
  开衫: [
    "woman-knitwear-cardigans-l1156",
    "man-knitwear-cardigans-l685",
    /开衫|针织外套/,
  ],
  衬衫: ["woman-shirts-l1217", "man-shirts-l737", /衬衫/],
  T恤: ["woman-tshirts-l1362", "man-tshirts-l855", /T恤|T 恤/i],
  卫衣: ["woman-sweatshirts-l1320", "man-sweatshirts-l821", /卫衣/],
  牛仔裤: ["woman-jeans-l1119", "man-jeans-l659", /牛仔裤/],
  连衣裙: ["woman-dresses-l1066", "", /连衣裙/],
  半身裙: ["woman-skirts-l1299", "", /半身裙/],
  长裤: [
    "woman-trousers-l1335",
    "man-trousers-l838",
    /长裤|直筒裤|西裤|阔腿裤/,
  ],
  夹克: ["woman-outerwear-l1184", "man-jackets-l640", /夹克/],
  外套: [
    "woman-outerwear-l1184",
    "man-outerwear-l715",
    /外套|风衣|夹克|大衣|羽绒服/,
  ],
  鞋履: ["", "man-shoes-l769", /鞋|靴/],
  运动鞋: ["", "man-sneakers-l7460", /运动鞋/],
  上装: ["woman-tops-l1322", "man-shirts-l737", /上衣|衬衫|T恤|针织衫/],
  下装: ["woman-trousers-l1335", "man-trousers-l838", /裤|裙/],
};
function selection(q: LiveQuery) {
  const name = q.kind || q.category;
  if (!Object.hasOwn(collections, name)) return [];
  const [women, men, match] = collections[name];
  const pages = [
    {
      fit: "女",
      page:
        name === "针织衫" && q.color === "黑"
          ? "woman-knitwear-black-l4195"
          : women,
      match,
    },
    { fit: "男", page: men, match },
  ];
  return pages.filter(({ page, fit }) => page && (!q.fit || q.fit === fit));
}
export function supportsZara(q: LiveQuery) {
  return selection(q).length > 0;
}

const productLink =
  /^https:\/\/www\.zara\.cn\/cn\/zh\/(?:[\w-]|%[A-Fa-f0-9]{2})+-p([01]\d{7})\.html(?:\?v1=\d+)?$/;
async function loadPage(url: string, signal: AbortSignal) {
  const response = await fetch(url, {
    signal,
    cache: "no-store",
    redirect: "error",
  });
  if (
    !response.ok ||
    !response.headers.get("content-type")?.includes("text/html") ||
    !response.body
  )
    throw Error("ZARA unavailable");
  const reader = response.body.getReader(),
    decoder = new TextDecoder();
  let html = "",
    count = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      count += value.byteLength;
      if (count > 8_000_000) throw Error("Unexpected page size");
      html += decoder.decode(value, { stream: true });
      if (
        productLink.test(url) &&
        html.includes('"ProductGroup"') &&
        html.indexOf("</script>", html.indexOf('"ProductGroup"')) !== -1
      )
        break;
    }
    return html + decoder.decode();
  } finally {
    await reader.cancel().catch(() => {});
  }
}

type Candidate = {
  name: string;
  url: string;
  fit: string;
  group: string;
  hasColor: boolean;
};
function listing(
  html: string,
  source: ReturnType<typeof selection>[number],
  q: LiveQuery,
) {
  const found: Candidate[] = [];
  const articles = html.match(/<article\b[^>]*>[\s\S]*?<\/article>/g) ?? [];
  for (const article of articles) {
    const url = article.match(
      /href="(https:\/\/www\.zara\.cn\/cn\/zh\/[^"]+-p\d{8}\.html(?:\?v1=\d+)?)"/,
    )?.[1];
    const group = url?.match(productLink)?.[1];
    const name = article.match(/<h3[^>]*>([^<]{1,70})<\/h3>/)?.[1]?.trim();
    if (
      !name ||
      !url ||
      !group ||
      !source.match.test(name) ||
      /童装|儿童|宠物/.test(name)
    )
      continue;
    const colors = [...article.matchAll(/title="([^"]{1,18})"/g)].map(
      (m) => m[1],
    );
    const hasColor =
      !!q.color && colors.some((color) => color.includes(q.color));
    if (q.color && colors.length && !hasColor) continue;
    const amount = Number(
      article.match(/data-currency="CNY" value="([\d.]+)"/)?.[1],
    );
    if (q.budget && amount > q.budget) continue;
    if (!found.some((p) => p.group === group))
      found.push({ name, url, group, fit: source.fit, hasColor });
  }
  if (!articles.length && !html.includes("product-grid"))
    throw Error("No public listing");
  return found.sort((a, b) => Number(b.hasColor) - Number(a.hasColor));
}

function fromProduct(
  html: string,
  entry: Candidate,
  q: LiveQuery,
): ExternalProduct | undefined {
  const json = html.match(
    /<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]+?)<\/script>/,
  )?.[1];
  if (!json) throw Error("No product data");
  const group = JSON.parse(json);
  if (
    group?.["@type"] !== "ProductGroup" ||
    group.brand?.name !== "ZARA" ||
    group.productGroupID !== entry.group ||
    group.name !== entry.name ||
    !Array.isArray(group.hasVariant)
  )
    return;
  for (const variant of group.hasVariant) {
    const color = variant?.color;
    const tone =
      typeof variant?.sku === "string" &&
      variant.sku.match(/^\d+-(\d{3})-\d+$/)?.[1];
    const offer = variant?.offers;
    if (
      typeof color !== "string" ||
      !color ||
      (q.color && !color.includes(q.color)) ||
      !tone ||
      offer?.availability !== "https://schema.org/InStock" ||
      offer.priceCurrency !== "CNY" ||
      typeof offer.url !== "string" ||
      offer.url.match(productLink)?.[1] !== entry.group
    )
      continue;
    const price = Number(offer.price);
    if (!Number.isFinite(price) || price <= 0 || price > (q.budget ?? 99999))
      continue;
    if (
      q.avoid.some((a) =>
        (color + entry.name + entry.fit + "款" + entry.fit + "装").includes(a),
      )
    )
      continue;
    const code = entry.group.slice(1);
    const sku = code.slice(0, 4) + "/" + code.slice(4) + "/" + tone;
    // The variant's own link selects its colour. Do not use the listing's
    // default link or embed a CDN image that prevents third-party display.
    return {
      id: "zara-" + code + tone,
      sku,
      market: "ZARA",
      shop: "ZARA 中国官网",
      name: entry.name,
      price,
      fit: entry.fit,
      color,
      category: q.category,
      kind: q.kind || q.category,
      url: offer.url,
      variant: color + " · 货号 " + sku,
      checked: new Date().toISOString(),
    };
  }
}

export async function searchZara(
  q: LiveQuery,
  signal: AbortSignal,
): Promise<ExternalProduct[]> {
  const pages = await Promise.allSettled(
    selection(q).map(async (source) =>
      listing(
        await loadPage(
          "https://www.zara.cn/cn/zh/" + source.page + ".html",
          signal,
        ),
        source,
        q,
      ),
    ),
  );
  const lists = pages.flatMap((p) =>
    p.status === "fulfilled" ? [p.value] : [],
  );
  if (!lists.length) throw Error("ZARA unavailable");
  const candidates = [0, 1, 2, 3]
    .flatMap((i) => lists.flatMap((l) => (l[i] ? [l[i]] : [])))
    .slice(0, 4);
  const products: ExternalProduct[] = [];
  let completed = 0;
  for (let i = 0; i < candidates.length; i += 2) {
    if (signal.aborted) break;
    const result = await Promise.allSettled(
      candidates
        .slice(i, i + 2)
        .map(async (item) =>
          fromProduct(await loadPage(item.url, signal), item, q),
        ),
    );
    for (const row of result)
      if (row.status === "fulfilled") {
        completed++;
        if (row.value) products.push(row.value);
      }
  }
  if (candidates.length && !completed)
    throw Error("ZARA product lookup failed");
  return products;
}

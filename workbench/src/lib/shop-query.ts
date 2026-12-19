import rules from "../../shared/shopping-rules.json";
import type { ShopRequest } from "./shopping";
import {
  allMarkets,
  categories,
  parseProductLink,
  searchProducts,
  type Category,
  type Market,
  type Occasion,
  type Outfit,
} from "./weatherfit";

// Only these garment words can reach a platform's search field. Do not concatenate
// a chat message, wardrobe name, location or seller-provided text into a query.
const garments = new Set([
  ...Object.keys(rules.kinds),
  ...Object.values(rules.kinds),
  ...categories,
  "上衣",
  "裤子",
  "鞋子",
  "西装外套",
  "阔腿裤",
  "牛仔外套",
  "防晒衣",
  "女鞋",
  "男鞋",
]);
const itemPattern = new RegExp(
  [...garments]
    .filter((k) => k !== "包")
    .sort((a, b) => b.length - a.length)
    .join("|") + "|包(?!邮|含|括|装|到|裹|退|换|赔|运费|税|月|年)",
  "g",
);
const tones =
  "藏青|卡其|深蓝|浅蓝|藏蓝|雾蓝|天蓝|浅灰|深灰|炭灰|米白|乳白|奶白|米黄|浅粉|酒红|墨绿|军绿|咖啡|焦糖|燕麦|香槟|黑|灰|白|黄|蓝|棕|粉|红|紫|绿|米|橙|驼|杏|银|金|咖|褐";
const tonePattern = new RegExp("^(" + tones + ")色?$");
const fits = new Map([
  ["男", "男款"],
  ["男款", "男款"],
  ["男装", "男款"],
  ["女", "女款"],
  ["女款", "女款"],
  ["女装", "女款"],
  ["不限", ""],
  ["", ""],
  ["通用", "男女同款"],
  ["男女同款", "男女同款"],
]);
const styles =
  /简约|极简|休闲|商务|复古|运动风|学院风|工装风|韩版|法式|中性风|通勤|轻熟|纯色|条纹|格纹|印花|素色|百搭/g;
const details =
  /纯棉|全棉|真丝|亚麻|羊毛|真皮|牛仔|针织|雪纺|灯芯绒|圆领|翻领|[Vv]领|立领|连帽|双排扣|单排扣|宽松|修身|直筒|高腰|中腰|低腰|短款|中长款|长款|薄款|加厚|轻薄|透气|防水|防滑|保暖|速干/g;
const sceneWords: Record<Occasion, string> = {
  日常通勤: "通勤",
  正式会面: "商务",
  休闲出行: "休闲",
  户外活动: "户外",
  约会聚餐: "轻熟",
  运动健身: "运动",
  居家休息: "居家",
  聚会派对: "时尚",
  旅行途中: "轻便",
};

function pairing(category: Category, items: Outfit["items"]) {
  const others = items.filter(
    (item) => item.category !== category && item.available !== false,
  );
  const pieces = others.map((item) => item.name).join(" ");
  if (
    /高腰|阔腿|长裙/.test(pieces) &&
    (category === "上装" || category === "外套")
  )
    return "短款";
  if (
    /西装|衬衫|西裤|皮鞋/.test(pieces) ||
    others.some((item) => item.style === "正式")
  )
    return {
      外套: "挺括",
      上装: "翻领",
      下装: "直筒",
      鞋履: "商务",
      配饰: "简约",
    }[category];
  if (category === "下装" && /短款|短上衣/.test(pieces)) return "高腰";
  if (
    /牛仔|卫衣|帆布鞋/.test(pieces) ||
    others.some((item) => item.style === "休闲")
  )
    return "休闲";
  return others.some((item) => item.style === "简约") ? "简约" : "百搭";
}

function weatherWord(
  category: Category,
  kind: string,
  outfit: Partial<Outfit>,
) {
  if (outfit.forecastAvailable === false) return "";
  if (outfit.rain) {
    if (category === "鞋履") return "防滑";
    if (category === "外套" || /包|背袋/.test(kind)) return "防泼水";
    if (category === "下装" || category === "上装") return "速干";
  }
  if (category === "配饰" && !/围巾|帽|袜|手套|围脖/.test(kind)) return "";
  if (outfit.temperature === undefined) return "";
  if (outfit.temperature < 12 && !/凉鞋|短袖|短裤/.test(kind)) return "保暖";
  if (outfit.temperature >= 25 && !/大衣|棉服|羽绒|雪地/.test(kind))
    return category === "外套" ? "轻薄" : "透气";
  return "";
}

function words(...parts: string[]) {
  return [...new Set(parts.filter(Boolean))].join(" ");
}

export function shopQueries(
  request: Partial<ShopRequest>,
  category: Category,
  outfit: Partial<Outfit> = {},
  notes = "",
): string[] {
  category = request.category ?? category;
  if (
    request.blocked ||
    request.budget === 0 ||
    !categories.includes(category) ||
    request.strictReason?.includes("商品类别")
  )
    return [];
  const kind =
    request.kind && request.kind !== "不限" ? request.kind : category;
  const fit = fits.get(request.fit || "");
  const tone =
    request.color && request.color !== "不限"
      ? request.color.match(tonePattern)?.[1]
      : "";
  if (!garments.has(kind) || fit === undefined || tone === undefined) return [];
  if (
    (kind === "小白鞋" && tone && !tone.includes("白")) ||
    (kind === "男鞋" && fit && fit !== "男款") ||
    (kind === "女鞋" && fit && fit !== "女款")
  )
    return [];
  const base = words(fit, tone ? tone + "色" : "", kind);
  const avoid = [
    ...(request.avoid ?? []),
    ...Array.from(notes.matchAll(new RegExp(rules.avoid, "g")), (m) => m[1]),
  ];
  const liked = notes.replace(
    /(?:不要|别穿|不穿|不想|不喜欢|避开|排除|拒绝|不看|别推荐)[^，。；,;！!\n]*/g,
    (clause) => {
      avoid.push(
        ...(clause.match(styles) ?? []),
        ...(clause.match(details) ?? []),
      );
      return " ";
    },
  );
  const excluded = avoid
    .map((term) =>
      term
        .replace(/色$/, "")
        .replace(/([男女])装/, "$1款")
        .replace("西服", "西装"),
    )
    .filter(Boolean);
  const allowed = (term: string) =>
    !excluded.some((a) => term.replace("西服", "西装").includes(a));
  if (!allowed(base)) return [];
  const scene = request.formal
    ? "商务"
    : outfit.occasion && Object.hasOwn(sceneWords, outfit.occasion)
      ? sceneWords[outfit.occasion]
      : "日常";
  const style = liked.match(styles)?.find(allowed) ?? "";
  const detail = liked.match(details)?.find(allowed) ?? "";
  const pair = pairing(category, outfit.items ?? []);
  const weather = weatherWord(category, kind, outfit);
  // A preference takes precedence over a suggestion inferred from the outfit.
  const incompatible = (hint: string) =>
    (hint === "短款" && detail.includes("长款")) ||
    (hint === "高腰" && /低腰|中腰/.test(detail)) ||
    (hint === "翻领" && /立领|圆领|[Vv]领/.test(detail)) ||
    (hint === "轻薄" && /加厚|保暖/.test(detail)) ||
    (hint === "保暖" && /薄款|轻薄/.test(detail)) ||
    (hint === "休闲" && (scene === "商务" || style === "商务"));
  const results = new Set<string>();
  for (const extras of [
    [scene, style || detail],
    [pair, detail || style],
    [weather, scene],
    [style, detail],
    ["简约"],
    ["百搭"],
    [],
  ]) {
    const hints = extras.filter(
      (s) => s && allowed(s) && !base.includes(s) && !incompatible(s),
    );
    if (extras.length && !hints.length) continue;
    results.add(words(base, ...hints));
    if (results.size === 3) break;
  }
  return [...results];
}

// Only link to approved garment words. In particular a stale keyword selected
// in a previous outfit must not escape today's constraints.
export function shopDestinations(
  request: Partial<ShopRequest>,
  category: Category,
  outfit: Partial<Outfit> = {},
  notes = "",
  selection = "",
) {
  const terms = shopQueries(request, category, outfit, notes);
  const word = terms.includes(selection) ? selection : terms[0];
  const item =
    request.kind && request.kind !== "不限"
      ? request.kind
      : (request.category ?? category);
  const links = !word
    ? []
    : allMarkets
        .filter(
          (m) =>
            (!request.market || request.market === m) &&
            request.skipMarket !== m,
        )
        .map((market) => {
          // The ZARA search engine often returns nothing when occasion words are appended.
          const term = market === "ZARA" ? item : word;
          const fit = fits.get(request.fit || "")?.replace(/款$/, "") ?? "";
          const name =
            market === "ZARA" && (fit === "男" || fit === "女")
              ? fit + "款 " + term
              : term;
          return {
            market,
            name,
            term,
            url: searchProducts(market, term, request.budget ?? null, fit),
          };
        });
  return { terms, word, links };
}

export type ShopShare = {
  url?: string;
  urls: string[];
  market?: Market;
  title?: string;
  keyword?: string;
  code?: string;
};

const shareColor = new RegExp("(" + tones + ")(?:色|(?=款|系|[男女]|\\s|$))");

function productWords(text: string) {
  // Prefer a quoted product name over the surrounding promotional text.
  const source = text.replace(/包邮|红包|礼包|包退|包装|包裹|背包客/g, " ");
  const quoted = Array.from(
    source.matchAll(/[「“【《"]([^」”】》"\n]{2,180})[」”】》"]/g),
    (m) => m[1],
  );
  for (const title of [...quoted, source]) {
    const kind = title
      .match(itemPattern)
      ?.sort((a, b) => b.length - a.length)[0];
    if (!kind) continue;
    const brand =
      title.match(
        /优衣库|李宁|安踏|阿迪达斯|耐克|波司登|罗蒙|海澜之家|森马|三彩|ZARA|H&M/i,
      )?.[0] ?? "";
    const fit = /男女同款|男女通用|情侣款/.test(title)
      ? "男女同款"
      : (title.match(/([男女])(?:款|装|士|生|式)/)?.[1] ??
        title.match(/(?:^|\s)([男女])(?:\s|$)/)?.[1] ??
        title.match(new RegExp("([男女])" + kind))?.[1] ??
        title.match(new RegExp(kind + "([男女])"))?.[1] ??
        "");
    const color =
      title.match(shareColor)?.[1] ??
      title.match(new RegExp("(" + tones + ")" + kind))?.[1];
    const keys = words(
      brand,
      fit.length === 1 ? fit + "款" : fit,
      color ? color + "色" : "",
      kind,
    );
    const more = [
      ...new Set([
        ...(title.match(details) ?? []),
        ...(title.match(styles) ?? []),
      ]),
    ]
      .filter((word) => !keys.includes(word))
      .slice(0, 3);
    return {
      title: words(keys, ...more),
      keyword: words(keys, ...more.slice(0, 1)),
    };
  }
  return {};
}

/** Parsing only. An opaque code cannot prove a product, URL or price. */
export function parseShopShare(input: string): ShopShare {
  const urls: string[] = [];
  let market: Market | undefined;
  let code: string | undefined;
  const text = input
    .slice(0, 4096)
    .replace(
      /(?:[a-z][a-z\d+.-]{0,20}:\/\/|javascript:|data:)[^\s，。；、！？【】「」《》“”<>"]+/gi,
      (raw) => {
        const candidate = raw
          .split(/点击|复制|打开|立即抢购|查看详情/, 1)[0]
          .replace(/[)）\]}』’'.,;!]+$/, "");
        if (
          urls.length < 4 &&
          /^https:\/\//i.test(candidate) &&
          !/[\\\u0000-\u001f\u007f]/.test(candidate)
        ) {
          const product = parseProductLink(candidate);
          if (product && !urls.includes(product.url)) {
            urls.push(product.url);
            market ??= product.market;
          }
        }
        return " ";
      },
    )
    .replace(
      /(\p{Sc})([a-z\d]{6,24})\1|[￥¥]([a-z\d]{6,24})[￥¥]/giu,
      (raw) => {
        if (/[a-z]/i.test(raw)) code ??= raw;
        return " ";
      },
    );
  market ??= code
    ? "淘宝"
    : (text.match(/淘宝|京东|天猫|拼多多|唯品会/)?.[0] as Market | undefined);
  return { urls, url: urls[0], market, code, ...productWords(text) };
}

import type { OfferDetails } from "./offer-details";
import { sameProduct } from "./product-key";
import catalog from "../../shared/offers.json";
import rules from "../../shared/shopping-rules.json";
import {
  markets,
  type Category,
  type Garment,
  type Market,
  type Outfit,
} from "./weatherfit";

export type Offer = (typeof catalog.items)[number] & {
  market?: Market;
  url?: string;
};
export type ExternalProduct = Pick<
  Offer,
  | "id"
  | "name"
  | "kind"
  | "category"
  | "fit"
  | "color"
  | "price"
  | "sku"
  | "shop"
  | "variant"
> & {
  checked: string;
  market: Market;
  url: string;
  ad?: boolean;
  commission?: boolean;
};
export function toOffer(item: ExternalProduct): Offer {
  return {
    ...item,
    shopId: item.market,
    priceNote: "查款时的页面标价，结算前请复核",
    match: [],
    images: [],
  };
}
export type Quote = OfferDetails & {
  id: string;
  price: number;
  checked: string;
  snapshot?: boolean;
  images?: string[];
};
export const productUrl = (offer: Offer) =>
  offer.url || "https://item.jd.com/product/" + offer.id + ".html";
export const fits = ["不限", "女", "男"];
export const kinds = ["不限", "西装", "开衫", "风衣", "夹克", "棉服", "大衣"];
export type ShopRequest = {
  blocked: boolean;
  later: boolean;
  open: boolean;
  budget?: number;
  category?: Category;
  kind: string;
  fit: string;
  color: string;
  market?: Market;
  skipMarket?: Market;
  avoid: string[];
  strict: boolean;
  strictReason?: string;
  deferred?: boolean;
  formal: boolean;
};
export const initialShop: ShopRequest = {
  blocked: false,
  later: false,
  open: false,
  kind: "",
  fit: "",
  color: "",
  avoid: [],
  strict: false,
  formal: false,
};

// Translate only a monetary token. Dates, quantities and clothing sizes must stay intact.
function yuan(token: string) {
  const [whole, fraction] = token
    .replace(
      /[零〇一二两三四五六七八九]/g,
      (s) => "001223456789"["零〇一二两三四五六七八九".indexOf(s)],
    )
    .split(/[.点]/);
  const units: Record<string, number> = {
    十: 10,
    百: 100,
    千: 1000,
    万: 10000,
  };
  let result = 0;
  let pending = "";
  let lastUnit = 1;
  for (const c of whole) {
    const unit = units[c];
    if (!unit) {
      pending += c;
      continue;
    }
    result += Number(pending || 1) * unit;
    lastUnit = unit;
    pending = "";
  }
  // 一百五 and 一百零五 mean different amounts.
  const short = pending.length === 1 && lastUnit >= 100;
  result += Number(pending) * (short ? lastUnit / 10 : 1);
  return result + Number("0." + (fraction ?? "0"));
}

export function parseShop(input: string, old = initialShop): ShopRequest {
  const message = input.normalize("NFKC").replace(/\s/g, "");
  const has = (pattern: string) => new RegExp(pattern).test(message);
  const later = has(rules.later);
  const urgent = new RegExp(rules.urgent).test(
    message.replace(new RegExp(rules.notUrgent, "g"), ""),
  );
  const preferred = message.replace(new RegExp(rules.avoid, "g"), "");
  const denied = new RegExp(rules.deny).test(preferred);
  // A price range contributes its upper endpoint. Never exceed another, lower ceiling.
  const money = message.replace(new RegExp(rules.budgetRange, "g"), "$1元");
  const amounts = Array.from(
    money.matchAll(new RegExp(rules.budget, "g")),
    (m) => yuan(m[1] ?? m[2]),
  );
  const limit = amounts.length ? Math.min(...amounts) : undefined;
  const unconstrained = has(rules.anyBudget) && limit === undefined;
  const platform = /H&?M(?![a-z])/i.test(message)
    ? "H&M"
    : /ZARA/i.test(message)
      ? "ZARA"
      : /唯品会/.test(message)
        ? "唯品会"
        : markets.find((m) => message.includes(m));
  const switchSource =
    /换(?:一?个|家|其他|别的)?(?:平台|渠道|来源)|打不开|跳回首页|链接失效/.test(
      message,
    );
  const excluded =
    /(?:不要|不用|不看|别用|排除|除了)(京东|淘宝|天猫|拼多多|唯品会|H&M|ZARA)/i.test(
      message,
    );
  const requested =
    has(rules.want) ||
    limit !== undefined ||
    !!platform ||
    (switchSource && old.open);
  const hardText = message
    .replace(/H&?M/gi, " ")
    .replace(new RegExp(rules.waive, "g"), "");
  const checks = [
    [rules.shipping, "配送时限", /送达|到货|配送/],
    [rules.freight, "含运费总价", /运费|邮费|快递费|包邮/],
    [rules.stock, "尺码和库存", /尺码|有货|现货/],
    [rules.hard, "指定商品属性", null],
  ] as const;
  const current = checks.filter(([pattern]) =>
    new RegExp(pattern).test(hardText),
  );
  const follow =
    has(rules.follow) ||
    current.length ||
    has(rules.changeColor) ||
    has(rules.anyColor) ||
    ((old.open || old.later) && requested) ||
    has(rules.relax) ||
    has(rules.waive);
  const prior =
    follow && (!has(rules.newTime) || (current.length && !requested))
      ? old
      : initialShop;
  const budget = unconstrained ? undefined : (limit ?? prior.budget);
  // Declining a sale outweighs all price/colour/platform preferences and all earlier turns.
  const blocked =
    urgent ||
    denied ||
    budget === 0 ||
    (old.blocked && !has(rules.resume) && !has(rules.newTime));
  const deferred = urgent && !denied && has(rules.futurePurchase);
  const target = preferred
    .split(/[，。；,！;!]/)
    .filter((s) => !/保留|锁定|别换|不换/.test(s) || /买|添/.test(s))
    .join(" ")
    .replace(/.*(?:买|添置|添一件)/, "");
  const key = Object.keys(rules.kinds).find((k) => target.includes(k)) as
    keyof typeof rules.kinds | undefined;
  const category = Object.entries(rules.categories).find(([pattern]) =>
    new RegExp(pattern).test(key ? rules.kinds[key] : target),
  )?.[1] as Category | undefined;
  const unknown =
    !category && !key && new RegExp(rules.unmatched).test(preferred);
  const kind = key
    ? rules.kinds[key]
    : unknown
      ? "其他单品"
      : category === "配饰" && target.includes("包")
        ? "包"
        : category || /不限款|换个款/.test(message)
          ? ""
          : prior.kind;
  const anyColor = has(rules.anyColor);
  const changeColor = has(rules.changeColor);
  const color = target.match(rules.color)?.[1];
  const avoid = new Set(prior.avoid);
  if (anyColor) {
    for (const a of avoid) if (new RegExp(rules.color).test(a)) avoid.delete(a);
  }
  if (changeColor && prior.color) avoid.add(prior.color.replace(/色$/, ""));
  if (color) avoid.delete(color);
  for (const m of message.matchAll(new RegExp(rules.avoid, "g")))
    avoid.add(m[1]);
  const previous = prior.strict && !has(rules.relax) ? prior.strictReason : "";
  const waived = message.match(new RegExp(rules.waive, "g"))?.join(" ") ?? "";
  const needed = checks.filter(
    (check) =>
      current.includes(check) ||
      (previous?.includes(check[1]) && !check[2]?.test(waived)),
  );
  const uncertain =
    !unconstrained &&
    limit === undefined &&
    (previous?.includes("预算") ||
      (has(rules.budgetHint) && !has(rules.keepBudget)));
  const strictReason =
    unknown || (previous?.includes("商品类别") && !category)
      ? "尚未识别商品类别，请先选择单品"
      : needed.length
        ? "无法核实" + needed.map(([, label]) => label).join("、")
        : uncertain
          ? "没有读懂预算，请填写上限"
          : "";
  return {
    blocked,
    deferred,
    later: later || prior.later,
    open: !blocked && (requested || prior.open),
    budget,
    category: category ?? (unknown ? "配饰" : prior.category),
    kind,
    color: anyColor
      ? ""
      : (color ?? (changeColor || avoid.has(prior.color) ? "" : prior.color)),
    fit: /女[装款士生]/.test(preferred)
      ? "女"
      : /男[装款士生]/.test(preferred)
        ? "男"
        : /不限款别|不限男女|男女都行/.test(preferred) ||
            avoid.has(prior.fit + "款")
          ? ""
          : prior.fit,
    skipMarket: /不限平台|平台不限/.test(message)
      ? undefined
      : excluded || (platform && /打不开|跳回首页|失效/.test(message))
        ? platform
        : platform
          ? undefined
          : switchSource
            ? (prior.market ??
              (prior.skipMarket === "京东" ? undefined : "京东"))
            : prior.skipMarket,
    market:
      /不限平台|平台不限/.test(message) ||
      excluded ||
      (switchSource && (!platform || /打不开|跳回首页|失效/.test(message)))
        ? undefined
        : (platform ?? prior.market),
    formal: /面试|客户|正式|商务/.test(message) || prior.formal,
    strict: !!strictReason,
    strictReason,
    avoid: [...avoid],
  };
}
export function offerCategory(request: ShopRequest, gap?: Category): Category {
  return request.category ?? gap ?? "外套";
}
export function rankOffers(
  req: ShopRequest,
  category: Category,
  outfit: Outfit,
  owned: Garment[],
  notes: string,
  pins: string[] = [],
  pool: Offer[] = catalog.items,
) {
  if (req.blocked || req.strict) return [];
  const formal = req.formal || outfit.occasion === "正式会面";
  const avoid = [
    ...req.avoid,
    ...Array.from(notes.matchAll(new RegExp(rules.avoid, "g")), (m) => m[1]),
  ];
  const scores = new Map<string, number>();
  const score = (o: Offer) => {
    const cached = scores.get(o.id);
    if (cached !== undefined) return cached;
    const formalFit = /西装|衬衫|西裤|皮鞋/.test(o.kind);
    const occasion = formal
      ? formalFit
        ? 1
        : /开衫|风衣/.test(o.kind)
          ? 0.5
          : 0.17
      : /运动|户外/.test(outfit.occasion)
        ? /运动|夹克|风衣/.test(o.kind)
          ? 1
          : 0.25
        : /开衫|夹克|衬衫/.test(o.kind)
          ? 1
          : 0.7;
    const weight = estimatedWarmth(o);
    const target =
      category === "外套"
        ? outfit.temperature < 10
          ? 3
          : 2
        : outfit.temperature < 15
          ? 2
          : 1;
    const weather = Math.max(0, 1 - Math.abs(weight - target) * 0.5);
    const options = trialLooks(outfit, category, pins, o);
    const reuse =
      options.reduce(
        (sum, group) =>
          sum + Math.min(1, Math.max(0, compatibility(group, o) / 5)),
        0,
      ) / 3;
    const preference =
      (notes.includes(o.kind) ? 0.45 : 0) +
      (o.color && notes.includes(o.color) ? 0.35 : 0) +
      (/宽松|修身|短款|立领|翻领|直筒/.test(o.name) &&
      ["宽松", "修身", "短款", "立领", "翻领", "直筒"].some(
        (f) => notes.includes(f) && o.name.includes(f),
      )
        ? 0.2
        : 0);
    const info =
      (o.color ? 0.4 : 0) +
      (/·/.test(o.name) ? 0.4 : 0) +
      (o.images.length > 1 ? 0.2 : 0);
    const value =
      40 * (occasion * 0.8 + weather * 0.2) +
      30 * reuse +
      20 * preference +
      10 * (0.75 / (1 + o.price / 200) + 0.25 * info);
    scores.set(o.id, value);
    return value;
  };
  return pool
    .filter(
      (o) =>
        (!req.market || (o.market ?? "京东") === req.market) &&
        (o.market ?? "京东") !== req.skipMarket &&
        o.category === category &&
        (!req.kind || o.kind === req.kind) &&
        (!req.fit || o.fit === "通用" || o.fit === req.fit) &&
        (!req.color || o.color.includes(req.color)) &&
        !avoid.some((a) =>
          (o.name + o.color + o.fit + "款" + o.fit + "装").includes(a),
        ) &&
        !owned.some((g) => sameProduct(g.sourceUrl, productUrl(o))),
    )
    .sort(
      (a, b) =>
        Number(b.price <= (req.budget ?? Infinity)) -
          Number(a.price <= (req.budget ?? Infinity)) || score(b) - score(a),
    );
}

export const estimatedWarmth = (o: Offer) =>
  /大衣|棉服/.test(o.kind)
    ? 3
    : /西装|风衣|夹克|开衫|西裤|长裤/.test(o.kind)
      ? 2
      : 1;
export const isExample = (g: Garment) => !!g.image?.startsWith("/fashion/");
function compatibility(group: Garment[], o: Offer) {
  const muted = (text: string) => /黑|白|灰|米|驼|燕麦|深蓝/.test(text);
  let value = 4;
  for (const g of group) {
    if (!muted(o.color) && !muted(g.color) && g.color !== o.color) value -= 1.6;
    if (g.style === "正式")
      value += /西装|衬衫|西裤|皮鞋/.test(o.kind) ? 0.65 : -0.1;
    if (g.style === "休闲" && /夹克|开衫|运动鞋/.test(o.kind)) value += 0.8;
    if (
      o.category === "外套" &&
      g.category === "上装" &&
      g.warmth > estimatedWarmth(o)
    )
      value -= 2.5;
    if (g.category === "上装" && /双排扣/.test(o.name) && g.warmth > 1)
      value -= 1.1;
    if (
      g.category === "下装" &&
      /宽松/.test(o.name) &&
      /宽松|阔腿/.test(g.name)
    )
      value -= 1.5;
    if (
      o.category === "外套" &&
      g.category === "下装" &&
      o.color &&
      g.color !== o.color
    )
      value += 0.3;
  }
  return value;
}
export function trialLooks(
  outfit: Outfit,
  category: Category,
  pins: string[],
  offer?: Offer,
) {
  const base = outfit.items.filter((g) => g.category !== category);
  if (
    outfit.missing.some((c) => c !== category) ||
    outfit.items.some((g) => g.category === category && pins.includes(g.id)) ||
    !base.length
  )
    return [];
  const allowExamples = base.some(isExample);
  const variants = new Map<string, Garment[]>();
  const add = (group: Garment[]) => {
    if (group.some((g) => !g.available || (!allowExamples && isExample(g))))
      return;
    if (offer && compatibility(group, offer) < 1.5) return;
    if (
      offer &&
      offer.category === "外套" &&
      group.some(
        (g) => g.category === "上装" && g.warmth > estimatedWarmth(offer),
      )
    )
      return;
    variants.set(
      group
        .map((g) => g.id)
        .sort()
        .join("|"),
      group,
    );
  };
  add(base);
  for (const item of base) {
    if (pins.includes(item.id)) continue;
    const alternatives =
      outfit.options.find((group) => group[0]?.category === item.category) ??
      [];
    for (const alt of alternatives.slice(0, 8))
      if (alt.id !== item.id)
        add(base.map((g) => (g.id === item.id ? alt : g)));
  }
  const groups = [...variants.values()];
  if (!offer) return groups.slice(0, 3);
  const chosen: Garment[][] = [];
  while (chosen.length < 3 && groups.length) {
    const score = (group: Garment[]) => {
      const overlap = chosen.length
        ? Math.max(
            ...chosen.map((c) => c.filter((g) => group.includes(g)).length),
          )
        : 0;
      return (
        (group === base ? 20 : 0) + compatibility(group, offer) - overlap * 1.1
      );
    };
    groups.sort((a, b) => score(b) - score(a));
    chosen.push(groups.shift()!);
  }
  return chosen;
}
export function offerReason({ kind, name }: Offer) {
  if (name.includes("宽松小西装"))
    return "灰色与深色下装拉开明暗。均码款请先核对肩宽。";
  if (name.includes("双排扣"))
    return "双排扣更有轮廓，内搭尽量选薄一些，注意页面所选尺码。";
  if (name.includes("刺绣")) return "用刺绣做细节，配素色内搭和下装更简洁。";
  if (name.includes("立领")) return "立领适合搭低领内搭，通勤时可以敞开穿。";
  if (name.includes("宽松")) return "宽松版型便于叠穿，下装选直筒款更利落。";
  switch (kind) {
    case "西装":
      return "让肩线更利落，面试或见客户时更正式。";
    case "开衫":
      return "方便在室内加减，通勤和周末都能叠穿。";
    case "风衣":
      return "适合叠穿，进室内后可以脱下。";
    case "棉服":
    case "大衣":
      return "为偏冷的户外行程多加一层。";
    case "运动鞋":
      return "偏休闲，适合需要多走路的日子。";
    case "夹克":
      return "换成短外层，日常出行更轻便。";
    default:
      return "适合日常通勤，和现有单品一起试搭再决定。";
  }
}

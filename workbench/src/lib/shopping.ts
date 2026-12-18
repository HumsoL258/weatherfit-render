import catalog from "../../shared/offers.json";
import rules from "../../shared/shopping-rules.json";
import {
  markets,
  type Category,
  type Garment,
  type Market,
  type Outfit,
} from "./weatherfit";

export type Offer = (typeof catalog.items)[number];
export type Quote = {
  id: string;
  price: number;
  checked: string;
  snapshot?: boolean;
  images?: string[];
};
export const productUrl = (offer: Offer) =>
  "https://item.jd.com/product/" + offer.id + ".html";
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
  avoid: string[];
  strict: boolean;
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

export function parseShop(message: string, old = initialShop): ShopRequest {
  const has = (pattern: string) => new RegExp(pattern).test(message);
  const later = has(rules.later);
  const urgent = new RegExp(rules.urgent).test(
    message.replace(/不急用|不着急|不赶时间/g, ""),
  );
  const blocked = urgent || has(rules.deny);
  const follow =
    has(rules.follow) && !/今天|明天|后天|新对话|下周|重新开始/.test(message);
  const prior =
    follow ||
    (old.later &&
      !/今天|明天|后天|新对话|下周|重新开始/.test(message) &&
      has(rules.want))
      ? old
      : initialShop;
  const amount = message.match(rules.budget);
  const budget = /不限预算|预算不限/.test(message)
    ? undefined
    : amount
      ? Number(amount[1] ?? amount[2])
      : prior.budget;
  // A request to keep the existing trousers must not become a request to buy trousers.
  const target = message
    .split(/[，。；,！]/)
    .filter((s) => !/保留|锁定|别换|不换/.test(s) || /买|添/.test(s))
    .join(" ")
    .replace(/.*(?:买|添置|添一件)/, "")
    .replace(new RegExp(rules.avoid, "g"), "");
  const key = Object.keys(rules.kinds).find((k) => target.includes(k)) as
    keyof typeof rules.kinds | undefined;
  const category = Object.entries(rules.categories).find(([pattern]) =>
    new RegExp(pattern).test(key ? rules.kinds[key] : target),
  )?.[1] as Category | undefined;
  const requested = has(rules.want) || amount != null;
  const avoid = Array.from(
    message.matchAll(new RegExp(rules.avoid, "g")),
    (m) => m[1],
  );
  const color = target.match(rules.color)?.[1];
  return {
    blocked: blocked || (prior.blocked && !later && !requested),
    later: later || prior.later,
    open: !blocked && (requested || prior.open),
    budget,
    category: category ?? prior.category,
    kind: key
      ? rules.kinds[key]
      : category || /不限款|换个款/.test(message)
        ? ""
        : prior.kind,
    color:
      color ?? (/不限颜色|颜色不限|换个颜色/.test(message) ? "" : prior.color),
    fit: /女[装款士生]/.test(message.replace(new RegExp(rules.avoid, "g"), ""))
      ? "女"
      : /男[装款士生]/.test(message.replace(new RegExp(rules.avoid, "g"), ""))
        ? "男"
        : prior.fit,
    market: /不限平台|平台不限/.test(message)
      ? undefined
      : (markets.find((m) => message.includes(m)) ?? prior.market),
    formal: /面试|客户|正式|商务/.test(message) || prior.formal,
    strict: has(rules.hard) || prior.strict,
    avoid: [...new Set([...prior.avoid, ...avoid])],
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
) {
  if (req.blocked || req.strict || (req.market && req.market !== "京东"))
    return [];
  const formal = req.formal || outfit.occasion === "正式会面";
  const avoid = [
    ...req.avoid,
    ...Array.from(notes.matchAll(new RegExp(rules.avoid, "g")), (m) => m[1]),
  ];
  const score = (o: Offer) => {
    const occasion = formal
      ? /西装|衬衫|西裤|皮鞋/.test(o.kind)
        ? 40
        : /开衫|风衣/.test(o.kind)
          ? 18
          : 0
      : /开衫|夹克/.test(o.kind)
        ? 36
        : 24;
    const reusable = owned.filter(
      (g) =>
        g.category !== category &&
        (!o.color || /黑|白|灰|米/.test(o.color + g.color)),
    ).length;
    return (
      occasion +
      Math.min(30, reusable * 6) +
      (notes.includes(o.kind) ? 12 : 0) +
      (o.color && notes.includes(o.color) ? 8 : 0) +
      10 / (1 + o.price / 200)
    );
  };
  return catalog.items
    .filter(
      (o) =>
        o.category === category &&
        (!req.kind || o.kind === req.kind) &&
        (!req.fit || o.fit === "通用" || o.fit === req.fit) &&
        (!req.color || o.color.includes(req.color)) &&
        !avoid.some((a) =>
          (o.name + o.color + o.fit + "款" + o.fit + "装").includes(a),
        ) &&
        !owned.some((g) => g.sourceUrl === productUrl(o)),
    )
    .sort(
      (a, b) =>
        Number(b.price <= (req.budget ?? Infinity)) -
          Number(a.price <= (req.budget ?? Infinity)) || score(b) - score(a),
    );
}

export function trialLooks(outfit: Outfit, category: Category, pins: string[]) {
  const base = outfit.items.filter((g) => g.category !== category);
  const complete = outfit.missing.every((c) => c === category);
  if (!complete) return [];
  const variants = [base];
  for (const item of base) {
    if (pins.includes(item.id)) continue;
    const other = outfit.options
      .find((group) => group[0]?.category === item.category)
      ?.find((g) => g.id !== item.id);
    if (other) variants.push(base.map((g) => (g === item ? other : g)));
    if (variants.length === 3) break;
  }
  return variants;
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

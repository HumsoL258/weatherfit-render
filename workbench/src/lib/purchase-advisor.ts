import rules from "../../shared/shopping-rules.json";
import { productKey } from "./product-key";
import { isExample } from "./shopping";
import {
  seasons,
  type Category,
  type Garment,
  type Season,
  type Wish,
} from "./weatherfit";

export type PurchaseAdvice = {
  verdict: "buy" | "skip" | "check";
  title: string;
  reason: string;
  priceLabel: string;
  budgetNote: string;
  looks: Garment[][];
  lookHint: string;
  similar: { item: Garment; reason: string }[];
};

type Slot = Category | "连衣裙";
type Piece = Wish | Garment;

// Imported dresses can be filed under either half of an outfit.
function slot(item: Piece): Slot {
  if (
    (item.category === "上装" || item.category === "下装") &&
    /连衣裙|连身裙|背心裙|吊带裙|衬衫裙/.test(item.name)
  )
    return "连衣裙";
  return item.category;
}

function normalize(text: string) {
  return text.normalize("NFKC").replace(/\s/g, "").toLowerCase();
}

function color(item: Piece) {
  const value = normalize(item.color ?? "").replace(/色$/, "");
  return /^(未标注|未指定|未知|不确定|不限)$/.test(value) ? "" : value;
}

const kinds = Object.entries(rules.kinds);
function kind(item: Piece) {
  return kinds.find(([word]) => item.name.includes(word))?.[1];
}

function ownedKey(item: Garment) {
  const link = item.sourceUrl || item.purchase?.url;
  return link ? productKey(link) : undefined;
}

function usableItems(wish: Wish, wardrobe: Garment[]) {
  const ids = new Set<string>();
  const products = new Set<string>();
  const descriptions = new Set<string>();
  const saved = new Set(wish.trialIds);
  const target = productKey(wish.url);
  return wardrobe
    .filter((item) => item.available && !isExample(item) && item.name.trim())
    .map((item) => {
      const key = ownedKey(item);
      const priority =
        Number(!!target && key === target) * 4 +
        Number(saved.has(item.id)) * 2 +
        Number(item.style === wish.style);
      return { item, key, priority };
    })
    .sort((a, b) => b.priority - a.priority)
    .filter(({ item, key }) => {
      const description = JSON.stringify([
        slot(item),
        normalize(item.name),
        color(item),
      ]);
      if (
        ids.has(item.id) ||
        (key && products.has(key)) ||
        descriptions.has(description)
      )
        return false;
      ids.add(item.id);
      if (key) products.add(key);
      descriptions.add(description);
      return true;
    })
    .map(({ item }) => item);
}

function alternatives(wish: Wish, owned: Garment[]) {
  const key = productKey(wish.url);
  const targetKind = kind(wish);
  const targetColor = color(wish);
  return owned
    .flatMap((item) => {
      if (key && ownedKey(item) === key)
        return [{ item, reason: "来自同一商品链接", priority: 3 }];
      if (slot(item) !== slot(wish)) return [];
      const sameName = normalize(item.name) === normalize(wish.name);
      const sameKind = targetKind && kind(item) === targetKind;
      const sameColor = targetColor && color(item) === targetColor;
      if (!sameName && !sameKind && !sameColor) return [];
      const reason = sameKind
        ? `同为${targetKind}`
        : sameName
          ? "名称相同"
          : `同为${slot(wish)}`;
      return [
        {
          item,
          reason: reason + (sameColor ? "，颜色相同" : ""),
          priority: sameName || sameKind ? (sameColor ? 2 : 1) : 0,
        },
      ];
    })
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 3);
}

function templates(target: Slot): Slot[][] {
  switch (target) {
    case "上装":
      return [["下装", "鞋履"]];
    case "下装":
      return [["上装", "鞋履"]];
    case "连衣裙":
      return [["鞋履"]];
    case "鞋履":
      return [["上装", "下装"], ["连衣裙"]];
    default:
      return [
        ["上装", "下装", "鞋履"],
        ["连衣裙", "鞋履"],
      ];
  }
}

function layersFit(coat: Piece, inner: Piece) {
  return (
    coat.category !== "外套" ||
    !coat.warmth ||
    !inner.warmth ||
    (slot(inner) !== "上装" && slot(inner) !== "连衣裙") ||
    inner.warmth <= coat.warmth
  );
}

function inSeason(item: Garment, season: Season) {
  return !item.seasons?.length || item.seasons.includes(season);
}

function pairings(wish: Wish, owned: Garment[]) {
  const target = slot(wish);
  const key = productKey(wish.url);
  const pool = owned.filter(
    (item) => item.id !== wish.id && (!key || ownedKey(item) !== key),
  );
  const layouts = templates(target).map((slots) =>
    slots.map((s) => ({ slot: s, options: pool.filter((g) => slot(g) === s) })),
  );
  // Prune entire seasons up front, even when no complete outfit is possible.
  const groups = layouts
    .map((layout) => {
      const choices = layout.map(({ options }) =>
        options.filter((g) => layersFit(wish, g)),
      );
      const overlap = seasons.filter((s) =>
        choices.every((items) => items.some((g) => inSeason(g, s))),
      );
      return { choices, overlap };
    })
    .filter(({ overlap }) => overlap.length);
  const looks: Garment[][] = [];
  const used = new Set<string>();
  const saved = new Set(wish.trialIds);
  const savedCount = (group: (typeof groups)[number]) =>
    group.choices.filter((options) => options.some((g) => saved.has(g.id)))
      .length;
  groups.sort((a, b) => savedCount(b) - savedCount(a));

  // Find a few distinct, inspectable examples. Never count a Cartesian product.
  function next(
    choices: Garment[][],
    overlap: Season[],
    items: Garment[],
  ): boolean {
    if (items.length === choices.length) {
      if (
        looks.some(
          (look) =>
            look.length === items.length &&
            look.every((g, i) => g === items[i]),
        )
      )
        return false;
      looks.push(items);
      items.forEach((g) => used.add(g.id));
      return true;
    }
    return choices[items.length].some((item) => {
      const common = overlap.filter((s) => inSeason(item, s));
      return common.length > 0 && next(choices, common, [...items, item]);
    });
  }

  for (let previous = -1; looks.length < 3 && previous !== looks.length;) {
    previous = looks.length;
    for (const { choices, overlap } of groups) {
      for (const options of choices)
        options.sort((a, b) => Number(used.has(a.id)) - Number(used.has(b.id)));
      next(choices, overlap, []);
      if (looks.length === 3) break;
    }
  }
  const missing = layouts.map((group) =>
    group.filter(({ options }) => !options.length).map((entry) => entry.slot),
  );
  const clothes = missing.map((list) => list.filter((s) => s !== "鞋履"));
  const missingItems = [
    clothes.every((list) => list.length) &&
      clothes.map((list) => list.join("和")).join("，或补充"),
    missing[0].includes("鞋履") && "鞋履",
  ]
    .filter(Boolean)
    .join("，另需");
  const lookHint = looks.length
    ? "已排除示例和暂不可穿的衣物，最多展示 3 套。"
    : missing.every((list) => list.length)
      ? `请先在衣橱补充可穿的${missingItems}。示例衣物不计入搭配。`
      : "现有单品的季节或内外层厚薄不匹配，暂时没配出完整一套。";
  // Saved extras can complete a look, never turn one combination into two.
  for (const category of ["外套", "配饰"] as const) {
    if (target === category) continue;
    const extra = pool.find((g) => g.category === category && saved.has(g.id));
    if (!extra) continue;
    for (const look of looks) {
      if (![wish, ...look].every((item) => layersFit(extra, item))) continue;
      if (
        !seasons.some((s) =>
          [extra, ...look].every((item) => inSeason(item, s)),
        )
      )
        continue;
      if (category === "外套") look.unshift(extra);
      else look.push(extra);
    }
  }
  return { looks, lookHint };
}

function validAmount(value?: number): value is number {
  return (
    value !== undefined &&
    value >= 0 &&
    Number.isSafeInteger(Math.round(value * 100)) &&
    Math.round(value * 100) / 100 === value
  );
}

export function advisePurchase(
  wish: Wish,
  wardrobe: Garment[],
  budget?: number,
): PurchaseAdvice {
  if (wish.isSearch)
    return {
      verdict: "check",
      title: "先选定商品",
      reason: "搜索收藏里没有确定的款式和价格。",
      looks: [],
      lookHint: "把具体商品加入待购后再看搭配。",
      similar: [],
      priceLabel: "暂无参考价",
      budgetNote: "",
    };

  const owned = usableItems(wish, wardrobe);
  const matches = alternatives(wish, owned);
  const closest = matches[0];
  const similar = matches.map(({ item, reason }) => ({ item, reason }));
  const { looks, lookHint } = pairings(wish, owned);
  const price =
    validAmount(wish.price) && wish.price > 0 ? wish.price : undefined;
  const date =
    wish.checked &&
    /^\d{4}-\d\d-\d\d(?:T|$)/.test(wish.checked) &&
    Number.isFinite(Date.parse(wish.checked))
      ? new Date(wish.checked).toLocaleDateString("en-CA", {
          timeZone: "Asia/Shanghai",
        })
      : undefined;
  const priceLabel =
    price === undefined
      ? "暂无参考价"
      : date
        ? `参考价 ¥${price} · 记录于 ${date}`
        : wish.externalId || wish.checked
          ? `已存参考价 ¥${price}`
          : `手填参考价 ¥${price}`;
  const difference =
    price !== undefined && validAmount(budget)
      ? (Math.round(price * 100) - Math.round(budget * 100)) / 100
      : undefined;
  const budgetNote =
    budget !== undefined && !validAmount(budget)
      ? "预算请填非负金额，最多两位小数。"
      : price === undefined
        ? "请先确认所选款色和尺码的价格。"
        : difference === undefined
          ? "下单前请核对尺码、运费和到手价。"
          : difference > 0
            ? `参考价比预算高 ¥${difference}。`
            : difference === 0
              ? "参考价刚好达到预算，请确认运费。"
              : `参考价比预算低 ¥${-difference}，请再核对含运费的到手价。`;

  const result = (
    verdict: PurchaseAdvice["verdict"],
    title: string,
    reason: string,
  ) => ({
    verdict,
    title,
    reason,
    priceLabel,
    budgetNote,
    looks,
    lookHint,
    similar,
  });
  if (budget === 0)
    return result("skip", "建议先不买", "本次预算为零，优先穿已有的衣物。");
  if (difference !== undefined && difference > 0)
    return result(
      "skip",
      "建议先不买",
      "这件的参考价已超预算，可以等降价后再看。",
    );
  if (closest?.priority === 3)
    return result(
      "skip",
      "建议先不买",
      `衣橱里的「${closest.item.name}」来自同一商品链接，先核对款色和尺码。`,
    );
  if (closest?.priority === 2)
    return result(
      "skip",
      "建议先不买",
      `已有相近的「${closest.item.name}」，先比较版型和厚薄，看是否需要再添一件。`,
    );
  if (budget !== undefined && !validAmount(budget))
    return result("check", "先核实预算", "请确认这次最多愿意花多少钱。");
  if (price === undefined || !date)
    return result(
      "check",
      "先核实价格",
      price === undefined
        ? "没有可比较的价格，暂时无法判断是否值得买。"
        : "这条价格没有核验日期，先到商品页确认当前标价。",
    );
  if (closest)
    return result(
      "check",
      "先对比旧衣",
      `「${closest.item.name}」和待购款有相似之处，先看看哪件更适合常穿的搭配。`,
    );
  if (!looks.length)
    return result(
      "check",
      "先核实搭配",
      "当前衣橱还不足以验证这件的搭配效果。",
    );
  if (looks.length === 1)
    return result(
      "check",
      "先试穿再决定",
      "目前能列出 1 套搭配，先确认这套是否会经常穿。",
    );
  return result(
    "buy",
    "可以考虑购买",
    `能和已有衣物搭出 ${looks.length} 套，按已记录的款色暂未找到相似旧衣。`,
  );
}

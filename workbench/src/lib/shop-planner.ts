import { asksLive } from "./live-query";
import {
  categories,
  occasions,
  localIntent,
  type Category,
  type Occasion,
  type Outfit,
} from "./weatherfit";
import {
  initialShop,
  isProductSearch,
  parseShop,
  physicalProduct,
  wardrobeQuestion,
  type ShopRequest,
} from "./shopping";
import rules from "../../shared/shopping-rules.json";

export type ShopPlan = {
  category: Category;
  kind: string;
  occasion: Occasion;
  reason: string;
  tip: string;
};
export type ShopBrief = {
  message: string;
  plan: ShopPlan;
  source: "rules" | "shuai";
  base: string;
};

export const planKinds = Object.fromEntries(
  categories.map((category) => [
    category,
    [...new Set(Object.values(rules.kinds))].filter(
      (k) =>
        Object.entries(rules.categories).find(([regex]) =>
          new RegExp(regex).test(k),
        )?.[1] === category,
    ),
  ]),
) as Record<Category, string[]>;

export function validShopPlan(
  raw: unknown,
  request: Pick<Partial<ShopRequest>, "category" | "kind" | "avoid" | "color">,
) {
  if (!raw || typeof raw !== "object") return;
  const { category, kind, occasion, reason, tip } = raw as ShopPlan;
  if (
    !categories.includes(category) ||
    !occasions.includes(occasion) ||
    (request.category && request.category !== category) ||
    (request.kind && request.kind !== kind) ||
    typeof kind !== "string" ||
    (kind && !planKinds[category].includes(kind)) ||
    request.avoid?.some((term) => kind.includes(term)) ||
    ![reason, tip].every(
      (line) =>
        typeof line === "string" &&
        line.trim() &&
        line.length <= 150 &&
        !/https?:|www\.|[￥¥<>]|[0-9]+元|包邮|有现货|保证到货|[0-9]{7,}/i.test(
          line,
        ),
    )
  )
    return;
  // The structured fields can be right even if the prose recommends a
  // different item. Require the requested attributes on the same garment.
  if (request.kind || request.color) {
    const target = kind || category;
    const aliases = Object.keys(rules.kinds).filter(
      (key) => rules.kinds[key as keyof typeof rules.kinds] === target,
    );
    aliases.push(target);
    const relevant = reason
      .replace(/[^，。；,;]*(?:换成|换上|改成)/g, "")
      .split(/[，。；,;、]|搭配|搭|配|和|与/)
      .some(
        (part) =>
          aliases.some((term) => part.includes(term)) &&
          (!request.color || part.includes(request.color)),
      );
    if (!relevant) return;
  }
  return { category, kind, occasion, reason, tip };
}

// Keep garments mentioned as companions out of the product filters.
function focusProduct(text: string) {
  return (
    text
      .replace(
        /^(?:我有|我已有|已有|我穿着|搭配?|配)[^，,。；;！!？?]{1,26}[，,。；;！!？?](?=.*(?:推荐|想要|想买|想找|想搭|帮我挑|有没有))/,
        "",
      )
      // “推荐搭配我的黑色西裤的白毛衣” describes the existing trousers first.
      .replace(
        /(?:搭配?|配)(?:我的)?([^，,。；;！!？?]{1,24}?)的([^，,。；;！!？?]{1,28})/g,
        (phrase, companion, target) =>
          physicalProduct.test(companion) && physicalProduct.test(target)
            ? target
            : phrase,
      )
      .replace(
        /(?:搭配|用来搭|来配)([^，,。；;！!？?]{1,32})/g,
        (phrase, companion, index, query) =>
          physicalProduct.test(query.slice(0, index)) &&
          physicalProduct.test(companion) &&
          !/推荐|想要|想买|想找|帮我挑|有没有/.test(companion)
            ? ""
            : phrase,
      )
      .replace(
        /(?:配|搭配|保留|配合|搭)(?:我|这|那|已有|现有|衣橱里)[^，,。；;！!？?]{0,25}?(?=，|,|。|；|;|！|!|？|\?|$|想买|找一|推荐|预算|不超)/g,
        "",
      )
  );
}

/** Route a request for items before the stylist tries to swap an outfit slot. */
export function isProductRequest(
  text: string,
  shop: ShopRequest = initialShop,
) {
  const message = text.normalize("NFKC").replace(/\s/g, "");
  if (!message || /值不值得买|值得买吗|要不要买|该不该买/.test(message))
    return false;
  const parsed = parseShop(message, shop);
  if (parsed.blocked) return false;
  if (asksLive(message) && (physicalProduct.test(message) || shop.open))
    return true;
  if (
    /买|购入|购买|选购|购物|入手|添置|添一?件|衣橱加一件|看.{0,2}新品|推荐新品|找款|商品|链接|同款|多少钱|价格|京东|淘宝|天猫|唯品会|拼多多|ZARA|H&M/i.test(
      message,
    )
  )
    return true;
  const focused = focusProduct(message);
  if (isProductSearch(message) || isProductSearch(focused)) return true;
  if (wardrobeQuestion.test(message)) return false;
  const price = /预算|价格|元|块|以内|以下|不超|限价|最高|最多|[¥￥]/.test(
    message,
  );
  if (parsed.category && price) return true;
  return (
    shop.open &&
    (/[男女][装款士生]|颜色|换色|其他款|别的款|同色|不限|换(?:一?个)?(?:平台|渠道|来源|款)|打不开|跳回首页|失效|放宽条件|解除限制|只看|只要|便宜/.test(
      message,
    ) ||
      (/换成|改成/.test(message) && physicalProduct.test(message)) ||
      new RegExp(rules.color).test(message) ||
      new RegExp(rules.avoid).test(message) ||
      price)
  );
}

export function describeShop(text: string, old: ShopRequest) {
  const focused = focusProduct(text).replace(
    /(?:想要|想找|推荐|帮我挑|想添|需要)(?=一?[件双条个款])/g,
    "想买",
  );
  const safe = parseShop("继续，" + text, { ...old, open: true });
  if (safe.blocked) return safe;
  const parsed = parseShop("继续，" + focused, { ...old, open: true });
  if (
    safe.strict &&
    !parsed.strict &&
    !safe.strictReason?.includes("商品类别")
  ) {
    parsed.strict = true;
    parsed.strictReason = safe.strictReason;
  }
  // A description about an existing garment must never erase a price ceiling.
  parsed.budget = safe.budget;
  const nextProduct = parseShop(focused);
  if (
    nextProduct.category &&
    nextProduct.category !== old.category &&
    !nextProduct.color &&
    !/同色|保持颜色/.test(text)
  )
    parsed.color = "";
  if (
    !/不限款别|男女都行|不限男女/.test(text) &&
    !parsed.fit &&
    !parsed.avoid.includes(old.fit + "款")
  )
    parsed.fit = old.fit;
  if (!parsed.strict && /浅色|深色/.test(text) && !nextProduct.color)
    parsed.color = "";
  if (!/不限|取消排除/.test(text))
    parsed.avoid = [
      ...new Set([
        ...old.avoid.filter((t) => t !== parsed.color && t !== parsed.kind),
        ...parsed.avoid,
      ]),
    ];
  const scene = localIntent(
    focused.replace(/运动鞋|运动裤|运动服/g, ""),
  ).occasion;
  if (scene || /不想太正式|不要太正式|轻松|休闲|随性/.test(text))
    parsed.formal = scene === "正式会面" && !/不想太正式|不要太正式/.test(text);
  if (!/不限预算|预算不限|不设上限|取消预算/.test(text))
    parsed.budget ??= old.budget;
  if (
    !/不限平台|平台不限|换平台|换个渠道|换个来源|打不开|失效/.test(text) &&
    !parsed.market &&
    !parsed.skipMarket
  ) {
    parsed.market = old.market;
    parsed.skipMarket = old.skipMarket;
  }
  return { ...parsed, open: !parsed.blocked, brief: old.brief };
}

export function outfitKey(outfit: Outfit) {
  return JSON.stringify([
    outfit.date,
    outfit.occasion,
    ...outfit.items.map((i) => i.id),
  ]);
}

export function localShopPlan(
  message: string,
  r: ShopRequest,
  outfit: Outfit,
  gap?: Category,
): ShopPlan {
  const occasion =
    localIntent(message.replace(/运动鞋|运动裤|运动服|不[要想]?太正式/g, ""))
      .occasion ??
    (r.formal ? "正式会面" : (r.brief?.plan.occasion ?? outfit.occasion));
  const sporty = /运动|户外|旅行/.test(occasion);
  const smart = occasion === "正式会面" || r.formal;
  const soft = /温柔|轻松|休闲|柔和|约会|松弛|不[要想]?太正式/.test(message);
  const category =
    r.category ??
    gap ??
    (/久站|走路|步行|暴走/.test(message) ? "鞋履" : "外套");
  const picks: Record<Category, string[]> = {
    外套: sporty
      ? ["夹克", "风衣"]
      : smart && !soft
        ? ["西装", "开衫"]
        : soft
          ? ["开衫", "风衣"]
          : ["风衣", "夹克"],
    上装: smart
      ? ["衬衫", "针织衫"]
      : sporty
        ? ["T恤", "卫衣"]
        : ["针织衫", "衬衫"],
    下装: smart ? ["西裤", "长裤"] : ["长裤", "牛仔裤"],
    鞋履:
      smart && !/久站|走路|步行/.test(message)
        ? ["皮鞋", "乐福鞋"]
        : ["运动鞋", "休闲鞋"],
    配饰: sporty ? ["双肩包", "斜挎包"] : ["手提包", "丝巾"],
  };
  const kind =
    r.kind ||
    (r.brief?.plan.category === category &&
    !/面试|通勤|约会|运动|休闲|松弛|随性|温柔|换个款|不限款|其他款|正式/.test(
      message,
    ) &&
    !r.avoid.some((t) => r.brief?.plan.kind.includes(t))
      ? r.brief.plan.kind
      : "") ||
    picks[category].find((k) => !r.avoid.some((t) => k.includes(t))) ||
    "";
  const companions = outfit.items
    .filter((i) => i.category !== category)
    .slice(0, 3)
    .map((i) => i.name);
  const reason =
    occasion +
    "可以试试" +
    (r.color ? r.color + "色" : "") +
    (kind === "针织衫" && /毛衣/.test(message) ? "毛衣" : kind || category) +
    (companions.length ? "，搭配" + companions.join("、") : "") +
    "。";
  const tip = {
    外套:
      smart && !soft
        ? "内搭用简洁的领口，袖口露一点，肩线会更利落。"
        : "把外层敞开穿，露出内搭的颜色，叠穿更轻盈。",
    上装: sporty
      ? "抬手试试肩背的活动量，出汗后也要容易干。"
      : "把前摆稍微收进腰头，侧面留一点余量。",
    下装: "留意坐下时的腰部余量，裤脚或裙摆别压住鞋面。",
    鞋履: "让鞋色呼应上身的一处颜色，试穿时多走几步，确认脚跟不磨。",
    配饰: "从衣服里选一种颜色来呼应，其他配饰尽量简单。",
  }[category];
  return { category, kind, occasion, reason, tip };
}

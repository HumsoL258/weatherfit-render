import {
  buildOutfit,
  localIntent,
  matchesTerm,
  type Garment,
  type Intent,
  type Occasion,
  type Outfit,
  type Style,
} from "./weatherfit";
import { interpret, type Advice } from "./stylist";
import { parseShop, isExample, type ShopRequest } from "./shopping";
import { describeShop, isProductRequest } from "./shop-planner";

export type Memory = {
  id: string;
  kind: "避开" | "偏爱";
  term: string;
  scene: Occasion | "";
  created: string;
};
export type Journal = { enabled: boolean; entries: Memory[] };
export const noMemory: Journal = { enabled: false, entries: [] };
export type Step = {
  intent: Intent;
  pins: string[];
  shop: ShopRequest;
  ids: string[];
  question: string;
  reply: string;
  productReply?: string;
  answer?: { key: string; advice: Advice; previousIds?: string[] };
};

export function withMemory(
  intent: Intent,
  journal: Journal,
  wardrobe: Garment[],
  scene: Occasion,
): Intent {
  if (!journal.enabled) return intent;
  const rules = journal.entries.filter(
    (rule) => !rule.scene || rule.scene === scene,
  );
  return {
    ...intent,
    excludes: [
      ...new Set([
        ...intent.excludes,
        ...rules.filter((r) => r.kind === "避开").map((r) => r.term),
      ]),
    ],
    preferredIds: wardrobe
      .filter((g) =>
        rules.some(
          (r) =>
            r.kind === "偏爱" && (matchesTerm(g, r.term) || g.style === r.term),
        ),
      )
      .map((g) => g.id),
  };
}

export function nextTurn(
  text: string,
  old: Intent,
  shop: ShopRequest,
  current: Garment[],
  locked: string[],
  wardrobe: Garment[],
) {
  const request = text.trim();
  const product = isProductRequest(request, shop);
  const shopping = product
    ? describeShop(request, shop)
    : parseShop(request, shop);
  const onlyOwned =
    /只[用穿看考虑搭]+.{0,6}(衣橱|已有|旧衣|自己|现有)|仅限?衣橱|仅用衣橱|只用我|只穿我/.test(
      request,
    ) ||
    (!!old.onlyOwned &&
      !/允许购物|也看.{0,2}新品|可以[买添]|想买|解除衣橱限制/.test(request));
  if (onlyOwned)
    Object.assign(shopping, { blocked: true, open: false, deferred: false });
  if (!product) shopping.open = false;
  if (!/不限预算|预算不限|不设上限|取消预算/.test(request))
    shopping.budget ??= old.budget ?? undefined;
  else shopping.budget = undefined;
  const tone: Style | undefined =
    /休闲点|休闲一点|更休闲|自然点|自然一点|太正式|不.{0,3}正式|松弛|轻松|太成熟|舒服点/.test(
      request,
    )
      ? "休闲"
      : /成熟|利落|精致|更正式|太随意/.test(request)
        ? "正式"
        : /简约|极简|简单点/.test(request)
          ? "简约"
          : old.tone;
  // Style adjectives and names of garments do not change the appointment.
  const sceneText = request.replace(
    /运动鞋|运动裤|休闲裤|休闲鞋|休闲西装|不.{0,3}正式|太正式|更正式|正式点|正式一点|更休闲|休闲一点|休闲点/g,
    "",
  );
  const parsed = interpret(sceneText, old);
  const direct = localIntent(request);
  const requestsColor = /换.{0,3}色|其他颜色|别的颜色/.test(request);
  if (requestsColor && !direct.change)
    direct.change = localIntent(
      "换" + request.replace(/换.{0,3}色/, ""),
    ).change;
  const intent: Intent = {
    ...parsed,
    tone,
    onlyOwned,
    shopping: shopping.open,
    occasion: localIntent(sceneText).occasion ?? old.occasion,
    dayOffset: /今[天早晚日]|明[天早晚]|后天|天后|下个?(周|星期)|周末/.test(
      request,
    )
      ? parsed.dayOffset
      : old.dayOffset,
    outdoor: /室内|不在户外/.test(request)
      ? false
      : old.outdoor || parsed.outdoor,
    change: product ? null : direct.change,
    lock: null,
    budget: shopping.budget ?? null,
    excludes: [
      ...new Set([
        ...old.excludes,
        ...direct.excludes
          .map((t) => t.replace(/(了|啦|吧|哦)+$/, ""))
          .filter(Boolean),
      ]),
    ],
    blockedIds: [...(old.blockedIds ?? [])],
    differentColor: !product && requestsColor,
  };
  let pins = [...locked];
  const category = (s: string) => localIntent("锁定" + s).lock;
  const named = wardrobe
    .filter((g) => g.name && request.includes(g.name))
    .sort((a, b) => b.name.length - a.name.length)[0];
  for (const phrase of request.split(/[，。！,；、]/)) {
    const slot = category(phrase);
    if (/解锁|取消锁定/.test(phrase))
      pins = slot
        ? pins.filter(
            (id) => wardrobe.find((g) => g.id === id)?.category !== slot,
          )
        : [];
    else if (
      /保留|锁定|别换|不换|围绕|怎么搭|一衣多穿|不想换|不要换/.test(phrase)
    ) {
      const item =
        named && phrase.includes(named.name)
          ? named
          : /怎么搭|一衣多穿/.test(phrase)
            ? undefined
            : current.find((g) => g.category === slot);
      if (item) pins.push(item.id);
      if (/不想换|不要换/.test(phrase) && intent.change === slot)
        intent.change = null;
    }
    if (
      !product &&
      /(?<!有)没有|磨脚|这件太厚|穿不了|送洗/.test(phrase) &&
      !/没有预算/.test(phrase)
    ) {
      const item =
        named && phrase.includes(named.name)
          ? named
          : current.find(
              (g) =>
                g.category === slot ||
                (/磨脚/.test(phrase) && g.category === "鞋履"),
            );
      if (item) {
        intent.blockedIds!.push(item.id);
        intent.change = item.category;
      }
    }
    if (/可以穿|允许穿|不再排除/.test(phrase))
      intent.excludes = intent.excludes.filter(
        (term) => !phrase.includes(term),
      );
  }
  pins = [...new Set(pins)];
  intent.blockedIds = [...new Set(intent.blockedIds)];
  const conflict = pins
    .map((id) => wardrobe.find((g) => g.id === id))
    .find(
      (g) =>
        g &&
        (!g.available ||
          (onlyOwned && isExample(g)) ||
          intent.blockedIds!.includes(g.id) ||
          intent.excludes.some((t) => matchesTerm(g, t)) ||
          intent.change === g.category),
    );
  let clarify = "";
  if (conflict) clarify = conflict.name + "已锁定。要先解锁它，再调整这套吗？";
  else if (intent.differentColor && !intent.change && !shopping.open)
    clarify = "想换哪件的颜色？选一个部位，我会保留其他单品。";
  else if (
    !product &&
    /(?<!有)没有这件|我没有那件/.test(request) &&
    !intent.change &&
    !named
  )
    clarify = "你指的是哪件？选中它，我会在这一轮避开。";
  return { intent, pins, shopping, product, clarify, conflict, named };
}

export function colorFamily(color: string) {
  return (
    color.match(/黑|白|灰|蓝|棕|驼|米|绿|红|粉|紫|黄|橙|咖|燕麦|卡其/)?.[0] ??
    color
  );
}
export function palette(value: string) {
  const map: Record<string, string> = {
    黑: "#353331",
    白: "#fdfaf3",
    灰: "#92918e",
    蓝: "#65829d",
    棕: "#966448",
    驼: "#b38964",
    米: "#e8d6bc",
    绿: "#657c5d",
    红: "#a94037",
    粉: "#ebb3b1",
    紫: "#8e729c",
    黄: "#d9af50",
    橙: "#da853e",
    咖: "#785a4b",
    燕麦: "#d9c8b3",
    卡其: "#b6a884",
  };
  return map[colorFamily(value)] ?? "#d5cec5";
}

export function explain(look: Outfit, before: Garment[], intent: Intent) {
  const { items, missing } = look;
  if (!items.length)
    return intent.onlyOwned
      ? "没有符合条件的本人衣物。可先录入一件常穿单品，示例和待购不会混进来。"
      : "暂时凑不出这套。可以移除一个限制，或从一件常穿的衣服开始。";
  const changed = items.filter((i) => !before.some((old) => old.id === i.id));
  const previous = before.find((g) => g.category === intent.change);
  const piece = items.find((g) => g.category === intent.change);
  if (previous && intent.change && piece?.id === previous.id)
    return (
      "没有其他可穿的" +
      (intent.differentColor ? "异色" : "") +
      intent.change +
      "，先保留" +
      previous.name +
      "。可以补录一件，或解除限制再试。"
    );
  const names = (
    changed.length && changed.length < items.length ? changed : items
  )
    .map((i) => i.name)
    .join("、");
  const intro =
    previous && piece
      ? "把" + previous.name + "换成" + piece.name + "，其他可用单品照旧。"
      : changed.length && changed.length < items.length
        ? "这次换上" + names + "。"
        : "选" + names + "。";
  const top = items.find((g) => g.category === "上装");
  const tip =
    intent.tone === "休闲"
      ? "想轻松一点，可以试着" +
        (items.some((g) => g.category === "外套")
          ? "把外套敞开，露出内搭。"
          : "把衣摆自然放下，让轮廓更松弛。")
      : top && /衬衫/.test(top.name)
        ? "把衬衫前摆收进裤腰或裙腰，侧边留松一点，坐下也自在。"
        : look.occasion === "正式会面" || intent.tone === "正式"
          ? "把领口和袖口理平，减少堆褶，见面时更利落。"
          : "让鞋包呼应衣服里较深的颜色，整套看起来更连贯。";
  return (
    intro +
    (missing.length ? "还缺" + missing.join("、") + "，先核对衣橱。" : tip)
  );
}

export function variations(look: Outfit, pins: string[]) {
  const result: Garment[][] = [look.items];
  for (const slot of ["上装", "下装", "外套", "鞋履", "配饰"]) {
    const original = look.items.find((g) => g.category === slot);
    if (!original || pins.includes(original.id)) continue;
    const choices =
      look.options.find((group) => group[0].category === slot) ?? [];
    for (const alt of choices) {
      if (
        alt.id === original.id ||
        /连衣裙|连身裙|背心裙|吊带裙/.test(alt.name + original.name)
      )
        continue;
      result.push(look.items.map((g) => (g === original ? alt : g)));
      if (result.length === 3) return result;
    }
  }
  return result;
}

type DayInputs = Parameters<typeof buildOutfit>[0];
export function draftWeek(days: DayInputs[]) {
  const seen = new Set<string>();
  const coreKey = (items: Garment[]) =>
    items
      .filter((g) => ["上装", "下装"].includes(g.category))
      .map((g) => g.id)
      .sort()
      .join("|");
  return days.map((day) => {
    const inputs = { ...day, intent: { ...day.intent, onlyOwned: true } };
    const look = buildOutfit(inputs);
    const unavailable = day.locked.filter(
      (id) => !look.items.some((g) => g.id === id),
    );
    const valid =
      !unavailable.length && !look.missing.length && !!look.items.length;
    const cores = look.options.filter((group) =>
      ["上装", "下装"].includes(group[0].category),
    );
    let items = look.items;
    if (valid && seen.has(coreKey(items))) {
      // Explore one or two changes, staying within the best few weather-ranked choices.
      outer: for (const a of (cores[0] ?? []).slice(0, 4)) {
        for (const b of (cores[1] ?? [undefined]).slice(0, 4)) {
          const candidate = buildOutfit({
            ...inputs,
            selections: b ? [a.id, b.id] : [a.id],
          });
          if (
            candidate.missing.length ||
            day.locked.some((id) => !candidate.items.some((g) => g.id === id))
          )
            continue;
          if (!seen.has(coreKey(candidate.items))) {
            items = candidate.items;
            break outer;
          }
        }
      }
    }
    const repeated = valid && seen.has(coreKey(items));
    if (valid) seen.add(coreKey(items));
    return {
      date: day.date,
      items,
      valid,
      repeated,
      unavailable,
      missing: look.missing,
      scene: look.occasion,
      hasForecast: look.forecastAvailable && day.weather.source !== "sample",
    };
  });
}

export function colorAdvice(colors: string[]) {
  const [upper, lower] = colors.map(colorFamily);
  if (!lower)
    return "目前只有一个区域的主色，无法判断上下装关系。试试用同色系鞋包做呼应。";
  if (upper === lower)
    return "两处主色相近，整体连贯。用哑光和有光泽的面料做对比，能在不增加颜色的情况下区分层次。";
  const dark = (s: string) => /黑|棕|咖/.test(s);
  const light = (s: string) => /白|米|燕麦/.test(s);
  if (dark(upper) && dark(lower))
    return "两处都偏深，配色沉稳，但在暗光下层次容易消失。试着在领口露一小段浅色内搭，让视线有落点。";
  if (light(upper) && dark(lower))
    return "上浅下深，明暗分界清楚。想保持这条分界，可以把上衣前摆稍微收起，鞋子沿用下装的深色。";
  if (dark(upper) && light(lower))
    return "亮度集中在下半身。若想把视线带回上半身，试一条浅色围巾，或者露出浅色内领。";
  if (/红|紫|橙|绿|黄|粉/.test(upper) && /红|紫|橙|绿|黄|粉/.test(lower))
    return "两处颜色都容易成为重点。喜欢撞色可以保留它们，鞋包选一个中性色。想低调些，先换掉面积较大的一块。";
  return (
    "两处主色有区分。试着让配饰呼应" +
    colors[0] +
    "，把视觉重点留给这一处，减少额外颜色。"
  );
}

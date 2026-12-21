export const cities = {
  shanghai: { label: "上海", latitude: 31.2304, longitude: 121.4737 },
  beijing: { label: "北京", latitude: 39.9042, longitude: 116.4074 },
  jinan: { label: "济南", latitude: 36.6512, longitude: 117.1201 },
  hangzhou: { label: "杭州", latitude: 30.2741, longitude: 120.1551 },
  chengdu: { label: "成都", latitude: 30.5728, longitude: 104.0668 },
  shenzhen: { label: "深圳", latitude: 22.5431, longitude: 114.0579 },
  guangzhou: { label: "广州", latitude: 23.1291, longitude: 113.2644 },
  nanjing: { label: "南京", latitude: 32.0603, longitude: 118.7969 },
} as const;

export type City = keyof typeof cities;

export type Coordinates = { latitude: number; longitude: number };
export type CustomLocation = Coordinates & { label: string };

export function validCoordinates(latitude: number, longitude: number) {
  return (
    Number.isFinite(latitude) &&
    Math.abs(latitude) <= 90 &&
    Number.isFinite(longitude) &&
    Math.abs(longitude) <= 180
  );
}

export function weatherLocationKey({ latitude, longitude }: Coordinates) {
  // A weather grid does not need the original street-level precision.
  return `${Number(latitude.toFixed(3))},${Number(longitude.toFixed(3))}`;
}

export const measurementFields = [
  { key: "height", label: "身高", unit: "cm", min: 45, max: 275 },
  { key: "weight", label: "体重", unit: "kg", min: 5, max: 600 },
  { key: "shoulder", label: "肩宽", unit: "cm", min: 10, max: 120 },
  { key: "chest", label: "胸围", unit: "cm", min: 20, max: 300 },
  { key: "waist", label: "腰围", unit: "cm", min: 20, max: 350 },
  { key: "hips", label: "臀围", unit: "cm", min: 20, max: 350 },
] as const;
export type Measurements = Partial<
  Record<(typeof measurementFields)[number]["key"], number>
>;
export type AvatarAppearance = {
  tone: "浅肤色" | "小麦色" | "深肤色";
  hair: "短发" | "长发" | "无发";
};
export const categories = ["外套", "上装", "下装", "鞋履", "配饰"] as const;
export type Category = (typeof categories)[number];
export const occasions = [
  "日常通勤",
  "正式会面",
  "休闲出行",
  "户外活动",
  "约会聚餐",
  "运动健身",
  "居家休息",
  "聚会派对",
  "旅行途中",
] as const;
export type Occasion = (typeof occasions)[number];
export const markets = ["京东", "淘宝", "天猫", "拼多多"] as const;
export const additionalMarkets = ["H&M", "ZARA", "唯品会"] as const;
export const allMarkets = [...markets, ...additionalMarkets] as const;
export type Market = (typeof allMarkets)[number];
export type Style = "简约" | "正式" | "休闲";
export const materials = [
  "棉",
  "亚麻",
  "羊毛",
  "牛仔",
  "化纤",
  "皮革",
  "混纺",
  "其他",
  "不确定",
] as const;
export type Material = (typeof materials)[number];
export const seasons = ["春", "夏", "秋", "冬"] as const;
export type Season = (typeof seasons)[number];

export type FeedbackKind = "like" | "dislike" | "thick";
export type GarmentFeedback = {
  id: string;
  kind: FeedbackKind;
  scene: Occasion;
  date: string;
};
export type WearLog = {
  date: string;
  names: string[];
  itemIds?: string[];
  feedback?: string;
};
export type LookCard = {
  id: string;
  itemIds: string[];
  scene: Occasion;
  date: string;
  feels?: number;
};

export interface Garment {
  sourceUrl?: string;
  purchase?: Wish;
  sizeLabel?: string;
  id: string;
  name: string;
  category: Category;
  color: string;
  warmth: number;
  style: Style;
  image?: string;
  available: boolean;
  unavailableReason?: "送洗" | "收纳";
  purchasedOn?: string;
  material?: Material;
  seasons?: Season[];
  price?: number;
  addedAt?: string;
  chest?: number;
  waist?: number;
  review?: "转卖" | "捐赠";
}

export interface Plan {
  id: string;
  title: string;
  date: string;
  time: string;
  occasion: Occasion;
  outdoor: boolean;
}

export interface Wish {
  color?: string;
  price?: number;
  checked?: string;
  companions?: string[];
  trial?: string[];
  trialIds?: string[];
  chosen?: boolean;
  sizeLabel?: string;
  origin?: { session: string; group: "A" | "B" | "baseline"; channel: string };
  warmth?: number;
  style?: Style;
  id: string;
  name: string;
  market: Market;
  url: string;
  category: Category;
  image?: string;
  externalId?: string;
  live?: boolean;
  unlinked?: boolean;
  isSearch?: boolean;
}

export interface Preferences {
  city: City;
  customLocation?: CustomLocation;
  sensitivity: "怕冷" | "适中" | "怕热";
  style: Style;
  styleNotes?: string;
  measurements?: Measurements;
  avatar?: AvatarAppearance;
  shopping: boolean;
  autoGap?: boolean;
  shopStudy?: boolean;
}

export interface WeatherPoint {
  time: string;
  temperature: number;
  feels: number;
  code: number;
  rain: number;
}

export interface Weather {
  locationKey: string;
  source: "open-meteo" | "sample";
  current: WeatherPoint & { wind: number; humidity: number };
  days: { date: string; high: number; low: number }[];
  hours: WeatherPoint[];
}

export const defaultPreferences: Preferences = {
  city: "shanghai",
  sensitivity: "适中",
  style: "简约",
  shopping: true,
};

export const seedGarments: Garment[] = [
  {
    id: "wool",
    name: "炭灰羊毛大衣",
    category: "外套",
    color: "炭灰",
    warmth: 3,
    style: "正式",
    image: "/fashion/wool.webp",
    available: true,
  },
  {
    id: "knit",
    name: "燕麦色针织衫",
    category: "上装",
    color: "燕麦",
    warmth: 2,
    style: "简约",
    image: "/fashion/knit.webp",
    available: true,
  },
  {
    id: "slacks",
    name: "深色直筒西裤",
    category: "下装",
    color: "深灰",
    warmth: 2,
    style: "正式",
    image: "/fashion/slacks.webp",
    available: true,
  },
  {
    id: "loafers",
    name: "黑色皮质乐福鞋",
    category: "鞋履",
    color: "黑色",
    warmth: 2,
    style: "正式",
    image: "/fashion/loafers.webp",
    available: true,
  },
  {
    id: "trench",
    name: "驼色系带风衣",
    category: "外套",
    color: "驼色",
    warmth: 2,
    style: "简约",
    image: "/fashion/trench.webp",
    available: true,
  },
  {
    id: "jeans",
    name: "深蓝直筒牛仔裤",
    category: "下装",
    color: "深蓝",
    warmth: 2,
    style: "休闲",
    image: "/fashion/jeans.webp",
    available: true,
  },
  {
    id: "shirt",
    name: "浅蓝棉质衬衫",
    category: "上装",
    color: "浅蓝",
    warmth: 1,
    style: "简约",
    image: "/fashion/shirt.webp",
    available: true,
  },
  {
    id: "bag",
    name: "棕色皮质斜挎包",
    category: "配饰",
    color: "棕色",
    warmth: 1,
    style: "简约",
    image: "/fashion/bag.webp",
    available: true,
  },
];

export function localDate(offset = 0) {
  const date = new Date(Date.now() + offset * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function weatherName(code: number) {
  if (code === 0) return "晴";
  if (code <= 2) return "晴间多云";
  if (code === 3) return "阴";
  if (code <= 48) return "有雾";
  if ([71, 73, 75, 77, 85, 86].includes(code)) return "有雪";
  if (code >= 95) return "雷阵雨";
  return "有雨";
}

export function sampleWeather(locationKey: string, date: string): Weather {
  const points: WeatherPoint[] = [
    [8, 9, 8, 2, 10],
    [11, 13, 12, 1, 10],
    [14, 16, 15, 0, 15],
    [17, 13, 12, 2, 20],
    [20, 10, 9, 3, 25],
  ].map(([hour, temperature, feels, code, rain]) => ({
    time: `${date}T${String(hour).padStart(2, "0")}:00`,
    temperature,
    feels,
    code,
    rain,
  }));
  return {
    locationKey,
    source: "sample",
    current: { ...points[1], wind: 12, humidity: 64 },
    days: [{ date, high: 16, low: 9 }],
    hours: points,
  };
}

export function pointsForDay(weather: Weather, date: string) {
  const points = weather.hours.filter(({ time }) => time.startsWith(date));
  const selected = [8, 11, 14, 17, 20]
    .map((hour) => nearestPoint(points, `${String(hour).padStart(2, "0")}:00`))
    .filter((point): point is WeatherPoint => Boolean(point));
  return [...new Map(selected.map((point) => [point.time, point])).values()];
}

export function nearestPoint(points: WeatherPoint[], time: string) {
  const minutes = (clock: string) =>
    Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
  const target = minutes(time);
  return points.reduce<WeatherPoint | undefined>((closest, point) => {
    const distance = Math.abs(minutes(point.time.slice(11)) - target);
    return !closest ||
      distance < Math.abs(minutes(closest.time.slice(11)) - target)
      ? point
      : closest;
  }, undefined);
}

const styleTerms: readonly { text: RegExp; garment: RegExp }[] = [
  { text: /简约|极简|基础款|minimal/i, garment: /简约/ },
  { text: /正装|正式|商务|利落|成熟|formal/i, garment: /正式|西装|西裤|衬衫/ },
  { text: /休闲|松弛|运动|街头|casual/i, garment: /休闲|牛仔|运动|卫衣/ },
  { text: /宽松|廓形|oversize/i, garment: /宽松|廓形|oversize/i },
  { text: /修身|合身/i, garment: /修身|合身/ },
  {
    text: /浅色|米白|奶油|燕麦|白色|浅蓝/i,
    garment: /浅|淡|米白|奶油|燕麦|白色/,
  },
  { text: /深色|藏青|炭灰|深灰|深蓝/i, garment: /深|藏青|炭灰|黑/ },
  { text: /黑色|全黑|黑白穿搭|black/i, garment: /黑/ },
  { text: /中性色|大地色|驼色|卡其|棕色/i, garment: /中性|米|燕麦|驼|棕|卡其/ },
  { text: /亮色|鲜艳|荧光|撞色/i, garment: /亮色|鲜艳|荧光|撞色|亮粉|亮橙/ },
  { text: /针织|毛衣/i, garment: /针织|毛衣/ },
  { text: /牛仔|denim/i, garment: /牛仔|denim/i },
  { text: /衬衫|shirt/i, garment: /衬衫/ },
  { text: /裙|dress|skirt/i, garment: /裙/ },
  { text: /条纹|印花|格纹/i, garment: /条纹|印花|格纹/ },
];

function styleSignals(notes: string | undefined) {
  return (notes ?? "")
    .split(/[，,。；;\n]+|但是|不过|但(?!愿)/)
    .flatMap((part) => {
      const negation =
        /不(?:喜欢|爱|想穿|穿|偏好|要)|避免|避开|拒绝|讨厌|少穿/.exec(part);
      const segments = negation
        ? [
            { text: part.slice(0, negation.index), weight: 1 },
            {
              text: part.slice(negation.index + negation[0].length),
              weight: -1.6,
            },
          ]
        : [{ text: part, weight: 1 }];
      return segments.flatMap(({ text, weight }) =>
        styleTerms
          .filter((term) => term.text.test(text))
          .map((term) => ({ pattern: term.garment, weight })),
      );
    });
}

export interface Intent {
  onlyOwned?: boolean;
  tone?: Style;
  differentColor?: boolean;
  blockedIds?: string[];
  preferredIds?: string[];
  avoidRecent?: boolean;
  occasion: Occasion | null;
  dayOffset: number;
  outdoor: boolean;
  shopping: boolean;
  budget: number | null;
  market: Market | null;
  change: Category | null;
  lock: Category | null;
  excludes: string[];
}

export function localIntent(message: string): Intent {
  const category = (text: string): Category | null => {
    if (/外套|风衣|大衣|西装(?!裤)|开衫|夹克/.test(text)) return "外套";
    if (/裤|裙|下装/.test(text)) return "下装";
    if (/鞋|靴/.test(text)) return "鞋履";
    if (/上衣|上装|毛衣|衬衫|针织|卫衣|短袖|T恤/.test(text)) return "上装";
    if (/包|配饰/.test(text)) return "配饰";
    return null;
  };
  const budget = message.match(
    /(?:预算\s*[¥￥]?\s*(\d{1,5})|(\d{1,5})\s*(?:元|块)(?:以内|以下)?)/,
  );
  const patterns: [RegExp, Occasion][] = [
    [/见客户|面试|正式|开会|会议/, "正式会面"],
    [/约会|聚餐|晚饭/, "约会聚餐"],
    [/跑步|健身|运动|打球|瑜伽/, "运动健身"],
    [/在家|居家|宅家/, "居家休息"],
    [/派对|聚会|酒会/, "聚会派对"],
    [/旅行|旅游|飞机|机场/, "旅行途中"],
    [/徒步|露营|户外|音乐节/, "户外活动"],
    [/通勤|上班|上学/, "日常通勤"],
    [/周末|休闲/, "休闲出行"],
  ];
  const occasion =
    patterns.find(([pattern]) => pattern.test(message))?.[1] ?? null;
  return {
    occasion,
    dayOffset: /后天/.test(message)
      ? 2
      : /明天|明早|明晚/.test(message)
        ? 1
        : 0,
    outdoor: /户外|骑车|步行|徒步|散步/.test(message),
    shopping:
      !/不(想|要|打算|用|准备)?买|只用衣橱|别给链接/.test(message) &&
      /购买|买|预算|链接|京东|淘宝|天猫|拼多多/.test(message),
    budget: budget ? Number(budget[1] || budget[2]) : null,
    market: markets.find((market) => message.includes(market)) ?? null,
    change: category(
      message.match(
        /(?<!别|不)(?:只换|换一件|换掉|换个|换下|换成|换)([^，。！、]{1,10})/,
      )?.[1] ?? "",
    ),
    lock: category(
      message.match(/(?:保留|锁定|别换|不换|保持)([^，。！、,]{1,12})/)?.[1] ??
        message.match(
          /([^，。！、,]{1,12})(?:保留|锁定|别换|不换|保持)/,
        )?.[1] ??
        "",
    ),
    excludes: [
      ...message.matchAll(
        /(?:别穿|不穿|不要穿|不想穿|避开)([^，。！、\s]{1,10})/g,
      ),
    ].map((match) => match[1]),
  };
}

export function matchesTerm(item: Garment, term: string) {
  const key = term
    .replace(/^(这件|这条|这双|那个|那件|那条|那双)/, "")
    .replace(/(了|吧|啦|哦|的|一点)+$/, "")
    .replace(/色$/, "");
  return (
    !!key &&
    (item.name.includes(key) ||
      item.color.includes(key) ||
      item.category === key ||
      (key === "上衣" && item.category === "上装") ||
      (key === "鞋" && item.category === "鞋履"))
  );
}
export const isDress = (item: Garment) =>
  /连衣裙|连身裙|吊带裙|背心裙/.test(item.name) &&
  ["上装", "下装"].includes(item.category);

export function buildOutfit({
  garments,
  weather,
  date,
  preferences,
  intent,
  plans,
  locked,
  current,
  revision = 0,
  selections = [],
  feedback = [],
  recent = [],
}: {
  garments: Garment[];
  weather: Weather;
  date: string;
  preferences: Preferences;
  intent: Intent;
  plans: Plan[];
  locked: string[];
  current?: Garment[];
  revision?: number;
  selections?: string[];
  feedback?: GarmentFeedback[];
  recent?: string[][];
}) {
  const dayPlans = plans
    .filter((plan) => plan.date === date)
    .sort((a, b) => a.time.localeCompare(b.time));
  const points = weather.hours.filter(({ time }) => time.startsWith(date));
  const times = dayPlans.length
    ? dayPlans.map((plan) => plan.time)
    : ["08:00", "12:00", "18:00"];
  const forPlan = times.map((time) => nearestPoint(points, time));
  const feels = Math.min(
    ...forPlan.flatMap((point) => (point ? [point.feels] : [])),
    points.length ? Infinity : weather.current.feels,
  );
  const temperature =
    feels +
    (preferences.sensitivity === "怕冷"
      ? -3
      : preferences.sensitivity === "怕热"
        ? 3
        : 0);
  const high = Math.max(
    feels,
    ...forPlan.flatMap((point) => (point ? [point.feels] : [])),
  );
  const rain =
    weather.source !== "sample" &&
    forPlan.some((point) => (point?.rain ?? 0) >= 55);
  const occasion =
    intent.occasion ??
    dayPlans.find((plan) => plan.occasion === "正式会面")?.occasion ??
    dayPlans[0]?.occasion ??
    "日常通勤";
  const active = occasion === "运动健身" || occasion === "户外活动";
  const home = occasion === "居家休息";
  const travel = occasion === "旅行途中";
  const style =
    occasion === "正式会面"
      ? "正式"
      : active || home || travel || occasion === "休闲出行"
        ? "休闲"
        : preferences.style;
  const sceneFeedback = feedback.filter((entry) => entry.scene === occasion);
  const likes = new Set(
    sceneFeedback
      .filter((entry) => entry.kind === "like")
      .map((entry) => entry.id),
  );
  const tooThick = new Set(
    sceneFeedback
      .filter((entry) => entry.kind === "thick")
      .map((entry) => entry.id),
  );
  const dislike = new Set(
    feedback
      .filter((entry) => entry.kind === "dislike")
      .map((entry) => entry.id),
  );
  const month = Number(date.slice(5, 7));
  const season: Season =
    month >= 3 && month <= 5
      ? "春"
      : month <= 8 && month >= 6
        ? "夏"
        : month <= 11 && month >= 9
          ? "秋"
          : "冬";
  const required = [
    ...((!home && temperature < (active ? 18 : 23)) ||
    locked.some((id) =>
      garments.some((item) => item.id === id && item.category === "外套"),
    )
      ? ["外套" as const]
      : []),
    "上装",
    "下装",
    ...(!home ? ["鞋履"] : []),
  ] as Category[];
  const excluded = (item: Garment) =>
    (intent.onlyOwned && item.image?.startsWith("/fashion/")) ||
    intent.blockedIds?.includes(item.id) ||
    intent.excludes.some((term) => matchesTerm(item, term));
  const fixedItems = locked.flatMap((id) =>
    garments.filter(
      (item) => item.id === id && item.available && !excluded(item),
    ),
  );
  const slots = [
    ...new Set([
      ...required,
      ...fixedItems.map((item) => item.category),
      ...(intent.change ? [intent.change] : []),
    ]),
  ];
  const signals = styleSignals(preferences.styleNotes);
  const score = (item: Garment) => {
    const garmentText = `${item.name} ${item.material ?? ""}`;
    const target =
      item.category === "外套"
        ? temperature < 12
          ? 3
          : 2
        : temperature < (active ? 10 : 18)
          ? 2
          : 1;
    const hotPenalty =
      high >= 30 && item.category !== "外套"
        ? Math.max(0, item.warmth - 1) * 1.4
        : 0;
    const ventilation =
      (active || high >= 28) && /速干|透气|网眼|亚麻/.test(garmentText)
        ? 1.8
        : 0;
    const movement =
      active && /运动|速干|慢跑|跑鞋|网面|弹力/.test(garmentText) ? 2.2 : 0;
    const occasionFit =
      occasion === "正式会面" && /西裤|衬衫|西装|乐福/.test(garmentText)
        ? 1.5
        : 0;
    const casualFit =
      home && /针织|棉|宽松|卫衣|睡衣|居家/.test(garmentText) ? 1.8 : 0;
    const socialFit =
      (occasion === "约会聚餐" || occasion === "聚会派对") &&
      /连衣裙|西装|衬衫|乐福|简约/.test(`${garmentText} ${item.style}`)
        ? 1
        : 0;
    return (
      (item.style === intent.tone ? 4 : 0) +
      (intent.preferredIds?.includes(item.id) ? 1.7 : 0) +
      (item.style === style ? 1.4 : 0) -
      Math.abs(item.warmth - target) * (item.category === "外套" ? 2.5 : 1.8) +
      ventilation +
      movement +
      occasionFit +
      casualFit +
      socialFit -
      hotPenalty +
      (likes.has(item.id) ? 1.5 : 0) -
      (tooThick.has(item.id) ? 3.5 : 0) -
      (item.seasons?.length && !item.seasons.includes(season) ? 1.2 : 0) +
      Math.max(
        -3.2,
        Math.min(
          2,
          signals.reduce(
            (total, signal) =>
              total +
              (signal.pattern.test(`${item.name} ${item.color} ${item.style}`)
                ? signal.weight
                : 0),
            0,
          ),
        ),
      )
    );
  };
  const missing: Category[] = [];
  const options: Garment[][] = [];
  let items = slots.flatMap((slot) => {
    const available = garments.filter(
      (item) =>
        item.category === slot &&
        item.available &&
        !excluded(item) &&
        !fixedItems.some(
          (g) =>
            g.category !== slot &&
            ["上装", "下装"].includes(g.category) &&
            ["上装", "下装"].includes(slot) &&
            (isDress(g) || isDress(item)),
        ) &&
        (!dislike.has(item.id) || locked.includes(item.id)),
    );
    const previous = current?.find((item) => item.category === slot);
    const fixed =
      fixedItems.find(
        (item) => item.category === slot && available.includes(item),
      ) ??
      available.find(
        (item) =>
          item.id === previous?.id &&
          (intent.lock === slot || (intent.change && intent.change !== slot)),
      );
    const candidates = [...available].sort((a, b) => score(b) - score(a));
    const alternatives = candidates.filter(
      (item) =>
        item.id !== previous?.id &&
        (!intent.differentColor ||
          (!!item.color &&
            !!previous?.color &&
            ![item.color, previous.color].includes("未标注") &&
            item.color.replace(/色$/, "") !==
              previous.color.replace(/色$/, ""))),
    );
    const choices = fixed
      ? [fixed]
      : intent.change === slot && previous
        ? alternatives.length
          ? alternatives
          : candidates.filter((item) => item.id === previous.id)
        : candidates;
    if (choices.length) options.push(choices);
    const chosen =
      choices.find((item) => selections.includes(item.id)) ??
      choices[revision % (choices.length || 1)];
    if (!chosen) missing.push(slot);
    return chosen ? [chosen] : [];
  });
  // Don't trade a hard constraint for novelty. Change one core piece at most.
  if (
    !selections.length &&
    !revision &&
    !intent.change &&
    recent.length &&
    intent.avoidRecent !== false
  ) {
    const repeated = (look: Garment[]) => {
      const core = look.filter(
        (item) => item.category === "上装" || item.category === "下装",
      );
      return (
        core.length > 0 &&
        recent.some((ids) => core.every((item) => ids.includes(item.id)))
      );
    };
    if (repeated(items)) {
      for (const group of options) {
        const alt = group
          .slice(1)
          .find(
            (g) =>
              (g.category === "上装" || g.category === "下装") &&
              score(group[0]) - score(g) <= 2 &&
              !repeated(
                items.map((old) => (old.category === g.category ? g : old)),
              ),
          );
        if (alt) {
          items = items.map((old) =>
            old.category === alt.category ? alt : old,
          );
          break;
        }
      }
    }
  }
  const onePiece = items.find(isDress);
  if (onePiece) {
    const other = onePiece.category === "上装" ? "下装" : "上装";
    if (
      !items.some((item) => item.category === other && locked.includes(item.id))
    ) {
      items = items.filter((item) => item.category !== other);
      const otherGroup = options.findIndex(
        (group) => group[0].category === other,
      );
      if (otherGroup >= 0) options.splice(otherGroup, 1);
      const idx = missing.indexOf(other);
      if (idx >= 0) missing.splice(idx, 1);
    }
  }
  const outer = items.find((item) => item.category === "外套");
  const reason = home
    ? "优先柔软、活动方便的居家单品，鞋履可按需要自选。"
    : active
      ? "优先活动方便、透气的单品，留意衣橱里是否已有运动鞋。"
      : occasion === "正式会面"
        ? "优先整洁、有结构的单品，兼顾室外与室内的温差。"
        : travel
          ? "优先舒适、容易叠穿和重复搭配的单品。"
          : occasion === "约会聚餐" || occasion === "聚会派对"
            ? "优先协调好搭的单品，外层可随室内外温度调整。"
            : rain
              ? "出门带把伞，裤脚别拖地，鞋子尽量选防滑的。"
              : outer
                ? "出门穿上外套，进到暖和的室内就脱下。"
                : high >= 24
                  ? "白天穿轻薄一层，空调房里可加件薄衫。"
                  : "通勤时留点活动余量，坐下也要舒服。";
  const thermal =
    high >= 30
      ? `行程最高体感约 ${Math.round(high)}°，热的时候保持轻薄单层，优先透气面料。`
      : high >= 24
        ? `行程最高体感约 ${Math.round(high)}°，轻薄上装配常规下装，早晚有温差时再加外层。`
        : "体感偏凉，按行程决定何时加减外层。";
  const segments = times.map((time, index) => {
    const point = forPlan[index];
    const plan = dayPlans[index];
    const label = plan?.title ?? ["早间出门", "日间活动", "傍晚返程"][index];
    const outside =
      plan?.outdoor ?? (!home && (active || intent.outdoor || index !== 1));
    const layer = outer
      ? outside && (point?.feels ?? feels) < 23
        ? `穿上${outer.name}`
        : "可以脱下外套，以内搭为主"
      : (point?.feels ?? feels) >= 30
        ? "保留轻薄单层，优先透气面料"
        : "以当前搭配为底";
    const action =
      point && point.rain >= 55 && outside ? `${layer}，带把伞` : layer;
    return { time, label, action, feels: point?.feels };
  });
  return {
    items,
    options,
    missing,
    segments,
    occasion,
    rain,
    temperature: feels,
    reason,
    thermal,
    date,
    forecastAvailable: points.length > 0,
  };
}

export type Outfit = ReturnType<typeof buildOutfit>;

export function parseProductLink(
  input: string,
): { url: string; market: Market } | null {
  try {
    const url = new URL(
      (input.match(/https:\/\/[^\s，。；、]+/i)?.[0] ?? input.trim()).replace(
        /[)）]+$/,
        "",
      ),
    );
    const host = url.hostname;
    // Search results, account prompts and JD rate-limit redirects are not
    // products, even when the redirect contains the original item URL.
    if (
      [
        "search.jd.com",
        "pc-frequent-pro.pf.jd.com",
        "s.taobao.com",
        "list.tmall.com",
        "category.vip.com",
      ].includes(host) ||
      /^(?:passport|login|captcha|verify)\./i.test(host) ||
      /^\/(?:search|login|captcha)(?:[_.\/-]|$)/i.test(url.pathname) ||
      (host === "www.jd.com" && url.pathname === "/") ||
      (url.pathname === "/" && !url.search)
    )
      return null;
    const domain = (value: string) =>
      host === value || host.endsWith(`.${value}`);
    const market =
      ((host === "www.hm.com.cn" && url.pathname === "/items/espier-detail") ||
        (host === "m.hm.com.cn" &&
          url.pathname === "/pages/item/espier-detail")) &&
      (/^\d{10}$/.test(url.searchParams.get("article_number") || "") ||
        /^\d{5,12}$/.test(url.searchParams.get("id") || ""))
        ? "H&M"
        : host === "www.zara.cn" &&
            /^\/cn\/zh\/[^/]+-p\d{7,12}\.html$/.test(url.pathname)
          ? "ZARA"
          : domain("vip.com") || domain("vipshop.com")
            ? "唯品会"
            : domain("tmall.com")
              ? "天猫"
              : domain("taobao.com") || domain("tb.cn")
                ? "淘宝"
                : domain("jd.com") || domain("3.cn")
                  ? "京东"
                  : domain("yangkeduo.com") || domain("pinduoduo.com")
                    ? "拼多多"
                    : null;
    if (
      !market ||
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port
    )
      return null;
    return { url: url.toString(), market };
  } catch {
    return null;
  }
}

export function searchProducts(
  market: Market,
  keyword: string,
  budget: number | null,
  fit = "",
) {
  const query = encodeURIComponent(keyword);
  const jdPrice = budget === null ? "" : `&ev=exprice_0-${budget}`;
  switch (market) {
    case "京东":
      return `https://search.jd.com/Search?keyword=${query}&enc=utf-8${jdPrice}`;
    case "淘宝":
      return `https://s.taobao.com/search?q=${query}`;
    case "天猫":
      return `https://list.tmall.com/search_product.htm?q=${query}`;
    case "拼多多":
      return `https://mobile.yangkeduo.com/search_result.html?search_key=${query}`;
    case "H&M":
      return `https://www.hm.com.cn/items?keyword=${query}`;
    case "唯品会":
      return `https://category.vip.com/suggest.php?keyword=${query}`;
    case "ZARA": {
      const section =
        fit === "男" ? "&section=MAN" : fit === "女" ? "&section=WOMAN" : "";
      return `https://www.zara.cn/cn/zh/search?searchTerm=${query}${section}`;
    }
  }
}

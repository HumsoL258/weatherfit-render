"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  interpret,
  stylistContext,
  validateAdvice,
  type Advice,
} from "@/lib/stylist";
import {
  draftWeek,
  nextTurn,
  explain,
  withMemory,
  noMemory,
  variations,
  type Step,
  type Journal,
} from "@/lib/conversation";
import {
  ConversationBar,
  MemoryEditor,
  AnchorPicker,
  CompareLooks,
  Mirror,
} from "./assistant";
import "./assistant.css";
import "./today.css";
import {
  Layers,
  Lightbulb,
  Ellipsis,
  Ruler,
  Share2,
  Camera,
} from "lucide-react";
import { fetchForecast } from "@/lib/open-meteo";
import { readWorkspace, writeWorkspace } from "@/lib/browser-storage";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Bookmark,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Clock3,
  CloudSun,
  Heart,
  History,
  Images,
  Link2,
  Luggage,
  MapPin,
  Plus,
  RefreshCw,
  ScanLine,
  Search,
  Settings2,
  Shirt,
  Sparkles,
  Sun,
  ThumbsDown,
  ThumbsUp,
  X,
} from "lucide-react";
import {
  buildOutfit,
  categories,
  cities,
  defaultPreferences,
  localDate,
  localIntent,
  parseProductLink,
  occasions,
  sampleWeather,
  seedGarments,
  weatherLocationKey,
  weatherName,
  type Category,
  type City,
  type Garment,
  type GarmentFeedback,
  type FeedbackKind,
  type Intent,
  type LookCard,
  type Occasion,
  type Plan,
  type Preferences,
  type Weather,
  type WearLog,
  type Wish,
} from "@/lib/weatherfit";
import {
  Dialog,
  EmptyState,
  GarmentPhoto,
  Logo,
  OutfitItem,
  WeatherPanel,
  WeatherIcon,
  WishCard,
  ProductPhoto,
  wishImages,
} from "./ui";
import { GarmentEditor, PlanEditor, WishEditor } from "./editors";
import { keyOf, updateTrials } from "@/lib/try-on-session";
import { TryOnEditor, PurchaseTools } from "./try-on-editor";
import "./purchase-advisor.css";
import { AlbumImport } from "./album-import";
import { OfferPanel, batchCommand, type OfferActions } from "./offer-panel";
import { useStudy } from "./shop-study";
import { PrepareLook, ShareLook } from "./shop-tools";
import { canFit, garmentFromWish } from "@/lib/wish-fitting";
import { sameProduct, productId } from "@/lib/product-key";
import { initialShop, isExample, type ShopRequest } from "@/lib/shopping";
import { liveCommand } from "@/lib/live-query";
import { describeShop, outfitKey } from "@/lib/shop-planner";
import { useShopPlan } from "./use-shop-plan";
import { FitPreview } from "./fit-preview";
import { Insights, PackingEditor } from "./wardrobe-tools";
import {
  LocationEditor,
  MeasurementsForm,
  StyleNotesForm,
} from "./preferences";

const screens = [
  { id: "today", label: "今日穿搭", icon: Sparkles },
  { id: "wardrobe", label: "我的衣橱", icon: Shirt },
  { id: "schedule", label: "日程计划", icon: CalendarDays },
  { id: "wishlist", label: "待购清单", icon: Heart },
  { id: "settings", label: "穿搭偏好", icon: Settings2 },
] as const;
type Screen = (typeof screens)[number]["id"] | "insights";
type Overlay =
  | { kind: "tools" | "prompts" | "weather" }
  | { kind: "mirror" | "anchor" | "memory" }
  | { kind: "garment"; item?: Garment; fromWish?: string }
  | { kind: "plan"; item?: Plan }
  | { kind: "try-on"; initialId?: string; initialExtras?: string[] }
  | { kind: "advice"; item: Wish }
  | { kind: "wish"; initialText?: string }
  | { kind: "compare"; item: Wish; images?: string[] }
  | { kind: "prepare"; date?: string }
  | { kind: "share"; group: Garment[]; category?: Category }
  | { kind: "feedback"; items: Garment[]; scene: Occasion }
  | {
      kind: "city" | "help" | "travel" | "album" | "fitting" | "packing";
    };
type Data = {
  selection?: { ids: string[]; date: string; scene: Occasion };
  journal?: Journal;
  wardrobe: Garment[];
  plans: Plan[];
  wishes: Wish[];
  preferences: Preferences;
  logs: WearLog[];
  feedback: GarmentFeedback[];
  looks: LookCard[];
  tomorrowPicks: Record<string, string[]>;
  travel?: { date: string; ids: string[] };
};
const emptyData: Data = {
  wardrobe: seedGarments,
  plans: [],
  wishes: [],
  preferences: defaultPreferences,
  logs: [],
  feedback: [],
  looks: [],
  tomorrowPicks: {},
};
const quickPrompts = [
  "通勤怎么穿",
  "晚上见客户",
  "明天户外出行",
  "下周面试，想买件外套，预算300元",
];
const stateKey = "weatherfit-web:v1";

function fixScreen(hash: string): Screen {
  const value = hash.slice(1);
  if (value === "insights") return value;
  return screens.find((screen) => screen.id === value)?.id ?? "today";
}

function humanDate(day: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "long",
    day: "numeric",
    weekday: "long",
  }).format(new Date(`${day}T12:00:00+08:00`));
}

function put<T extends { id: string }>(items: T[], item: T) {
  return items.some((current) => current.id === item.id)
    ? items.map((current) => (current.id === item.id ? item : current))
    : [...items, item];
}

export type AndroidHost = {
  openLegacy: () => void;
  listen: (receive: (text: string) => void) => () => void;
};
export default function Workspace({
  initialDay,
  android,
}: {
  initialDay: string;
  android?: AndroidHost;
}) {
  const [data, setData] = useState<Data>(emptyData);
  const [loaded, setLoaded] = useState(false);
  const [screen, setScreen] = useState<Screen>("today");
  const [day, setDay] = useState(initialDay);
  const [forecast, setForecast] = useState<Weather>();
  const [weatherLoading, setWeatherLoading] = useState(true);
  const [overlay, setOverlay] = useState<Overlay>();
  const [trialBudget, setTrialBudget] = useState<number | null>();
  useEffect(() => {
    if (!loaded || !android) return;
    return android.listen((text) => {
      const active = document.querySelector("dialog[open]");
      if (
        active &&
        !window.confirm(
          "要关闭当前窗口，查看刚分享的商品吗？未保存的编辑会丢失。",
        )
      )
        return;
      location.hash = "wishlist";
      setScreen("wishlist");
      setOverlay({ kind: "wish", initialText: text });
    });
  }, [android, loaded]);

  const [toast, setToast] = useState("");
  const [query, setQuery] = useState("");
  const [lastQuery, setLastQuery] = useState("");
  const [submission, setSubmission] = useState<{ text: string; at: number }>();
  const [busy, setBusy] = useState(false);
  const [intent, setIntent] = useState<Intent>(localIntent(""));
  const [answer, setAnswer] = useState<{ key: string; advice: Advice }>();
  const [revision, setRevision] = useState(0);
  const [locked, setLocked] = useState<string[]>([]);
  const [comparison, setComparison] = useState<Garment[]>();
  const [wardrobeSearch, setWardrobeSearch] = useState("");
  const [filter, setFilter] = useState<Category | "全部">("全部");
  const [weekOpen, setWeekOpen] = useState(false);
  const [scheduleDate, setScheduleDate] = useState(initialDay);
  const [shop, setShop] = useState(initialShop);
  const offerActions = useRef<OfferActions | null>(null);
  const { recommend, planning, stopPlanning } = useShopPlan(shop, setShop);
  const [session, setSession] = useState("");
  const [channel, setChannel] = useState("");
  const chosenColor = useRef("");
  function startShopping(from = "") {
    chosenColor.current = "";
    setSession(crypto.randomUUID());
    setChannel(from);
  }
  const [skipped, setSkipped] = useState<string[]>([]);
  const [shopDismissed, setShopDismissed] = useState(false);
  const retryQuestion = useRef<{ id: string; question: string } | undefined>(
    undefined,
  );
  const requestRef = useRef<AbortController | null>(null);
  const outfitRef = useRef<HTMLElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const gridTop = useRef<number | undefined>(undefined);

  // Keep the touched row in place when the controls above it wrap or expand.
  function keepGridInView(action: () => void) {
    gridTop.current = gridRef.current?.getBoundingClientRect().top;
    action();
  }
  useLayoutEffect(() => {
    const before = gridTop.current;
    gridTop.current = undefined;
    if (before === undefined || !gridRef.current || clarifying) return;
    const shift = gridRef.current.getBoundingClientRect().top - before;
    if (Math.abs(shift) >= 1)
      window.scrollBy({ top: shift, behavior: "instant" });
  });

  useEffect(() => {
    let active = true;
    const sync = () => setScreen(fixScreen(location.hash));
    sync();
    window.addEventListener("hashchange", sync);
    setDay(localDate());
    if (new URLSearchParams(location.search).get("task") === "interview")
      setOverlay({ kind: "prepare" });
    setScheduleDate(localDate());
    void readWorkspace<Partial<Data>>(stateKey)
      .then((value) => {
        if (active && value) {
          setData({
            wardrobe:
              value.wardrobe?.map((g) =>
                g.sourceUrl && g.image?.startsWith("https:")
                  ? { ...g, image: undefined }
                  : g,
              ) ?? seedGarments,
            plans: value.plans ?? [],
            wishes: value.wishes ?? [],
            logs: value.logs ?? [],
            feedback: value.feedback ?? [],
            looks: value.looks ?? [],
            tomorrowPicks: value.tomorrowPicks ?? {},
            preferences: { ...defaultPreferences, ...value.preferences },
            travel: value.travel,
            selection: value.selection,
            journal: value.journal,
          });
        }
      })
      .catch(() => {
        if (active) setToast("暂时无法读取浏览器记录。");
      })
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
      window.removeEventListener("hashchange", sync);
      requestRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!loaded) return;
    void writeWorkspace(stateKey, data).catch(() => {
      setToast("浏览器空间不足，本次更改暂时只在页面内保留。");
    });
  }, [data, loaded]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 3400);
    return () => clearTimeout(timer);
  }, [toast]);

  const city = data.preferences.city;
  const customLocation = data.preferences.customLocation;
  const weatherLocation = customLocation ?? cities[city];
  const locationKey = weatherLocationKey(weatherLocation);
  const [latitude, longitude] = locationKey.split(",");
  const weatherQuery = customLocation
    ? new URLSearchParams({ latitude, longitude }).toString()
    : new URLSearchParams({ city }).toString();
  useEffect(() => {
    if (!loaded) return;
    const controller = new AbortController();
    setWeatherLoading(true);
    fetch(`/api/workbench/weather?${weatherQuery}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Weather proxy unavailable");
        return (await response.json()) as Weather;
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        return fetchForecast(
          { latitude: Number(latitude), longitude: Number(longitude) },
          AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        );
      })
      .then((value) => {
        if (value && !controller.signal.aborted) setForecast(value);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) setWeatherLoading(false);
      });
    return () => controller.abort();
  }, [weatherQuery, latitude, longitude, loaded]);

  const weather = useMemo(
    () =>
      forecast?.locationKey === locationKey
        ? forecast
        : sampleWeather(locationKey, day),
    [forecast, locationKey, day],
  );
  const [anchorText, setAnchorText] = useState("");
  const [trail, setTrail] = useState<Step[]>([]);
  const [choice, setChoice] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [clarifying, setClarifying] = useState("");
  const [compare, setCompare] = useState(false);
  const [pendingRule, setPendingRule] = useState("");
  const journal = data.journal ?? noMemory;
  const targetDay = intent.dayOffset ? localDate(intent.dayOffset) : day;
  const away = data.travel?.date === day ? data.travel : undefined;
  function inputsFor(next: Intent, previous?: Garment[], pins = locked) {
    const date = next.dayOffset ? localDate(next.dayOffset) : day;
    const plans = data.plans
      .filter((p) => p.date === date)
      .sort((a, b) => a.time.localeCompare(b.time));
    const scene =
      next.occasion ??
      plans.find((p) => p.occasion === "正式会面")?.occasion ??
      plans[0]?.occasion ??
      "日常通勤";
    const effective = withMemory(next, journal, data.wardrobe, scene);
    return {
      recent: data.logs
        .filter(
          (l) =>
            l.date < date &&
            Date.parse(date) - Date.parse(l.date) <= 7 * 86400000,
        )
        .map((l) => l.itemIds ?? []),
      garments:
        away && date === day
          ? data.wardrobe.filter((item) => away.ids.includes(item.id))
          : data.wardrobe,
      weather,
      date,
      preferences: data.preferences,
      intent: effective,
      plans: data.plans,
      locked: [...pins, ...(data.tomorrowPicks[date] ?? [])],
      current: previous,
      feedback: data.feedback,
    };
  }
  function openWeek() {
    setWeekOpen(true);
    navigate("schedule");
  }
  const week =
    screen === "schedule" && weekOpen
      ? draftWeek(
          Array.from({ length: 7 }, (_, dayOffset) =>
            inputsFor(
              { ...localIntent(""), dayOffset, onlyOwned: true },
              undefined,
              [],
            ),
          ),
        )
      : [];
  const inputs = inputsFor(intent, comparison);
  const advice =
    answer && answer.key === JSON.stringify(stylistContext(inputs, data.logs))
      ? answer.advice
      : undefined;
  const outfit = buildOutfit({
    ...inputs,
    revision,
    selections: advice?.ids ?? choice,
  });
  const variants = variations(
    buildOutfit({
      ...inputs,
      intent: { ...inputs.intent, change: null },
      selections: outfit.items.map((g) => g.id),
    }),
    inputs.locked,
  );
  const alternative = outfit.options
    .flat()
    .find((item) => item.id === advice?.alternative);
  const planForDay = data.plans
    .filter((plan) => plan.date === scheduleDate)
    .sort((a, b) => a.time.localeCompare(b.time));
  const wardrobeResults = data.wardrobe.filter(
    (item) =>
      (filter === "全部" || item.category === filter) &&
      `${item.name} ${item.color} ${item.category} ${item.material ?? ""} ${item.seasons?.join("") ?? ""}`
        .toLowerCase()
        .includes(wardrobeSearch.trim().toLowerCase()),
  );
  const worn = data.logs.find((log) => log.date === day);
  const currentIds = outfit.items.map((item) => item.id);
  const conflictIds = inputs.locked.filter((id) => !currentIds.includes(id));
  const complete =
    !!currentIds.length &&
    !conflictIds.length &&
    !outfit.missing.length &&
    !outfit.items.some(isExample);
  const samePlan = (ids?: string[]) =>
    !!ids &&
    ids.length === currentIds.length &&
    currentIds.every((id) => ids.includes(id));
  const selected =
    outfit.date === day &&
    data.selection?.date === day &&
    samePlan(data.selection.ids);
  const alreadyWorn = outfit.date === day && samePlan(worn?.itemIds);
  const reply = advice
    ? advice.reason + "\n" + advice.replacement
    : note && samePlan(choice)
      ? note
      : outfit.reason;
  const savedLook = data.looks.find(
    (look) =>
      look.scene === outfit.occasion &&
      look.itemIds.length === currentIds.length &&
      currentIds.every((id) => look.itemIds.includes(id)),
  );
  const liked =
    currentIds.length > 0 &&
    currentIds.every((id) =>
      data.feedback.some(
        (entry) =>
          entry.id === id &&
          entry.kind === "like" &&
          entry.scene === outfit.occasion,
      ),
    );
  const gap = outfit.missing.find(
    (category) =>
      !data.wardrobe.some(
        (item) => item.available && item.category === category,
      ),
  );
  function navigate(view: Screen) {
    if (view !== screen || location.hash !== `#${view}`) location.hash = view;
    setScreen(view);
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function focusOutfit() {
    window.setTimeout(
      () =>
        outfitRef.current?.scrollIntoView({
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
            .matches
            ? "instant"
            : "smooth",
          block: "start",
        }),
      70,
    );
  }

  function focusShopping() {
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        document.querySelector(".shopping-strip.offers")?.scrollIntoView({
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
            .matches
            ? "instant"
            : "smooth",
          block: "start",
        });
      }),
    );
  }

  function openShopping() {
    if (!shop.open || shopDismissed || shop.direct) {
      startShopping();
      setShopDismissed(false);
      setShop({ ...shop, open: true, direct: undefined });
    }
    setOverlay(undefined);
    focusShopping();
  }
  function closeOffers() {
    stopPlanning();
    if (shop.direct) {
      setLastQuery("");
      setSubmission(undefined);
    }
    setShop({ ...shop, open: false, direct: undefined, brief: undefined });
  }
  function shopQuestion(message: string, fromHome?: ShopRequest) {
    const next = fromHome
      ? { ...fromHome, direct: message }
      : describeShop(message, shop);
    if (!shop.open || shopDismissed) startShopping();
    checkpoint();
    requestRef.current?.abort();
    setBusy(false);
    setSubmission({ text: message, at: Date.now() });
    setLastQuery(message);
    setClarifying("");
    setShopDismissed(next.blocked);
    chosenColor.current = "";
    if (next.blocked) {
      setShop({ ...next, brief: undefined });
      setToast("已收起商品推荐，保留现有穿搭");
      focusOutfit();
      return;
    }
    void recommend(message, next, outfit, gap);
    focusShopping();
  }
  function checkpoint() {
    const step: Step = {
      intent,
      pins: locked,
      shop,
      ids: currentIds,
      question: lastQuery,
      reply,
      productReply:
        shop.direct === lastQuery ? offerActions.current?.summary : undefined,
      answer:
        advice && answer
          ? { ...answer, previousIds: comparison?.map((item) => item.id) }
          : undefined,
    };
    setTrail((list) => [...list.slice(-19), step]);
  }
  function restore(step?: Step) {
    requestRef.current?.abort();
    setBusy(false);
    setAnswer(step?.answer);
    setRevision(0);
    setChoice(step?.ids ?? []);
    // The validated answer also depends on the outfit it was compared with.
    setComparison(
      step?.answer?.previousIds?.flatMap((id) =>
        data.wardrobe.filter((item) => item.id === id),
      ),
    );
    setIntent(
      step ? { ...step.intent, change: null, lock: null } : localIntent(""),
    );
    stopPlanning();
    if (step?.shop.open) setShopDismissed(false);
    setShop(step?.shop ?? initialShop);
    setLocked(step?.pins ?? []);
    setSubmission(undefined);
    setLastQuery(step?.question ?? "");
    setNote(step?.reply ?? "");
    setClarifying("");
    setPendingRule("");
    setCompare(false);
    if (!step) setQuery("");
    setTrail((list) => (step ? list.slice(0, -1) : []));
    if (!step) {
      setShopDismissed(false);
      setSkipped([]);
      chosenColor.current = "";
    }
  }
  function editTurn(
    update: Partial<Intent>,
    pins = locked,
    selection = currentIds,
    question = "调整搭配",
    reply = "",
  ) {
    checkpoint();
    requestRef.current?.abort();
    setBusy(false);
    setAnswer(undefined);
    setIntent({ ...intent, lock: null, change: null, ...update });
    setRevision(0);
    setComparison(undefined);
    setLocked(pins);
    setChoice(selection);
    setNote(reply);
    setSubmission(undefined);
    setLastQuery(question);
    setCompare(false);
    setClarifying("");
  }
  function updateMemory(next: Journal) {
    restore();
    setData((d) => ({ ...d, journal: next }));
  }
  function takeVariant(items: Garment[], i: number) {
    editTurn(
      {},
      locked,
      items.map((g) => g.id),
      "沿用第" + (i + 1) + "套",
      "选好了。接下来可以只换一件，或继续调整风格。",
    );
  }
  async function ask(text: string, animate = true) {
    let request = text.trim();
    if (
      clarifying.includes("已锁定") &&
      /^(好|是|可以|解锁|确认解锁|好的|同意)$/.test(request) &&
      retryQuestion.current
    ) {
      const { id, question } = retryQuestion.current;
      const target = data.wardrobe.find((g) => g.id === id);
      if (target) request = "解锁" + target.category + "，" + question;
    }
    if (
      clarifying.includes("换哪件的颜色") &&
      /^(上衣|上装|下装|裤子|外套|鞋子|鞋履|配饰)$/.test(request)
    )
      request = "换" + request + "的颜色";
    retryQuestion.current = undefined;
    if (!request || busy) return;
    if (screen !== "today") navigate("today");
    if (/^(新对话|重新开始|清空对话)$/.test(request)) {
      restore();
      return;
    }
    if (/^(撤销|撤回|回到上一套|上一步)$/.test(request)) {
      if (trail.length) restore(trail.at(-1));
      else setToast("已经是第一套");
      return;
    }
    if (/一周|七天穿搭|7天穿搭|未来七天/.test(request)) {
      openWeek();
      return;
    }
    const variant = request.match(/(?:选择|沿用|选|用)第?([一二三123])套/);
    if (variant && compare) {
      const i =
        "一二三".indexOf(variant[1]) >= 0
          ? "一二三".indexOf(variant[1])
          : Number(variant[1]) - 1;
      if (variants[i]) takeVariant(variants[i], i);
      else setToast("这套暂不可选");
      return;
    }
    function submitTurn() {
      setSubmission({ text: request, at: animate ? Date.now() : 0 });
    }
    if (/^(今天就?穿这套|确认实际穿了|实际穿了)$/.test(request)) {
      if (!complete || outfit.date !== day || shop.later) {
        submitTurn();
        setClarifying("请先选好今天可穿的本人衣物，再确认实穿。");
        return;
      }
      if (selected && !request.includes("实际")) {
        setToast("已选定，穿过后再确认");
        return;
      }
      markWorn();
      return;
    }
    if (/拍照|看我这身|这身怎么样|这样穿好看|分析照片|复刻/.test(request)) {
      setOverlay({ kind: "mirror" });
      return;
    }
    if (/值不值得买|值得买吗|要不要买|该不该买/.test(request)) {
      const wish =
        data.wishes.find((w) => !w.isSearch && request.includes(w.name)) ??
        (data.wishes.length === 1 && !data.wishes[0].isSearch
          ? data.wishes[0]
          : undefined);
      if (wish) setOverlay({ kind: "advice", item: wish });
      else if (data.wishes.length) navigate("wishlist");
      else setOverlay({ kind: "wish" });
      return;
    }
    if (liveCommand.test(request)) {
      if (shop.open && offerActions.current) {
        offerActions.current.live();
        focusShopping();
      } else {
        submitTurn();
        setClarifying("想搜哪件单品？可以说“实时搜索黑色毛衣，200 元以内”。");
      }
      return;
    }
    if (shop.open && offerActions.current && batchCommand.test(request)) {
      offerActions.current.more();
      focusShopping();
      return;
    }
    const swapping = /换.*颜色|别的颜色/.test(request);
    const {
      intent: next,
      pins,
      shopping,
      product,
      clarify,
      conflict,
      named,
    } = nextTurn(
      request,
      intent,
      swapping && !shop.color && chosenColor.current
        ? { ...shop, color: chosenColor.current }
        : shop,
      outfit.items,
      locked,
      data.wardrobe,
    );
    // A product lookup must not rotate, exclude, or replace anything in the outfit.
    if (product) {
      if (
        !data.preferences.shopping ||
        (away && targetDay === day) ||
        next.onlyOwned
      ) {
        submitTurn();
        setClarifying(
          !data.preferences.shopping
            ? "购物推荐已关闭。在穿搭偏好里打开后，就能查看商品图和链接。"
            : intent.onlyOwned
              ? "当前仅使用你的衣橱。说“允许购物”后，我可以帮你找商品。"
              : "当前按随身清单搭配。退出旅行模式后可以查看商品。",
        );
        return;
      }
      if (intent.onlyOwned) setIntent({ ...intent, onlyOwned: false });
      shopQuestion(request, shopping);
      return;
    }
    if (clarify) {
      if (conflict)
        retryQuestion.current = { id: conflict.id, question: request };
      submitTurn();
      setClarifying(clarify);
      return;
    }
    const multi = /多穿|怎么搭|搭几套|多套|什么风格|适合我|对比/.test(request);
    if (
      multi &&
      !named &&
      !/风格|对比/.test(request) &&
      !next.lock &&
      pins.length === locked.length &&
      !/这件|这套/.test(request)
    ) {
      setOverlay({ kind: "anchor" });
      setAnchorText(
        request
          .split(/怎么搭|一衣多穿|搭几套/)[0]
          .replace(/^这件|^我的/, "")
          .slice(0, 24),
      );
      return;
    }
    submitTurn();
    if (!shop.open && shopping.later) startShopping();
    if (swapping) chosenColor.current = "";
    if (/恢复隐藏/.test(request)) setSkipped([]);
    if (shopping.blocked) {
      if (shop.open) track("dismiss");
      setShopDismissed(true);
      setSkipped([]);
    }
    next.shopping = false;
    if (
      request.includes("换") &&
      next.change &&
      next.blockedIds?.length &&
      request.includes("解锁") &&
      named &&
      !/磨脚|没有/.test(request)
    )
      next.blockedIds = next.blockedIds.filter((id) => id !== named.id);
    const nextInputs = inputsFor(next, outfit.items, pins);
    const rotate = /换一套|重新搭|再来一套|太普通|设计感|不像我/.test(request);
    const rev = rotate ? revision + 1 : 0;
    const preserve =
      !rotate &&
      !next.change &&
      next.tone === intent.tone &&
      next.dayOffset === intent.dayOffset &&
      next.occasion === intent.occasion;
    const forced =
      named && /换成|换上|想穿|就穿|穿我/.test(request) ? named : undefined;
    const preferred = forced
      ? [
          forced.id,
          ...outfit.items
            .filter((g) => g.category !== forced.category)
            .map((g) => g.id),
        ]
      : preserve
        ? currentIds
        : [];
    const local = buildOutfit({
      ...nextInputs,
      revision: rev,
      selections: preferred,
    });
    const invalid = nextInputs.locked.find(
      (id) => !local.items.some((g) => g.id === id),
    );
    if (invalid) {
      const name =
        data.wardrobe.find((g) => g.id === invalid)?.name ?? "原来的单品";
      setClarifying(
        name + "和当前限制冲突，请先解除锁定、调整预选或修改偏好。",
      );
      return;
    }
    if (forced && !local.items.some((g) => g.id === forced.id)) {
      setClarifying(forced.name + "不符合当前条件，请先检查锁定和可穿状态。");
      return;
    }
    checkpoint();
    setClarifying("");
    stopPlanning();
    setShop(data.preferences.shopping ? shopping : initialShop);
    setLastQuery(request);
    setComparison(outfit.items);
    setIntent(next);
    setLocked(pins);
    setRevision(rev);
    setAnswer(undefined);
    setCompare(multi);
    setChoice(local.items.map((g) => g.id));
    const rule = request.match(
      /(?:记住|以后|一直|从来).{0,10}?(?:不想穿|不穿|别推荐|不要推荐|避开|不喜欢|喜欢|偏爱)([^，。！？,]{1,24})/,
    );
    setPendingRule(rule ? request : "");
    setNote(
      multi
        ? /风格|适合我/.test(request)
          ? "先比较哪套更像你。注意换掉的那件，喜欢它的颜色还是轮廓？可以告诉我「记住我喜欢浅蓝色」。"
          : "比较下方组合，选择你更喜欢的那套。"
        : rotate &&
            currentIds.length === local.items.length &&
            local.items.every((g) => currentIds.includes(g.id))
          ? "现有条件下没有另一套了。可以解锁一件，或试试改变穿法。"
          : /为什么|依据|理由|怎么穿更好/.test(request)
            ? local.reason + explain(local, outfit.items, next)
            : explain(local, outfit.items, next),
    );
    if (
      shopping.blocked ||
      multi ||
      forced ||
      !local.items.length ||
      rotate ||
      (preserve &&
        !!lastQuery &&
        /锁定|解锁|保留|不穿|不想穿|没有|预算/.test(request)) ||
      next.change ||
      rule ||
      next.blockedIds?.length
    )
      return;
    setBusy(true);
    const controller = new AbortController();
    requestRef.current = controller;
    const context = stylistContext(nextInputs, data.logs);
    if (preserve && lastQuery) {
      // Explanatory follow-ups must not silently exchange anything.
      context.slots = context.slots.map((group) =>
        group.filter((g) => local.items.some((item) => item.id === g.id)),
      );
      if (context.slots.some((group) => !group.length)) {
        setBusy(false);
        return;
      }
    }
    const key = JSON.stringify(stylistContext(nextInputs, data.logs));
    try {
      const response = await fetch("/api/workbench/assistant", {
        method: "POST",
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(20000),
        ]),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: request, context }),
      });
      if (!response.ok) return;
      const body = await response.json();
      const advice =
        body.source === "shuai"
          ? validateAdvice(body.advice, context)
          : undefined;
      if (advice && !controller.signal.aborted) {
        const checked = buildOutfit({ ...nextInputs, selections: advice.ids });
        if (
          checked.items.length === advice.ids.length &&
          checked.items.every((g) => advice.ids.includes(g.id))
        ) {
          setAnswer({ key, advice });
          setNote("");
        }
      }
    } catch {
      /* Keep the verified local result. */
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  function toggleLock(id: string) {
    const unlocking = locked.includes(id);
    editTurn(
      {},
      unlocking ? locked.filter((i) => i !== id) : [...locked, id],
      currentIds,
      (unlocking ? "解锁" : "锁定") +
        (data.wardrobe.find((g) => g.id === id)?.name ?? "单品"),
    );
  }
  function markWorn() {
    if (outfit.date !== day || shop.later || !complete || alreadyWorn) return;
    if (!selected) {
      setData((previous) => ({
        ...previous,
        selection: { date: day, ids: currentIds, scene: outfit.occasion },
      }));
      setToast("已选定，实际穿过后再确认");
      return;
    }
    for (const item of outfit.items)
      if (item.purchase?.origin && !worn?.itemIds?.includes(item.id))
        track("wear", productId(item.sourceUrl), 0, "", item.purchase.origin);
    setData((previous) => ({
      ...previous,
      selection: undefined,
      logs: [
        ...previous.logs.filter((log) => log.date !== day),
        {
          date: day,
          names: outfit.items.map((g) => g.name),
          itemIds: currentIds,
        },
      ],
    }));
    setToast(worn ? "已更正今天的实穿记录" : "已保存到实穿记录");
  }

  function startWith(pieces: Garment[], add = false) {
    const ids = pieces.map((g) => g.id);
    if (new Set(pieces.map((g) => g.category)).size !== pieces.length) {
      setToast("同类单品请只选一件");
      return;
    }
    const wardrobe = add ? [...data.wardrobe, ...pieces] : data.wardrobe;
    if (
      locked.some((id) =>
        pieces.some(
          (g) =>
            g.id !== id &&
            g.category === wardrobe.find((x) => x.id === id)?.category,
        ),
      )
    ) {
      close();
      navigate("today");
      setClarifying("同类单品已经锁定。请先点条件上的 × 解锁，再挑主件。");
      focusOutfit();
      return;
    }
    const pins = [
      ...locked.filter(
        (id) =>
          !pieces.some(
            (g) => g.category === wardrobe.find((x) => x.id === id)?.category,
          ),
      ),
      ...ids,
    ];
    const next = { ...intent, lock: null, change: null };
    const state = inputsFor(next, undefined, pins);
    const look = buildOutfit({
      ...state,
      garments: add ? [...state.garments, ...pieces] : state.garments,
    });
    if (
      state.locked.some((id) => !look.items.some((g) => g.id === id)) ||
      (add && away && targetDay === day)
    ) {
      close();
      navigate("today");
      setClarifying("选中的主件与当前限制、随身清单或预选冲突，请先调整条件。");
      focusOutfit();
      return;
    }
    if (add) setData((d) => ({ ...d, wardrobe }));
    editTurn(
      {},
      pins,
      look.items.map((g) => g.id),
      "围绕" + pieces.map((g) => g.name).join("、") + "搭配",
      "已保留主件。选一套继续调整，或直接告诉我想换哪件。",
    );
    setCompare(true);
    close();
    navigate("today");
    focusOutfit();
  }
  function adjust(patch: Partial<Intent>) {
    editTurn(
      patch,
      locked,
      patch.dayOffset === 0 || "tone" in patch || "occasion" in patch
        ? []
        : currentIds,
    );
    if ("onlyOwned" in patch) setShop(initialShop);
    if ("budget" in patch) setShop((old) => ({ ...old, budget: undefined }));
  }
  function recallSelected() {
    if (!data.selection) return;
    restore();
    setChoice(data.selection.ids);
    setIntent({ ...localIntent(""), occasion: data.selection.scene });
    setLastQuery("回看今日选定");
    setNote("确认是今天实际穿的这套，再记录实穿。");
    focusOutfit();
  }
  function selectOccasion(occasion: string) {
    checkpoint();
    setChoice([]);
    setNote("");
    setClarifying("");
    setCompare(false);
    requestRef.current?.abort();
    setBusy(false);
    setAnswer(undefined);
    setLastQuery("");
    setShop(initialShop);
    setComparison(undefined);
    setRevision(0);
    setIntent((previous) => ({
      ...previous,
      occasion: (occasion || null) as Occasion | null,
      outdoor: false,
      change: null,
      lock: null,
    }));
  }

  function teach(ids: string[], kind: FeedbackKind, scene: Occasion) {
    if (kind === "dislike")
      setLocked((previous) => previous.filter((id) => !ids.includes(id)));
    setRevision(0);
    setData((previous) => {
      const matches = (entry: GarmentFeedback) =>
        ids.includes(entry.id) &&
        entry.kind === kind &&
        (kind === "dislike" || entry.scene === scene);
      const active = ids.every((id) =>
        previous.feedback.some((entry) => entry.id === id && matches(entry)),
      );
      const feedback = previous.feedback.filter((entry) => !matches(entry));
      return {
        ...previous,
        feedback: active
          ? feedback
          : [...feedback, ...ids.map((id) => ({ id, kind, scene, date: day }))],
        tomorrowPicks:
          kind === "dislike" && !active
            ? Object.fromEntries(
                Object.entries(previous.tomorrowPicks).map(([date, picks]) => [
                  date,
                  picks.filter((id) => !ids.includes(id)),
                ]),
              )
            : previous.tomorrowPicks,
      };
    });
    setToast(kind === "like" ? "搭配偏好已更新" : "单品反馈已更新");
  }

  function saveLook() {
    if (savedLook) {
      navigate("insights");
      return;
    }
    const card: LookCard = {
      id: crypto.randomUUID(),
      itemIds: currentIds,
      scene: outfit.occasion,
      date: outfit.date,
      feels: outfit.forecastAvailable ? outfit.temperature : undefined,
    };
    setData((previous) => ({ ...previous, looks: [...previous.looks, card] }));
    setToast("已收藏搭配");
  }

  function reuseLook(look: LookCard) {
    restore();
    requestRef.current?.abort();
    setBusy(false);
    setIntent({ ...localIntent(""), occasion: look.scene });
    setRevision(0);
    setAnswer(undefined);
    setLastQuery("");
    setShop(initialShop);
    setComparison(undefined);
    setLocked(look.itemIds);
    navigate("today");
    focusOutfit();
    setToast("已恢复收藏搭配，锁定的单品可逐件替换");
  }

  function pickTomorrow(id: string) {
    const date = localDate(1);
    const item = data.wardrobe.find((candidate) => candidate.id === id);
    if (!item) return;
    const chosen = data.tomorrowPicks[date]?.includes(id);
    setData((previous) => ({
      ...previous,
      tomorrowPicks: {
        ...previous.tomorrowPicks,
        [date]: [
          ...(previous.tomorrowPicks[date] ?? []).filter((pick) =>
            previous.wardrobe.some(
              (garment) =>
                garment.id === pick && garment.category !== item.category,
            ),
          ),
          ...(chosen ? [] : [id]),
        ],
      },
    }));
    setToast(chosen ? "已取消明天穿这件" : "已加入明天的穿搭");
  }

  function saveWish(wish: Wish, fit = false, initialExtras?: string[]) {
    const owned = data.wardrobe.find((item) =>
      sameProduct(item.sourceUrl, wish.url),
    );
    if (owned) {
      if (fit && canFit(owned.category))
        setOverlay({ kind: "try-on", initialId: owned.id, initialExtras });
      setToast("这件商品已经在你的衣橱里。");
      return;
    }
    const existing = data.wishes.find((item) =>
      sameProduct(item.url, wish.url),
    );
    if (existing && wish.chosen && !fit) {
      setData((prev) => ({
        ...prev,
        wishes: put(prev.wishes, {
          ...existing,
          ...wish,
          id: existing.id,
          image: existing.image ?? wish.image,
        }),
      }));
      setToast("已更新待购里的搭配方案");
      return;
    }
    if (existing) {
      if (fit && !existing.isSearch && canFit(existing.category))
        setOverlay({
          kind: "try-on",
          initialId: "wish:" + existing.id,
          initialExtras,
        });
      setToast("这条链接已在待购清单中。");
      return;
    }
    setData((previous) => ({
      ...previous,
      wishes: [...previous.wishes, wish],
    }));
    setOverlay(
      fit && !wish.isSearch && canFit(wish.category)
        ? { kind: "try-on", initialId: "wish:" + wish.id, initialExtras }
        : undefined,
    );
    setToast("已加入待购清单");
  }

  function recordFeeling(value: string) {
    setData((previous) => ({
      ...previous,
      preferences: {
        ...previous.preferences,
        sensitivity:
          value === "偏冷" ? "怕冷" : value === "偏热" ? "怕热" : "适中",
      },
      logs: previous.logs.map((log) =>
        log.date === day ? { ...log, feedback: value } : log,
      ),
    }));
    setToast("已记录今天的体感");
  }

  const canShop =
    data.preferences.shopping &&
    !shop.blocked &&
    !busy &&
    !(away && targetDay === day);
  const canRequest =
    canShop &&
    !shopDismissed &&
    (shop.open ||
      (shop.later &&
        outfit.items.length > 0 &&
        data.preferences.autoGap &&
        !!gap &&
        outfit.missing.length === 1 &&
        (!shop.category || shop.category === gap) &&
        outfit.items.every((g) => !g.image?.startsWith("/fashion/"))));
  const studyEligible = !!(
    shop.open &&
    shop.later &&
    !shop.blocked &&
    !shop.strict &&
    (!shop.market || shop.market === "京东") &&
    (shop.category ?? gap ?? "外套") === "外套" &&
    (!shop.kind || ["西装", "开衫"].includes(shop.kind)) &&
    outfit.items.length &&
    !outfit.items.some(
      (g) => g.category === "外套" && inputs.locked.includes(g.id),
    ) &&
    outfit.items.every((g) => !isExample(g))
  );
  const { control, origin, track, refreshSources } = useStudy(
    !!data.preferences.shopStudy,
    studyEligible && screen === "today",
    (!!canRequest && screen === "today") ||
      ((screen === "wishlist" ||
        overlay?.kind === "try-on" ||
        overlay?.kind === "advice") &&
        data.wishes.some((w) => !!w.externalId)),
    session,
    channel,
  );
  const advisorWardrobe = data.wardrobe.filter(
    (g) =>
      g.available &&
      !data.feedback.some((f) => f.id === g.id && f.kind === "dislike"),
  );
  const todayPrimary = outfit.items.find((i) => canFit(i.category));
  const isShoppingVisible =
    canRequest && (shop.open || control?.approved.length);
  const shopReply =
    isShoppingVisible &&
    (shop.direct === lastQuery ||
      (shop.brief?.message === lastQuery &&
        shop.brief.base === outfitKey(outfit)));
  const currentQuestion =
    clarifying && submission ? submission.text : lastQuery;
  const submitted = submission?.text === currentQuestion ? submission.at : 0;
  const original =
    overlay?.kind === "compare"
      ? (overlay.item.companions ?? outfit.items.map((g) => g.name))
      : [];
  const dateText = humanDate(day);
  const activeTurn =
    !!lastQuery || !!trail.length || !!clarifying || locked.length > 0;
  const close = () => {
    setOverlay(undefined);
    setTrialBudget(undefined);
  };

  const offersPanel = !!isShoppingVisible && (
    <OfferPanel
      request={shop}
      actions={offerActions}
      onDescribe={shopQuestion}
      submitted={shopReply ? submitted : 0}
      planning={planning}
      stopPlanning={stopPlanning}
      refreshSources={refreshSources}
      control={control}
      track={track}
      origin={origin}
      selectColor={(c) => {
        chosenColor.current = c.replace(/色$/, "");
      }}
      reuse={(g) => {
        setLocked((ids) => [
          ...ids.filter(
            (id) =>
              data.wardrobe.find((i) => i.id === id)?.category !== g.category,
          ),
          g.id,
        ]);
        setShopDismissed(true);
        closeOffers();
        setAnswer(undefined);
        focusOutfit();
        setToast("已换成衣橱里的" + g.name);
      }}
      compare={(item) => setOverlay({ kind: "compare", item })}
      share={(group, category) =>
        setOverlay({ kind: "share", group, category })
      }
      skipped={skipped}
      setSkipped={setSkipped}
      change={setShop}
      outfit={outfit}
      gap={gap}
      owned={data.wardrobe.filter(
        (g) =>
          g.available &&
          !data.feedback.some((f) => f.id === g.id && f.kind === "dislike"),
      )}
      wishes={data.wishes}
      notes={data.preferences.styleNotes ?? ""}
      pins={inputs.locked}
      save={(w, fit) =>
        saveWish(w, fit, fit && w.trialIds?.length ? w.trialIds : undefined)
      }
      advise={(item) => setOverlay({ kind: "advice", item })}
      notice={setToast}
      saveOriginal={() => {
        if (!savedLook) saveLook();
        setShopDismissed(true);
        closeOffers();
      }}
      dismiss={() => {
        setShopDismissed(true);
        closeOffers();
      }}
    />
  );

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        跳到主要内容
      </a>
      <main id="main-content" className="workspace">
        <header className="app-header">
          <div className="masthead">
            <a
              href="#today"
              onClick={(e) => {
                e.preventDefault();
                navigate("today");
              }}
              aria-label="衣境首页"
            >
              <Logo />
            </a>
            <nav className="main-links" aria-label="应用导航">
              {screens.map(({ id, label }) => (
                <a
                  key={id}
                  href={"#" + id}
                  aria-label={label}
                  aria-description={
                    id === "wishlist" && data.wishes.length
                      ? data.wishes.length + " 件待购"
                      : undefined
                  }
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(id);
                  }}
                  aria-current={
                    screen === id ||
                    (screen === "insights" && id === "wardrobe")
                      ? "page"
                      : undefined
                  }
                >
                  {label}
                  {id === "wishlist" && data.wishes.length > 0 && (
                    <small>{data.wishes.length}</small>
                  )}
                </a>
              ))}
            </nav>
            <div className="header-tools">
              <button
                className="sky-toggle"
                aria-label={"查看天气 · " + weatherLocation.label}
                onClick={() => setOverlay({ kind: "weather" })}
              >
                <WeatherIcon code={weather.current.code} size={21} />
                <span className="city-label">{weatherLocation.label}</span>
                {weatherLoading ? (
                  "更新中"
                ) : (
                  <>
                    {Math.round(weather.current.temperature)}°
                    {weather.source === "sample" && <small>示例</small>}
                  </>
                )}
                <ChevronDown size={13} />
              </button>
              <button
                className="icon-button"
                aria-label="使用说明"
                onClick={() => setOverlay({ kind: "help" })}
              >
                <CircleHelp size={18} />
              </button>
            </div>
          </div>
        </header>

        {screen === "today" && (
          <div className="main-content today-page" key="today">
            <section className="hero" aria-labelledby="hero-title">
              <img
                className="hero-image"
                src="/fashion/editorial.webp"
                alt="深色大衣与浅色针织衫穿搭示例"
                fetchPriority="high"
              />
              <div className="hero-content" data-enter>
                <div className="hero-date">
                  {dateText.replace("星期", "   /   星期")}
                </div>
                <h1 id="hero-title">
                  今天，怎么穿<span>？</span>
                </h1>
                <form
                  className="ask-box"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!query.trim() || busy || !loaded) return;
                    if (window.matchMedia("(pointer: coarse)").matches) {
                      e.currentTarget.querySelector("input")?.blur();
                    }
                    setQuery("");
                    void ask(query);
                  }}
                >
                  <Sparkles size={20} strokeWidth={1.7} />
                  <input
                    aria-label="输入穿搭需求"
                    placeholder={
                      activeTurn
                        ? shop.direct
                          ? "继续筛选，比如「只看 200 元以内」"
                          : "继续说，比如「保留鞋，只换上衣」"
                        : "说说你要去哪，想怎么穿…"
                    }
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    maxLength={500}
                    enterKeyHint="send"
                  />
                  <button
                    type="submit"
                    aria-label="发送穿搭问题"
                    disabled={busy || !query.trim() || !loaded}
                  >
                    <ArrowUp size={20} />
                  </button>
                </form>
                <div className="quick-prompts">
                  <button onClick={() => setOverlay({ kind: "mirror" })}>
                    <Camera />
                    看我这身
                  </button>
                  <button
                    onClick={() => {
                      setAnchorText("");
                      setOverlay({ kind: "anchor" });
                    }}
                  >
                    <Shirt />
                    一衣多穿
                  </button>
                  <button onClick={() => setOverlay({ kind: "prompts" })}>
                    <Lightbulb />
                    灵感提问
                  </button>
                </div>
              </div>
            </section>
            {shop.direct && offersPanel}
            <section
              ref={outfitRef}
              className="outfit-section"
              aria-labelledby="outfit-title"
            >
              <div className="look-heading">
                <h2 id="outfit-title">
                  {shop.later && outfit.date === day
                    ? "提前试搭"
                    : outfit.date === day
                      ? "今日搭配"
                      : humanDate(outfit.date).split("星期")[0] + "搭配"}
                </h2>
                <label className="scene-select">
                  {outfit.occasion}
                  <ChevronDown size={14} />
                  <select
                    aria-label="穿搭场景"
                    value={intent.occasion ?? ""}
                    onChange={(e) => selectOccasion(e.target.value)}
                  >
                    <option value="">按日程自动</option>
                    {occasions.map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </select>
                </label>
                <div className="look-tools">
                  {!!currentIds.length && (
                    <button
                      className="tool-link"
                      disabled={busy}
                      aria-label="对比方案"
                      aria-expanded={compare}
                      onClick={() => setCompare(!compare)}
                    >
                      <Layers size={16} />
                      <span>{compare ? "收起" : "对比"}</span>
                    </button>
                  )}
                  <button
                    className="tool-link reshuffle"
                    onClick={() => void ask("换一套")}
                    disabled={busy || !data.wardrobe.length}
                  >
                    <RefreshCw size={16} />
                    换一套
                  </button>
                </div>
              </div>
              <div className="outfit-reason">
                <ConversationBar
                  trail={trail}
                  question={shopReply && !clarifying ? "" : currentQuestion}
                  submitted={submitted}
                  thinking={busy}
                  stop={() => {
                    requestRef.current?.abort();
                    setBusy(false);
                  }}
                  reply={reply}
                  clarify={
                    conflictIds.length
                      ? "锁定或预选的单品暂不可用。请恢复可穿状态或解除对应限制。"
                      : clarifying
                  }
                  pending={pendingRule}
                  ask={ask}
                  undo={() => keepGridInView(() => restore(trail.at(-1)))}
                  reset={() => restore()}
                  remember={() => setOverlay({ kind: "memory" })}
                  items={outfit.items}
                  pins={locked}
                  wardrobe={data.wardrobe}
                  intent={intent}
                  edit={adjust}
                  unlock={toggleLock}
                  active={activeTurn}
                  source={
                    advice && !clarifying && !conflictIds.length
                      ? "AI 助手"
                      : "本地建议"
                  }
                  context={[
                    outfit.items.some(isExample) ? "含示例衣物" : null,
                    weather.source !== "sample" && outfit.forecastAvailable
                      ? "体感 " + Math.round(outfit.temperature) + "°"
                      : outfit.date !== day
                        ? "预报待更新"
                        : null,
                    outfit.rain ? "有降水" : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                />
                {clarifying.includes("已锁定") && retryQuestion.current && (
                  <button
                    className="text-button"
                    onClick={() => void ask("确认解锁")}
                  >
                    解锁这件并继续调整
                  </button>
                )}
                {compare && (
                  <CompareLooks variants={variants} select={takeVariant} />
                )}
                {outfit.date !== day &&
                  (complete || !!data.tomorrowPicks[outfit.date]?.length) && (
                    <button
                      className="text-button"
                      onClick={() => {
                        const remove =
                          (!!data.tomorrowPicks[outfit.date]?.length &&
                            !complete) ||
                          samePlan(data.tomorrowPicks[outfit.date]);
                        setData((d) => ({
                          ...d,
                          tomorrowPicks: {
                            ...d.tomorrowPicks,
                            [outfit.date]: remove ? [] : currentIds,
                          },
                        }));
                        setToast(
                          remove ? "已解除当日预选" : "已保存这天的穿搭计划",
                        );
                      }}
                    >
                      {!complete || samePlan(data.tomorrowPicks[outfit.date])
                        ? "解除当日预选"
                        : "把这套存入当天计划"}
                    </button>
                  )}
                {data.selection?.date === day && !selected && (
                  <button className="text-button" onClick={recallSelected}>
                    回看今日选定 ·{" "}
                    {data.selection.ids
                      .map(
                        (id) =>
                          data.wardrobe.find((g) => g.id === id)?.name ??
                          "已删除",
                      )
                      .join("、")}
                  </button>
                )}
                {advice && !clarifying && alternative && (
                  <button
                    className="text-button"
                    onClick={() =>
                      editTurn(
                        {},
                        locked,
                        [
                          ...currentIds.filter(
                            (id) =>
                              !outfit.items.some(
                                (g) =>
                                  g.id === id &&
                                  g.category === alternative.category,
                              ),
                          ),
                          alternative.id,
                        ],
                        "换成" + alternative.name,
                      )
                    }
                  >
                    换成{alternative.name} <ArrowRight size={14} />
                  </button>
                )}
                {!advice &&
                  weather.source !== "sample" &&
                  outfit.forecastAvailable && <p>{outfit.thermal}</p>}
              </div>
              {outfit.items.length > 0 ? (
                <div
                  ref={gridRef}
                  className="outfit-grid"
                  data-count={currentIds.length}
                >
                  {outfit.items.map((item) => (
                    <OutfitItem
                      key={item.id}
                      item={item}
                      locked={locked.includes(item.id)}
                      onSwap={() =>
                        keepGridInView(
                          () => void ask("只换" + item.category, false),
                        )
                      }
                      busy={busy}
                      onLock={() => keepGridInView(() => toggleLock(item.id))}
                      onOpen={() => setOverlay({ kind: "garment", item })}
                    />
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={<Shirt size={28} />}
                  title="没有符合条件的可穿单品"
                >
                  <button
                    className="button secondary"
                    onClick={() => setOverlay({ kind: "garment" })}
                  >
                    <Plus size={17} /> 添加单品
                  </button>
                </EmptyState>
              )}
              {outfit.missing.length > 0 && (
                <p className="inline-notice">
                  {away && outfit.date === day ? "随身清单暂缺" : "衣橱暂缺"}：
                  {outfit.missing.join("、")}
                </p>
              )}
              {selected && !alreadyWorn && (
                <p className="inline-notice">
                  这套已选定，确认实际穿过后才会计次。
                  <button
                    className="text-button"
                    onClick={() =>
                      setData((d) => ({ ...d, selection: undefined }))
                    }
                  >
                    取消选定
                  </button>
                </p>
              )}
              <div className="look-footer">
                <div className="look-tools">
                  <button
                    className="tool-link"
                    aria-pressed={!!savedLook}
                    onClick={saveLook}
                    disabled={!currentIds.length}
                  >
                    <Bookmark
                      size={17}
                      fill={savedLook ? "currentColor" : "none"}
                    />
                    {savedLook ? "查看收藏" : "收藏"}
                  </button>
                  {canShop && (
                    <button
                      className="tool-link shopping-launch"
                      onClick={openShopping}
                      aria-label="衣橱加一件"
                    >
                      <Plus size={16} />
                      <span>衣橱加一件</span>
                    </button>
                  )}
                  <button
                    className="tool-link"
                    onClick={() => setOverlay({ kind: "tools" })}
                  >
                    <Ellipsis size={18} />
                    更多
                  </button>
                </div>
                <div className="fit-buttons">
                  {todayPrimary && currentIds.length > 1 && (
                    <button
                      className="button secondary"
                      onClick={() =>
                        setOverlay({
                          kind: "try-on",
                          initialId: todayPrimary.id,
                          initialExtras: currentIds,
                        })
                      }
                    >
                      <ScanLine size={17} />
                      整套试穿
                    </button>
                  )}
                  {outfit.items.some(isExample) ? (
                    <button
                      className="button primary"
                      onClick={() => navigate("wardrobe")}
                    >
                      <Shirt size={16} />
                      完善衣橱
                    </button>
                  ) : (
                    outfit.date === day &&
                    !shop.later &&
                    currentIds.length > 0 && (
                      <button
                        className="button primary"
                        disabled={!complete || alreadyWorn || busy}
                        onClick={markWorn}
                      >
                        <Check size={17} />
                        {alreadyWorn
                          ? "已记录实穿"
                          : selected
                            ? worn
                              ? "更正今日实穿"
                              : "确认实际穿了"
                            : "今天穿这套"}
                      </button>
                    )
                  )}
                </div>
              </div>
            </section>

            {shop.deferred && data.preferences.shopping && !busy && (
              <div className="add-one">
                <button
                  className="choice"
                  onClick={() => {
                    startShopping();
                    setShopDismissed(false);
                    setShop({
                      ...shop,
                      deferred: false,
                      blocked: false,
                      later: true,
                      open: true,
                    });
                    focusShopping();
                  }}
                >
                  下次备选 · 以后再买
                </button>
              </div>
            )}
            {!shop.direct && offersPanel}
            <div className="under-grid">
              <details className="day-tips">
                <summary>
                  <Clock3 size={17} />
                  分时穿法
                  <ChevronDown size={16} />
                </summary>
                <section className="quiet-panel">
                  <div className="section-heading">
                    <div>
                      <h2>分时穿法</h2>
                      <p>
                        {outfit.date === day
                          ? "随今天的行程调整衣物"
                          : humanDate(outfit.date)}
                      </p>
                    </div>
                    <button
                      className="text-button"
                      onClick={() => navigate("schedule")}
                    >
                      查看日程
                      <ArrowRight size={15} />
                    </button>
                  </div>
                  <div className="wear-steps">
                    {outfit.segments.map((part, index) => (
                      <div className="wear-step" key={`${part.time}-${index}`}>
                        <span className="step-icon">
                          {index === 0 ? (
                            <Sun size={18} />
                          ) : index === 1 ? (
                            <Clock3 size={17} />
                          ) : (
                            <CloudSun size={18} />
                          )}
                        </span>
                        <div>
                          <strong>{part.label}</strong>
                          <small>{part.action}</small>
                        </div>
                        <time>{part.time}</time>
                      </div>
                    ))}
                  </div>
                </section>
              </details>
              {worn && (
                <section className="quiet-panel log-panel">
                  <div className="section-heading">
                    <div>
                      <h2>今天的体感</h2>
                      <p>你的实穿反馈会调整后续的保暖建议。</p>
                    </div>
                    <History size={22} strokeWidth={1.5} />
                  </div>
                  <>
                    <p className="worn-label">
                      <Check size={15} /> 已记录 {worn.names.length} 件单品
                    </p>
                    <div className="choice-row">
                      {["偏冷", "刚好", "偏热"].map((value) => (
                        <button
                          className={
                            worn.feedback === value
                              ? "choice selected"
                              : "choice"
                          }
                          key={value}
                          onClick={() => recordFeeling(value)}
                          aria-pressed={worn.feedback === value}
                        >
                          {value}
                        </button>
                      ))}
                    </div>
                  </>
                </section>
              )}
            </div>
          </div>
        )}

        {screen === "wardrobe" && (
          <div className="main-content secondary-page">
            <div className="page-heading">
              <div>
                <h1>我的衣橱</h1>
                <p>
                  {data.wardrobe.length} 件单品 ·{" "}
                  {data.wardrobe.filter((item) => item.available).length} 件可穿
                </p>
              </div>
              <div className="wardrobe-actions">
                <button
                  className="button secondary"
                  onClick={() => navigate("insights")}
                >
                  <History size={17} />
                  衣橱洞察
                </button>
                <button
                  className="button secondary"
                  onClick={() => setOverlay({ kind: "garment" })}
                >
                  <Plus size={18} />
                  添加单品
                </button>
                <button
                  className="button primary"
                  onClick={() => setOverlay({ kind: "album" })}
                >
                  <Images size={18} />
                  从相册智能导入
                </button>
              </div>
            </div>
            <div className="wardrobe-controls">
              <div className="choice-row" aria-label="衣橱分类">
                {(["全部", ...categories] as const).map((category) => (
                  <button
                    className={
                      category === filter ? "choice selected" : "choice"
                    }
                    key={category}
                    onClick={() => setFilter(category)}
                    aria-pressed={category === filter}
                  >
                    {category}
                  </button>
                ))}
              </div>
              <label className="search-field">
                <Search size={17} />
                <input
                  placeholder="搜索名称、颜色或分类"
                  aria-label="搜索衣橱"
                  value={wardrobeSearch}
                  onChange={(event) => setWardrobeSearch(event.target.value)}
                />
              </label>
            </div>
            {wardrobeResults.length > 0 ? (
              <div className="wardrobe-grid">
                {wardrobeResults.map((item) => (
                  <article className="garment-card" key={item.id}>
                    <button
                      className="garment-target"
                      onClick={() => setOverlay({ kind: "garment", item })}
                    >
                      <span className="garment-photo">
                        <GarmentPhoto image={item.image} name={item.name} />
                      </span>
                      <span className="garment-text">
                        <small>
                          {item.category} · {item.color}
                          {item.material && item.material !== "不确定"
                            ? ` · ${item.material}`
                            : ""}
                          {item.seasons?.length
                            ? ` · ${item.seasons.join("／")}`
                            : ""}
                          {item.available
                            ? ""
                            : " · " + (item.unavailableReason ?? "暂不可穿")}
                        </small>
                        <strong>{item.name}</strong>
                      </span>
                    </button>
                    {item.available && (
                      <button
                        className="text-button wardrobe-fit"
                        onClick={() => startWith([item])}
                      >
                        用它搭配
                      </button>
                    )}
                    {canFit(item.category) && (
                      <button
                        className="text-button wardrobe-fit"
                        onClick={() =>
                          setOverlay({ kind: "try-on", initialId: item.id })
                        }
                      >
                        <ScanLine size={15} />
                        真人试穿
                      </button>
                    )}
                  </article>
                ))}
              </div>
            ) : (
              <EmptyState icon={<Shirt size={30} />} title="未找到单品">
                <p>试试其它分类，或添加一件常穿的衣物。</p>
                <button
                  className="button secondary"
                  onClick={() => {
                    setFilter("全部");
                    setWardrobeSearch("");
                  }}
                >
                  清除筛选
                </button>
              </EmptyState>
            )}
          </div>
        )}

        {screen === "insights" && (
          <div className="main-content secondary-page">
            <div className="page-heading">
              <div>
                <button
                  className="text-button"
                  onClick={() => navigate("wardrobe")}
                >
                  返回衣橱
                </button>
                <h1>衣橱洞察</h1>
              </div>
              <button
                className="button secondary"
                onClick={() => setOverlay({ kind: "packing" })}
              >
                <Luggage size={17} />
                旅行打包
              </button>
            </div>
            <Insights
              garments={data.wardrobe}
              logs={data.logs}
              looks={data.looks}
              tomorrowIds={data.tomorrowPicks[localDate(1)] ?? []}
              onEdit={(item) => setOverlay({ kind: "garment", item })}
              onTomorrow={pickTomorrow}
              onReview={(id, review) =>
                setData((previous) => ({
                  ...previous,
                  wardrobe: previous.wardrobe.map((item) =>
                    item.id === id ? { ...item, review } : item,
                  ),
                }))
              }
              onReuse={reuseLook}
              onRemoveLook={(id) =>
                setData((previous) => ({
                  ...previous,
                  looks: previous.looks.filter((look) => look.id !== id),
                }))
              }
            />
          </div>
        )}

        {screen === "schedule" && (
          <div className="main-content secondary-page">
            <div className="page-heading">
              <div>
                <h1>日程计划</h1>
                <p>添加行程，按场合安排穿搭。</p>
              </div>
              <div className="wardrobe-actions">
                <button
                  className="button secondary"
                  onClick={() => setOverlay({ kind: "packing" })}
                >
                  <Luggage size={17} />
                  旅行打包
                </button>
                <button
                  className="button primary"
                  onClick={() => setOverlay({ kind: "plan" })}
                >
                  <Plus size={18} />
                  新增行程
                </button>
              </div>
            </div>
            {!!data.tomorrowPicks[localDate(1)]?.length && (
              <div className="inline-notice">
                明天指定单品
                {data.wardrobe
                  .filter((item) =>
                    data.tomorrowPicks[localDate(1)].includes(item.id),
                  )
                  .map((item) => (
                    <button
                      type="button"
                      className="choice"
                      key={item.id}
                      aria-label={`取消明天穿${item.name}`}
                      onClick={() => pickTomorrow(item.id)}
                    >
                      {item.name}
                      <X size={13} />
                    </button>
                  ))}
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    restore();
                    setIntent({ ...localIntent(""), dayOffset: 1 });
                    setRevision(0);
                    setLocked([]);
                    navigate("today");
                    focusOutfit();
                  }}
                >
                  查看明天搭配 <ArrowRight size={14} />
                </button>
              </div>
            )}
            <div className="calendar-strip" aria-label="选择行程日期">
              {Array.from({ length: 7 }, (_, index) => localDate(index)).map(
                (value, index) => (
                  <button
                    aria-pressed={scheduleDate === value}
                    className={
                      scheduleDate === value
                        ? "calendar-day selected"
                        : "calendar-day"
                    }
                    key={value}
                    onClick={() => setScheduleDate(value)}
                  >
                    <span>
                      {index === 0 ? "今天" : humanDate(value).slice(-3)}
                    </span>
                    <strong>{Number(value.slice(-2))}</strong>
                    <small>
                      {data.plans.filter((plan) => plan.date === value).length}{" "}
                      项
                    </small>
                  </button>
                ),
              )}
            </div>
            <section className="quiet-panel week-plan">
              <div className="section-heading">
                <div>
                  <h2>未来七天穿什么</h2>
                  <p>根据日程和本人衣橱安排，尽量不重复上下装组合。</p>
                </div>
                <button
                  className="button secondary"
                  aria-expanded={weekOpen}
                  onClick={() => setWeekOpen(!weekOpen)}
                >
                  {weekOpen ? "收起" : "生成周计划"}
                </button>
              </div>
              {weekOpen && (
                <>
                  <p className="form-note">
                    没有预报的日期先参考当前天气条件。保留已预选的单品，草案不会写入实穿记录。
                  </p>
                  {week.map((entry, index) => {
                    const existing = data.tomorrowPicks[entry.date] ?? [];
                    const fixed = existing.length > 0;
                    return (
                      <div className="week-day" key={entry.date}>
                        <div>
                          <strong>
                            {humanDate(entry.date)} · {entry.scene}
                          </strong>
                          <p>
                            {entry.items.map((g) => g.name).join("、") ||
                              "暂无可穿单品"}
                          </p>
                          <small>
                            {entry.hasForecast ? "有预报" : "预报待核实"}
                            {entry.repeated ? " · 核心组合重复" : ""}
                            {fixed ? " · 已有预选" : ""}
                            {entry.missing.length > 0
                              ? " · 缺" + entry.missing.join("、")
                              : ""}
                            {!!entry.unavailable.length &&
                              " · 预选不可用，请核对"}
                          </small>
                        </div>
                        <div className="week-actions">
                          <button
                            className="text-button"
                            onClick={() => {
                              restore();
                              setIntent({
                                ...localIntent(""),
                                dayOffset: index,
                                onlyOwned: true,
                              });
                              setChoice(entry.items.map((g) => g.id));
                              setLastQuery(
                                "查看" + humanDate(entry.date) + "搭配",
                              );
                              navigate("today");
                              focusOutfit();
                            }}
                          >
                            查看搭配
                          </button>
                          {!!index && (
                            <button
                              className="choice"
                              disabled={!fixed && !entry.valid}
                              onClick={() =>
                                setData((d) => ({
                                  ...d,
                                  tomorrowPicks: {
                                    ...d.tomorrowPicks,
                                    [entry.date]: fixed
                                      ? []
                                      : entry.items.map((g) => g.id),
                                  },
                                }))
                              }
                            >
                              {fixed ? "解除预选" : "存入计划"}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </>
              )}
            </section>
            <section className="quiet-panel schedule-list">
              <div className="section-heading">
                <div>
                  <h2>{humanDate(scheduleDate)}</h2>
                  <p>{planForDay.length} 项行程</p>
                </div>
                <label className="date-picker">
                  跳到日期
                  <input
                    type="date"
                    value={scheduleDate}
                    onChange={(event) => {
                      if (event.target.value)
                        setScheduleDate(event.target.value);
                    }}
                  />
                </label>
              </div>
              {scheduleDate > day && (
                <button
                  className="choice"
                  onClick={() =>
                    setOverlay({ kind: "prepare", date: scheduleDate })
                  }
                >
                  保留一件常穿单品，为这天试搭
                </button>
              )}
              {planForDay.length ? (
                <div className="wear-steps">
                  {planForDay.map((plan) => (
                    <button
                      className="wear-step plan-item"
                      key={plan.id}
                      onClick={() => setOverlay({ kind: "plan", item: plan })}
                    >
                      <span className="step-icon">
                        <CalendarDays size={17} />
                      </span>
                      <span>
                        <strong>{plan.title}</strong>
                        <small>
                          {plan.occasion} · {plan.outdoor ? "室外" : "室内"}
                        </small>
                      </span>
                      <time>{plan.time}</time>
                      <ChevronRight size={17} />
                    </button>
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={<CalendarDays size={29} />}
                  title="这一天还没有行程"
                >
                  <button
                    className="button secondary"
                    onClick={() => setOverlay({ kind: "plan" })}
                  >
                    <Plus size={16} /> 添加行程
                  </button>
                </EmptyState>
              )}
            </section>
          </div>
        )}

        {screen === "wishlist" && (
          <div className="main-content secondary-page">
            <div className="page-heading">
              <div>
                <h1>待购清单</h1>
                <p>用照片试穿，买到后再加入衣橱。</p>
              </div>
              <button
                className="button primary"
                onClick={() => setOverlay({ kind: "wish" })}
              >
                <Link2 size={18} /> 导入商品链接
              </button>
            </div>
            {canShop && !shopDismissed && (
              <button
                className="choice"
                onClick={() => {
                  startShopping("wishlist");
                  setShop({ ...initialShop, later: true, open: true });
                  navigate("today");
                  focusShopping();
                }}
              >
                <Plus size={16} /> 用现有搭配找商品
              </button>
            )}
            {data.wishes.length ? (
              <div className="wish-grid">
                {data.wishes.map((item) => (
                  <WishCard
                    key={item.id}
                    item={item}
                    control={control}
                    track={track}
                    onReplace={
                      data.preferences.shopping && !shop.blocked
                        ? (item) => {
                            startShopping("wishlist");
                            setShopDismissed(false);
                            const id = item.externalId || productId(item.url);
                            if (id)
                              setSkipped((prev) => [...new Set([...prev, id])]);
                            setShop({
                              ...initialShop,
                              category: item.category,
                              open: true,
                              later: true,
                            });
                            navigate("today");
                            focusShopping();
                          }
                        : undefined
                    }
                    onAdvice={() => setOverlay({ kind: "advice", item })}
                    onFit={() =>
                      setOverlay({
                        kind: "try-on",
                        initialId: "wish:" + item.id,
                      })
                    }
                    onCompare={(item, images) =>
                      setOverlay({ kind: "compare", item, images })
                    }
                    onRemove={() =>
                      setData((previous) => ({
                        ...previous,
                        wishes: updateTrials(
                          previous.wishes.filter((wish) => wish.id !== item.id),
                          keyOf(item),
                        ),
                      }))
                    }
                    onOwned={(item) =>
                      setOverlay({
                        kind: "garment",
                        fromWish: item.id,
                        item: garmentFromWish(item, localDate()),
                      })
                    }
                  />
                ))}
              </div>
            ) : (
              <EmptyState icon={<Heart size={31} />} title="还没有待购商品">
                <p>导入商品链接，或从搭配里挑一件加入清单。</p>
              </EmptyState>
            )}
          </div>
        )}

        {screen === "settings" && (
          <div className="main-content secondary-page">
            <div className="page-heading">
              <div>
                <h1>穿搭偏好</h1>
                <p>让下一次推荐更贴近你的生活习惯。</p>
              </div>
            </div>
            <section className="quiet-panel preference-panel">
              <div>
                <h2>聊天偏好记忆</h2>
                <p>
                  {journal.enabled ? "已开启" : "已关闭"} ·{" "}
                  {journal.entries.length} 条，仅在本机使用
                </p>
              </div>
              <button
                className="button secondary"
                onClick={() => setOverlay({ kind: "memory" })}
              >
                管理记忆
              </button>
            </section>
            <section className="quiet-panel preference-panel">
              <div>
                <h2>天气地点</h2>
                <p>搜索或自定义常用地点。</p>
              </div>
              <button
                className="button secondary"
                onClick={() => setOverlay({ kind: "city" })}
              >
                <MapPin size={16} />
                <span className="location-name" title={weatherLocation.label}>
                  {weatherLocation.label}
                </span>
                <ChevronDown size={15} />
              </button>
              <div>
                <h2>冷热体感</h2>
                <p>调整对厚度和叠穿的推荐。</p>
              </div>
              <div className="choice-row">
                {(["怕冷", "适中", "怕热"] as const).map((value) => (
                  <button
                    className={
                      data.preferences.sensitivity === value
                        ? "choice selected"
                        : "choice"
                    }
                    aria-pressed={data.preferences.sensitivity === value}
                    key={value}
                    onClick={() =>
                      setData((previous) => ({
                        ...previous,
                        preferences: {
                          ...previous.preferences,
                          sensitivity: value,
                        },
                      }))
                    }
                  >
                    {value}
                  </button>
                ))}
              </div>
              <div>
                <h2>常穿风格</h2>
                <p>在适合天气和场合的单品里优先选择。</p>
              </div>
              <div className="choice-row">
                {(["简约", "正式", "休闲"] as const).map((value) => (
                  <button
                    className={
                      data.preferences.style === value
                        ? "choice selected"
                        : "choice"
                    }
                    aria-pressed={data.preferences.style === value}
                    key={value}
                    onClick={() =>
                      setData((previous) => ({
                        ...previous,
                        preferences: { ...previous.preferences, style: value },
                      }))
                    }
                  >
                    {value}
                  </button>
                ))}
              </div>
              <StyleNotesForm
                value={data.preferences.styleNotes ?? ""}
                onSave={(styleNotes) => {
                  setData((previous) => ({
                    ...previous,
                    preferences: { ...previous.preferences, styleNotes },
                  }));
                  setRevision(0);
                  setToast(styleNotes ? "已保存风格描述" : "已清空风格描述");
                }}
              />
              <div>
                <h2>衣橱加一件</h2>
                <p>急用或明确不买时不推荐。可在搭配页主动查找。</p>
              </div>
              <div className="choice-row">
                {["只用衣橱", "询问时推荐", "提前准备且缺件时推荐"].map(
                  (label, i) => {
                    const active =
                      (data.preferences.shopping
                        ? data.preferences.autoGap
                          ? 2
                          : 1
                        : 0) === i;
                    return (
                      <button
                        key={label}
                        className={active ? "choice selected" : "choice"}
                        aria-pressed={active}
                        onClick={() => {
                          setShop(initialShop);
                          setShopDismissed(false);
                          setData((previous) => ({
                            ...previous,
                            preferences: {
                              ...previous.preferences,
                              shopping: i > 0,
                              autoGap: i === 2,
                            },
                          }));
                        }}
                      >
                        {label}
                      </button>
                    );
                  },
                )}
              </div>
            </section>
            <section className="quiet-panel preference-panel study-panel">
              <label>
                <input
                  type="checkbox"
                  checked={!!data.preferences.shopStudy}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    if (!checked) {
                      try {
                        localStorage.removeItem("wf-study-visitor");
                      } catch {
                        /* Storage may be disabled. */
                      }
                    }
                    setData((prev) => ({
                      ...prev,
                      ...(!checked
                        ? {
                            wishes: prev.wishes.map((w) => ({
                              ...w,
                              origin: undefined,
                            })),
                            wardrobe: prev.wardrobe.map((g) =>
                              g.purchase
                                ? {
                                    ...g,
                                    purchase: {
                                      ...g.purchase,
                                      origin: undefined,
                                    },
                                  }
                                : g,
                            ),
                          }
                        : {}),
                      preferences: { ...prev.preferences, shopStudy: checked },
                    }));
                  }}
                />{" "}
                自愿参与搭配效果试验
              </label>
              <p className="form-note">
                仅统计真实衣橱的选款与实穿操作，用随机编号区分本机。不会上传照片、对话、预算或日程。最多保留
                90 天，可随时退出。
              </p>
            </section>
            {android && (
              <section className="quiet-panel preference-panel">
                <div>
                  <h2>旧版衣境</h2>
                  <p>查看升级前的本机记录。两个版本的后续修改分别保存。</p>
                </div>
                <button
                  className="button secondary"
                  onClick={android.openLegacy}
                >
                  打开旧版
                </button>
              </section>
            )}
            <MeasurementsForm
              value={data.preferences.measurements}
              onSave={(measurements) => {
                setData((previous) => ({
                  ...previous,
                  preferences: { ...previous.preferences, measurements },
                }));
                setToast(measurements ? "已保存身材数据" : "已清空身材数据");
              }}
            />
            {data.feedback.length > 0 && (
              <section className="quiet-panel history-panel">
                <div className="section-heading">
                  <div>
                    <h2>推荐反馈</h2>
                    <p>随时撤回已记录的单品偏好。</p>
                  </div>
                  <ThumbsUp size={19} />
                </div>
                <ul className="feedback-history">
                  {data.feedback
                    .filter((entry) =>
                      data.wardrobe.some((item) => item.id === entry.id),
                    )
                    .map((entry) => (
                      <li key={`${entry.id}-${entry.scene}-${entry.kind}`}>
                        <span>
                          {
                            data.wardrobe.find((item) => item.id === entry.id)
                              ?.name
                          }{" "}
                          ·{" "}
                          {entry.kind === "like"
                            ? "喜欢"
                            : entry.kind === "thick"
                              ? "太厚"
                              : "不喜欢"}
                          {entry.kind === "dislike" ? "" : ` · ${entry.scene}`}
                        </span>
                        <button
                          className="text-button"
                          onClick={() =>
                            teach([entry.id], entry.kind, entry.scene)
                          }
                        >
                          撤回
                        </button>
                      </li>
                    ))}
                </ul>
              </section>
            )}
            <section className="quiet-panel history-panel">
              <div className="section-heading">
                <div>
                  <h2>实穿记录</h2>
                  <p>{data.logs.length} 天已记录</p>
                </div>
                <History size={21} strokeWidth={1.55} />
              </div>
              {data.logs.length ? (
                <div className="wear-steps">
                  {[...data.logs].reverse().map((log) => (
                    <div className="wear-step" key={log.date}>
                      <span className="step-icon">
                        <Check size={17} />
                      </span>
                      <div>
                        <strong>{humanDate(log.date)}</strong>
                        <small>{log.names.join("、")}</small>
                      </div>
                      {log.feedback && <span>{log.feedback}</span>}
                      <button
                        className="text-button"
                        onClick={() => {
                          if (window.confirm("删除这一天的实穿记录？"))
                            setData((d) => ({
                              ...d,
                              logs: d.logs.filter((l) => l.date !== log.date),
                            }));
                        }}
                      >
                        删除记录
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="form-note">
                  选定本人搭配后，点「确认实际穿了」记录。
                </p>
              )}
            </section>
          </div>
        )}
      </main>

      <nav className="mobile-nav" aria-label="移动端导航">
        {screens.map(({ id, label, icon: Icon }) => (
          <a
            key={id}
            href={`#${id}`}
            aria-description={
              id === "wishlist" && data.wishes.length
                ? data.wishes.length + " 件待购"
                : undefined
            }
            onClick={(event) => {
              event.preventDefault();
              navigate(id);
            }}
            aria-current={
              screen === id || (screen === "insights" && id === "wardrobe")
                ? "page"
                : undefined
            }
          >
            <Icon size={20} strokeWidth={1.65} />
            <span>{label}</span>
          </a>
        ))}
      </nav>

      {overlay?.kind === "album" && (
        <AlbumImport
          onClose={close}
          onSave={(items) => {
            setData((previous) => ({
              ...previous,
              wardrobe: [...previous.wardrobe, ...items],
            }));
            setFilter("全部");
            setWardrobeSearch("");
            close();
            setToast(`已将 ${items.length} 件单品加入衣橱`);
          }}
        />
      )}
      {overlay?.kind === "packing" && (
        <PackingEditor
          garments={data.wardrobe}
          preferences={data.preferences}
          onClose={close}
        />
      )}
      {overlay?.kind === "fitting" && (
        <FitPreview
          items={outfit.items}
          measurements={data.preferences.measurements}
          appearance={data.preferences.avatar}
          onAppearance={(avatar) =>
            setData((previous) => ({
              ...previous,
              preferences: { ...previous.preferences, avatar },
            }))
          }
          place={weatherLocation.label}
          condition={
            weather.source === "sample"
              ? "天气待更新"
              : weatherName(weather.current.code)
          }
          rainy={weather.source !== "sample" && outfit.rain}
          onClose={close}
          onPhoto={() => setOverlay({ kind: "try-on" })}
          onMeasurements={() => {
            close();
            navigate("settings");
          }}
        />
      )}
      {overlay?.kind === "feedback" && (
        <Dialog title="调整单品反馈" onClose={close}>
          <div className="editor-form">
            <p className="sheet-intro">
              「不喜欢」会从自动搭配中移除单品，「太厚」会降低它在
              {overlay.scene}场景下的推荐优先级。
            </p>
            {overlay.items.map((item) => (
              <div className="feedback-item" key={item.id}>
                <strong>{item.name}</strong>
                <div className="choice-row">
                  {(
                    [
                      ["dislike", "不喜欢"],
                      ["thick", "太厚"],
                    ] as const
                  ).map(([kind, label]) => {
                    const active = data.feedback.some(
                      (entry) =>
                        entry.id === item.id &&
                        entry.kind === kind &&
                        (kind === "dislike" || entry.scene === overlay.scene),
                    );
                    return (
                      <button
                        type="button"
                        key={kind}
                        className={active ? "choice selected" : "choice"}
                        aria-pressed={active}
                        aria-label={`${item.name} ${label}`}
                        onClick={() => teach([item.id], kind, overlay.scene)}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            <div className="dialog-footer">
              <button type="button" className="button primary" onClick={close}>
                完成
              </button>
            </div>
          </div>
        </Dialog>
      )}

      {overlay?.kind === "garment" && (
        <GarmentEditor
          item={overlay.item}
          fromWish={!!overlay.fromWish}
          onReturn={
            overlay.item?.purchase || overlay.item?.sourceUrl
              ? () => {
                  const item = overlay.item!;
                  const product = item.sourceUrl
                    ? parseProductLink(item.sourceUrl)
                    : null;
                  if (!product) return;
                  const wish: Wish = {
                    ...product,
                    id: crypto.randomUUID(),
                    ...item.purchase,
                    name: item.name,
                    color: item.color,
                    category: item.category,
                    price: item.price ?? item.purchase?.price,
                    image: item.image,
                    sizeLabel: item.sizeLabel,
                  };
                  if (item.purchase?.origin)
                    track(
                      "return",
                      productId(item.sourceUrl),
                      0,
                      "",
                      item.purchase.origin,
                    );
                  setData((prev) => ({
                    ...prev,
                    wardrobe: prev.wardrobe.filter((g) => g.id !== item.id),
                    wishes: [
                      ...updateTrials(
                        prev.wishes.filter(
                          (w) => !sameProduct(w.url, wish.url),
                        ),
                        keyOf(item),
                        wish,
                      ),
                      wish,
                    ],
                    tomorrowPicks: Object.fromEntries(
                      Object.entries(prev.tomorrowPicks).map(([k, ids]) => [
                        k,
                        ids.filter((id) => id !== item.id),
                      ]),
                    ),
                    feedback: prev.feedback.filter((f) => f.id !== item.id),
                  }));
                  setLocked((prev) => prev.filter((id) => id !== item.id));
                  setShop(initialShop);
                  close();
                  navigate("wishlist");
                  setToast("已退回待购，日常穿搭不再选用");
                }
              : undefined
          }
          onClose={close}
          onSave={(item, fit) => {
            if (
              overlay.fromWish &&
              (!data.wishes.some(
                (w) =>
                  w.id === overlay.fromWish &&
                  !w.isSearch &&
                  w.url === item.sourceUrl,
              ) ||
                data.wardrobe.some((g) =>
                  sameProduct(g.sourceUrl, item.sourceUrl ?? ""),
                ))
            ) {
              close();
              setToast("待购记录已变化或商品已在衣橱，请重新查看。");
              return;
            }
            if (overlay.fromWish && item.purchase?.origin)
              track(
                "owned",
                productId(item.sourceUrl),
                0,
                "",
                item.purchase.origin,
              );
            setData((previous) => ({
              ...previous,
              wishes: updateTrials(
                previous.wishes.filter((w) => w.id !== overlay.fromWish),
                overlay.fromWish ? "wish:" + overlay.fromWish : item.id,
                item,
              ),
              wardrobe: put(previous.wardrobe, item),
            }));
            if (fit && canFit(item.category))
              setOverlay({ kind: "try-on", initialId: item.id });
            else close();
            setToast(overlay.fromWish ? "已加入衣橱" : "单品已保存");
          }}
          onDelete={(id) => {
            setData((previous) => ({
              ...previous,
              wardrobe: previous.wardrobe.filter((item) => item.id !== id),
              tomorrowPicks: Object.fromEntries(
                Object.entries(previous.tomorrowPicks).map(([date, ids]) => [
                  date,
                  ids.filter((i) => i !== id),
                ]),
              ),
              wishes: updateTrials(previous.wishes, id),
              feedback: previous.feedback.filter((entry) => entry.id !== id),
            }));
            setLocked((previous) => previous.filter((item) => item !== id));
            close();
            setToast("单品已删除");
          }}
        />
      )}
      {overlay?.kind === "memory" && (
        <MemoryEditor
          journal={journal}
          initial={pendingRule}
          onClose={close}
          onChange={updateMemory}
        />
      )}
      {overlay?.kind === "anchor" && (
        <AnchorPicker
          wardrobe={data.wardrobe}
          initial={anchorText}
          choose={(g) => startWith([g])}
          add={(g) => startWith([g], true)}
          onClose={close}
        />
      )}
      {overlay?.kind === "mirror" && (
        <Mirror
          wardrobe={data.wardrobe}
          choose={(items) => startWith(items)}
          add={(g) => startWith([g], true)}
          onClose={close}
        />
      )}
      {overlay?.kind === "plan" && (
        <PlanEditor
          item={overlay.item}
          defaultDate={scheduleDate}
          onClose={close}
          onSave={(item) => {
            setData((previous) => ({
              ...previous,
              plans: put(previous.plans, item),
            }));
            setScheduleDate(item.date);
            close();
            setToast("行程已保存");
          }}
          onDelete={(id) => {
            setData((previous) => ({
              ...previous,
              plans: previous.plans.filter((item) => item.id !== id),
            }));
            close();
            setToast("行程已删除");
          }}
        />
      )}
      {overlay?.kind === "wish" && (
        <WishEditor
          key={overlay.initialText}
          initialText={overlay.initialText}
          onClose={close}
          onSave={saveWish}
        />
      )}
      {overlay?.kind === "advice" && (
        <Dialog title="购买决策助手" onClose={close}>
          <PurchaseTools
            wish={overlay.item}
            control={control}
            budget={
              trialBudget === undefined
                ? shop.budget
                : (trialBudget ?? undefined)
            }
            onBudget={(n) => setTrialBudget(n ?? null)}
            wardrobe={advisorWardrobe}
            onTryLook={(items) =>
              saveWish(
                overlay.item,
                true,
                items.map((g) => g.id),
              )
            }
            onTryOwned={(item) =>
              setOverlay({ kind: "try-on", initialId: item.id })
            }
          />
        </Dialog>
      )}
      {overlay?.kind === "try-on" && (
        <TryOnEditor
          control={control}
          wardrobe={advisorWardrobe}
          budget={
            trialBudget === undefined ? shop.budget : (trialBudget ?? undefined)
          }
          onBudget={(n) => setTrialBudget(n ?? null)}
          todayIds={currentIds}
          initialExtras={overlay.initialExtras}
          onChoose={(primary, extras) => {
            const members = [primary, ...extras];
            const selected = members.filter(
              (item): item is Wish => !("available" in item),
            );
            if (!selected.length) {
              const itemIds = [primary.id, ...extras.map((i) => i.id)];
              const card: LookCard = {
                id: crypto.randomUUID(),
                itemIds,
                scene: outfit.occasion,
                date: outfit.date,
              };
              setData((prev) =>
                prev.looks.some(
                  (l) =>
                    l.itemIds.length === itemIds.length &&
                    itemIds.every((id) => l.itemIds.includes(id)),
                )
                  ? prev
                  : { ...prev, looks: [...prev.looks, card] },
              );
            } else {
              if (
                !members.some((item) => "available" in item && isExample(item))
              )
                for (const wish of selected) {
                  const sku = wish.externalId || productId(wish.url);
                  if (
                    sku &&
                    wish.origin &&
                    !data.wishes.find((w) => w.id === wish.id)?.chosen
                  )
                    track("decide_new", sku, 0, "", wish.origin);
                }
              setData((prev) => ({
                ...prev,
                wishes: prev.wishes.map((w) => {
                  if (!selected.some((item) => item.id === w.id)) return w;
                  const others = members.filter(
                    (item) => keyOf(item) !== keyOf(w),
                  );
                  return {
                    ...w,
                    chosen: true,
                    trialIds: others.length ? others.map(keyOf) : undefined,
                    trial: others.length
                      ? others.map((i) => i.name)
                      : undefined,
                  };
                }),
              }));
            }
          }}
          initialId={overlay.initialId}
          wishes={data.wishes}
          items={[
            ...outfit.items.map(
              (item) => data.wardrobe.find((g) => g.id === item.id) ?? item,
            ),
            ...data.wardrobe.filter(
              (g) => !outfit.items.some((i) => i.id === g.id),
            ),
          ]}
          measurements={data.preferences.measurements}
          onClose={close}
        />
      )}
      {overlay?.kind === "travel" && (
        <Dialog title="随身清单" onClose={close}>
          <form
            className="editor-form"
            onSubmit={(event) => {
              event.preventDefault();
              const ids = new FormData(event.currentTarget)
                .getAll("carry")
                .map(String);
              setData((previous) => ({
                ...previous,
                travel: { date: day, ids },
              }));
              close();
              setToast("今天的推荐已切换到随身清单");
            }}
          >
            <p className="form-note">
              勾选身上穿着和随身带走的单品。出门后的推荐会使用这份清单。
            </p>
            <div className="carry-list">
              {data.wardrobe
                .filter((item) => item.available)
                .map((item) => (
                  <label className="check-field" key={item.id}>
                    <input
                      type="checkbox"
                      name="carry"
                      value={item.id}
                      defaultChecked={
                        away
                          ? away.ids.includes(item.id)
                          : outfit.items.some(
                              (current) => current.id === item.id,
                            )
                      }
                    />
                    {item.name}
                  </label>
                ))}
            </div>
            <div className="dialog-footer">
              {away && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setData((previous) => ({ ...previous, travel: undefined }));
                    close();
                  }}
                >
                  恢复全部衣橱
                </button>
              )}
              <button className="button primary" type="submit">
                确认我已出门
                <Check size={16} />
              </button>
            </div>
          </form>
        </Dialog>
      )}
      {overlay?.kind === "share" && (
        <ShareLook
          group={overlay.group}
          category={overlay.category}
          onClose={close}
          notice={setToast}
        />
      )}
      {overlay?.kind === "prepare" && (
        <PrepareLook
          date={overlay.date}
          wardrobe={data.wardrobe.filter(
            (g) =>
              g.available &&
              !data.feedback.some((f) => f.id === g.id && f.kind === "dislike"),
          )}
          onClose={close}
          canShop={data.preferences.shopping && !shop.blocked}
          onStart={(ids, items, add) => {
            const date = overlay.date;
            const next = date
              ? {
                  ...localIntent(""),
                  dayOffset: Math.round(
                    (Date.parse(date) - Date.parse(day)) / 86400000,
                  ),
                }
              : interpret("下周面试", localIntent(""));
            if (items.length)
              setData((prev) => ({
                ...prev,
                wardrobe: [...prev.wardrobe, ...items],
              }));
            setChoice([]);
            setNote("");
            setTrail([]);
            setClarifying("");
            setCompare(false);
            setIntent(next);
            setLocked([...ids, ...items.map((g) => g.id)]);
            setRevision(0);
            setComparison(undefined);
            setAnswer(undefined);
            setLastQuery("");
            startShopping(date ? "schedule" : "");
            setShopDismissed(!add);
            setShop({ ...initialShop, formal: !date, later: true, open: add });
            close();
            navigate("today");
            if (add) focusShopping();
            else focusOutfit();
          }}
        />
      )}
      {overlay?.kind === "compare" && (
        <Dialog title="搭配对比" onClose={close}>
          <div className="compare-grid">
            <section>
              <h3>现有衣橱</h3>
              {original.map((name, i) => (
                <p key={i}>{name}</p>
              ))}
            </section>
            <section>
              <h3>加入待购单品</h3>
              {overlay.item.image && (
                <ProductPhoto
                  name={overlay.item.name}
                  images={overlay.images ?? wishImages(overlay.item)}
                />
              )}
              {(
                overlay.item.trial ??
                outfit.items
                  .filter((g) => g.category !== overlay.item.category)
                  .map((g) => g.name)
              ).map((name, i) => (
                <p key={i}>{name}</p>
              ))}
              <p className="compare-accent">{overlay.item.name}</p>
            </section>
          </div>
          <p className="form-note">
            {overlay.item.trial
              ? "这里保留了收藏时的搭配。"
              : "这里使用当前搭配。"}
            面料和防护属性请在商品页确认。
          </p>
          {!overlay.item.isSearch &&
            canFit(overlay.item.category) &&
            data.wishes.some(
              (w) => w.id === overlay.item.id && !w.isSearch,
            ) && (
              <button
                className="button primary"
                onClick={() =>
                  setOverlay({
                    kind: "try-on",
                    initialId: "wish:" + overlay.item.id,
                  })
                }
              >
                <ScanLine size={17} />
                真人试穿
              </button>
            )}
        </Dialog>
      )}
      {overlay?.kind === "city" && (
        <LocationEditor
          city={city}
          custom={customLocation}
          onClose={close}
          onPreset={(city: City) => {
            setData((previous) => ({
              ...previous,
              preferences: {
                ...previous.preferences,
                city,
                customLocation: undefined,
              },
            }));
            close();
          }}
          onCustom={(customLocation) => {
            setData((previous) => ({
              ...previous,
              preferences: { ...previous.preferences, customLocation },
            }));
            close();
            setToast("已更新天气地点");
          }}
        />
      )}
      {overlay?.kind === "weather" && (
        <Dialog title="天气与地点" onClose={close}>
          <WeatherPanel
            weather={weather}
            locationName={weatherLocation.label}
            day={day}
            loading={weatherLoading}
            onCity={() => setOverlay({ kind: "city" })}
          />
          <button
            className="button secondary switch-city"
            onClick={() => setOverlay({ kind: "city" })}
          >
            <MapPin size={16} />
            更换地点
          </button>
        </Dialog>
      )}
      {overlay?.kind === "prompts" && (
        <Dialog title="想问点什么？" onClose={close}>
          <div className="prompt-list">
            {[...quickPrompts, "规划一周穿搭"]
              .filter(
                (t) =>
                  !t.includes("买") ||
                  (data.preferences.shopping &&
                    !shopDismissed &&
                    !shop.blocked),
              )
              .map((t) => (
                <button
                  key={t}
                  disabled={busy}
                  onClick={() => {
                    close();
                    void ask(t);
                  }}
                >
                  {t}
                  <ArrowUpRight size={16} />
                </button>
              ))}
            <button
              disabled={busy}
              onClick={() => setOverlay({ kind: "prepare" })}
            >
              从一件常穿单品开始
              <ChevronRight size={16} />
            </button>
          </div>
        </Dialog>
      )}
      {overlay?.kind === "tools" && (
        <Dialog title="搭配工具" onClose={close}>
          <div className="look-menu">
            <button onClick={() => setOverlay({ kind: "try-on" })}>
              <ScanLine />
              AI 真人试衣间
            </button>
            <button
              onClick={() => setOverlay({ kind: "fitting" })}
              disabled={!currentIds.length}
            >
              <Ruler />
              尺码参考
            </button>
            <button onClick={() => setOverlay({ kind: "memory" })}>
              <Bookmark />
              偏好记忆
            </button>
            <button
              disabled={!currentIds.length}
              onClick={() => setOverlay({ kind: "share", group: outfit.items })}
            >
              <Share2 />
              分享穿搭
            </button>
            <button
              disabled={!currentIds.length}
              aria-pressed={liked}
              onClick={() => {
                teach(currentIds, "like", outfit.occasion);
                close();
              }}
            >
              <ThumbsUp />
              {liked ? "取消喜欢" : "喜欢这套"}
            </button>
            <button
              disabled={!currentIds.length}
              onClick={() =>
                setOverlay({
                  kind: "feedback",
                  items: outfit.items,
                  scene: outfit.occasion,
                })
              }
            >
              <ThumbsDown />
              调整反馈
            </button>
            {outfit.date === day && (
              <button onClick={() => setOverlay({ kind: "travel" })}>
                <Luggage />
                {away ? "编辑随身清单" : "设置随身清单"}
              </button>
            )}

            <button
              disabled={busy}
              onClick={() => {
                close();
                void ask(intent.tone === "休闲" ? "更正式一点" : "更休闲一点");
              }}
            >
              <Sparkles />
              {intent.tone === "休闲" ? "更正式一点" : "更休闲一点"}
            </button>
          </div>
        </Dialog>
      )}
      {overlay?.kind === "help" && (
        <Dialog title="怎样用衣境？" onClose={close}>
          <div className="help-list">
            <p>
              <strong>1. 说说你要去哪</strong>
              在首页输入场合、想穿的衣物或希望调整的部位。
            </p>
            <p>
              <strong>2. 加入常穿的衣物</strong>
              逐件添加照片和厚度。可穿状态会直接影响推荐。
            </p>
            <p>
              <strong>3. 记录实际穿着</strong>
              选好后点「今天穿这套」，实际穿过再确认并记录体感。
            </p>
            <p className="form-note">
              此工作台的衣橱和日程保存在当前浏览器。试衣照片只在你主动生成时提交。
            </p>
          </div>
        </Dialog>
      )}
      <div className="toast" role="status" data-show={!!toast}>
        <Check size={17} />
        {toast}
      </div>
    </div>
  );
}

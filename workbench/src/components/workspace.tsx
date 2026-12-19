"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  interpret,
  stylistContext,
  validateAdvice,
  type Advice,
} from "@/lib/stylist";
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
  LoaderCircle,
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
  UserRound,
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
  WishCard,
  ProductPhoto,
  wishImages,
} from "./ui";
import { GarmentEditor, PlanEditor, WishEditor } from "./editors";
import { keyOf, updateTrials } from "@/lib/try-on-session";
import { TryOnEditor, PurchaseTools } from "./try-on-editor";
import "./purchase-advisor.css";
import { AlbumImport } from "./album-import";
import { OfferPanel } from "./offer-panel";
import { useStudy } from "./shop-study";
import { PrepareLook, ShareLook } from "./shop-tools";
import { canFit, garmentFromWish } from "@/lib/wish-fitting";
import { sameProduct, productId } from "@/lib/product-key";
import { initialShop, isExample, parseShop } from "@/lib/shopping";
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
  | { kind: "garment"; item?: Garment; fromWish?: string }
  | { kind: "plan"; item?: Plan }
  | { kind: "try-on"; initialId?: string; initialExtras?: string[] }
  | { kind: "advice"; item: Wish }
  | { kind: "compare"; item: Wish; images?: string[] }
  | { kind: "prepare"; date?: string }
  | { kind: "share"; group: Garment[]; category?: Category }
  | { kind: "feedback"; items: Garment[]; scene: Occasion }
  | {
      kind:
        "wish" | "city" | "help" | "travel" | "album" | "fitting" | "packing";
    };
type Data = {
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

export default function Workspace({ initialDay }: { initialDay: string }) {
  const [data, setData] = useState<Data>(emptyData);
  const [loaded, setLoaded] = useState(false);
  const [screen, setScreen] = useState<Screen>("today");
  const [day, setDay] = useState(initialDay);
  const [forecast, setForecast] = useState<Weather>();
  const [weatherLoading, setWeatherLoading] = useState(true);
  const [overlay, setOverlay] = useState<Overlay>();
  const [trialBudget, setTrialBudget] = useState<number | null>();

  const [toast, setToast] = useState("");
  const [query, setQuery] = useState("");
  const [lastQuery, setLastQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [intent, setIntent] = useState<Intent>(localIntent(""));
  const [answer, setAnswer] = useState<{ key: string; advice: Advice }>();
  const [revision, setRevision] = useState(0);
  const [locked, setLocked] = useState<string[]>([]);
  const [comparison, setComparison] = useState<Garment[]>();
  const [wardrobeSearch, setWardrobeSearch] = useState("");
  const [filter, setFilter] = useState<Category | "全部">("全部");
  const [scheduleDate, setScheduleDate] = useState(initialDay);
  const [shop, setShop] = useState(initialShop);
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
  const requestRef = useRef<AbortController | null>(null);
  const outfitRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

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
  const targetDay = intent.dayOffset ? localDate(intent.dayOffset) : day;
  const away = data.travel?.date === day ? data.travel : undefined;
  function inputsFor(next: Intent, previous?: Garment[], pins = locked) {
    const date = next.dayOffset ? localDate(next.dayOffset) : day;
    return {
      garments:
        away && date === day
          ? data.wardrobe.filter((item) => away.ids.includes(item.id))
          : data.wardrobe,
      weather,
      date,
      preferences: data.preferences,
      intent: next,
      plans: data.plans,
      locked: [...pins, ...(data.tomorrowPicks[date] ?? [])],
      current: previous,
      feedback: data.feedback,
    };
  }
  const inputs = inputsFor(intent, comparison);
  const advice =
    answer && answer.key === JSON.stringify(stylistContext(inputs, data.logs))
      ? answer.advice
      : undefined;
  const outfit = buildOutfit({ ...inputs, revision, selections: advice?.ids });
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

  async function ask(text: string) {
    const request = text.trim();
    if (!request || busy) return;
    navigate("today");
    setBusy(true);
    setQuery("");
    const followup =
      /换|刚才|这套|这件|继续|替代|那件|还是|太厚|太热|太冷/.test(request);
    const message =
      followup && lastQuery
        ? [lastQuery, request].join("。追问：").slice(-500)
        : request;
    const swapping = /换.*颜色|别的颜色/.test(request);
    const shopping = parseShop(
      request,
      swapping && !shop.color && chosenColor.current
        ? { ...shop, color: chosenColor.current }
        : shop,
    );
    if (
      (!shop.open || /新对话|重新开始/.test(request)) &&
      (shopping.open || shopping.later)
    )
      startShopping();
    if (swapping) chosenColor.current = "";
    if (/新对话|重新开始|恢复隐藏/.test(request)) setSkipped([]);
    setShop(data.preferences.shopping ? shopping : initialShop);
    if (shopping.open && !shopping.blocked) setShopDismissed(false);
    if (shopping.blocked) {
      if (shop.open) track("dismiss");
      setShopDismissed(true);
      setSkipped([]);
    }
    setLastQuery(message);
    const next = interpret(request, intent);
    next.shopping = !shopping.blocked && shopping.open;
    if (
      !next.lock &&
      (!localIntent(request).occasion || next.occasion === intent.occasion) &&
      data.preferences.shopping &&
      shopping.open &&
      shop.open &&
      /只看|预算|以内|以下|换个颜色|男款|女款|只要|换个平台|跳回首页|打不开|淘宝|天猫|京东|ZARA|唯品会|拼多多|H&M/i.test(
        request,
      ) &&
      !/今天|下周|明天|后天/.test(request)
    ) {
      setBusy(false);
      focusOutfit();
      return;
    }
    setAnswer(undefined);
    if (shopping.blocked || (shopping.open && data.preferences.shopping)) {
      const lock = outfit.items.find((item) => item.category === next.lock);
      if (lock) setLocked([...new Set([...locked, lock.id])]);
      setComparison(outfit.items);
      setIntent(next);
      setRevision(0);
      setBusy(false);
      if (shopping.blocked) setToast("这次只用衣橱里已有的衣物。");
      focusOutfit();
      return;
    }
    const pin = outfit.items.find((item) => item.category === next.lock);
    const pins = pin ? [...new Set([...locked, pin.id])] : locked;
    const context = stylistContext(
      inputsFor(next, outfit.items, pins),
      data.logs,
    );
    const controller = new AbortController();
    requestRef.current = controller;
    let result: Advice | undefined;
    try {
      const response = await fetch("/api/workbench/assistant", {
        method: "POST",
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(35000),
        ]),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, context }),
      });
      if (response.ok) {
        const body = await response.json();
        if (body.source === "shuai")
          result = validateAdvice(body.advice, context);
      }
    } catch {
      // The same candidates remain available for offline recommendations.
    }
    if (controller.signal.aborted) return;
    if (result) setAnswer({ key: JSON.stringify(context), advice: result });
    else if (!shopping.open && !shopping.blocked)
      setToast("AI 暂时不可用，已使用本地搭配建议");
    setComparison(outfit.items);
    setRevision(0);
    setIntent(next);
    setLocked(pins);

    setBusy(false);
    if (
      next.change &&
      outfit.items.some(
        (item) => item.category === next.change && locked.includes(item.id),
      )
    )
      setToast("这件单品已锁定，解锁后可替换。");
    focusOutfit();
  }

  function toggleLock(id: string) {
    setLocked((previous) =>
      previous.includes(id)
        ? previous.filter((item) => item !== id)
        : [...previous, id],
    );
  }

  function markWorn() {
    if (outfit.date !== day || shop.later) {
      setToast("当天到来后可记录实穿。");
      return;
    }
    for (const item of outfit.items)
      if (item.purchase?.origin)
        track("wear", productId(item.sourceUrl), 0, "", item.purchase.origin);
    const names = outfit.items.map((item) => item.name);
    setData((previous) => ({
      ...previous,
      logs: [
        ...previous.logs.filter((log) => log.date !== day),
        {
          date: day,
          names,
          itemIds: [
            ...new Set([
              ...(worn?.itemIds ??
                previous.wardrobe
                  .filter(
                    (item) =>
                      worn?.names.includes(item.name) &&
                      previous.wardrobe.filter(
                        (candidate) => candidate.name === item.name,
                      ).length === 1,
                  )
                  .map((item) => item.id)),
              ...currentIds,
            ]),
          ],
          feedback: worn?.feedback,
        },
      ],
    }));
    setToast("已保存到实穿记录");
  }

  function selectOccasion(occasion: string) {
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
    !(away && targetDay === day) &&
    outfit.items.length > 0;
  const canRequest =
    canShop &&
    !shopDismissed &&
    (shop.open ||
      (shop.later &&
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
  const { control, origin, track } = useStudy(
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
  const original =
    overlay?.kind === "compare"
      ? (overlay.item.companions ?? outfit.items.map((g) => g.name))
      : [];
  const dateText = humanDate(day);
  const close = () => {
    setOverlay(undefined);
    setTrialBudget(undefined);
  };

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        跳到主要内容
      </a>
      <aside className="sidebar">
        <a
          className="brand-link"
          href="#today"
          onClick={() => navigate("today")}
          aria-label="衣境首页"
        >
          <Logo />
        </a>
        <nav className="side-nav" aria-label="应用导航">
          {screens.map(({ id, label, icon: Icon }) => (
            <a
              key={id}
              href={`#${id}`}
              aria-label={label}
              onClick={(event) => {
                event.preventDefault();
                navigate(id);
              }}
              aria-current={
                screen === id || (screen === "insights" && id === "wardrobe")
                  ? "page"
                  : undefined
              }
              className={
                screen === id || (screen === "insights" && id === "wardrobe")
                  ? "nav-item nav-active"
                  : "nav-item"
              }
            >
              <Icon size={19} strokeWidth={1.65} />
              <span>{label}</span>
              {id === "wishlist" && data.wishes.length > 0 && (
                <small>{data.wishes.length}</small>
              )}
            </a>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <button
            className="nav-item"
            onClick={() => setOverlay({ kind: "help" })}
          >
            <CircleHelp size={19} strokeWidth={1.65} />
            使用说明
          </button>
          <button
            className="local-profile"
            onClick={() => navigate("settings")}
            aria-label="打开本机穿搭偏好"
          >
            <span className="profile-avatar">
              <UserRound size={18} />
            </span>
            <span>
              <strong>我的空间</strong>
              <small>本机衣橱</small>
            </span>
            <ChevronRight size={16} className="profile-chevron" />
          </button>
        </div>
      </aside>

      <main id="main-content" className="workspace">
        <header className="topbar">
          <a
            className="mobile-brand"
            href="#today"
            onClick={() => navigate("today")}
          >
            <Logo />
          </a>
          <div className="page-identity">
            <span>
              {screen === "today"
                ? "穿搭工作台"
                : screen === "insights"
                  ? "衣橱洞察"
                  : screens.find((item) => item.id === screen)?.label}
            </span>
            <span className="top-date">
              <CalendarDays size={14} />
              {dateText}
            </span>
          </div>
          <button
            className="button top-location"
            onClick={() => setOverlay({ kind: "city" })}
          >
            <MapPin size={16} />
            <span className="location-name" title={weatherLocation.label}>
              {weatherLocation.label}
            </span>
            <ChevronDown size={13} />
          </button>
        </header>

        {screen === "today" && (
          <div className="main-content" key="today">
            <div className="lead-grid">
              <section className="hero" aria-labelledby="hero-title">
                <img
                  className="hero-image"
                  src="/fashion/editorial.webp"
                  alt="身穿羊毛大衣与浅色针织衫的街头示例搭配"
                  fetchPriority="high"
                />
                <div className="hero-fill" />
                <div className="hero-content" data-enter>
                  <h1 id="hero-title">
                    今天，
                    <br />
                    怎么穿<span>？</span>
                  </h1>
                  <p>
                    我们会结合衣物标签、天气、日程场合和偏好为您提供穿搭建议。
                  </p>
                  <form
                    className="ask-box"
                    onSubmit={(event: FormEvent<HTMLFormElement>) => {
                      event.preventDefault();
                      void ask(query);
                    }}
                  >
                    <Sparkles size={18} className="ask-sparkle" />
                    <input
                      ref={inputRef}
                      aria-label="输入穿搭需求"
                      placeholder="试试：今天通勤怎么穿？"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      maxLength={500}
                    />
                    <button
                      type="submit"
                      disabled={busy || !query.trim() || weatherLoading}
                      aria-label="发送穿搭问题"
                    >
                      {busy ? (
                        <LoaderCircle size={18} className="spin" />
                      ) : (
                        <ArrowUp size={19} />
                      )}
                    </button>
                  </form>
                  <div className="quick-prompts" aria-label="快捷提问">
                    {quickPrompts
                      .filter(
                        (prompt) =>
                          !prompt.includes("买") ||
                          (data.preferences.shopping &&
                            !shopDismissed &&
                            !shop.blocked),
                      )
                      .map((prompt) => (
                        <button
                          key={prompt}
                          disabled={busy || weatherLoading}
                          onClick={() => void ask(prompt)}
                        >
                          {prompt}
                          <ArrowUpRight size={12} />
                        </button>
                      ))}
                    <button
                      onClick={() => setOverlay({ kind: "prepare" })}
                      disabled={busy}
                    >
                      从一件常穿单品开始
                    </button>
                  </div>
                </div>
              </section>
              <WeatherPanel
                weather={weather}
                locationName={weatherLocation.label}
                day={day}
                loading={weatherLoading}
                onCity={() => setOverlay({ kind: "city" })}
              />
            </div>

            <section
              ref={outfitRef}
              className="outfit-section"
              aria-labelledby="outfit-title"
              aria-busy={busy}
            >
              <div className="section-heading">
                <div>
                  <h2 id="outfit-title">
                    {shop.later && outfit.date === day
                      ? "提前试搭 · 参考今日天气"
                      : outfit.date === day
                        ? "今日搭配"
                        : `${humanDate(outfit.date).split("星期")[0]}搭配`}
                  </h2>
                  <p>
                    {lastQuery
                      ? `${advice ? "AI 助手" : "本地穿搭建议"} · ${lastQuery}`
                      : "从你的衣橱挑选 · 示例单品可编辑"}
                  </p>
                </div>
                <button
                  className="button secondary"
                  onClick={() => {
                    if (lastQuery) {
                      void ask("换一套，保留刚才的场景和偏好");
                      return;
                    }
                    setIntent((current) => ({
                      ...current,
                      change: null,
                      lock: null,
                    }));
                    setRevision((current) => current + 1);
                  }}
                  disabled={busy || data.wardrobe.length === 0}
                >
                  <RefreshCw size={15} /> 换一套
                </button>
              </div>
              {busy ? (
                <div className="loading-row" role="status">
                  <LoaderCircle className="spin" size={19} />{" "}
                  正在根据天气与衣橱查找搭配…
                </div>
              ) : (
                <>
                  <div className="look-line">
                    <span className="look-style">
                      <span />
                      {outfit.occasion}
                    </span>
                    <label className="scene-control">
                      <span>穿搭场景</span>
                      <select
                        aria-label="穿搭场景"
                        value={intent.occasion ?? ""}
                        onChange={(event) => selectOccasion(event.target.value)}
                      >
                        <option value="">按日程自动</option>
                        {occasions.map((occasion) => (
                          <option key={occasion}>{occasion}</option>
                        ))}
                      </select>
                    </label>
                    {weather.source !== "sample" &&
                      outfit.forecastAvailable && (
                        <span>
                          行程最低体感 {Math.round(outfit.temperature)}° 左右
                        </span>
                      )}
                    {outfit.rain && <span>有降水时段</span>}
                    {(weather.source === "sample" ||
                      !outfit.forecastAvailable) && (
                      <span>此日期的预报暂不可用</span>
                    )}
                  </div>
                  <div className="outfit-reason">
                    <p>{advice?.reason ?? outfit.reason}</p>
                    {advice && (
                      <p>
                        <strong>替换建议 · </strong>
                        {advice.replacement}
                        {alternative && (
                          <button
                            className="text-button"
                            onClick={() => {
                              setLocked((ids) => [
                                ...new Set([
                                  ...ids,
                                  ...outfit.items
                                    .filter(
                                      (item) =>
                                        item.category !== alternative.category,
                                    )
                                    .map((item) => item.id),
                                  alternative.id,
                                ]),
                              ]);
                              setAnswer(undefined);
                              setLastQuery("");
                              setShop(initialShop);
                              setToast("已换好并锁定这套单品，可逐件解锁");
                            }}
                          >
                            换成{alternative.name} <ArrowRight size={14} />
                          </button>
                        )}
                      </p>
                    )}
                    {!advice &&
                      weather.source !== "sample" &&
                      outfit.forecastAvailable && <p>{outfit.thermal}</p>}
                  </div>
                  {outfit.items.length > 0 ? (
                    <div className="outfit-grid">
                      {outfit.items.map((item) => (
                        <OutfitItem
                          key={item.id}
                          item={item}
                          locked={locked.includes(item.id)}
                          onLock={() => toggleLock(item.id)}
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
                      {away && outfit.date === day
                        ? "随身清单暂缺"
                        : "衣橱暂缺"}
                      ：{outfit.missing.join("、")}
                    </p>
                  )}
                  {outfit.items.length > 0 && (
                    <div
                      className="outfit-utilities"
                      aria-label="搭配收藏与反馈"
                    >
                      <button
                        className={liked ? "choice selected" : "choice"}
                        type="button"
                        aria-pressed={liked}
                        onClick={() =>
                          teach(currentIds, "like", outfit.occasion)
                        }
                      >
                        <ThumbsUp size={15} />
                        喜欢这套
                      </button>
                      <button
                        className="choice"
                        type="button"
                        onClick={() =>
                          setOverlay({
                            kind: "feedback",
                            items: outfit.items,
                            scene: outfit.occasion,
                          })
                        }
                      >
                        <ThumbsDown size={15} />
                        调整反馈
                      </button>
                      <button
                        className={savedLook ? "choice selected" : "choice"}
                        type="button"
                        onClick={saveLook}
                      >
                        <Bookmark size={15} />
                        {savedLook ? "查看收藏" : "收藏搭配"}
                      </button>
                    </div>
                  )}
                  <div className="outfit-actions">
                    {outfit.date === day && (
                      <button
                        className="text-button carry-button"
                        onClick={() => setOverlay({ kind: "travel" })}
                      >
                        {away ? "已出门 · 编辑随身清单" : "设置随身清单"}
                        <ChevronRight size={15} />
                      </button>
                    )}
                    <button
                      className="button primary"
                      onClick={() => setOverlay({ kind: "try-on" })}
                    >
                      AI 真人试衣间
                    </button>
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
                        <ScanLine size={16} />
                        整套试穿
                      </button>
                    )}
                    <button
                      className="button secondary"
                      onClick={() => setOverlay({ kind: "fitting" })}
                      disabled={!outfit.items.length}
                    >
                      <ScanLine size={17} /> 尺码参考
                    </button>
                    <button
                      className="button secondary"
                      disabled={!outfit.items.length}
                      onClick={() =>
                        setOverlay({ kind: "share", group: outfit.items })
                      }
                    >
                      分享穿搭
                    </button>
                    <button
                      className="button primary"
                      disabled={
                        shop.later ||
                        outfit.date !== day ||
                        !outfit.items.length
                      }
                      onClick={markWorn}
                    >
                      <Check size={17} />{" "}
                      {worn?.names.join("|") ===
                      outfit.items.map((item) => item.name).join("|")
                        ? "已记录实穿"
                        : "今天穿这套"}
                    </button>
                  </div>
                </>
              )}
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
                  }}
                >
                  下次备选 · 以后再买
                </button>
              </div>
            )}
            {!!isShoppingVisible ? (
              <OfferPanel
                request={shop}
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
                        data.wardrobe.find((i) => i.id === id)?.category !==
                        g.category,
                    ),
                    g.id,
                  ]);
                  setShopDismissed(true);
                  setShop({ ...shop, open: false });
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
                    !data.feedback.some(
                      (f) => f.id === g.id && f.kind === "dislike",
                    ),
                )}
                wishes={data.wishes}
                notes={data.preferences.styleNotes ?? ""}
                pins={inputs.locked}
                save={(w, fit) =>
                  saveWish(
                    w,
                    fit,
                    fit && w.trialIds?.length ? w.trialIds : undefined,
                  )
                }
                advise={(item) => setOverlay({ kind: "advice", item })}
                notice={setToast}
                saveOriginal={() => {
                  if (!savedLook) saveLook();
                  setShopDismissed(true);
                  setShop({ ...shop, open: false });
                }}
                dismiss={() => {
                  setShopDismissed(true);
                  setShop({ ...shop, open: false });
                }}
              />
            ) : (
              canShop && (
                <div className="add-one">
                  <button
                    className="choice"
                    onClick={() => {
                      startShopping();
                      setShopDismissed(false);
                      setShop({ ...shop, later: true, open: true });
                    }}
                  >
                    <Plus size={16} />{" "}
                    {gap ? "提前准备 · 找" + gap : "提前准备 · 试试加一件"}
                  </button>
                </div>
              )
            )}

            <div className="under-grid">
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
              <section className="quiet-panel log-panel">
                <div className="section-heading">
                  <div>
                    <h2>今天的体感</h2>
                    <p>你的实穿反馈会调整后续的保暖建议。</p>
                  </div>
                  <History size={22} strokeWidth={1.5} />
                </div>
                {worn ? (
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
                ) : (
                  <button className="text-button" onClick={focusOutfit}>
                    去记录今日搭配
                    <ArrowDown size={15} />
                  </button>
                )}
              </section>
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
                          {item.available ? "" : " · 暂不可穿"}
                        </small>
                        <strong>{item.name}</strong>
                      </span>
                    </button>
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
                <p>把出门时间和场合交给衣境，搭配会跟着行程调整。</p>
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
                    setShop(initialShop);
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
                <p>上装、外套和下装都能用本人照片试穿，到手后再加入衣橱。</p>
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
                  focusOutfit();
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
                            focusOutfit();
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
                <p>在穿搭里试试加一件，或直接导入商品链接。</p>
                <button
                  className="button secondary"
                  onClick={() => setOverlay({ kind: "wish" })}
                >
                  <Link2 size={16} /> 导入商品链接
                </button>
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
                <h2>天气地点</h2>
                <p>选择常用城市，或搜索、自定义天气地点。</p>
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
            <section className="quiet-panel preference-panel">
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
                    </div>
                  ))}
                </div>
              ) : (
                <p className="form-note">
                  在今日搭配点「今天穿这套」即可开始记录。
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
              wishes: updateTrials(previous.wishes, id),
              feedback: previous.feedback.filter((entry) => entry.id !== id),
            }));
            setLocked((previous) => previous.filter((item) => item !== id));
            close();
            setToast("单品已删除");
          }}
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
        <WishEditor onClose={close} onSave={saveWish} />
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
            focusOutfit();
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
              按「今天穿这套」，再选择你当时的体感。
            </p>
            <p className="form-note">
              此工作台的衣橱和日程保存在当前浏览器。试衣照片只在你主动生成时提交。
            </p>
          </div>
        </Dialog>
      )}
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          {toast}
        </div>
      )}
    </div>
  );
}

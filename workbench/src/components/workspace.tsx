"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { fetchForecast } from "@/lib/open-meteo";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Clock3,
  CloudSun,
  Heart,
  History,
  Link2,
  LoaderCircle,
  MapPin,
  Plus,
  RefreshCw,
  ScanLine,
  Search,
  Settings2,
  Shirt,
  Sparkles,
  Sun,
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
  markets,
  sampleWeather,
  searchProducts,
  seedGarments,
  weatherLocationKey,
  type Category,
  type City,
  type Garment,
  type Intent,
  type Plan,
  type Preferences,
  type Weather,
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
} from "./ui";
import { GarmentEditor, PlanEditor, TryOnEditor, WishEditor } from "./editors";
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
type Screen = (typeof screens)[number]["id"];
type Overlay =
  | { kind: "garment"; item?: Garment }
  | { kind: "plan"; item?: Plan }
  | { kind: "compare"; item: Wish }
  | { kind: "wish" | "city" | "try-on" | "help" | "travel" };
type Log = { date: string; names: string[]; feedback?: string };
type Data = {
  wardrobe: Garment[];
  plans: Plan[];
  wishes: Wish[];
  preferences: Preferences;
  logs: Log[];
  travel?: { date: string; ids: string[] };
};
const emptyData: Data = {
  wardrobe: seedGarments,
  plans: [],
  wishes: [],
  preferences: defaultPreferences,
  logs: [],
};
const quickPrompts = ["通勤怎么穿", "晚上见客户", "明天户外出行"];
const stateKey = "weatherfit-web:v1";

function fixScreen(hash: string): Screen {
  const value = hash.slice(1);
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
  const [toast, setToast] = useState("");
  const [query, setQuery] = useState("");
  const [lastQuery, setLastQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [intent, setIntent] = useState<Intent>(localIntent(""));
  const [source, setSource] = useState<"shuai" | "rules">("rules");
  const [revision, setRevision] = useState(0);
  const [locked, setLocked] = useState<string[]>([]);
  const [comparison, setComparison] = useState<Garment[]>();
  const [wardrobeSearch, setWardrobeSearch] = useState("");
  const [filter, setFilter] = useState<Category | "全部">("全部");
  const [scheduleDate, setScheduleDate] = useState(initialDay);
  const [shopOpen, setShopOpen] = useState(false);
  const [shopQuery, setShopQuery] = useState("");
  const [shopDismissed, setShopDismissed] = useState(false);
  const requestRef = useRef<AbortController | null>(null);
  const outfitRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(stateKey);
      if (stored) {
        const value = JSON.parse(stored) as Partial<Data>;
        setData({
          wardrobe: value.wardrobe ?? seedGarments,
          plans: value.plans ?? [],
          wishes: value.wishes ?? [],
          logs: value.logs ?? [],
          preferences: { ...defaultPreferences, ...value.preferences },
          travel: value.travel,
        });
      }
    } catch {
      setToast("暂时无法读取浏览器记录。");
    }
    const sync = () => setScreen(fixScreen(location.hash));
    sync();
    window.addEventListener("hashchange", sync);
    setDay(localDate());
    setScheduleDate(localDate());
    setLoaded(true);
    return () => {
      window.removeEventListener("hashchange", sync);
      requestRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(stateKey, JSON.stringify(data));
    } catch {
      setToast("浏览器空间不足，本次更改暂时只在页面内保留。");
    }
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
  const outfit = useMemo(() => {
    const garments =
      away && targetDay === day
        ? data.wardrobe.filter((item) => away.ids.includes(item.id))
        : data.wardrobe;
    return buildOutfit({
      garments,
      weather,
      date: targetDay,
      preferences: data.preferences,
      intent,
      plans: data.plans,
      locked,
      current: comparison,
      revision,
    });
  }, [
    data.wardrobe,
    data.plans,
    data.preferences,
    weather,
    targetDay,
    day,
    away,
    intent,
    locked,
    comparison,
    revision,
  ]);
  const planForDay = data.plans
    .filter((plan) => plan.date === scheduleDate)
    .sort((a, b) => a.time.localeCompare(b.time));
  const wardrobeResults = data.wardrobe.filter(
    (item) =>
      (filter === "全部" || item.category === filter) &&
      `${item.name} ${item.color} ${item.category}`
        .toLowerCase()
        .includes(wardrobeSearch.trim().toLowerCase()),
  );
  const worn = data.logs.find((log) => log.date === day);
  const keyword =
    shopQuery ||
    (outfit.missing[0]
      ? `通勤 ${outfit.missing[0]}`
      : outfit.rain
        ? "通勤 耐水 平底鞋"
        : "通勤 百搭 单品");
  const shoppingPlatforms = intent.market ? [intent.market] : markets;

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
    setLastQuery(request);
    setComparison(outfit.items);
    setRevision(0);
    const controller = new AbortController();
    requestRef.current = controller;
    let next = localIntent(request);
    let nextSource: "rules" | "shuai" = "rules";
    try {
      const response = await fetch("/api/workbench/assistant", {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: request }),
      });
      if (response.ok) {
        const result = await response.json();
        next = result.intent as Intent;
        nextSource = result.source === "shuai" ? "shuai" : "rules";
      }
    } catch {
      /* Local intent remains available if the request fails. */
    }
    if (controller.signal.aborted) return;
    const followup = Boolean(
      next.change || next.lock || (next.shopping && !next.occasion),
    );
    if (followup)
      next = {
        ...next,
        occasion: next.occasion ?? intent.occasion,
        dayOffset: next.dayOffset || intent.dayOffset,
        outdoor: next.outdoor || intent.outdoor,
        excludes: [...new Set([...intent.excludes, ...next.excludes])],
      };
    if (next.lock) {
      const item = outfit.items.find((item) => item.category === next.lock);
      if (item) setLocked((previous) => [...new Set([...previous, item.id])]);
    }
    setIntent(next);
    setSource(nextSource);
    setShopOpen(next.shopping && data.preferences.shopping);
    setShopDismissed(false);
    setShopQuery(
      next.shopping
        ? /鞋|乐福/.test(request)
          ? `${/雨|防水|耐水/.test(request) ? "耐水 " : ""}通勤 平底鞋`
          : /外套|大衣|风衣/.test(request)
            ? "通勤 外套"
            : /裤|下装/.test(request)
              ? "通勤 直筒裤"
              : /衬衫|上衣/.test(request)
                ? "通勤 上衣"
                : ""
        : "",
    );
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
    if (outfit.date !== day) {
      setToast("当天到来后可记录实穿。");
      return;
    }
    const names = outfit.items.map((item) => item.name);
    setData((previous) => ({
      ...previous,
      logs: [
        ...previous.logs.filter((log) => log.date !== day),
        { date: day, names, feedback: worn?.feedback },
      ],
    }));
    setToast("已保存到实穿记录");
  }

  function saveWish(wish: Wish) {
    if (data.wishes.some((item) => item.url === wish.url)) {
      setToast("这条链接已在待购清单中。");
      return;
    }
    setData((previous) => ({
      ...previous,
      wishes: [...previous.wishes, wish],
    }));
    setOverlay(undefined);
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

  const isShoppingVisible =
    data.preferences.shopping &&
    !shopDismissed &&
    (shopOpen || (!away && lastQuery && outfit.missing.length > 0));
  const dateText = humanDate(day);
  const close = () => setOverlay(undefined);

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
              aria-current={screen === id ? "page" : undefined}
              className={screen === id ? "nav-item nav-active" : "nav-item"}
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
                  <p>结合天气和行程，从你的衣橱搭一套。</p>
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
                      disabled={busy || !query.trim()}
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
                    {quickPrompts.map((prompt) => (
                      <button
                        key={prompt}
                        disabled={busy}
                        onClick={() => void ask(prompt)}
                      >
                        {prompt}
                        <ArrowUpRight size={12} />
                      </button>
                    ))}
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
                    {outfit.date === day
                      ? "今日搭配"
                      : `${humanDate(outfit.date).split("星期")[0]}搭配`}
                  </h2>
                  <p>
                    {lastQuery
                      ? `${source === "shuai" ? "AI 助手" : "本地穿搭建议"} · ${lastQuery}`
                      : "从你的衣橱挑选 · 示例单品可编辑"}
                  </p>
                </div>
                <button
                  className="button secondary"
                  onClick={() => {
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
                    {outfit.forecastAvailable && (
                      <span>
                        行程最低体感 {Math.round(outfit.temperature)}° 左右
                      </span>
                    )}
                    {outfit.rain && <span>有降水时段</span>}
                    {!outfit.forecastAvailable && (
                      <span>此日期的预报暂不可用</span>
                    )}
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
                      {data.preferences.shopping && (
                        <button
                          className="text-button"
                          onClick={() => {
                            setShopOpen(true);
                            setShopDismissed(false);
                          }}
                        >
                          查看平台搜索 <ArrowRight size={14} />
                        </button>
                      )}
                    </p>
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
                      className="button secondary"
                      onClick={() => setOverlay({ kind: "try-on" })}
                      disabled={!outfit.items.length}
                    >
                      <ScanLine size={17} /> 看上身效果
                    </button>
                    <button
                      className="button primary"
                      disabled={outfit.date !== day || !outfit.items.length}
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

            {isShoppingVisible && (
              <section className="shopping-strip" aria-label="补充单品">
                <div className="section-heading">
                  <div>
                    <h2>补充单品</h2>
                    <p>
                      按「{keyword}」
                      {intent.budget ? ` · 预算 ¥${intent.budget}` : ""}
                      查看平台搜索，价格以商品页面为准。
                    </p>
                  </div>
                  <button
                    className="icon-button"
                    aria-label="收起购物搜索"
                    onClick={() => setShopDismissed(true)}
                  >
                    <X size={19} />
                  </button>
                </div>
                <div className="market-buttons">
                  {shoppingPlatforms.map((market) => (
                    <div className="market-row" key={market}>
                      <a
                        href={searchProducts(market, keyword, intent.budget)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {market}
                        <ArrowUpRight size={16} />
                      </a>
                      <button
                        className="icon-button"
                        title="收藏搜索"
                        aria-label={`收藏${market}搜索`}
                        onClick={() =>
                          saveWish({
                            id: crypto.randomUUID(),
                            name: keyword,
                            category: outfit.missing[0] ?? "鞋履",
                            market,
                            url: searchProducts(market, keyword, intent.budget),
                            isSearch: true,
                          })
                        }
                      >
                        <Heart size={17} />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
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
              <button
                className="button primary"
                onClick={() => setOverlay({ kind: "garment" })}
              >
                <Plus size={18} /> 添加单品
              </button>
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
                          {item.available ? "" : " · 暂不可穿"}
                        </small>
                        <strong>{item.name}</strong>
                      </span>
                    </button>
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

        {screen === "schedule" && (
          <div className="main-content secondary-page">
            <div className="page-heading">
              <div>
                <h1>日程计划</h1>
                <p>把出门时间和场合交给衣境，搭配会跟着行程调整。</p>
              </div>
              <button
                className="button primary"
                onClick={() => setOverlay({ kind: "plan" })}
              >
                <Plus size={18} /> 新增行程
              </button>
            </div>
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
                <p>保存心动单品，买到后加入自己的衣橱。</p>
              </div>
              <button
                className="button primary"
                onClick={() => setOverlay({ kind: "wish" })}
              >
                <Link2 size={18} /> 导入商品链接
              </button>
            </div>
            {data.wishes.length ? (
              <div className="wish-grid">
                {data.wishes.map((item) => (
                  <WishCard
                    key={item.id}
                    item={item}
                    onCompare={() => setOverlay({ kind: "compare", item })}
                    onRemove={() =>
                      setData((previous) => ({
                        ...previous,
                        wishes: previous.wishes.filter(
                          (wish) => wish.id !== item.id,
                        ),
                      }))
                    }
                    onOwned={() => {
                      setData((previous) => ({
                        ...previous,
                        wardrobe: [
                          ...previous.wardrobe,
                          {
                            id: crypto.randomUUID(),
                            name: item.name,
                            category: item.category,
                            color: "未标注",
                            warmth: 2,
                            style: "简约",
                            image: item.image,
                            available: true,
                          },
                        ],
                        wishes: previous.wishes.filter(
                          (wish) => wish.id !== item.id,
                        ),
                      }));
                      setToast("已加入我的衣橱");
                    }}
                  />
                ))}
              </div>
            ) : (
              <EmptyState icon={<Heart size={31} />} title="还没有待购商品">
                <p>可导入商品链接，或从穿搭缺口收藏平台搜索。</p>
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
                <h2>缺口购物建议</h2>
                <p>衣橱有缺口时显示购物平台搜索。</p>
              </div>
              <button
                className="switch"
                type="button"
                role="switch"
                aria-label="缺口购物建议"
                aria-checked={data.preferences.shopping}
                onClick={() =>
                  setData((previous) => ({
                    ...previous,
                    preferences: {
                      ...previous.preferences,
                      shopping: !previous.preferences.shopping,
                    },
                  }))
                }
              >
                <span />
              </button>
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
            aria-current={screen === id ? "page" : undefined}
          >
            <Icon size={20} strokeWidth={1.65} />
            <span>{label}</span>
          </a>
        ))}
      </nav>

      {overlay?.kind === "garment" && (
        <GarmentEditor
          item={overlay.item}
          onClose={close}
          onSave={(item) => {
            setData((previous) => ({
              ...previous,
              wardrobe: put(previous.wardrobe, item),
            }));
            close();
            setToast("单品已保存");
          }}
          onDelete={(id) => {
            setData((previous) => ({
              ...previous,
              wardrobe: previous.wardrobe.filter((item) => item.id !== id),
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
      {overlay?.kind === "try-on" && (
        <TryOnEditor
          key={outfit.items.map((item) => item.id).join("-")}
          items={outfit.items}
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
      {overlay?.kind === "compare" && (
        <Dialog title="搭配对比" onClose={close}>
          <div className="compare-grid">
            <section>
              <h3>现有衣橱</h3>
              {outfit.items.map((item) => (
                <p key={item.id}>{item.name}</p>
              ))}
            </section>
            <section>
              <h3>加入待购单品</h3>
              {outfit.items
                .filter((item) => item.category !== overlay.item.category)
                .map((item) => (
                  <p key={item.id}>{item.name}</p>
                ))}
              <p className="compare-accent">{overlay.item.name}</p>
            </section>
          </div>
          <p className="form-note">
            {outfit.items.some(
              (item) => item.category === overlay.item.category,
            )
              ? "这件可以替换当前搭配中的同类单品。"
              : "这件会补进当前搭配。"}{" "}
            面料和防护属性请在商品页确认。
          </p>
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

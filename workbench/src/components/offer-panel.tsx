"use client";

import "./offers.css";
import { liveCommand } from "@/lib/live-query";
import { useLiveProducts } from "./use-live-products";
import { Globe } from "lucide-react";
import { ProductSketch } from "./product-sketch";
import { canFit } from "@/lib/wish-fitting";
import {
  useState,
  useEffect,
  useRef,
  useImperativeHandle,
  type Ref,
} from "react";
import type { Tracker, Control, Study } from "./shop-study";
import { productDestination, productKey, sameProduct } from "@/lib/product-key";
import { outfitKey } from "@/lib/shop-planner";
import { ChatTurn } from "./chat-turn";
import { ArrowUp, ChevronLeft, RefreshCw, Sparkles } from "lucide-react";
import { ShopSearch } from "./shop-search";
import { ProductPhoto, ProductNumber } from "./ui";
import { useQuotes } from "./use-quotes";
import { ArrowUpRight, X, ShoppingBag, Check, Copy } from "lucide-react";
import {
  categories,
  allMarkets,
  type Market,
  type Category,
  type Garment,
  type Outfit,
  type Wish,
} from "@/lib/weatherfit";
import {
  fits,
  kinds,
  offerCategory,
  estimatedWarmth,
  isExample,
  offerReason,
  productUrl,
  rankOffers,
  toOffer,
  type Quote,
  type Offer,
  trialLooks,
  type ShopRequest,
} from "@/lib/shopping";

export const batchCommand =
  /^(换一批|再来一批|刷新|换一组|更多商品|看看别的)[。！!？?]?$/;
export type OfferActions = {
  more: () => void;
  live: () => void;
  summary?: string;
};
const money = (price: number) =>
  "¥" + (Number.isInteger(price) ? price : price.toFixed(2));

interface Props {
  request: ShopRequest;
  actions: Ref<OfferActions>;
  onDescribe: (message: string) => void;
  submitted: number;
  planning: boolean;
  stopPlanning: () => void;
  refreshSources: () => void;
  control?: Control;
  track: Tracker;
  origin?: Study;
  reuse: (item: Garment) => void;
  compare: (wish: Wish) => void;
  selectColor: (color: string) => void;
  share: (group: Garment[], category?: Category) => void;
  skipped: string[];
  setSkipped: (ids: string[]) => void;
  change: (r: ShopRequest) => void;
  outfit: Outfit;
  owned: Garment[];
  wishes: Wish[];
  pins: string[];
  gap?: Category;
  notes: string;
  save: (w: Wish, fit?: boolean) => void;
  advise: (w: Wish) => void;
  saveOriginal: () => void;
  dismiss: () => void;
  notice: (s: string) => void;
}
export function OfferPanel({
  request: request,
  actions,
  onDescribe,
  submitted,
  planning,
  stopPlanning,
  refreshSources,
  control,
  track,
  origin,
  reuse,
  compare,
  selectColor,
  share,
  skipped,
  setSkipped,
  change,
  outfit,
  owned,
  wishes,
  pins,
  gap,
  notes: savedNotes,
  save,
  advise,
  saveOriginal,
  dismiss,
  notice,
}: Props) {
  const base = outfitKey(outfit);
  const brief = request.brief?.base === base ? request.brief : undefined;
  const r = { ...request, brief };
  const notes = brief ? brief.message + " " + savedNotes : savedNotes;
  const category = offerCategory(r, gap);
  const [question, setQuestion] = useState("");
  const clicked = useRef<HTMLButtonElement | null>(null);
  const preview = useRef<HTMLDivElement | null>(null);
  const [batch, setBatch] = useState<{ key: string; history: string[][] }>();
  const pinned = outfit.items.some(
    (g) => g.category === category && pins.includes(g.id),
  );
  const locked = pinned && !(r.direct && r.kind);
  const automatic = !r.open;
  const needsLicense = automatic || origin?.group === "B";
  const searchOnly = origin?.group === "A" || control?.disabled;
  const waiting = !control;
  const canSearch =
    !!control &&
    !control.liveDisabled &&
    !needsLicense &&
    !searchOnly &&
    !locked &&
    !r.blocked &&
    !r.strict &&
    r.budget !== 0;
  const live = useLiveProducts(r, category, submitted, canSearch);
  const online = live.data?.status === "ok" ? live.data : undefined;
  const [liveBatch, setLiveBatch] = useState<typeof batch>();
  const batchKey = JSON.stringify([
    online?.checked,
    base,
    category,
    pins,
    r,
    notes,
    origin?.group,
    control?.disabled,
  ]);
  const pages = online ? liveBatch : batch;
  const history = pages?.key === batchKey ? pages.history : [];
  const seen = new Set(history.flat());
  const unseen = (o: Offer) => !seen.has(productKey(productUrl(o)));
  const moveTo = (
    node: HTMLElement | null,
    block: ScrollLogicalPosition = "start",
  ) => {
    node?.scrollIntoView({
      block,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  };
  function clearTrial() {
    setTrial("");
    setChoice(0);
    selectColor("");
    setReporting("");
  }
  function refresh() {
    clearTrial();
    refreshSources();
    retry();
    notice("已请求重新核对商品来源");
  }
  function resetPage() {
    clearTrial();
    setBatch(undefined);
    setLiveBatch(undefined);
  }
  function searchLive() {
    if (!canSearch) {
      notice(
        waiting
          ? "正在读取商品来源，请稍后再试"
          : "当前条件暂不能实时搜索，请检查筛选或换个平台",
      );
      return;
    }
    if (live.loading) return;
    clearTrial();
    setLiveBatch(undefined);
    live.select(true);
  }
  function submit(message: string) {
    if (!message.trim()) return;
    if (liveCommand.test(message.trim())) {
      searchLive();
      setQuestion("");
      return;
    }
    if (batchCommand.test(message.trim())) {
      if (live.loading) {
        notice("正在联网查款，请稍等");
        return;
      }
      if (!waiting && !loading && more && offers.length) turnPage(1);
      else
        notice(
          loading || waiting
            ? "正在挑选，请稍等"
            : "这些条件下已没有更多款式，可调整筛选",
        );
      setQuestion("");
      return;
    }
    resetPage();
    onDescribe(message.trim());
    setQuestion("");
  }
  const [trial, setTrial] = useState("");

  const set = (patch: Partial<ShopRequest>) => {
    live.select(false);
    if (
      (patch.category && r.kind === "其他单品") ||
      (patch.budget !== undefined && r.strictReason?.includes("预算"))
    )
      patch = { ...patch, strict: false, strictReason: "" };
    if (planning) stopPlanning();
    const resetBrief =
      patch.category !== undefined ||
      patch.kind !== undefined ||
      patch.fit !== undefined ||
      patch.color !== undefined ||
      patch.avoid !== undefined;
    change({ ...r, ...patch, brief: resetBrief ? undefined : brief });
    resetPage();
  };
  const [choice, setChoice] = useState(0);
  const [reporting, setReporting] = useState("");
  const [reported, setReported] = useState<string[]>([]);
  const ranked =
    online || live.loading || locked || searchOnly || waiting
      ? []
      : rankOffers(r, category, outfit, owned, notes, pins)
          .filter(
            (o) =>
              !skipped.includes(o.id) &&
              !reported.includes(o.id) &&
              !control?.blocked.includes(o.id),
          )
          .filter(
            (o) =>
              !needsLicense ||
              (control?.approved.includes(o.id) &&
                trialLooks(outfit, category, pins, o).length > 0),
          )
          .filter(unseen);
  const { rows, loading, retry, checked, failed } = useQuotes(
    ranked.map((o) => o.id),
    needsLicense,
    r.budget,
    3,
  );
  const over = rows.filter((q) => q.price > (r.budget ?? Infinity));
  const jdCandidates = ranked.flatMap((o) => {
    const q = rows.find((q) => q.id === o.id);
    return q &&
      q.price <= (r.budget ?? Infinity) &&
      (!needsLicense || q.source === "licensed")
      ? [
          {
            ...o,
            ...q,
            images: q.imageUse === "none" ? [] : (q.images ?? o.images),
          },
        ]
      : [];
  });
  const extras =
    needsLicense ||
    searchOnly ||
    waiting ||
    locked ||
    r.blocked ||
    r.strict ||
    !r.open
      ? []
      : (online?.items ?? control?.brands ?? []).filter(
          (p) =>
            !(
              control?.brandsDisabled &&
              (p.market === "H&M" || p.market === "ZARA")
            ) &&
            !skipped.includes(p.id) &&
            !reported.includes(p.id) &&
            !control?.blocked.includes(p.id),
        );
  const other = rankOffers(
    r,
    category,
    outfit,
    owned,
    notes,
    pins,
    extras.map(toOffer).filter(unseen),
  ).flatMap((o) => {
    const item = extras.find((x) => x.id === o.id);
    if (!item || item.price > (r.budget ?? Infinity)) return [];
    return [
      {
        ...o,
        ...item,
        images: online && !control?.publicImages ? [] : o.images,
        source: item.id.startsWith("partner-")
          ? ("licensed" as const)
          : ("public" as const),
      },
    ];
  });
  // Start with merchant pages that visitors can open without an account.
  const catalogIds = new Set(control?.brands?.map((o) => o.id));
  const exactColor = (o: Offer) =>
    !!r.color && (o.color === r.color || o.color === r.color + "色");
  const candidates: (Offer & Quote)[] = [
    ...other.slice(0, 1),
    ...jdCandidates.slice(0, 1),
    ...other.slice(1),
    ...jdCandidates.slice(1),
  ].sort(
    (a, b) =>
      (online
        ? Number(catalogIds.has(a.id)) - Number(catalogIds.has(b.id))
        : 0) ||
      Number(!!b.images.length) - Number(!!a.images.length) ||
      (online ? Number(exactColor(b)) - Number(exactColor(a)) : 0),
  );
  // Prefer variety, then fill spare slots without ever repeating a product.
  const offers: typeof candidates = [];
  for (const diverse of [true, false]) {
    for (const o of candidates) {
      if (offers.length === 3) break;
      if (
        offers.some(
          (prev) =>
            sameProduct(productUrl(prev), productUrl(o)) ||
            (diverse &&
              prev.kind === o.kind &&
              prev.fit === o.fit &&
              (online && r.color
                ? prev.market === o.market
                : prev.color === o.color)),
        )
      )
        continue;
      offers.push(o);
    }
  }
  const keys = offers.map((o) => productKey(productUrl(o)));
  const more =
    (!failed && ranked.some((o) => !checked.includes(o.id))) ||
    candidates.some((o) => !keys.includes(productKey(productUrl(o))));
  function turnPage(direction: number) {
    clearTrial();
    if (planning) stopPlanning();
    const next = direction > 0 ? [...history, keys] : history.slice(0, -1);
    (online ? setLiveBatch : setBatch)({ key: batchKey, history: next });
  }
  const selected = offers.find((o) => o.id === trial);
  useEffect(() => {
    setTrial("");
    setChoice(0);
    setReporting("");
  }, [batchKey]);
  const old = outfit.items.find((o) => o.category === category);
  const combinations = selected
    ? trialLooks(outfit, category, pins, selected)
    : [];
  const group = combinations[choice] ?? combinations[0];
  const example = !!group?.some(isExample);
  const inList = wishes.find(
    (w) => !w.isSearch && offers.some((o) => sameProduct(w.url, productUrl(o))),
  );
  const active = selected ?? offers[0];
  const similar = active
    ? owned.find(
        (g) =>
          g.category === category &&
          !isExample(g) &&
          (g.name.includes(active.kind) ||
            (active.color && g.color === active.color)) &&
          outfit.options.some((list) => list.some((x) => x.id === g.id)),
      )
    : undefined;
  function makeWish(o: (typeof candidates)[number], chosen = false): Wish {
    const items =
      o.id === trial ? group : trialLooks(outfit, category, pins, o)[0];
    const sample = items?.some(isExample);
    return {
      id: crypto.randomUUID(),
      url: productUrl(o),
      category,
      name: o.name,
      image: o.images[0],
      market: o.market ?? "京东",
      externalId: o.url ? o.id : undefined,
      live: online ? true : undefined,
      price: o.price,
      color: o.color,
      checked: o.checked,
      chosen,
      origin: sample ? undefined : origin,
      trial: items?.map((g) => g.name),
      trialIds: items?.map((g) => g.id),
      companions: outfit.items.map((g) => g.name),
      warmth: estimatedWarmth(o),
      sizeLabel: o.name.split("·")[1] ?? "",
      style: /西装|衬衫|西裤|皮鞋/.test(o.kind) ? "正式" : "简约",
    };
  }
  function keep(o: (typeof candidates)[number], chosen = false, fit = false) {
    const wish = makeWish(o, chosen);
    if (
      wish.origin &&
      (chosen || !wishes.some((w) => sameProduct(w.url, wish.url)))
    )
      track(chosen ? "decide_new" : "wish", o.id);
    save(wish, fit);
  }
  useEffect(() => {
    if (waiting || loading || locked || planning || origin?.group === "A")
      return;
    if (offers.length) track("show", "", offers.length);
    else
      track(
        "fail",
        "",
        0,
        r.strict
          ? "conditions"
          : searchOnly
            ? "disabled"
            : over.length
              ? "budget"
              : ranked.length
                ? "unavailable"
                : "no_match",
      );
  }, [
    waiting,
    planning,
    loading,
    locked,
    origin?.session,
    offers.length,
    history.length,
    searchOnly,
    r.strict,
    over.length,
    ranked.length,
  ]);
  async function report(id: string) {
    setReporting("");
    setReported((prev) => [...prev, id]);
    setSkipped([...skipped, id]);
    try {
      const result = await fetch("/api/workbench/shop-control", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "report", product: id }),
      });
      if (!result.ok) throw Error();
      notice("已暂停展示该商品，等待复核");
    } catch {
      notice("本次已隐藏，反馈未送达，可稍后重试");
    }
  }
  const fallback =
    !r.market && other.length > 0 && !jdCandidates.length && ranked.length > 0;
  const brandNames = [...new Set(other.map((o) => o.market))];
  const sourceMarkets = [
    ...new Set(
      [...(online?.items ?? []), ...(control?.brands ?? [])]
        .filter(
          (p) => p.category === category && !control?.blocked.includes(p.id),
        )
        .map((p) => p.market),
    ),
  ];
  const availableMarkets = searchOnly
    ? []
    : [
        ...sourceMarkets.filter((m) => m !== "京东"),
        ...(category === "配饰" && !sourceMarkets.includes("京东")
          ? []
          : ["京东" as const]),
      ];
  const searchMarkets = allMarkets.filter((m) => !availableMarkets.includes(m));
  const responding = !!(r.direct || brief);
  const filters = (
    <div className="offer-customize">
      {responding && <h3>调整筛选</h3>}
      <div className="offer-filters">
        <label>
          单品
          <select
            value={category}
            onChange={(e) =>
              set({ category: e.target.value as Category, kind: "" })
            }
          >
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        {category === "外套" && (
          <label>
            款式
            <select
              value={r.kind || "不限"}
              onChange={(e) =>
                set({ kind: e.target.value === "不限" ? "" : e.target.value })
              }
            >
              {[...new Set([...kinds, ...(r.kind ? [r.kind] : [])])].map(
                (k) => (
                  <option key={k}>{k}</option>
                ),
              )}
            </select>
          </label>
        )}
        <label>
          购物平台
          <select
            aria-label="购物平台"
            value={r.market ?? ""}
            onChange={(e) =>
              set({
                market: (e.target.value || undefined) as Market | undefined,
                skipMarket: undefined,
              })
            }
          >
            <option value="">自动选择</option>
            <optgroup label="站内可选款">
              {availableMarkets.map((m) => (
                <option key={m} value={m}>
                  {m}
                  {m === "京东" ? " · 可搜编号" : ""}
                </option>
              ))}
            </optgroup>
            {!!searchMarkets.length && (
              <optgroup label="去平台搜索">
                {searchMarkets.map((m) => (
                  <option key={m} value={m}>
                    {m} · 搜索
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
        <label>
          款别
          <select
            value={r.fit || "不限"}
            onChange={(e) =>
              set({ fit: e.target.value === "不限" ? "" : e.target.value })
            }
          >
            {fits.map((f) => (
              <option value={f} key={f}>
                {f === "不限" ? f : f + "款"}
              </option>
            ))}
          </select>
        </label>
        <label>
          预算上限（元）
          <input
            inputMode="decimal"
            placeholder="不限"
            type="number"
            step="0.01"
            min={0}
            max={99999}
            value={r.budget ?? ""}
            onChange={(e) =>
              set({
                budget:
                  e.target.value === ""
                    ? undefined
                    : Math.max(0, Number(e.target.value)),
              })
            }
          />
        </label>
      </div>
      <div className="choice-row">
        {r.color && (
          <button
            className="choice selected"
            onClick={() => set({ color: "" })}
          >
            {r.color}色 ×
          </button>
        )}
        {r.kind && category !== "外套" && (
          <button className="choice selected" onClick={() => set({ kind: "" })}>
            {r.kind} ×
          </button>
        )}
        {r.market && (
          <button
            className="choice selected"
            onClick={() => set({ market: undefined, skipMarket: undefined })}
          >
            只看{r.market} ×
          </button>
        )}
        {r.strict &&
          !r.strictReason?.includes("预算") &&
          r.kind !== "其他单品" && (
            <button
              className="choice"
              onClick={() => set({ strict: false, strictReason: "" })}
            >
              放宽条件，自行核对规格和配送
            </button>
          )}
      </div>
      {r.skipMarket && (
        <div>
          <button
            className="choice selected"
            onClick={() => set({ skipMarket: undefined })}
          >
            已排除{r.skipMarket} ×
          </button>
        </div>
      )}
      {r.avoid.length > 0 && (
        <p className="offer-note">
          已避开 {r.avoid.join("、")}　
          <button className="text-button" onClick={() => set({ avoid: [] })}>
            取消排除
          </button>
        </p>
      )}
      {!waiting && !loading && !r.market && !!other.length && (
        <div className="source-switch" data-fallback={fallback}>
          <span>
            {fallback
              ? r.skipMarket
                ? "已切换商品来源"
                : "京东暂无合适报价，已切换来源"
              : online
                ? "按平台查看"
                : "按品牌查看"}
          </span>
          {brandNames.map((m) => (
            <button
              className="text-button"
              key={m}
              onClick={() => set({ market: m, skipMarket: undefined })}
            >
              看{m}款式 <ArrowUpRight size={14} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
  const label =
    (r.fit ? r.fit + "款" : "") +
    (r.color ? r.color + "色" : "") +
    (r.kind === "针织衫" && /毛衣/.test(r.direct || brief?.message || "")
      ? "毛衣"
      : r.kind || category);
  const prices = offers.map((o) => o.price);
  const low = Math.min(...prices),
    high = Math.max(...prices);
  const range = low === high ? money(low) : money(low) + "–" + money(high);
  const pendingOffers = waiting || loading || live.loading;
  const liveCount = online ? seen.size + candidates.length : 0;
  const intro = locked
    ? "已锁定这件单品，请先解锁或改选其他类别。"
    : online && offers.length
      ? "联网找到 " + liveCount + " 款" + label + "，这批参考价 " + range + "。"
      : offers.length
        ? (live.data ? "目录里找到 " : "找到 ") +
          offers.length +
          " 款" +
          label +
          "，参考价 " +
          range +
          "。"
        : r.strict
          ? (r.strictReason || "指定条件还需要核实") +
            "，暂时无法推荐具体商品。"
          : searchOnly
            ? "现在只能提供平台搜索链接，你可以直接搜索" + label + "。"
            : failed
              ? "暂时无法核对" + label + "的报价，可以重试或去平台搜索。"
              : history.length
                ? "这批没有更多符合条件的" + label + "了，可以回看上一批。"
                : "暂时没有找到" +
                  (r.market ? r.market + "上" : "") +
                  (r.budget !== undefined
                    ? "¥" + r.budget + " 以内的"
                    : "符合条件的") +
                  label +
                  "。可以调整筛选，或直接去平台搜索。";
  const search = !locked && (
    <ShopSearch
      request={r}
      category={category}
      outfit={brief ? { ...outfit, occasion: brief.plan.occasion } : outfit}
      notes={notes}
      save={save}
      notice={notice}
      track={() => track("search")}
      expanded={!pendingOffers && !offers.length}
    />
  );
  useImperativeHandle(actions, () => ({
    more: () => submit("换一批"),
    live: searchLive,
    summary: r.direct
      ? pendingOffers
        ? "商品查询已中断。"
        : intro
      : undefined,
  }));
  return (
    <section
      className="shopping-strip offers"
      aria-label={r.direct ? "商品推荐" : "衣橱加一件"}
      data-direct={!!r.direct}
      data-source={online ? "live" : "catalog"}
    >
      <div className="section-heading">
        <div>
          <h2>{r.direct ? "商品推荐" : "衣橱加一件"}</h2>
          {!responding && (
            <p>
              {old ? "试搭时替换" + old.name : "为这套搭配挑一件" + category}
            </p>
          )}
        </div>
        <button
          className="icon-button"
          aria-label="关闭购物建议"
          onClick={() => {
            track("dismiss");
            dismiss();
          }}
        >
          <X size={18} />
        </button>
      </div>
      {!r.direct && !outfit.items.length && (
        <p className="offer-note">
          还没有可搭配的衣物。可以先选商品，把自己的衣服加入衣橱后再试搭。
        </p>
      )}
      <div className="shopping-assistant">
        {!r.direct && (
          <form
            className="shopping-prompt"
            onSubmit={(event) => {
              event.preventDefault();
              if (window.matchMedia("(pointer: coarse)").matches)
                event.currentTarget.querySelector("input")?.blur();
              submit(question);
            }}
          >
            <Sparkles size={18} />
            <input
              aria-label="描述加一件的穿搭需求"
              maxLength={500}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder={
                brief
                  ? "继续补充，比如预算改成 200 元"
                  : "想去哪儿，想加一件什么？"
              }
              enterKeyHint="send"
            />
            <button
              type="submit"
              className="button primary"
              disabled={!question.trim()}
              aria-label="推荐搭配"
            >
              <span>推荐搭配</span>
              <ArrowUp size={17} />
            </button>
          </form>
        )}
        {r.direct ? (
          <div className="shopping-plan">
            <ChatTurn
              key={submitted || r.direct}
              submitted={submitted}
              question={r.direct}
              thinking={pendingOffers}
              source="商品推荐"
              answer={intro}
            />
          </div>
        ) : brief ? (
          <div className="shopping-plan">
            <ChatTurn
              key={submitted || brief.message}
              submitted={submitted}
              question={brief.message}
              thinking={(!online && planning) || live.loading}
              stop={live.loading ? () => live.select(false) : stopPlanning}
              source={
                online
                  ? "实时商品搜索"
                  : brief.source === "shuai"
                    ? "AI 搭配建议"
                    : "本地搭配建议"
              }
              answer={online ? intro : brief.plan.reason + " " + brief.plan.tip}
            />
          </div>
        ) : (
          <div className="shop-prompts">
            {[
              "通勤外套，300 元内",
              "约会想穿得温柔些",
              "周末出游，想找双鞋",
            ].map((label) => (
              <button key={label} onClick={() => submit(label)}>
                {label}
              </button>
            ))}
          </div>
        )}
        {!responding && (
          <small>AI 仅参考本次需求、单品标签与天气，不上传照片。</small>
        )}
      </div>
      {!responding && filters}
      {canSearch && (
        <div className="live-search" data-active={live.active}>
          <span role="status">
            {live.loading ? (
              "正在联网核对商品…"
            ) : online ? (
              <>
                <strong>联网结果</strong> ·{" "}
                {new Date(online.checked).toLocaleTimeString("zh-CN", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}{" "}
                核实 ·{" "}
                {[...new Set(online.items.map((o) => o.market))].join("、")}{" "}
                {online.message}
              </>
            ) : live.data ? (
              live.data.message + (offers.length ? " 下方为目录推荐。" : "")
            ) : (
              "当前为目录推荐"
            )}
          </span>
          {live.data && (
            <button className="text-button" onClick={() => live.select(false)}>
              返回目录
            </button>
          )}
          {live.loading ? (
            <button className="text-button" onClick={() => live.select(false)}>
              取消搜索
            </button>
          ) : (
            <button className="button secondary" onClick={searchLive}>
              <Globe size={15} />
              {live.active ? "重新搜索" : "实时搜索"}
            </button>
          )}
        </div>
      )}
      {!live.loading &&
        !locked &&
        !searchOnly &&
        !r.strict &&
        (!r.market || availableMarkets.includes(r.market)) && (
          <div className="batch-controls">
            <span role="status">
              {waiting || loading
                ? "正在选款"
                : offers.length
                  ? "第 " +
                    (history.length + 1) +
                    " 批 · " +
                    offers.length +
                    " 款" +
                    (!more ? " · 已看完" : "")
                  : history.length
                    ? "已看完当前条件下的款式"
                    : "暂无匹配商品"}
            </span>
            {history.length > 0 && (
              <button className="text-button" onClick={() => turnPage(-1)}>
                <ChevronLeft size={15} />
                上一批
              </button>
            )}
            {!more && !loading && !waiting && history.length === 0 ? (
              online ? null : (
                <button className="button secondary" onClick={refresh}>
                  <RefreshCw size={15} />
                  刷新来源
                </button>
              )
            ) : offers.length > 0 && !more && !loading && history.length > 0 ? (
              <button className="button secondary" onClick={resetPage}>
                回到第一批
              </button>
            ) : (
              <button
                className="button secondary"
                title="刷新商品推荐"
                onClick={() => turnPage(1)}
                disabled={loading || waiting || !more || !offers.length}
              >
                <RefreshCw size={15} className={loading ? "spin" : ""} />
                换一批
              </button>
            )}
          </div>
        )}
      {failed && offers.length > 0 && (
        <p className="offer-note">
          部分报价暂时无法核对，先看其他来源。
          <button className="text-button" onClick={retry}>
            重新核对
          </button>
        </p>
      )}
      {pendingOffers ? (
        r.direct ? null : (
          <p role="status">正在核对商品和参考价…</p>
        )
      ) : offers.length === 0 ? (
        r.direct ? null : (
          <p role="status">
            {locked
              ? "已锁定这件单品，请先解锁或改选其他类别。"
              : searchOnly
                ? "可按已有搭配去平台搜索，也可以直接保存原方案。"
                : failed
                  ? "暂时连不上报价服务。可重新核对或复制搜索词。"
                  : r.market && searchMarkets.includes(r.market) && !r.strict
                    ? r.market +
                      " 目前仅支持站外搜索。可复制关键词，或切回自动选择查看其他来源。"
                    : r.strict
                      ? (r.strictReason || "无法确认指定规格、属性或到货条件") +
                        "，暂不推荐。"
                      : "当前没有可核对的商品。可调整条件，或用下方关键词去平台搜索。"}
            {!locked && history.length > 0 && ranked.length > 0 && (
              <button className="text-button" onClick={retry}>
                重新核对
              </button>
            )}
          </p>
        )
      ) : (
        <>
          <div className="offer-cards" key={batchKey + history.length}>
            {offers.map((o) => {
              const url = productUrl(o);
              const saved = wishes.some((w) => sameProduct(w.url, url));
              return (
                <article key={o.id} className={o.id === trial ? "active" : ""}>
                  <div className="offer-line">
                    <small>
                      {o.market ?? "京东"} ·{" "}
                      {o.fit === "通用" ? "男女同款" : o.fit + "款"}
                      {o.color ? " · " + o.color : ""}
                    </small>
                    <button
                      className="icon-button"
                      aria-label={"不再看" + o.name}
                      onClick={() => {
                        track("hide", o.id);
                        setSkipped([...skipped, o.id]);
                      }}
                    >
                      <X size={14} />
                    </button>
                  </div>
                  {(o.images.length > 0 || o.url) && (
                    <ProductPhoto
                      name={o.name}
                      images={o.images}
                      fallback={
                        o.url ? (
                          <a
                            href={productDestination(url)}
                            target="_blank"
                            rel="noreferrer"
                            className="brand-product"
                            onClick={() => track("open", o.id)}
                          >
                            <ProductSketch item={o} />
                            <small>
                              款式示意 · 查看原图 <ArrowUpRight size={14} />
                            </small>
                          </a>
                        ) : undefined
                      }
                    />
                  )}
                  {(o.ad || o.commission) && (
                    <strong className="ad-label">
                      广告
                      {o.commission
                        ? " · 通过此链接购买，衣境可能获得佣金"
                        : ""}
                    </strong>
                  )}
                  <h3>{o.name}</h3>
                  <p className="product-summary">
                    {o.url &&
                    o.variant &&
                    !o.variant.includes("规格请在店内核对")
                      ? o.variant
                      : o.shop}
                  </p>
                  <div className="product-main">
                    <div className="offer-price">
                      {money(o.price)}{" "}
                      <small>
                        {o.snapshot ? "离线记录" : "参考价"} ·{" "}
                        {online
                          ? new Date(o.checked).toLocaleTimeString("zh-CN", {
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : new Date(o.checked).toLocaleDateString("zh-CN")}
                      </small>
                    </div>
                    <div className="offer-line product-visit">
                      <a
                        className="text-button"
                        target="_blank"
                        rel="noreferrer"
                        href={productDestination(url)}
                        onClick={() => track("open", o.id)}
                      >
                        {o.url ? "去" + o.market + "看商品" : "去京东看商品"}{" "}
                        <ArrowUpRight size={15} />
                      </a>
                      <button
                        className="icon-button"
                        title="复制商品链接"
                        aria-label={"复制链接 " + o.name}
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(
                              productDestination(url),
                            );
                            notice("商品链接已复制");
                          } catch {
                            notice("请长按商品链接复制");
                          }
                        }}
                      >
                        <Copy size={15} />
                      </button>
                    </div>
                  </div>
                  <div className="product-actions">
                    <button
                      className="choice"
                      disabled={pinned}
                      aria-pressed={o.id === trial}
                      aria-label={
                        o.id === trial ? "收起试搭" : "用我的衣服试搭"
                      }
                      onClick={(event) => {
                        if (planning) stopPlanning();
                        clicked.current = event.currentTarget;
                        setChoice(0);
                        selectColor(o.id === trial ? "" : o.color);
                        if (o.id !== trial) track("trial", o.id);
                        setTrial(o.id === trial ? "" : o.id);
                        if (o.id !== trial)
                          requestAnimationFrame(() => {
                            const box =
                              preview.current?.getBoundingClientRect();
                            if (
                              box &&
                              (box.top < 0 ||
                                box.bottom > window.innerHeight - 70)
                            )
                              moveTo(preview.current, "center");
                          });
                      }}
                    >
                      {pinned
                        ? "解锁" + category + "后可试搭"
                        : o.id === trial
                          ? "收起试搭"
                          : "用我的衣服试搭"}
                    </button>
                    <button
                      className="button secondary"
                      disabled={saved}
                      onClick={() => keep(o)}
                    >
                      {saved ? <Check size={16} /> : <ShoppingBag size={16} />}
                      {saved ? "已存入待购" : "存入待购"}
                    </button>
                  </div>
                  <details className="offer-facts">
                    <summary>店铺、规格与配送</summary>
                    <p>{offerReason(o)}</p>
                    <p>店铺　{o.shop || "请在商品页确认"}</p>
                    <p>
                      规格　
                      {o.variant ||
                        [o.color, o.name.split("·")[1]]
                          .filter(Boolean)
                          .join(" ") ||
                        "未锁定"}
                    </p>
                    <p>{o.stock || "尺码库存待确认"}</p>
                    <p>{o.delivery || "运费与到货时间待确认"}</p>
                    <p>{o.priceNote || "商品页参考价，不代表结算价"}</p>
                    <p>
                      {o.snapshot ? "记录于 " : "核验于 "}
                      {o.snapshot
                        ? o.checked
                        : new Date(o.checked).toLocaleString("zh-CN")}
                    </p>
                    <p>
                      {o.source === "licensed"
                        ? "授权商品"
                        : "公开商品页 · 仅供查款参考"}
                    </p>
                    {reporting === o.id ? (
                      <p>
                        商品与链接不符？{" "}
                        <button
                          className="text-button"
                          onClick={() => report(o.id)}
                        >
                          确认反馈
                        </button>
                        　
                        <button
                          className="text-button"
                          onClick={() => setReporting("")}
                        >
                          取消
                        </button>
                      </p>
                    ) : (
                      <button
                        className="text-button"
                        onClick={() => setReporting(o.id)}
                      >
                        反馈错链或错款
                      </button>
                    )}
                  </details>
                  {o.url ? (
                    <div className="product-number">
                      <button
                        className="text-button"
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(o.sku);
                            notice("已复制商品货号");
                          } catch {
                            notice("请选中货号复制");
                          }
                        }}
                      >
                        复制货号
                      </button>
                      <code>{o.sku}</code>
                      <div>以原店当前款色和价格为准</div>
                    </div>
                  ) : (
                    <ProductNumber
                      sku={o.sku}
                      shop={o.shop}
                      variant={o.variant}
                    />
                  )}
                  <div className="offer-fit-links">
                    {canFit(category) && (
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => keep(o, false, true)}
                      >
                        {saved ? "真人试穿" : "存入待购并试穿"}
                      </button>
                    )}
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => advise(makeWish(o))}
                    >
                      购买建议
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
          {selected && (
            <div className="offer-preview" ref={preview} aria-live="polite">
              <button
                className="text-button back-to-cards"
                onClick={() => {
                  clicked.current?.focus({ preventScroll: true });
                  moveTo(clicked.current, "center");
                }}
              >
                返回对比其他商品 ↑
              </button>
              <div className="preview-rail" key={selected.id + "-" + choice}>
                {group?.map((g) => (
                  <div key={g.id}>
                    {g.image && (
                      <img alt="" referrerPolicy="no-referrer" src={g.image} />
                    )}
                    <small>{g.name}</small>
                  </div>
                ))}
                <div className="preview-new">
                  {selected.images.length > 0 && (
                    <ProductPhoto
                      key={selected.id}
                      name={selected.name}
                      images={selected.images}
                      compact
                    />
                  )}
                  {selected.url && !selected.images.length && (
                    <ProductSketch item={selected} />
                  )}
                  <small>
                    待选 · {selected.name}
                    {selected.url && !selected.images.length ? "（示意）" : ""}
                  </small>
                </div>
              </div>
              <h3>
                {old ? "换上" : "加上"} {selected.name} ·{" "}
                {example
                  ? "示例搭配"
                  : group
                    ? combinations.length + " 套试搭"
                    : "还缺合适的搭配"}
              </h3>
              {combinations.map((items, index) => (
                <button
                  key={items.map((g) => g.id).join("-")}
                  className="look-option"
                  aria-pressed={items === group}
                  onClick={() => setChoice(index)}
                >
                  <strong>
                    方案 {index + 1}
                    {items === group ? " ✓" : ""}
                  </strong>
                  {[...items.map((g) => g.name), selected.name].join(" ＋ ")}
                  {items.some(isExample) ? "（含示例衣物）" : ""}
                </button>
              ))}
              {group && (
                <div className="offer-line">
                  <button
                    className="button primary"
                    onClick={() => keep(selected, true)}
                  >
                    选定这套并存入待购
                  </button>
                  <button
                    className="text-button"
                    onClick={() => share(group, category)}
                  >
                    分享搭配
                  </button>
                  <button
                    className="text-button"
                    onClick={() => {
                      track("similar", selected.id);
                      setSkipped([...skipped, selected.id]);
                      if (similar) reuse(similar);
                      else notice("已隐藏这款，可在衣橱添加类似单品");
                    }}
                  >
                    我也有类似款
                  </button>
                </div>
              )}
              {!combinations.length && (
                <p>
                  {outfit.missing.some((c) => c !== category)
                    ? "还缺" +
                      outfit.missing.filter((c) => c !== category).join("、") +
                      "，暂时搭不成完整一套。"
                    : "当前衣物与这款不易搭配，建议保留原穿法。"}
                </p>
              )}
            </div>
          )}
          <small>
            参考价来自对应商品页，颜色、尺码、运费、库存与送达时间请在原平台确认。
            {outfit.items.some((g) => g.image?.startsWith("/fashion/"))
              ? "含示例衣物。"
              : ""}
          </small>
        </>
      )}
      {search}
      {r.direct && brief && !!offers.length && (
        <details className="product-styling">
          <summary>
            {brief.source === "shuai" ? "AI 搭配建议" : "怎么搭这件"}
          </summary>
          <p>
            {brief.plan.reason} {brief.plan.tip}
          </p>
        </details>
      )}
      {responding && filters}
      {inList && (
        <p className="offer-note">
          待购里已有「{inList.name}」　
          <button
            className="text-button"
            onClick={() =>
              compare({
                ...inList,
                image: inList.image?.startsWith("data:")
                  ? inList.image
                  : offers.find((o) => sameProduct(inList.url, productUrl(o)))
                      ?.images[0],
              })
            }
          >
            继续上次的比较
          </button>
        </p>
      )}
      {similar && (
        <p className="offer-note">
          「{similar.name}」与{active.name}的
          {similar.name.includes(active.kind) ? "款式" : "颜色"}相近。　
          <button
            className="text-button"
            onClick={() => {
              track("similar", active.id);
              reuse(similar);
            }}
          >
            用这件试搭 · ¥0
          </button>
        </p>
      )}
      {!loading && over.length > 0 && (
        <p className="offer-note">
          已排除 {over.length} 款参考价超过 ¥{r.budget} 的商品。
        </p>
      )}
      <div className="offer-line">
        <button
          className="text-button"
          disabled={!outfit.items.length}
          onClick={() => {
            track("decide_original");
            saveOriginal();
          }}
        >
          就穿原来这套
        </button>
        <button
          className="text-button"
          onClick={() => {
            track("disturb");
            dismiss();
            notice("已收起本轮购物建议");
          }}
        >
          这次打扰到我了
        </button>
        {skipped.length > 0 && (
          <button className="text-button" onClick={() => setSkipped([])}>
            恢复隐藏款
          </button>
        )}
      </div>
    </section>
  );
}

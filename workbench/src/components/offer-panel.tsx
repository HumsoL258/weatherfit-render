"use client";

import "./offers.css";
import { canFit } from "@/lib/wish-fitting";
import { useState, useEffect } from "react";
import type { Tracker, Control, Study } from "./shop-study";
import { sameProduct } from "@/lib/product-key";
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

interface Props {
  request: ShopRequest;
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
  request: r,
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
  notes,
  save,
  advise,
  saveOriginal,
  dismiss,
  notice,
}: Props) {
  const category = offerCategory(r, gap);
  const locked = outfit.items.some(
    (g) => g.category === category && pins.includes(g.id),
  );
  const [trial, setTrial] = useState("");

  const set = (patch: Partial<ShopRequest>) => {
    if (
      (patch.category && r.kind === "其他单品") ||
      (patch.budget !== undefined && r.strictReason?.includes("预算"))
    )
      patch = { ...patch, strict: false, strictReason: "" };
    change({ ...r, ...patch });
    setTrial("");
  };
  const [choice, setChoice] = useState(0);
  const [reporting, setReporting] = useState("");
  const [reported, setReported] = useState<string[]>([]);
  const automatic = !r.open;
  const needsLicense = automatic || origin?.group === "B";
  const searchOnly = origin?.group === "A" || control?.disabled;
  const waiting = !control;
  const ranked =
    locked || searchOnly || waiting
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
          .slice(0, 6);
  const { rows, loading, retry } = useQuotes(
    ranked.map((o) => o.id),
    needsLicense,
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
      : (control?.brands ?? []).filter(
          (p) =>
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
    extras.map(toOffer),
  ).flatMap((o) => {
    const item = extras.find((x) => x.id === o.id);
    if (!item || item.price > (r.budget ?? Infinity)) return [];
    return [
      {
        ...o,
        ...item,
        source: item.id.startsWith("partner-")
          ? ("licensed" as const)
          : ("public" as const),
      },
    ];
  });
  const candidates: (Offer & Quote)[] = [
    ...jdCandidates.slice(0, 2),
    ...other.slice(0, 1),
    ...jdCandidates.slice(2),
    ...other.slice(1),
  ];
  // Give an alternative merchant one visible slot without displacing the first choice.
  const offers: typeof candidates = [];
  for (const o of candidates) {
    if (offers.length === 3) break;
    if (
      offers.some(
        (prev) =>
          prev.kind === o.kind &&
          prev.fit === o.fit &&
          prev.color === o.color &&
          Math.abs(prev.price - o.price) < 10,
      )
    )
      continue;
    offers.push(o);
  }
  const selected = offers.find((o) => o.id === trial);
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
    if (waiting || loading || locked || origin?.group === "A") return;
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
    loading,
    locked,
    origin?.session,
    offers.length,
    trial,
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
  const fallback = !r.market && other.length > 0 && !jdCandidates.length;
  const brandNames = [...new Set(other.map((o) => o.market))];
  return (
    <section className="shopping-strip offers" aria-label="衣橱加一件">
      <div className="section-heading">
        <div>
          <h2>衣橱加一件</h2>
          <p>
            {old
              ? "换下" + old.name + "，其余单品保留"
              : "在这套里加一件" + category}{" "}
            · 原搭配新增花费 ¥0
          </p>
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
            value={r.market ?? ""}
            onChange={(e) =>
              set({
                market: (e.target.value || undefined) as Market | undefined,
                skipMarket: undefined,
              })
            }
          >
            <option value="">自动选择</option>
            {allMarkets.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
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
        <div className="source-switch">
          <span>
            {fallback
              ? r.skipMarket
                ? "已切换商品来源"
                : "京东暂无合适报价，已切换来源"
              : "其他渠道也有符合条件的款式"}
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
      {loading || waiting ? (
        <p role="status">正在核对商品和参考价…</p>
      ) : offers.length === 0 ? (
        <p role="status">
          {locked
            ? "已锁定这件单品，请先解锁或改选其他类别。"
            : searchOnly
              ? "可按已有搭配去平台搜索，也可以直接保存原方案。"
              : r.strict
                ? (r.strictReason || "无法确认指定规格、属性或到货条件") +
                  "，暂不推荐。"
                : "暂时没有符合条件的商品直链。可调整筛选，或到平台自行搜索。"}
          {!locked && ranked.length > 0 && (
            <button className="text-button" onClick={retry}>
              重新核对
            </button>
          )}
        </p>
      ) : (
        <>
          <div className="offer-cards">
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
                  {o.images.length > 0 && (
                    <ProductPhoto name={o.name} images={o.images} />
                  )}
                  {o.url && (
                    <a
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="brand-product"
                      onClick={() => track("open", o.id)}
                    >
                      <span>{o.market}</span>
                      <b>
                        {o.color} · {o.kind}
                      </b>
                      <small>
                        前往原店查看商品图 <ArrowUpRight size={14} />
                      </small>
                    </a>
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
                  <p>{offerReason(o)}</p>
                  <details className="offer-facts">
                    <summary>店铺、规格与配送</summary>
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
                  <div className="offer-price">
                    ¥{o.price}{" "}
                    <small>
                      {o.snapshot ? "离线记录" : "参考价"} ·{" "}
                      {new Date(o.checked).toLocaleDateString("zh-CN")}
                    </small>
                  </div>
                  <button
                    className="choice"
                    aria-pressed={o.id === trial}
                    onClick={() => {
                      setChoice(0);
                      selectColor(o.id === trial ? "" : o.color);
                      if (o.id !== trial) track("trial", o.id);
                      setTrial(o.id === trial ? "" : o.id);
                      if (o.id !== trial && window.innerWidth < 680)
                        requestAnimationFrame(() =>
                          document
                            .querySelector(".offer-preview")
                            ?.scrollIntoView({
                              block: "center",
                              behavior: window.matchMedia(
                                "(prefers-reduced-motion: reduce)",
                              ).matches
                                ? "instant"
                                : "smooth",
                            }),
                        );
                    }}
                  >
                    {o.id === trial ? "收起试搭" : "用我的衣服试搭"}
                  </button>
                  <div className="offer-line">
                    <a
                      className="text-button"
                      target="_blank"
                      rel="noreferrer"
                      href={url}
                      onClick={() => track("open", o.id)}
                    >
                      去{o.market ?? "京东"}看商品 <ArrowUpRight size={15} />
                    </a>
                    <button
                      className="icon-button"
                      title="复制商品链接"
                      aria-label={"复制链接 " + o.name}
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(url);
                          notice("商品链接已复制");
                        } catch {
                          notice("请长按商品链接复制");
                        }
                      }}
                    >
                      <Copy size={15} />
                    </button>
                  </div>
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
                  <button
                    className="button primary"
                    disabled={saved}
                    onClick={() => keep(o)}
                  >
                    {saved ? <Check size={16} /> : <ShoppingBag size={16} />}
                    {saved ? "已存入待购" : "存入待购"}
                  </button>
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
            <div className="offer-preview" aria-live="polite">
              <button
                className="text-button back-to-cards"
                onClick={() =>
                  document
                    .querySelector(".offer-cards")
                    ?.scrollIntoView({ block: "start" })
                }
              >
                返回对比其他商品 ↑
              </button>
              <div className="preview-rail">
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
                  <small>待选 · {selected.name}</small>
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
      <div className="offer-line">
        <button
          className="text-button"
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
      {!locked && (
        <ShopSearch
          request={r}
          category={category}
          outfit={outfit}
          notes={notes}
          save={save}
          notice={notice}
          track={() => track("search")}
          expanded={!loading && !waiting && !offers.length}
        />
      )}
    </section>
  );
}

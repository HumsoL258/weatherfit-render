"use client";

import "./offers.css";
import { useEffect, useState } from "react";
import { ArrowUpRight, Heart, X, ShoppingBag, Check, Copy } from "lucide-react";
import {
  categories,
  markets,
  searchProducts,
  type Category,
  type Garment,
  type Outfit,
  type Wish,
} from "@/lib/weatherfit";
import {
  fits,
  kinds,
  offerCategory,
  offerReason,
  productUrl,
  rankOffers,
  trialLooks,
  type Quote,
  type ShopRequest,
} from "@/lib/shopping";

interface Props {
  request: ShopRequest;
  change: (r: ShopRequest) => void;
  outfit: Outfit;
  owned: Garment[];
  wishes: Wish[];
  pins: string[];
  gap?: Category;
  notes: string;
  save: (w: Wish) => void;
  saveOriginal: () => void;
  dismiss: () => void;
  notice: (s: string) => void;
}
export function useQuotes(ids: string[]) {
  const query = ids.map((id) => "id=" + encodeURIComponent(id)).join("&");
  const [state, setState] = useState<{ query: string; rows: Quote[] }>();
  const [attempt, refresh] = useState(0);
  useEffect(() => {
    if (!query) return;
    const abort = new AbortController();
    setState(undefined);
    fetch("/api/workbench/offers?" + query, {
      signal: AbortSignal.any([abort.signal, AbortSignal.timeout(7000)]),
    })
      .then(async (res) => (res.ok ? ((await res.json()) as Quote[]) : []))
      .catch(() => [])
      .then((rows) => {
        if (!abort.signal.aborted) setState({ query, rows });
      });
    return () => abort.abort();
  }, [query, attempt]);
  return {
    rows: state?.query === query ? state.rows : [],
    loading: !!query && state?.query !== query,
    retry: () => refresh((n) => n + 1),
  };
}
export function OfferPanel({
  request: r,
  change,
  outfit,
  owned,
  wishes,
  pins,
  gap,
  notes,
  save,
  saveOriginal,
  dismiss,
  notice,
}: Props) {
  const category = offerCategory(r, gap);
  const locked = outfit.items.some(
    (g) => g.category === category && pins.includes(g.id),
  );
  const [trial, setTrial] = useState("");
  const [skipped, setSkipped] = useState<string[]>([]);
  const set = (patch: Partial<ShopRequest>) => {
    change({ ...r, ...patch });
    setTrial("");
  };
  const ranked = locked
    ? []
    : rankOffers(r, category, outfit, owned, notes)
        .filter((o) => !skipped.includes(o.id))
        .slice(0, 6);
  const { rows, loading, retry } = useQuotes(ranked.map((o) => o.id));
  const offers = ranked
    .flatMap((o) => {
      const q = rows.find((q) => q.id === o.id);
      return q && q.price <= (r.budget ?? Infinity) ? [{ ...o, ...q }] : [];
    })
    .slice(0, 3);
  const selected = offers.find((o) => o.id === trial);
  const old = outfit.items.find((o) => o.category === category);
  const combinations = trialLooks(outfit, category, pins);
  const platforms = r.market ? [r.market] : markets;
  const word = [r.fit && r.fit + "款", r.color, r.kind || category]
    .filter(Boolean)
    .join(" ");
  const similar = owned.find(
    (g) =>
      g.category === category &&
      (g.name.includes(selected?.kind || r.kind || offers[0]?.kind || "__") ||
        (selected?.color && g.color === selected.color)),
  );
  return (
    <section className="shopping-strip offers" aria-label="衣橱加一件">
      <div className="section-heading">
        <div>
          <h2>衣橱加一件</h2>
          <p>
            {old
              ? "换下" + old.name + "，其余单品保留"
              : "在这套里加一件" + category}{" "}
            · 到手前只用于试搭
          </p>
        </div>
        <button
          className="icon-button"
          aria-label="关闭购物建议"
          onClick={dismiss}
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
            onClick={() => set({ market: undefined })}
          >
            只看{r.market} ×
          </button>
        )}
        {r.strict && (
          <button className="choice" onClick={() => set({ strict: false })}>
            放宽条件，自行核对规格和配送
          </button>
        )}
      </div>
      {similar && (
        <p className="offer-note">
          衣橱里有相近的「{similar.name}」，可以先试试它。
        </p>
      )}
      {loading ? (
        <p role="status">正在核对商品和参考价…</p>
      ) : offers.length === 0 ? (
        <p role="status">
          {locked
            ? "已锁定这件单品，请先解锁或改选其他类别。"
            : r.strict
              ? "无法确认指定规格、属性或到货条件，暂不推荐。"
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
              const saved = wishes.some((w) => w.url === url);
              return (
                <article key={o.id} className={o.id === trial ? "active" : ""}>
                  <div className="offer-line">
                    <small>
                      京东 · {o.fit === "通用" ? "男女同款" : o.fit + "款"}
                      {o.color ? " · " + o.color : ""}
                    </small>
                    <button
                      className="icon-button"
                      aria-label={"不再看" + o.name}
                      onClick={() => setSkipped([...skipped, o.id])}
                    >
                      <X size={14} />
                    </button>
                  </div>
                  <h3>{o.name}</h3>
                  <p>{offerReason(o)}</p>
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
                    onClick={() => setTrial(o.id === trial ? "" : o.id)}
                  >
                    {o.id === trial ? "收起试搭" : "用我的衣服试搭"}
                  </button>
                  <div className="offer-line">
                    <a
                      className="text-button"
                      target="_blank"
                      rel="noreferrer"
                      href={url}
                    >
                      去京东看商品 <ArrowUpRight size={15} />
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
                  <button
                    className="button primary"
                    disabled={saved}
                    onClick={() =>
                      save({
                        id: crypto.randomUUID(),
                        url,
                        category,
                        name: o.name,
                        market: "京东",
                        price: o.price,
                        color: o.color,
                        checked: o.checked,
                        trial: outfit.items
                          .filter((g) => g.category !== category)
                          .map((g) => g.name),
                        companions: outfit.items.map((g) => g.name),
                        warmth: /棉服|大衣/.test(o.kind) ? 3 : 2,
                        style: /西装|衬衫|西裤|皮鞋/.test(o.kind)
                          ? "正式"
                          : "简约",
                      })
                    }
                  >
                    {saved ? <Check size={16} /> : <ShoppingBag size={16} />}
                    {saved ? "已存入待购" : "存入待购"}
                  </button>
                </article>
              );
            })}
          </div>
          {selected && (
            <div className="offer-preview" aria-live="polite">
              <div className="preview-rail">
                {combinations[0]?.map((g) => (
                  <div key={g.id}>
                    {g.image && <img alt="" src={g.image} />}
                    <small>{g.name}</small>
                  </div>
                ))}
                <div className="preview-new">
                  <ShoppingBag size={19} />
                  <small>待选 · {selected.name}</small>
                </div>
              </div>
              <h3>
                {old ? "换上" : "加上"} {selected.name} · {combinations.length}{" "}
                套试搭
              </h3>
              {combinations.map((group, index) => (
                <p key={index}>
                  {index === 0 ? "当前搭配" : "还可以配"}　
                  {[...group.map((g) => g.name), selected.name].join(" ＋ ")}
                </p>
              ))}
              {!combinations.length && (
                <p>
                  还缺{outfit.missing.filter((c) => c !== category).join("、")}
                  ，暂时搭不成完整一套。
                </p>
              )}
            </div>
          )}
          <small>
            按商品页参考价筛选，颜色、尺码、运费、库存与送达时间请在京东确认。
            {outfit.items.some((g) => g.image?.startsWith("/fashion/"))
              ? "含示例衣物。"
              : ""}
          </small>
        </>
      )}
      <div className="offer-line">
        <button className="text-button" onClick={saveOriginal}>
          就穿原来这套
        </button>
        {skipped.length > 0 && (
          <button className="text-button" onClick={() => setSkipped([])}>
            恢复隐藏款
          </button>
        )}
      </div>
      {!locked && (
        <details open={!loading && !offers.length}>
          <summary>去平台搜索「{word}」</summary>
          <div className="market-buttons">
            {platforms.map((market) => {
              const url = searchProducts(market, word, r.budget ?? null);
              return (
                <div className="market-row" key={market}>
                  <a href={url} target="_blank" rel="noreferrer">
                    {market}搜索 <ArrowUpRight size={14} />
                  </a>
                  <button
                    className="icon-button"
                    aria-label={"收藏" + market + "搜索"}
                    onClick={() =>
                      save({
                        id: crypto.randomUUID(),
                        name: word,
                        url,
                        market,
                        category,
                        isSearch: true,
                      })
                    }
                  >
                    <Heart size={15} />
                  </button>
                </div>
              );
            })}
          </div>
        </details>
      )}
    </section>
  );
}

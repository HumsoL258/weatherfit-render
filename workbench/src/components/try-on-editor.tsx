"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Check,
  Columns2,
  Download,
  Layers,
  Shirt,
  Plus,
  ScanLine,
  ChevronDown,
} from "lucide-react";
import {
  categories,
  measurementFields,
  parseProductLink,
  type Garment,
  type Measurements,
  type Wish,
  type Category,
} from "@/lib/weatherfit";
import { canFit, fittingColors, fittingKinds } from "@/lib/wish-fitting";
import {
  attach,
  companions,
  keyOf,
  prepare,
  tryOnForm,
  type Draft,
  type Piece,
  type Result,
  type Target,
  type Edit,
} from "@/lib/try-on-session";
import { Dialog, PhotoInput, useWishOffer, useSetOffers } from "./ui";
import type { Control } from "./shop-study";
import { advisePurchase } from "@/lib/purchase-advisor";
import { PurchaseAdvisor } from "./purchase-advisor";
import "./try-on.css";

interface ShopProps {
  wardrobe: Garment[];
  control?: Control;
  budget?: number;
  onBudget: (n: number | undefined) => void;
}
type ToolsProps = ShopProps & {
  wish: Wish;
  compact?: boolean;
  onTryLook: (items: Garment[]) => void;
  onTryOwned: (item: Garment) => void;
};
export function PurchaseTools(props: ToolsProps) {
  const offer = useWishOffer(props.wish, props.control);
  return <ResolvedPurchase {...props} offer={offer} />;
}

function ResolvedPurchase({
  wish,
  wardrobe,
  budget,
  onBudget,
  compact,
  onTryLook,
  onTryOwned,
  offer,
  inSet,
}: ToolsProps & { offer: ReturnType<typeof useWishOffer>; inSet?: boolean }) {
  const { verified, missing, loading, reference } = offer;
  const link = parseProductLink(wish.url)?.url;
  return (
    <div className="studio-advice">
      <div className="studio-line">
        <small>
          {loading
            ? "正在核对商品…"
            : missing
              ? "暂未核实原款，请确认商品和价格"
              : reference?.commission
                ? "广告 · 购买后衣境可能获得佣金"
                : reference?.ad
                  ? "广告"
                  : wish.unlinked
                    ? "手动记录"
                    : wish.market + " · 以商家页面为准"}
        </small>
        {link && (!missing || offer.canOpenSaved) && !loading && (
          <a
            className="text-button"
            href={link}
            target="_blank"
            rel="noopener noreferrer"
          >
            查看商品
            <ArrowUpRight size={15} />
          </a>
        )}
      </div>
      <PurchaseAdvisor
        wish={verified}
        inSet={inSet}
        wardrobe={wardrobe}
        budget={budget}
        onBudget={onBudget}
        compact={compact}
        onTryLook={onTryLook}
        onTryOwned={onTryOwned}
      />
    </div>
  );
}

function Details({
  piece,
  onEdit,
}: {
  piece: Piece;
  onEdit: (edit: Edit) => void;
}) {
  const d = piece.details;
  if (piece.photo || !d) return null;
  return (
    <div className="field-row studio-desc">
      <label>
        近似款式
        <select
          aria-label={piece.item.category + "款式"}
          value={d.kind}
          onChange={(e) => onEdit({ kind: e.target.value })}
        >
          {fittingKinds[d.category].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <label>
        颜色
        <select
          aria-label={piece.item.category + "颜色"}
          value={d.color}
          onChange={(e) => onEdit({ color: e.target.value })}
        >
          {fittingColors.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
    </div>
  );
}

function sourceText(piece: Piece) {
  return piece.photo ? "有照片" : piece.details ? "近似款" : "请补图";
}
function generatedLabel(r: Result) {
  return r.approx ? "含近似款" : "按单品照生成";
}

type SetProps = Omit<ShopProps, "onBudget"> & {
  wishes: Wish[];
  editor?: {
    onBudget: ShopProps["onBudget"];
    useLook: (wish: Wish, items: Garment[]) => void;
    useOld: (item: Garment) => void;
  };
};
function SetPrices({ wishes, control, budget, wardrobe, editor }: SetProps) {
  const offers = useSetOffers(wishes, control);
  const [focus, setFocus] = useState("");
  const index = Math.max(
    0,
    wishes.findIndex((w) => w.id === focus),
  );
  const wish = wishes[index];
  const loading = offers.some((q) => q.loading);
  const unknown = offers.filter(
    (q) => !q.verified.price || q.verified.price <= 0,
  );
  const total = offers.reduce(
    (sum, q) => sum + Math.round((q.verified.price ?? 0) * 100),
    0,
  );
  const known = !unknown.length && !loading;
  const limit = budget == null ? undefined : Math.round(budget * 100);
  const difference = limit == null ? undefined : total - limit;
  const price = offers[index].verified.price ?? 0;
  const remaining =
    known && limit != null
      ? Math.max(0, limit - total + Math.round(price * 100)) / 100
      : undefined;
  const label = loading
    ? "正在核价…"
    : known
      ? "待购 " + wishes.length + " 件 · 合计参考 ¥" + total / 100
      : "有 " + unknown.length + " 件价格待确认";
  const note = loading
    ? ""
    : !known
      ? "价格不全，暂不判断整套预算。"
      : difference == null
        ? "只计算待购款，运费和优惠另计。"
        : difference > 0
          ? "高出预算 ¥" + difference / 100 + "，建议先不买。"
          : difference === 0
            ? "已达到预算，请确认运费。"
            : "预算还剩 ¥" + -difference / 100 + "，请核对运费。";
  const similar = !editor
    ? offers
        .map((o) => advisePurchase(o.verified, wardrobe).similar[0])
        .find(Boolean)
    : undefined;
  return (
    <section className="studio-total">
      <strong>{label}</strong>
      <small>{note}</small>
      {similar && <small>可先比较已有的「{similar.item.name}」</small>}
      {editor && (
        <>
          <div className="field-row">
            <label>
              整套预算（元）
              <input
                type="number"
                placeholder="选填"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={budget ?? ""}
                onChange={(e) =>
                  editor.onBudget(
                    e.target.value === ""
                      ? undefined
                      : Math.max(0, Number(e.target.value)),
                  )
                }
              />
            </label>
            <label>
              逐件看建议
              <select
                aria-label="逐件看建议"
                value={wish.id}
                onChange={(e) => setFocus(e.target.value)}
              >
                {wishes.map((w, i) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                    {offers[i].verified.price
                      ? " · ¥" + offers[i].verified.price
                      : ""}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <ResolvedPurchase
            compact
            inSet
            offer={offers[index]}
            wish={wish}
            wardrobe={wardrobe}
            budget={remaining}
            onBudget={editor.onBudget}
            onTryLook={(items) => editor.useLook(wish, items)}
            onTryOwned={editor.useOld}
          />
          <small>试穿建议中的整套搭配，会把其他待购款换成衣橱单品。</small>
        </>
      )}
    </section>
  );
}

function SideInfo({
  item,
  control,
  budget,
  wardrobe,
}: Pick<ShopProps, "control" | "budget" | "wardrobe"> & { item: Wish }) {
  const { loading, verified } = useWishOffer(item, control);
  const advice = advisePurchase(verified, wardrobe, budget);
  return (
    <>
      <small>
        待购 ·{" "}
        {loading
          ? "核对中"
          : verified.price
            ? (verified.checked ? "参考" : "手填") + " ¥" + verified.price
            : "价格待确认"}
      </small>
      {!loading && (
        <div className="studio-verdict">
          <b>{advice.title}</b>
          <small>{advice.reason}</small>
        </div>
      )}
    </>
  );
}
function Compare({
  history,
  wardrobe,
  budget,
  onBudget,
  control,
  open,
  choose,
}: ShopProps & {
  history: Result[];
  open: (r?: Result) => void;
  choose: (r: Result) => void;
}) {
  const [pair, setPair] = useState([1, 0]);
  const [angle, setAngle] = useState(0);
  if (history.length < 2)
    return (
      <div className="studio-empty">
        <Columns2 size={32} />
        <h3>
          {history.length
            ? "再试一件，就能并排看"
            : "用一张本人照，比较不同穿搭"}
        </h3>
        <p>
          先生成第一套，换一件衣服或调整搭配，再生成第二套。可以分别查看正面、侧面和背面。
        </p>
        <button className="button primary" onClick={() => open()}>
          {history.length ? "继续试穿" : "去试第一套"}
        </button>
      </div>
    );
  return (
    <div className="editor-form fitting-editor">
      <div className="studio-tabs angles">
        {["正面", "侧面", "背面", "三视图"].map((t, i) => (
          <button
            key={t}
            aria-pressed={angle === i}
            onClick={() => setAngle(i)}
          >
            {t}
          </button>
        ))}
      </div>
      {pair.some((i) => history[i].wishes.length) && (
        <label className="studio-budget">
          两套共用预算（元）
          <input
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            placeholder="选填"
            value={budget ?? ""}
            onChange={(e) =>
              onBudget(
                e.target.value === ""
                  ? undefined
                  : Math.max(0, Number(e.target.value)),
              )
            }
          />
        </label>
      )}
      <div className="field-row studio-compare">
        {pair.map((idx, i) => {
          const r = history[idx];
          const mark = i === 0 ? "A" : "B";
          return (
            <section key={i}>
              <label>
                方案 {mark}
                <select
                  aria-label={"方案 " + mark}
                  value={idx}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setPair(
                      pair.map((other, n) =>
                        n === i ? next : other === next ? idx : other,
                      ),
                    );
                  }}
                >
                  {history.map((h, n) => (
                    <option key={h.key} value={n}>
                      {history.length - n} · {h.name}
                    </option>
                  ))}
                </select>
              </label>
              <div
                className={"studio-image " + (angle < 3 ? "studio-crop" : "")}
              >
                <img
                  src={r.url}
                  alt={"方案 " + mark + " 试穿效果"}
                  style={{
                    transform:
                      angle < 3
                        ? "translateX(" + (-100 * angle) / 3 + "%)"
                        : "none",
                  }}
                />
              </div>
              <div className="studio-caption">
                <strong>{r.name}</strong>
                {r.wishes.length === 0 ? (
                  <small>衣橱已有 · 无需添购</small>
                ) : r.wishes.length === 1 ? (
                  <SideInfo
                    item={r.wishes[0]}
                    control={control}
                    budget={budget}
                    wardrobe={wardrobe}
                  />
                ) : (
                  <SetPrices
                    wishes={r.wishes}
                    control={control}
                    budget={budget}
                    wardrobe={wardrobe}
                  />
                )}
                <small>{generatedLabel(r)}</small>
                <p>{r.names.join("、") || "单件试穿"}</p>
              </div>
              <button className="button primary" onClick={() => choose(r)}>
                选定 {mark}
              </button>
              <button className="text-button" onClick={() => open(r)}>
                查看方案 {mark}
              </button>
              <a
                className="text-button"
                href={r.url}
                download={"衣境-方案" + mark + ".jpg"}
              >
                <Download size={14} />
                保存三视图
              </a>
            </section>
          );
        })}
      </div>
      <p className="form-note">
        两套使用同一张本人照。AI
        生成的姿态和版型可能有差异，选定只记录搭配，不会下单。
      </p>
    </div>
  );
}
interface Props extends ShopProps {
  items: Garment[];
  wishes: Wish[];
  initialId?: string;
  initialExtras?: string[];
  todayIds: string[];
  measurements?: Measurements;
  onChoose: (primary: Target, extras: Target[]) => void;
  onClose: () => void;
}

// Some imported dresses are catalogued as bottoms. Keep the saved item intact.
function studioItem<T extends Target>(item: T): T {
  return item.category === "下装" && /连衣裙|背心裙/u.test(item.name)
    ? { ...item, category: "上装" }
    : item;
}
export function TryOnEditor({
  items,
  wishes,
  initialId,
  initialExtras,
  todayIds,
  measurements,
  wardrobe,
  control,
  budget,
  onBudget,
  onChoose,
  onClose,
}: Props) {
  items = items.map(studioItem);
  wishes = wishes.map(studioItem);
  const available: Target[] = [
    ...items.filter((i) => i.available),
    ...wishes.filter((w) => !w.isSearch),
  ];
  const garments = items.filter((g) => canFit(g.category));
  const pending = wishes.filter((w) => !w.isSearch && canFit(w.category));
  const all: Target[] = [...garments, ...pending];
  const first = all.find((i) => keyOf(i) === initialId) || all[0];
  function suggested(item: Target) {
    const saved = "available" in item ? item.purchase?.trialIds : item.trialIds;
    return saved?.length ? saved : todayIds;
  }
  const [draft, setDraft] = useState<Draft>(() => ({
    id: first ? keyOf(first) : "",
    group: !!initialExtras,
    extras: first
      ? companions(first, available, initialExtras ?? suggested(first)).map(
          keyOf,
        )
      : [],
    edits: {},
  }));
  const [person, setPerson] = useState("");
  const [history, setHistory] = useState<Result[]>([]);
  const [compare, setCompare] = useState(false);
  const [busy, setBusy] = useState<"views" | "portrait">();
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [configured, setConfigured] = useState<boolean>();
  const [retry, setRetry] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [background, setBackground] = useState("");
  const [style, setStyle] = useState("");
  const request = useRef<AbortController | null>(null);
  const urls = useRef(new Set<string>());
  const start = useRef<HTMLDivElement>(null);
  const output = useRef<HTMLDivElement>(null);
  const primary = all.find((i) => keyOf(i) === draft.id) || first;
  const extras =
    primary && draft.group ? companions(primary, available, draft.extras) : [];
  const pieces = primary
    ? [primary, ...extras].map((i) => prepare(i, draft.edits))
    : [];
  const chosenWishes = pieces.flatMap(({ item }) =>
    "available" in item ? [] : [item],
  );
  const main = pieces[0];
  const approx = pieces.some((p) => !p.photo);
  const incomplete = pieces.find((p) => !p.photo && !p.details);
  const key = JSON.stringify([
    draft.group,
    main?.signature,
    ...pieces
      .slice(1)
      .map((p) => JSON.stringify(p.signature))
      .sort(),
  ]);
  const active = history.find((r) => r.key === key);
  const disabled = !!busy || reading;
  const issue =
    draft.group && extras.length === 0
      ? "请至少再选一件单品。"
      : incomplete
        ? "请为" + incomplete.item.name + "补一张照片，或移除这件单品。"
        : "";
  const measured = measurementFields.filter(
    ({ key }) => measurements?.[key] != null,
  );

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/workbench/studio", {
      cache: "no-store",
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
    })
      .then(async (r) => r.ok && (await r.json()).configured === true)
      .catch(() => false)
      .then((ok) => {
        if (!controller.signal.aborted) setConfigured(ok);
      });
    return () => controller.abort();
  }, [retry]);
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setElapsed((t) => t + 1), 1000);
    return () => clearInterval(timer);
  }, [busy]);
  useEffect(() => {
    const current = urls.current;
    return () => {
      request.current?.abort();
      current.forEach((url) => URL.revokeObjectURL(url));
      current.clear();
    };
  }, []);
  useEffect(() => {
    for (const url of urls.current) {
      if (!history.some((r) => r.url === url || r.portrait === url)) {
        URL.revokeObjectURL(url);
        urls.current.delete(url);
      }
    }
  }, [history]);
  function change(patch: Partial<Draft>) {
    setDraft({ ...draft, ...patch });
    setCompare(false);
    setNotice("");
    setError("");
    setBackground("");
    setStyle("");
  }
  function resetPerson(value: string) {
    setPerson(value);
    setHistory([]);
    change({});
  }
  function edit(piece: Piece, patch: Edit) {
    const next = { ...draft.edits[piece.id], ...patch };
    if ("photo" in patch)
      next.version = patch.photo ? crypto.randomUUID() : undefined;
    change({ edits: { ...draft.edits, [piece.id]: next } });
  }
  function showTop() {
    requestAnimationFrame(() =>
      start.current?.closest("dialog")?.scrollTo({ top: 0 }),
    );
  }
  function select(item: Target, group = draft.group, ids?: string[]) {
    const keep = primary?.category === item.category && draft.group;
    const others = companions(
      item,
      available,
      ids ?? (keep ? draft.extras : suggested(item)),
    );
    change({ id: keyOf(item), group, extras: others.map(keyOf) });
    showTop();
  }
  function replace(category: Category, id: string) {
    const ids = available.filter((i) =>
      i.category === category
        ? keyOf(i) === id
        : draft.extras.includes(keyOf(i)),
    );
    change({ extras: ids.map(keyOf) });
  }
  function open(r?: Result) {
    change(
      r ? { ...r.draft, edits: { ...draft.edits, ...r.draft.edits } } : {},
    );
    if (r)
      requestAnimationFrame(() =>
        output.current?.scrollIntoView({ block: "start" }),
      );
    else showTop();
  }
  function choose(r: Result) {
    onChoose(
      r.primary,
      companions(r.primary, available, r.draft.group ? r.draft.extras : []),
    );
    setNotice(
      !r.wishes.length
        ? "已收藏「" + r.name + "」到搭配收藏"
        : "已在待购清单标记「" +
            r.wishes.map((w) => w.name).join("、") +
            "」为已选，未下单",
    );
  }
  async function generate(portrait = false) {
    if (
      request.current ||
      disabled ||
      !person ||
      !configured ||
      !primary ||
      issue ||
      (portrait && !active)
    )
      return;
    const controller = new AbortController();
    request.current = controller;
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(210000),
    ]);
    setBusy(portrait ? "portrait" : "views");
    setElapsed(0);
    setError("");
    setNotice("");
    try {
      let form: FormData;
      if (portrait && active) {
        form = new FormData();
        form.set("mode", "portrait");
        await attach(form, "views", active.url, signal);
        if (active.portrait)
          await attach(form, "previous", active.portrait, signal);
        form.set("style", style);
        form.set("background", background);
      } else form = await tryOnForm(person, pieces, signal);
      const response = await fetch("/api/workbench/studio", {
        method: "POST",
        headers: { "X-WeatherFit-Studio": "1" },
        body: form,
        signal,
      });
      if (!response.ok)
        throw Error(
          (await response.json().catch(() => null))?.error ||
            "生成失败，请稍后再试。",
        );
      const blob = await response.blob();
      if (!blob.size || !/^image\/(jpeg|webp|png)$/.test(blob.type))
        throw Error("未收到试穿图，请重试。");
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      urls.current.add(url);
      if (portrait && active) {
        const messages = [
          ...(active.messages || []),
          [background, style].filter(Boolean).join(" · "),
        ];
        setHistory((prev) =>
          prev.map((r) =>
            r.key === key ? { ...r, portrait: url, messages } : r,
          ),
        );
        setBackground("");
        setStyle("");
      } else {
        const edits = Object.fromEntries(
          pieces.map((p) => [p.id, draft.edits[p.id] || {}]),
        );
        const next: Result = {
          key,
          primary,
          draft: { ...draft, edits },
          wishes: chosenWishes,
          name: primary.name,
          names: extras.map((g) => g.name),
          approx,
          url,
        };
        setHistory((prev) =>
          [next, ...prev.filter((r) => r.key !== key)].slice(0, 4),
        );
      }
      requestAnimationFrame(() =>
        output.current
          ?.querySelector(portrait ? ".studio-portrait" : ".studio-result")
          ?.scrollIntoView({ block: "start" }),
      );
    } catch (cause) {
      if (!controller.signal.aborted)
        setError(
          cause instanceof Error && cause.name === "TimeoutError"
            ? "生成超时，请稍后再试。"
            : cause instanceof TypeError
              ? "连接中断，请检查网络后重试。"
              : cause instanceof Error
                ? cause.message
                : "生成失败，请稍后再试。",
        );
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(undefined);
    }
  }
  const group = draft.group;
  const showCompare = () => {
    setNotice("");
    setError("");
    setCompare(true);
    showTop();
  };
  function upload(piece: Piece, mainPiece = false) {
    return (
      <>
        <PhotoInput
          key={piece.id}
          image={piece.photo}
          text={
            mainPiece ? "上传单品照片" : "上传" + piece.item.category + "照片"
          }
          onChange={(photo) => edit(piece, { photo })}
          onReading={setReading}
        />
        {piece.custom && (
          <button
            className="text-button"
            onClick={() => edit(piece, { photo: undefined })}
          >
            撤销换图
          </button>
        )}
      </>
    );
  }
  const actions = (r: Result) => (
    <div className="studio-actions">
      <button className="button primary" onClick={() => choose(r)}>
        <Check size={16} />
        {!r.wishes.length ? "收藏这套" : "选定这套"}
      </button>
      <a
        className="button secondary"
        download="衣境-试穿三视图.jpg"
        href={r.url}
      >
        <Download size={16} />
        保存三视图
      </a>
      <button
        className="button secondary"
        onClick={
          history.length > 1
            ? showCompare
            : () => {
                showTop();
                start.current
                  ?.querySelector<HTMLSelectElement>(".studio-main")
                  ?.focus({ preventScroll: true });
              }
        }
      >
        {history.length > 1 ? <Columns2 size={16} /> : <Plus size={16} />}
        {history.length > 1 ? "并排看效果" : "换一件对比"}
      </button>
    </div>
  );
  const waiting = (
    <span role="status">
      正在生成{busy === "portrait" ? "写真" : "三视图"} · {elapsed} 秒
    </span>
  );
  return (
    <Dialog
      title="AI 真人试衣间"
      wide
      onClose={() => {
        if (
          request.current &&
          !window.confirm(
            "仍在生成，关闭会丢失本次结果，已提交的请求可能消耗额度。确认关闭吗？",
          )
        )
          return;
        onClose();
      }}
    >
      <div ref={start} className="studio-root">
        {!primary ? (
          <p>先在衣橱或待购清单添加上装、下装或外套，就可以试穿了。</p>
        ) : (
          <>
            <fieldset className="studio-fields" disabled={disabled}>
              <div className="studio-tabs">
                <button
                  aria-pressed={!compare && !group}
                  onClick={() => change({ group: false })}
                >
                  <Shirt size={16} />
                  单件试穿
                </button>
                <button
                  aria-pressed={!compare && group}
                  onClick={() => change({ group: true })}
                >
                  <Layers size={16} />
                  整套试穿
                </button>
                <button aria-pressed={compare} onClick={showCompare}>
                  <Columns2 size={16} />
                  对比试穿
                </button>
              </div>
              {compare ? (
                <Compare
                  history={history}
                  budget={budget}
                  wardrobe={wardrobe}
                  onBudget={onBudget}
                  control={control}
                  open={open}
                  choose={choose}
                />
              ) : (
                <div className="editor-form fitting-editor">
                  {history.length > 0 && (
                    <div className="studio-history">
                      <small>本次试穿</small>
                      {history.map((r, i) => (
                        <button
                          key={r.key}
                          aria-pressed={r.key === key}
                          title={r.name}
                          onClick={() => open(r)}
                        >
                          <img src={r.url} alt="" />
                          <span>
                            {history.length - i} · {r.name}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  <label>
                    <div className="fit-heading">
                      {group ? "主单品" : "选择单品"}
                      <span>
                        {"available" in primary
                          ? "我的衣橱"
                          : "待购试穿 · 保留在清单"}
                      </span>
                    </div>
                    <select
                      aria-label="选择单品"
                      className="studio-main"
                      value={draft.id}
                      onChange={(e) => {
                        const item = all.find(
                          (i) => keyOf(i) === e.target.value,
                        );
                        if (item) select(item);
                      }}
                    >
                      {[
                        { label: "待购清单", list: pending },
                        { label: "我的衣橱", list: garments },
                      ].map(
                        ({ label, list }) =>
                          list.length > 0 && (
                            <optgroup key={label} label={label}>
                              {list.map((i) => (
                                <option value={keyOf(i)} key={keyOf(i)}>
                                  {i.name}
                                </option>
                              ))}
                            </optgroup>
                          ),
                      )}
                    </select>
                  </label>
                  <div className="fit-pair">
                    <div>
                      <h3>
                        本人全身照<small>必填</small>
                      </h3>
                      <PhotoInput
                        image={person}
                        text="上传本人正面全身照"
                        onReading={setReading}
                        onChange={resetPerson}
                      />
                      {person && (
                        <button
                          className="text-button"
                          onClick={() => resetPerson("")}
                        >
                          移除本人照
                        </button>
                      )}
                    </div>
                    <div>
                      <h3>
                        {primary.category}照片<small>{sourceText(main)}</small>
                      </h3>
                      {upload(main, true)}
                    </div>
                  </div>
                  {!main.photo && (
                    <div className="fit-description">
                      <Details
                        piece={main}
                        onEdit={(patch) => edit(main, patch)}
                      />
                      <p className="form-note">
                        没有单品照时，按款式和颜色生成近似款。商家展示图仅供查看。
                      </p>
                    </div>
                  )}
                  {group && (
                    <section className="studio-set">
                      <div className="studio-line">
                        <strong>衣橱与待购 · 共 {pieces.length} 件</strong>
                        <button
                          className="text-button"
                          onClick={() => select(primary, true, todayIds)}
                        >
                          套用今日搭配
                        </button>
                      </div>
                      <div className="field-row">
                        {categories
                          .filter((c) => c !== primary.category)
                          .map((c) => {
                            const options = available.filter(
                              (i) => i.category === c,
                            );
                            const picked = extras.find((i) => i.category === c);
                            return (
                              <label key={c}>
                                {c}
                                <select
                                  aria-label={"搭配" + c}
                                  value={picked ? keyOf(picked) : ""}
                                  disabled={!options.length}
                                  onChange={(e) => replace(c, e.target.value)}
                                >
                                  <option value="">
                                    {options.length ? "不添加" : "暂无单品"}
                                  </option>
                                  {[true, false].map((owned) => {
                                    const list = options.filter(
                                      (i) => "available" in i === owned,
                                    );
                                    const label = owned
                                      ? "我的衣橱"
                                      : "待购清单";
                                    return (
                                      list.length > 0 && (
                                        <optgroup label={label} key={label}>
                                          {list.map((i) => (
                                            <option
                                              key={keyOf(i)}
                                              value={keyOf(i)}
                                            >
                                              {i.name}
                                            </option>
                                          ))}
                                        </optgroup>
                                      )
                                    );
                                  })}
                                </select>
                              </label>
                            );
                          })}
                      </div>
                      <div className="studio-rack">
                        {pieces.map((piece) => (
                          <div key={piece.id} title={piece.item.name}>
                            {piece.photo ? (
                              <img src={piece.photo} alt={piece.item.name} />
                            ) : (
                              <span>
                                <Shirt size={20} />
                              </span>
                            )}
                            <small>
                              {"available" in piece.item
                                ? piece.item.category
                                : "待购" + piece.item.category}
                            </small>
                            <strong>{piece.item.name}</strong>
                            <small
                              className={!piece.photo ? "studio-approx" : ""}
                            >
                              {sourceText(piece)}
                            </small>
                          </div>
                        ))}
                      </div>
                      {pieces.slice(1).map((piece) => (
                        <details
                          key={piece.id}
                          className="studio-companion"
                          open={
                            !piece.photo && !piece.details ? true : undefined
                          }
                        >
                          <summary>
                            {piece.item.category} ·{" "}
                            {piece.photo
                              ? "更换照片"
                              : piece.details
                                ? piece.details.kind +
                                  " / " +
                                  piece.details.color +
                                  " · 调整"
                                : "补充照片"}
                            <ChevronDown size={14} />
                          </summary>
                          <Details
                            piece={piece}
                            onEdit={(patch) => edit(piece, patch)}
                          />
                          {upload(piece)}
                        </details>
                      ))}
                      {pieces.some(
                        (p) =>
                          p.details?.kind.includes("衣裙") ||
                          p.details?.kind === "背心裙",
                      ) &&
                        pieces.some((p) => p.item.category === "下装") && (
                          <p className="form-note">
                            这套包含裙装和下装。如果无需叠穿，可以移除下装。
                          </p>
                        )}
                      {chosenWishes.length > 1 && (
                        <SetPrices
                          wishes={chosenWishes}
                          budget={budget}
                          control={control}
                          wardrobe={wardrobe}
                          editor={{
                            onBudget,
                            useLook: (wish, items) =>
                              select(
                                wish,
                                true,
                                items.map((i) => i.id),
                              ),
                            useOld: (item) =>
                              item.category === primary.category
                                ? select(item)
                                : replace(item.category, item.id),
                          }}
                        />
                      )}
                      {issue && (
                        <p className="form-error" role="status">
                          {issue}
                        </p>
                      )}
                    </section>
                  )}
                  {configured === false ? (
                    <p className="form-error">
                      试衣服务暂时无法连接，可以先在本机查看照片。{" "}
                      <button
                        className="text-button"
                        onClick={() => {
                          setConfigured(undefined);
                          setRetry((n) => n + 1);
                        }}
                      >
                        重新连接
                      </button>
                    </p>
                  ) : (
                    <p className="form-note">
                      请使用已获授权的成人照和单品照。点击生成后，帅 API
                      将处理本人照和
                      {approx ? "所选单品照片或款式、颜色" : "单品照"}
                      。效果仅供参考，不作尺码依据。
                    </p>
                  )}
                  <button
                    className={"button " + (active ? "secondary" : "primary")}
                    disabled={!configured || !person || disabled || !!issue}
                    onClick={() => generate()}
                  >
                    {busy === "views" ? (
                      waiting
                    ) : (
                      <>
                        <ScanLine size={17} />
                        {active
                          ? "重新生成三视图"
                          : group
                            ? "生成整套三视图"
                            : main.photo
                              ? "生成试穿三视图"
                              : "生成近似款试穿"}
                      </>
                    )}
                  </button>
                  <p className="form-note studio-help">
                    每次生成消耗 1 次额度。本人照和最近 4
                    套结果仅本次保留，换人照或关闭后清空。
                  </p>
                  {!active && error && (
                    <p role="alert" className="form-error">
                      {error}
                    </p>
                  )}
                  <div ref={output} className="studio-output">
                    {active && (
                      <section className="studio-result">
                        <div className="studio-line">
                          <strong>{active.name}</strong>
                          <small>{generatedLabel(active)}</small>
                        </div>
                        <img
                          className="studio-sheet"
                          src={active.url}
                          alt="试穿三视图"
                        />
                        {actions(active)}
                        {notice && (
                          <p className="studio-notice" role="status">
                            {notice}
                          </p>
                        )}
                      </section>
                    )}
                    {chosenWishes.length === 1 && (
                      <PurchaseTools
                        compact
                        wish={chosenWishes[0]}
                        wardrobe={wardrobe}
                        control={control}
                        budget={budget}
                        onBudget={onBudget}
                        onTryLook={(items) =>
                          select(
                            chosenWishes[0],
                            true,
                            items.map((i) => i.id),
                          )
                        }
                        onTryOwned={(item) =>
                          item.category === primary.category
                            ? select(item)
                            : replace(item.category, item.id)
                        }
                      />
                    )}
                    {active && (
                      <details className="studio-art" key={active.key}>
                        <summary>
                          AI 照片创作
                          <ChevronDown size={16} />
                        </summary>
                        <div className="editor-form fitting-editor">
                          {active.portrait && (
                            <div className="studio-portrait">
                              <img
                                className="studio-sheet"
                                src={active.portrait}
                                alt="AI 创作照片"
                              />
                              {active.messages?.map((m, i) => (
                                <p key={i}>{m}</p>
                              ))}
                              <div className="studio-line">
                                <a
                                  className="text-button"
                                  href={active.portrait}
                                  download="衣境-写真.jpg"
                                >
                                  保存照片
                                </a>
                                <button
                                  className="text-button"
                                  onClick={() => {
                                    setHistory((old) =>
                                      old.map((r) =>
                                        r.key === key
                                          ? {
                                              ...r,
                                              portrait: undefined,
                                              messages: [],
                                            }
                                          : r,
                                      ),
                                    );
                                    setBackground("");
                                    setStyle("");
                                  }}
                                >
                                  重新开始
                                </button>
                              </div>
                            </div>
                          )}
                          <label>
                            自定义背景
                            <input
                              maxLength={120}
                              placeholder="例如，清晨的海边"
                              value={background}
                              onChange={(e) => setBackground(e.target.value)}
                            />
                          </label>
                          <label>
                            和摄影助手聊聊
                            <textarea
                              maxLength={500}
                              placeholder="保留这套穿搭，拍一张暖色胶片风的全身照"
                              value={style}
                              onChange={(e) => setStyle(e.target.value)}
                            />
                          </label>
                          <p className="form-note">
                            点击发送会提交三视图、上一张创作照片和文字要求，消耗
                            1 次额度。
                          </p>
                          <button
                            className="button primary"
                            disabled={
                              !configured ||
                              disabled ||
                              !(style.trim() || background.trim())
                            }
                            onClick={() => generate(true)}
                          >
                            {busy === "portrait"
                              ? waiting
                              : active.portrait
                                ? "发送并调整照片"
                                : "发送并生成照片"}
                          </button>
                        </div>
                      </details>
                    )}
                    {active && error && (
                      <p role="alert" className="form-error">
                        {error}
                      </p>
                    )}
                  </div>
                  {measured.length > 0 && (
                    <div className="trial-measurements">
                      <small>身材数据 · 仅供自己参考，不上传</small>
                      <dl>
                        {measured.map(({ key, label, unit }) => (
                          <div key={key}>
                            <dt>{label}</dt>
                            <dd>
                              {measurements?.[key]} {unit}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  )}
                </div>
              )}
            </fieldset>
            {compare && notice && (
              <p className="studio-notice" role="status">
                {notice}
              </p>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}

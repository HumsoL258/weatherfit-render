"use client";

import { useId, useMemo, useState } from "react";
import { ChevronDown, ScanLine } from "lucide-react";
import { advisePurchase } from "@/lib/purchase-advisor";
import type { Garment, Wish } from "@/lib/weatherfit";
import { canFit } from "@/lib/wish-fitting";

type PurchaseAdvisorProps = {
  wish: Wish;
  wardrobe: Garment[];
  budget?: number;
  onBudget?: (n: number | undefined) => void;
  onTryLook?: (items: Garment[]) => void;
  onTryOwned?: (item: Garment) => void;
  compact?: boolean;
  inSet?: boolean;
};

function describe(item: Garment | Wish) {
  const color = item.color?.trim();
  return color &&
    !/未标注|未指定|未知/.test(color) &&
    !item.name.includes(color.replace(/色$/, ""))
    ? `${item.name}（${color}）`
    : item.name;
}

export function PurchaseAdvisor(props: PurchaseAdvisorProps) {
  return <Advice key={props.wish.id} {...props} />;
}

function parseLimit(amount: string) {
  const input = amount.normalize("NFKC").trim();
  return !input
    ? undefined
    : /^\d+(?:\.\d{0,2})?$/.test(input)
      ? Number(input)
      : NaN;
}
function Advice({
  wish,
  wardrobe,
  budget,
  onBudget,
  onTryLook: tryLook,
  onTryOwned,
  compact,
  inSet,
}: PurchaseAdvisorProps) {
  const [amount, setAmount] = useState(String(budget ?? ""));
  const noteId = useId();
  const limit = inSet ? budget : parseLimit(amount);
  const advice = useMemo(
    () => advisePurchase(wish, wardrobe, limit),
    [wish, wardrobe, limit],
  );
  const { title, reason, priceLabel, budgetNote, looks, lookHint, similar } =
    advice;
  // Shoes and accessories can accompany a garment, but cannot start a session.
  const onTryLook = canFit(wish.category) ? tryLook : undefined;
  const body = (
    <div className="purchase-body">
      {!compact && (
        <div className="purchase-product">
          <small>
            {wish.unlinked ? "手动记录" : wish.market} · {wish.category}
          </small>
          <h3>{describe(wish)}</h3>
        </div>
      )}
      <div className="purchase-verdict" role="status">
        {!compact && <strong>{title}</strong>}
        <p>{reason}</p>
      </div>
      {!wish.isSearch && (
        <div>
          <div className="purchase-price">
            <strong>{priceLabel}</strong>
            {!inSet && (
              <label>
                本次预算（元）
                <input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="选填"
                  value={amount}
                  aria-invalid={limit !== undefined && !Number.isFinite(limit)}
                  aria-describedby={noteId}
                  onChange={(e) => {
                    const amount = e.target.value;
                    setAmount(amount);
                    const value = parseLimit(amount);
                    if (value === undefined || Number.isFinite(value))
                      onBudget?.(value);
                  }}
                />
              </label>
            )}
          </div>
          <small aria-live="polite" id={noteId}>
            {inSet && limit != null
              ? "扣除其他待购款后，可用 ¥" + limit + "。"
              : ""}
            {budgetNote}
          </small>
        </div>
      )}
      {similar.length > 0 && (
        <section>
          <h4>衣橱里的相似款</h4>
          <ul>
            {similar.map(({ item, reason: match }, index) => (
              <li key={item.id}>
                <div id={`${noteId}-old-${index}`}>
                  {describe(item)}
                  <small>{match}</small>
                </div>
                {onTryOwned && canFit(item.category) && (
                  <button
                    type="button"
                    className="text-button"
                    aria-describedby={`${noteId}-old-${index}`}
                    onClick={() => onTryOwned(item)}
                  >
                    试穿旧衣
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h4>用这件搭配已有衣物{looks.length > 0 && ` · ${looks.length} 套`}</h4>
        <small>{lookHint}</small>
        {!compact && onTryLook && looks.length > 0 && (
          <small>点「试穿这套」时，未收藏的商品会自动加入待购。</small>
        )}
        {looks.length > 0 && (
          <ol>
            {looks.map((items, index) => (
              <li key={JSON.stringify(items.map((g) => g.id))}>
                <span aria-hidden="true">0{index + 1}</span>
                <div id={`${noteId}-look-${index}`}>
                  {items.map((item, i) => (
                    <span className="purchase-piece" key={item.id}>
                      {i > 0 && " ＋ "}
                      {describe(item)}
                    </span>
                  ))}
                </div>
                {onTryLook && (
                  <button
                    type="button"
                    className="button secondary"
                    aria-describedby={`${noteId}-look-${index}`}
                    onClick={() => onTryLook(items)}
                  >
                    <ScanLine size={15} aria-hidden="true" />
                    试穿这套
                  </button>
                )}
              </li>
            ))}
          </ol>
        )}
        {onTryLook && looks.length > 0 && (
          <small>鞋履和配饰需提供照片才能参与整套试穿。</small>
        )}
        {!canFit(wish.category) && looks.length > 0 && (
          <small>
            待购鞋履和配饰暂不能发起试穿，加入衣橱后可配合衣服和单品照一起试穿。
          </small>
        )}
      </section>
    </div>
  );
  if (!compact) return <section className="purchase-advisor">{body}</section>;
  return (
    <details className="purchase-advisor">
      <summary>
        购买建议
        <strong aria-live="polite">{title}</strong>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      {body}
    </details>
  );
}

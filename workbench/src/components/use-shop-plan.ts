"use client";
import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { localShopPlan, outfitKey, validShopPlan } from "@/lib/shop-planner";
import type { ShopRequest } from "@/lib/shopping";
import type { Category, Outfit } from "@/lib/weatherfit";

export function useShopPlan(
  shop: ShopRequest,
  setShop: Dispatch<SetStateAction<ShopRequest>>,
) {
  const controller = useRef<AbortController | null>(null);
  const [pending, setPending] = useState<ShopRequest>();
  useEffect(() => () => controller.current?.abort(), []);
  async function recommend(
    message: string,
    request: ShopRequest,
    outfit: Outfit,
    gap?: Category,
  ) {
    controller.current?.abort();
    setPending(undefined);
    if (request.blocked || !request.open || request.strict) {
      setShop({ ...request, brief: undefined });
      return;
    }
    const local = localShopPlan(message, request, outfit, gap);
    const brief = {
      message,
      plan: local,
      source: "rules" as const,
      base: outfitKey(outfit),
    };
    const draft = { ...request, category: local.category, brief };
    setShop(draft);
    if (/https?:\/\/|淘口令|[0-9]{7,}/i.test(message)) return;
    setPending(draft);
    const abort = new AbortController();
    controller.current = abort;
    try {
      const response = await fetch("/api/workbench/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.any([abort.signal, AbortSignal.timeout(12500)]),
        body: JSON.stringify({
          mode: "shop",
          message,
          shopping: {
            items: outfit.items.map(({ category, name, color }) => ({
              category,
              name: name.slice(0, 42),
              color,
            })),
            occasion: local.occasion,
            temperature: outfit.forecastAvailable
              ? Math.round(outfit.temperature)
              : undefined,
            category: request.category ?? gap,
            kind: request.kind,
            budget: request.budget,
            fit: request.fit,
            color: request.color,
            avoid: request.avoid,
          },
        }),
      });
      if (!response.ok || abort.signal.aborted) return;
      const body = await response.json();
      const plan =
        body.source === "shuai" &&
        validShopPlan(body.plan, {
          ...request,
          category: request.category ?? gap,
        });
      if (!plan || abort.signal.aborted) return;
      // Later edits, undo, dismissal and new questions win over a delayed answer.
      setShop((current) =>
        current === draft
          ? {
              ...draft,
              category: plan.category,
              brief: { ...brief, source: "shuai", plan },
            }
          : current,
      );
    } catch {
      // The local outfit and validated product filters remain usable offline.
    } finally {
      if (!abort.signal.aborted) setPending(undefined);
    }
  }
  return {
    recommend,
    planning: !!pending && pending === shop,
    stopPlanning: () => {
      controller.current?.abort();
      setPending(undefined);
    },
  };
}

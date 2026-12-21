"use client";
import { useEffect, useState } from "react";
import { asksLive, liveParams, type LiveResponse } from "@/lib/live-query";
import type { ShopRequest } from "@/lib/shopping";
import type { Category } from "@/lib/weatherfit";

export function useLiveProducts(
  request: ShopRequest,
  category: Category,
  submitted: number,
  allowed: boolean,
) {
  // Explicit searches and submitted follow-ups only. Editing a filter never
  // sends a request per keystroke. Superseded responses cannot replace a new turn.
  const [choice, choose] = useState({ turn: -1, active: false, attempt: 0 });
  const [reply, setReply] = useState<{ key: string; data: LiveResponse }>();
  const message = request.direct || request.brief?.message || "";
  const typed = !!submitted && asksLive(message);
  const follow =
    !!submitted &&
    choice.active &&
    submitted > choice.turn &&
    !/不(?:用|要|想|需要)?(?:再)?(?:实时|联网|上网|全网|在线)|返回目录|只看目录/.test(
      message,
    );
  if (choice.turn !== submitted) {
    choose({
      turn: submitted,
      active: typed || follow,
      attempt: choice.attempt + 1,
    });
  }
  const active = allowed && choice.active;
  const params = liveParams(request, category).toString();
  const key = JSON.stringify([submitted, params, choice.attempt]);
  const data = active && reply?.key === key ? reply.data : undefined;
  function select(enabled: boolean) {
    choose((prev) => ({
      turn: submitted,
      active: enabled,
      attempt: prev.attempt + 1,
    }));
  }
  useEffect(() => {
    if (!active) return;
    const abort = new AbortController();
    let expiry: number | undefined;
    async function load() {
      try {
        const response = await fetch("/api/workbench/live-products?" + params, {
          cache: "no-store",
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(15500)]),
        });
        const result: LiveResponse = await response.json();
        if (
          !Array.isArray(result.items) ||
          !Array.isArray(result.sources) ||
          !result.status ||
          (result.status === "ok" && (!response.ok || !result.items.length))
        )
          throw Error();
        if (abort.signal.aborted) return;
        setReply({ key, data: result });
        // Prices and stock can change while a tab is left open. Do not
        // quietly re-query merchants without another user action.
        if (result.status === "ok") {
          expiry = window.setTimeout(() => {
            if (!abort.signal.aborted)
              setReply({
                key,
                data: {
                  ...result,
                  items: [],
                  status: "unavailable",
                  message: "联网结果已超过 5 分钟，请重新搜索以核对价格。",
                },
              });
          }, 5 * 60_000);
        }
      } catch {
        if (!abort.signal.aborted)
          setReply({
            key,
            data: {
              items: [],
              sources: [],
              checked: "",
              status: "unavailable",
              message: "暂时无法联网核实商品，请稍后重试。",
            },
          });
      }
    }
    const timer = window.setTimeout(load, 0);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(expiry);
      abort.abort();
    };
  }, [active, key, params]);
  return { active, select, data, loading: active && !data };
}

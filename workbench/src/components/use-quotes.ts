"use client";

import { useEffect, useState } from "react";
import type { Quote } from "@/lib/shopping";

// /api/workbench/offers accepts no more than six catalog IDs. Only continue when
// earlier pages could not fill this batch within the requested ceiling.
export function useQuotes(
  ids: string[],
  auto = false,
  budget?: number,
  limit = Infinity,
) {
  const query = ids.join(",");
  const key = JSON.stringify([query, auto, budget, limit]);
  const [state, setState] = useState<{
    key: string;
    rows: Quote[];
    checked: string[];
    failed: boolean;
  }>();
  const [attempt, refresh] = useState(0);
  useEffect(() => {
    if (!query) return;
    const abort = new AbortController();
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(9500)]);
    const list = query.split(",");
    async function load() {
      const rows: Quote[] = [];
      const checked: string[] = [];
      let failed = false;
      try {
        for (let start = 0; start < list.length; start += 6) {
          const chunk = list.slice(start, start + 6);
          const params = new URLSearchParams();
          if (auto) params.set("auto", "1");
          for (const id of chunk) params.append("id", id);
          const res = await fetch("/api/workbench/offers?" + params, {
            signal,
            cache: "no-store",
          });
          if (!res.ok) throw Error();
          const data = await res.json();
          if (!Array.isArray(data)) throw Error();
          rows.push(
            ...data.filter(
              (q) =>
                q &&
                chunk.includes(q.id) &&
                Number.isFinite(q.price) &&
                q.price > 0 &&
                (!auto || q.source === "licensed"),
            ),
          );
          checked.push(...chunk);
          if (
            rows.filter((q) => q.price <= (budget ?? Infinity)).length >= limit
          )
            break;
        }
      } catch {
        failed = true;
      }
      if (!abort.signal.aborted) setState({ key, rows, checked, failed });
    }
    void load();
    const refreshOnReturn = () => refresh((n) => n + 1);
    window.addEventListener("focus", refreshOnReturn);
    return () => {
      abort.abort();
      window.removeEventListener("focus", refreshOnReturn);
    };
  }, [query, key, attempt, auto, budget, limit]);
  const current = state?.key === key ? state : undefined;
  return {
    rows: current?.rows ?? [],
    checked: current?.checked ?? [],
    failed: current?.failed ?? false,
    loading: !!query && !current,
    retry: () => {
      setState(undefined);
      refresh((n) => n + 1);
    },
  };
}

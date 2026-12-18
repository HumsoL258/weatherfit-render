"use client";

import { useEffect, useState } from "react";
import type { Quote } from "@/lib/shopping";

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

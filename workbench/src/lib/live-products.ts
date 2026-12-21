import type { ExternalProduct } from "./shopping";
import type { LiveQuery, LiveResponse } from "./live-query";
import { offerPolicy, type Terminal } from "./offer-policy";
import { rememberLiveIds } from "./shop-store";
import { productKey } from "./product-key";
import catalog from "../../shared/offers.json";
import brands from "../../shared/brand-products.json";
import { searchJd, supportsJd } from "./live-jd";
import { searchZara, supportsZara } from "./live-zara";
import { searchHm } from "./live-hm";

const providers = [
  { market: "H&M", supports: () => true, search: searchHm },
  { market: "京东", supports: supportsJd, search: searchJd },
  { market: "ZARA", supports: supportsZara, search: searchZara },
] as const;

const reviewedJd = new Set(catalog.items.map((o) => o.sku));
const unavailable = new Set(
  brands.items
    .filter((o) => "unavailable" in o && o.unavailable)
    .map((o) => o.id),
);

function validItem(o: ExternalProduct, q: LiveQuery) {
  if (
    o.category !== q.category ||
    (q.kind && o.kind !== q.kind) ||
    (q.color && !o.color.includes(q.color)) ||
    (q.fit && q.fit !== o.fit && o.fit !== "通用") ||
    !Number.isFinite(o.price) ||
    o.price <= 0 ||
    o.price > (q.budget ?? 99999) ||
    q.avoid.some((term) =>
      (o.color + o.kind + o.name + o.fit + "装" + o.fit + "款").includes(term),
    )
  )
    return false;
  switch (o.market) {
    case "京东":
      // Existing contracted or audited SKUs stay on the catalogue path.
      return (
        /^\d{8,16}$/.test(o.sku) &&
        !reviewedJd.has(o.sku) &&
        o.id === "jd-" + o.sku &&
        o.url === "https://item.m.jd.com/product/" + o.sku + ".html"
      );
    case "H&M":
      return (
        /^\d{10}$/.test(o.sku) &&
        o.id === "hm-" + o.sku &&
        o.url ===
          "https://www.hm.com.cn/items/espier-detail?article_number=" + o.sku
      );
    case "ZARA":
      return (
        /^\d{4}\/\d{3}\/\d{3}$/.test(o.sku) &&
        o.id === "zara-" + o.sku.replaceAll("/", "") &&
        /^https:\/\/www\.zara\.cn\/cn\/zh\/(?:[\w-]|%[A-Fa-f0-9]{2})+-p\d{8}\.html(?:\?v1=\d+)?$/.test(
          o.url,
        )
      );
    default:
      return false;
  }
}

export function liveNotice(
  status: LiveResponse["status"],
  message: string,
  sources: string[] = [],
): LiveResponse {
  return {
    items: [],
    sources,
    checked: new Date().toISOString(),
    status,
    message,
  };
}
export async function liveProducts(
  q: LiveQuery,
  client: Terminal,
  signal: AbortSignal,
): Promise<LiveResponse> {
  const disabled = () => process.env.WEATHERFIT_LIVE_DISABLED === "1";
  const stopped = () => liveNotice("disabled", "实时搜索暂未开放。");
  if (disabled() || !offerPolicy(client).enabled) return stopped();
  const matches = providers.filter(
    (p) =>
      (!q.market || p.market === q.market) &&
      p.market !== q.skipMarket &&
      p.supports(q),
  );
  if (!matches.length)
    return liveNotice(
      "unsupported",
      "当前平台或品类还不支持实时搜索，可用下方入口去平台搜索。",
    );
  const available = matches.filter(
    (p) =>
      p.market === "京东" || process.env.WEATHERFIT_BRANDS_DISABLED !== "1",
  );
  if (!available.length) return stopped();
  const stop = AbortSignal.any([signal, AbortSignal.timeout(12000)]);
  const results = await Promise.allSettled(
    available.map((p) => p.search(q, stop)),
  );
  signal.throwIfAborted();
  const policy = offerPolicy(client);
  if (disabled() || !policy.enabled) return stopped();
  const items: ExternalProduct[] = [],
    sources: string[] = [],
    failed: string[] = [];
  const seen = new Set<string>();
  for (const [index, result] of results.entries()) {
    const market = available[index].market;
    if (market !== "京东" && process.env.WEATHERFIT_BRANDS_DISABLED === "1")
      continue;
    if (result.status === "rejected") {
      failed.push(market);
      continue;
    }
    sources.push(market);
    for (const o of result.value) {
      if (
        o.market !== market ||
        unavailable.has(o.id) ||
        policy.blocked.has(o.id) ||
        !validItem(o, q)
      )
        continue;
      const key = productKey(o.url);
      if (seen.has(o.id) || seen.has(key)) continue;
      seen.add(o.id);
      seen.add(key);
      items.push({ ...o, image: policy.publicImages ? o.image : undefined });
    }
  }
  if (!sources.length)
    return liveNotice("unavailable", "商家页面暂时无法核实，请稍后重试。");
  const warning = failed.length ? failed.join("、") + " 暂未响应。" : "";
  rememberLiveIds(items.map((o) => o.id));
  return {
    ...liveNotice(
      items.length ? "ok" : "empty",
      (items.length ? "" : "本次没有核实到符合条件的商品。") + warning,
      sources,
    ),
    items,
  };
}

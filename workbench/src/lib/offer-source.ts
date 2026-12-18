import { jdGallery } from "./product-images";
import catalog from "../../shared/offers.json";
import { productUrl, type Offer, type Quote } from "./shopping";
import type { AuditEntry } from "./offer-audit-state";

// The page's selected SKU and shop must match our reviewed row, even if a
// replacement has the same brand and description. Never execute page scripts.
export function jdIdentity(html: string) {
  const config = html.match(
    /\bvar\s+pageConfig\s*=\s*\{[\s\S]{0,1800}?\bproduct:\s*\{([^}]{0,2600})\}/,
  )?.[1];
  return {
    sku: config?.match(/\bskuid:\s*["']?(\d+)/)?.[1],
    shopId: config?.match(/\bshopId:\s*["']?(\d+)/)?.[1],
  };
}

export function readQuote(o: Offer, html: string): Quote | null | undefined {
  const title = html.match(/<title>(.*?)<\/title>/i)?.[1];
  if (/商品已下架|商品已售罄|暂时无货|商品不存在/.test(html)) return null;
  if (!title || !html.includes("sku-name-title")) return undefined;
  if (!o.match.every((word) => title.includes(word))) return null;
  const { sku, shopId } = jdIdentity(html);
  if ((sku && sku !== o.sku) || (shopId && shopId !== o.shopId)) return null;
  // Ignore prices from the carousel, coupon advertising and other SKUs.
  const priceBlock = html.match(
    /class="price-seo">([\s\S]{0,500}?)class="value">\s*(\d+(?:\.\d{1,2})?)\s*<\/div>/,
  );
  const price = Number(priceBlock?.[2]);
  if (
    !(price > 0 && price < 100000) ||
    /会员|券后|限量|优惠券|补贴价|预估|起价/.test(priceBlock?.[1] ?? "")
  )
    return null;
  const gallery = jdGallery(html);
  const images = o.images.filter((src) => gallery.includes(src));
  return {
    id: o.id,
    price,
    checked: new Date().toISOString(),
    images,
  };
}

export async function fetchQuote(o: Offer): Promise<Quote | null | undefined> {
  try {
    const response = await fetch(productUrl(o), {
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => {});
      if (
        response.status === 404 ||
        response.status === 410 ||
        (response.status >= 300 && response.status < 400)
      )
        return null;
      return undefined;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let html = "";
    try {
      while (html.length < 400000) {
        const { value, done } = await reader.read();
        if (done) break;
        html += decoder.decode(value, { stream: true });
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    const quote = readQuote(o, html);
    if (!quote) return quote;
    const identity = jdIdentity(html);
    // A partial response can only be used for a dated offline reference.
    return identity.sku && identity.shopId ? quote : undefined;
  } catch {
    return undefined;
  }
}

// Store raw public data only. Re-evaluate rights and takedowns on every request.
const cache = new Map<
  string,
  { until: number; result: Promise<Quote | null> }
>();
const unavailable = new Set<string>();

export function offlineQuote(
  o: Offer,
  entry?: AuditEntry,
  now = Date.now(),
): Quote | null {
  if (entry?.stopped) return null;
  const old = entry?.quote;
  const checked = old?.checked ?? catalog.checked;
  const age = now - Date.parse(old ? checked : checked + "T00:00:00+08:00");
  if (!(age >= 0 && age < 7 * 86400000)) return null;
  return {
    id: o.id,
    price: old?.price ?? o.price,
    checked,
    snapshot: true,
    images: old?.images?.filter((src) => o.images.includes(src)) ?? o.images,
  };
}

export function checkedQuote(o: Offer, entry?: AuditEntry) {
  if (entry?.stopped) return Promise.resolve(null);
  const saved = cache.get(o.id);
  if (saved && saved.until > Date.now()) return saved.result;
  const result = fetchQuote(o).then((q) => {
    if (q === null) unavailable.add(o.id);
    if (q) unavailable.delete(o.id);
    if (q !== undefined) return q;
    return unavailable.has(o.id) ? null : offlineQuote(o, entry);
  });
  cache.set(o.id, { until: Date.now() + 300000, result });
  return result;
}

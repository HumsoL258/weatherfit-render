import { jdGallery } from "./product-images";
import catalog from "../../shared/offers.json";
import { productUrl, type Offer, type Quote } from "./shopping";

export function readQuote(o: Offer, html: string): Quote | null | undefined {
  const title = html.match(/<title>(.*?)<\/title>/i)?.[1];
  if (/商品已下架|商品已售罄|暂时无货|商品不存在/.test(html)) return null;
  if (!title || !html.includes("sku-name-title")) return undefined;
  if (!o.match.every((word) => title.includes(word))) return null;
  // Ignore prices from the carousel, coupon advertising and other SKUs.
  const price = Number(
    html.match(
      /class="price-seo">[\s\S]{0,500}?class="value">\s*(\d+(?:\.\d{1,2})?)\s*<\/div>/,
    )?.[1],
  );
  if (!(price > 0 && price < 100000)) return null;
  // Other shots in the same gallery may be different colour variants.
  const gallery = jdGallery(html);
  const images = o.images.filter((src) => gallery.includes(src));
  return {
    id: o.id,
    price,
    checked: new Date().toISOString(),
    images: images.length ? images : undefined,
  };
}

export async function fetchQuote(o: Offer): Promise<Quote | null | undefined> {
  try {
    const response = await fetch(productUrl(o), {
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 404 || response.status === 410) return null;
    if (!response.ok || !response.body) return undefined;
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
    return readQuote(o, html);
  } catch {
    return undefined;
  }
}

// Bound the cache and outbound requests to the hand-reviewed catalogue only.
const cache = new Map<
  string,
  { until: number; result: Promise<Quote | null> }
>();
export function checkedQuote(o: Offer) {
  const saved = cache.get(o.id);
  if (saved && saved.until > Date.now()) return saved.result;
  const result = fetchQuote(o).then((q) => {
    if (q !== undefined) return q;
    const age = Date.now() - Date.parse(catalog.checked + "T00:00:00+08:00");
    return age >= 0 && age < 7 * 86400000
      ? { id: o.id, price: o.price, checked: catalog.checked, snapshot: true }
      : null;
  });
  cache.set(o.id, { until: Date.now() + 300000, result });
  return result;
}

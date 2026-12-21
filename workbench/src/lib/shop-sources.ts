// Node only. No clothes, personal queries or merchant credentials are sent to another service.
// An authorized provider may publish a short-lived, reviewed private feed through this adapter.
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import seed from "../../shared/brand-products.json";
import { categories, parseProductLink, type Market } from "./weatherfit";
import { productKey } from "./product-key";
import { blockedOffers } from "./shop-store";
import type { ExternalProduct } from "./shopping";
import type { Terminal } from "./offer-policy";

type Raw = Record<string, unknown>;
export interface ShoppingSource {
  readonly name: string;
  items(client: Terminal, now: number): ExternalProduct[];
}
function limited(v: unknown, max = 70): v is string {
  return (
    typeof v === "string" &&
    v.trim().length > 0 &&
    v.length <= max &&
    !/[\u0000-\u001f<>]/.test(v)
  );
}

// Only product photos from the reviewed brand catalogue can be embedded.
// Partner feeds have a separate scope for images.
function brandPhoto(market: string, value: unknown) {
  if (
    process.env.WEATHERFIT_PUBLIC_IMAGES_DISABLED === "1" ||
    !limited(value, 1200)
  )
    return;
  const prefix =
    market === "H&M"
      ? "https://asset.hm.com.cn/media/catalog/product/"
      : "https://static.zara.cn/assets/public/";
  if (value.startsWith(prefix) && !/[\\\s#]|\.\./.test(value)) return value;
}
function normalize(
  row: Raw,
  now: number,
  official: boolean,
): ExternalProduct | undefined {
  const { id, url, sku, name, price, color, kind, fit, checked, category } =
    row;
  const market = official ? row.market : row.brand;
  if (
    !limited(id, 80) ||
    !/^[a-zA-Z0-9_-]+$/.test(id) ||
    !limited(url, 1300) ||
    !limited(sku, 48) ||
    !limited(name) ||
    !limited(color, 24) ||
    !limited(kind, 18) ||
    !limited(category, 12) ||
    !limited(market, 12) ||
    !limited(fit, 10) ||
    !limited(checked, 40) ||
    !["男", "女", "通用"].includes(fit) ||
    !categories.some((c) => c === category) ||
    typeof price !== "number" ||
    !Number.isFinite(price) ||
    price <= 0 ||
    price > 99999 ||
    !url.startsWith("https://") ||
    parseProductLink(url)?.market !== market
  )
    return;
  const age = now - Date.parse(checked);
  if (!(age >= 0 && age < (official ? 60 * 60_000 : 7 * 86400000))) return;
  if (official) {
    if (
      !["淘宝", "天猫", "唯品会", "拼多多"].includes(market) ||
      !id.startsWith("partner-") ||
      !limited(row.shop)
    )
      return;
  } else if (
    row.unavailable === true ||
    !["ZARA", "H&M"].includes(market) ||
    id.startsWith("partner-")
  )
    return;
  return {
    id,
    name,
    url,
    sku,
    category,
    kind,
    fit,
    color,
    price,
    market: market as Market,
    checked,
    image: official ? undefined : brandPhoto(market, row.image),
    shop: official ? String(row.shop) : market + " 中国官网",
    variant: limited(row.variant) ? row.variant : color + " · 规格请在店内核对",
    ad: official && row.ad === true,
    commission: official && row.commission === true,
  };
}
export const brands: ShoppingSource = {
  name: "brand",
  items(_client, now) {
    if (process.env.WEATHERFIT_BRANDS_DISABLED === "1") return [];
    return (seed.items as Raw[]).flatMap(
      (row) => normalize(row, now, false) ?? [],
    );
  },
};
export function authorizedFeed(
  data: unknown,
  client: Terminal,
  now = Date.now(),
): ExternalProduct[] {
  if (
    !data ||
    typeof data !== "object" ||
    !("version" in data) ||
    data.version !== 1 ||
    !("items" in data) ||
    !Array.isArray(data.items) ||
    data.items.length > 100
  )
    return [];
  const items: ExternalProduct[] = [];
  for (const r of data.items) {
    if (
      !r ||
      typeof r !== "object" ||
      !limited(r.evidence, 120) ||
      !limited(r.expires, 50) ||
      !(Date.parse(r.expires) > now) ||
      !Array.isArray(r.clients) ||
      !r.clients.includes(client) ||
      !Array.isArray(r.scopes) ||
      !["link", "price", "recommend"].every((k) => r.scopes.includes(k)) ||
      r.available !== true ||
      r.priceType !== "standard" ||
      typeof r.ad !== "boolean" ||
      typeof r.commission !== "boolean"
    )
      continue;
    if (r.commission && (!r.ad || !r.scopes.includes("commission"))) continue;
    if (
      r.ad &&
      (process.env.WEATHERFIT_OFFER_ADS !== "1" || !r.scopes.includes("ad"))
    )
      continue;
    // A promoted link must not enter a client without a visible disclosure.
    if (client === "android" && r.ad) continue;
    const item = normalize(r, now, true);
    if (item) items.push(item);
  }
  return items;
}
const partner: ShoppingSource = {
  name: "partner",
  items(client, now) {
    const file = process.env.WEATHERFIT_PARTNER_CATALOG;
    if (!file) return [];
    const path = resolve(/*turbopackIgnore: true*/ file);
    if (statSync(/*turbopackIgnore: true*/ path).size > 524288) return [];
    return authorizedFeed(
      JSON.parse(
        readFileSync(/*turbopackIgnore: true*/ path, "utf8").replace(
          /^\uFEFF/,
          "",
        ),
      ),
      client,
      now,
    );
  },
};
export function catalogRows(
  client: Terminal,
  now = Date.now(),
  sources: ShoppingSource[] = [brands, partner],
) {
  const seen = new Set<string>(),
    ids = new Set<string>();
  const rows: ExternalProduct[] = [];
  for (const source of sources) {
    try {
      for (const item of source.items(client, now)) {
        const key = productKey(item.url);
        if (seen.has(key) || ids.has(item.id)) continue;
        seen.add(key);
        ids.add(item.id);
        rows.push(item);
      }
    } catch {
      /* An unavailable source cannot take the other sources offline. */
    }
  }
  return rows;
}
export function extraOffers(client: Terminal, enabled: boolean) {
  if (!enabled) return [];
  const disabled = new Set([
    ...(process.env.WEATHERFIT_OFFER_DISABLED_IDS || "")
      .split(",")
      .map((s) => s.trim()),
    ...blockedOffers(),
  ]);
  return catalogRows(client).filter((o) => !disabled.has(o.id));
}
export function knownSourceId(id: unknown) {
  return (
    (typeof id === "string" &&
      (seed.items as Raw[]).some((r) => r.id === id)) ||
    (typeof id === "string" &&
      id.startsWith("partner-") &&
      (["web", "android"] as const).some((c) =>
        catalogRows(c).some((i) => i.id === id),
      ))
  );
}
export function knownBrand(url: string) {
  return (seed.items as Raw[]).find(
    (r) => typeof r.url === "string" && productKey(r.url) === productKey(url),
  );
}

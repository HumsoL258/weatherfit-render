import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import catalog from "../../shared/offers.json";
import { auditFor, auditState } from "./offer-audit-state";
import { blockedOffers } from "./shop-store";
import type { OfferDetails } from "./offer-details";
import type { Offer, Quote } from "./shopping";

export type Terminal = "web" | "android";
export type MerchantGrant = {
  id: string;
  sku: string;
  shopId: string;
  evidence: string;
  expires: string;
  clients: Terminal[];
  scopes: string[];
  availability?: {
    checked: string;
    stock: "available" | "unavailable";
    dispatchDays?: number;
  };
};

const scopes = [
  "link",
  "price",
  "recommend",
  "images",
  "tryOn",
  "ad",
  "commission",
];
function isoTime(s: string) {
  return (
    typeof s === "string" &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(
      s,
    ) &&
    Number.isFinite(Date.parse(s))
  );
}

// The operator reviews the evidence outside this app. File contents and
// identifiers of contracts must never be returned by a public API.
export function parseGrants(input: string) {
  const result = new Map<string, MerchantGrant>();
  const file = JSON.parse(input.replace(/^\uFEFF/, ""));
  if (file?.version !== 1 || !Array.isArray(file.grants))
    throw Error("请检查许可目录版本与商品列表");
  for (const [i, g] of (file.grants as MerchantGrant[]).entries()) {
    const o = catalog.items.find((row) => row.id === g?.id);
    const a = g?.availability;
    if (
      !o ||
      result.has(o.id) ||
      g.sku !== o.sku ||
      g.shopId !== o.shopId ||
      !isoTime(g.expires) ||
      typeof g.evidence !== "string" ||
      !g.evidence.trim() ||
      !Array.isArray(g.clients) ||
      !g.clients.length ||
      !g.clients.every((c) => c === "web" || c === "android") ||
      !Array.isArray(g.scopes) ||
      !g.scopes.every((s) => scopes.includes(s)) ||
      !["link", "price", "recommend"].every((s) => g.scopes.includes(s)) ||
      (g.scopes.includes("tryOn") && !g.scopes.includes("images")) ||
      (g.scopes.includes("commission") && !g.scopes.includes("ad")) ||
      (a &&
        (!isoTime(a.checked) ||
          !["available", "unavailable"].includes(a.stock) ||
          (a.dispatchDays !== undefined &&
            !(
              Number.isInteger(a.dispatchDays) &&
              a.dispatchDays >= 0 &&
              a.dispatchDays <= 60
            ))))
    )
      throw Error(
        "请核对许可目录第 " + (i + 1) + " 条的商品、授权、范围和时间",
      );
    result.set(o.id, g);
  }
  return result;
}

function grants() {
  const path = process.env.WEATHERFIT_OFFER_GRANTS;
  if (!path) return new Map<string, MerchantGrant>();
  return parseGrants(
    readFileSync(
      /*turbopackIgnore: true*/ resolve(/*turbopackIgnore: true*/ path),
      "utf8",
    ),
  );
}

function active(g: MerchantGrant, client: Terminal, now: number) {
  if (!g.clients.includes(client) || Date.parse(g.expires) <= now) return false;
  if (g.availability?.stock === "unavailable") return false;
  if (g.scopes.includes("ad") && process.env.WEATHERFIT_OFFER_ADS !== "1")
    return false;
  return true;
}

export function detailFor(
  o: Offer,
  g: MerchantGrant | undefined,
  publicImages: boolean,
  now: number,
): OfferDetails {
  const a = g?.availability;
  const age = a ? now - Date.parse(a.checked) : Infinity;
  const fresh = a && a.stock === "available" && age >= 0 && age < 15 * 60_000;
  const imageUse = g
    ? g.scopes.includes("images")
      ? "display"
      : "none"
    : publicImages
      ? "reference"
      : "none";
  return {
    shop: o.shop,
    shopId: o.shopId,
    sku: o.sku,
    variant: o.variant,
    priceNote: o.priceNote,
    stock: fresh ? "商家报有货，结算时复核" : "库存待确认",
    delivery:
      fresh && a.dispatchDays !== undefined
        ? (a.dispatchDays === 0
            ? "商家预计当天发货"
            : "商家预计 " + a.dispatchDays + " 天内发货") + "，送达待确认"
        : "到货时间待确认",
    source: g ? "licensed" : "public",
    validUntil: g?.expires,
    ad: g?.scopes.includes("ad") ?? false,
    commission: g?.scopes.includes("commission") ?? false,
    imageUse,
    tryOnAllowed: g?.scopes.includes("tryOn") ?? false,
  };
}

export function offerPolicy(client: Terminal = "web", now = Date.now()) {
  const blocked = new Set<string>();
  const details = new Map<string, OfferDetails>();
  let enabled = process.env.WEATHERFIT_OFFERS_DISABLED !== "1";
  const publicImages = process.env.WEATHERFIT_PUBLIC_IMAGES_DISABLED !== "1";
  try {
    const approved = grants();
    const reports = new Set(blockedOffers());
    const audit = auditState();
    const suspended = new Set(
      (process.env.WEATHERFIT_OFFER_DISABLED_IDS || "")
        .split(",")
        .map((s) => s.trim()),
    );
    for (const id of [...suspended, ...reports])
      if (/^(?:hm|zara|jd)-\d+$/.test(id)) blocked.add(id);
    for (const o of catalog.items) {
      const g = approved.get(o.id);
      if (
        !enabled ||
        reports.has(o.id) ||
        suspended.has(o.id) ||
        auditFor(o, audit)?.stopped ||
        (g && !active(g, client, now))
      ) {
        blocked.add(o.id);
        continue;
      }
      details.set(o.id, detailFor(o, g, publicImages, now));
    }
    return { enabled, publicImages, blocked, details, audit };
  } catch {
    // Never downgrade a malformed or unreadable merchant file to public access.
    enabled = false;
    details.clear();
    for (const o of catalog.items) blocked.add(o.id);
    return { enabled, publicImages: false, blocked, details, audit: undefined };
  }
}

export function offerStatus(client: Terminal = "web") {
  const { enabled, publicImages, blocked, details } = offerPolicy(client);
  const matching = (fn: (d: OfferDetails) => boolean) =>
    [...details].filter(([, d]) => fn(d)).map(([id]) => id);
  return {
    enabled,
    publicImages,
    blocked: [...blocked],
    licensed: matching((d) => d.source === "licensed"),
    displayImages: matching((d) => d.imageUse === "display"),
    tryOnImages: matching((d) => !!d.tryOnAllowed),
    ad: matching((d) => !!d.ad),
    commission: matching((d) => !!d.commission),
  };
}

export function applyPolicy(
  q: Quote | null,
  details: OfferDetails | undefined,
  auto: boolean,
) {
  if (!q || !details || (auto && details.source !== "licensed")) return null;
  if (q.snapshot && (auto || details.ad)) return null;
  return {
    ...q,
    ...details,
    images: details.imageUse === "none" ? [] : q.images,
    ...(q.snapshot ? { stock: "库存待确认", delivery: "到货时间待确认" } : {}),
  };
}

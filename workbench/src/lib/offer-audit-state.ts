import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Offer, Quote } from "./shopping";

export type AuditEntry = {
  sku: string;
  shopId: string;
  status: "ok" | "unavailable" | "unknown";
  // A timeout cannot clear a previously verified block.
  stopped: boolean;
  quote?: Quote;
};

export type AuditState = { checked: string; items: Record<string, AuditEntry> };

export function auditDirectory() {
  return resolve(
    /*turbopackIgnore: true*/ process.env.WEATHERFIT_DATA || ".local-data",
    "offer-audit",
  );
}

// Published by a single atomic rename. All readers see the same last complete sweep.
export function auditState(): AuditState | undefined {
  try {
    return JSON.parse(
      readFileSync(
        /*turbopackIgnore: true*/ resolve(
          /*turbopackIgnore: true*/ auditDirectory(),
          "latest.json",
        ),
        "utf8",
      ),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

export function auditFor(o: Offer, state: AuditState | undefined) {
  const row = state?.items[o.id];
  return row?.sku === o.sku && row.shopId === o.shopId ? row : undefined;
}

export function auditResult(
  o: Offer,
  q: Quote | null | undefined,
  previous?: AuditEntry,
): AuditEntry {
  const common = { sku: o.sku, shopId: o.shopId };
  if (q === null) return { ...common, status: "unavailable", stopped: true };
  if (q === undefined)
    return {
      ...common,
      status: "unknown",
      stopped: previous?.stopped ?? false,
      quote: previous?.quote,
    };
  return { ...common, status: "ok", stopped: false, quote: q };
}

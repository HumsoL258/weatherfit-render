import {
  allMarkets,
  categories,
  type Category,
  type Market,
} from "./weatherfit";
import type { ShopRequest, ExternalProduct } from "./shopping";
import rules from "../../shared/shopping-rules.json";

export type LiveQuery = {
  category: Category;
  kind: string;
  color: string;
  fit: string;
  budget?: number;
  avoid: string[];
  market?: Market;
  skipMarket?: Market;
};
export type LiveResponse = {
  items: ExternalProduct[];
  sources: string[];
  checked: string;
  status: "ok" | "empty" | "unavailable" | "unsupported" | "disabled";
  message: string;
};

export const liveCommand =
  /^(?:帮我|请|再)?(?:实时|联网|在线|全网)(?:搜(?:一下|索|一搜)?|查(?:一下|询)?|找(?:一下)?)?[。！!？?]?$/;
export const asksLive = (message: string) =>
  /(?:实时|联网|全网|在线|网上|上网)(?:帮我|给我|再)?(?:搜|查|找|推荐|看)|^(?:请|能否|可以)?(?:帮我搜|搜索|搜一下|搜一搜)/.test(
    message.replace(/\s/g, ""),
  ) &&
  !/(?:不(?:想|要|用|需要)?|别)(?:再)?(?:实时|联网|上网|全网|在线|搜)|只看目录|搜(?:一下|索|一搜)?(?:我的|已有的?)?(?:衣橱|衣柜|自己|现有)/.test(
    message,
  );

// Explicit projection: never forward the message, outfit, notes or location.
export function liveParams(request: ShopRequest, category: Category) {
  const params = new URLSearchParams({ category });
  for (const key of ["kind", "color", "fit", "market", "skipMarket"] as const) {
    if (request[key]) params.set(key, request[key]);
  }
  if (request.budget !== undefined)
    params.set("budget", String(request.budget));
  for (const term of request.avoid) params.append("avoid", term);
  return params;
}

const colors = new Set("黑 白 蓝 灰 粉 黄 红 紫 绿 棕 米 卡其 藏青".split(" "));
const kinds = new Set(Object.values(rules.kinds));
const exclusions = new Set([
  ...colors,
  ...kinds,
  "男款",
  "女款",
  "男装",
  "女装",
]);
const allowed = new Set([
  "client",
  "category",
  "kind",
  "color",
  "fit",
  "budget",
  "market",
  "skipMarket",
  "avoid",
]);

export function readLiveQuery(p: URLSearchParams): LiveQuery | undefined {
  if (p.size > 22) return;
  for (const key of p.keys())
    if (!allowed.has(key) || (key !== "avoid" && p.getAll(key).length > 1))
      return;
  const category = p.get("category") as Category;
  const kind = p.get("kind") || "";
  const fit = p.get("fit") || "";
  const color = (p.get("color") || "").replace(/色$/, "");
  const market = (p.get("market") || undefined) as Market | undefined;
  const skipMarket = (p.get("skipMarket") || undefined) as Market | undefined;
  const avoid = p.getAll("avoid");
  const amount = p.get("budget");
  if (
    !categories.includes(category) ||
    (kind &&
      (!kinds.has(kind) ||
        Object.entries(rules.categories).find(([re]) =>
          new RegExp(re).test(kind),
        )?.[1] !== category)) ||
    !["", "男", "女"].includes(fit) ||
    (color && !colors.has(color)) ||
    (market && !allMarkets.includes(market)) ||
    (skipMarket && !allMarkets.includes(skipMarket)) ||
    avoid.some((a) => !exclusions.has(a)) ||
    (amount !== null &&
      (!/^\d{1,5}(?:\.\d{1,2})?$/.test(amount) || Number(amount) <= 0)) ||
    !["web", "android"].includes(p.get("client") ?? "web")
  )
    return;
  return {
    category,
    kind,
    color,
    fit,
    market,
    skipMarket,
    avoid,
    budget: amount === null ? undefined : Number(amount),
  };
}

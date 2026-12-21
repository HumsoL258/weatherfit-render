import { readLiveQuery } from "@/lib/live-query";
import { liveNotice, liveProducts } from "@/lib/live-products";
import { allowShopRequest } from "@/lib/shop-store";

export const runtime = "nodejs";
let active = 0;
export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  const p = new URL(request.url).searchParams;
  const q = readLiveQuery(p);
  if (!q || request.headers.get("sec-fetch-site") === "cross-site")
    return Response.json(
      liveNotice("unsupported", "请检查品类、颜色或预算。"),
      { headers, status: 400 },
    );
  if (active >= 6 || !allowShopRequest(request, 18))
    return Response.json(liveNotice("unavailable", "查询较多，请稍后再试。"), {
      headers: { ...headers, "Retry-After": "60" },
      status: 429,
    });
  active++;
  try {
    const data = await liveProducts(
      q,
      p.get("client") === "android" ? "android" : "web",
      request.signal,
    );
    return Response.json(data, { headers });
  } catch {
    return Response.json(
      liveNotice("unavailable", "暂时无法联网核实商品，请稍后重试。"),
      { headers, status: 503 },
    );
  } finally {
    active--;
  }
}

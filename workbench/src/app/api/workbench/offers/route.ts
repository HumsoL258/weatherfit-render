import catalog from "../../../../../shared/offers.json";
import { checkedQuote } from "@/lib/offer-source";

export async function GET(request: Request) {
  const ids = new Set(new URL(request.url).searchParams.getAll("id"));
  const entries = catalog.items.filter((o) => ids.has(o.id));
  if (!entries.length || entries.length !== ids.size || entries.length > 6)
    return Response.json({ error: "请选择清单内的商品" }, { status: 400 });
  const quotes =
    process.env.WEATHERFIT_OFFERS_DISABLED === "1"
      ? []
      : (await Promise.all(entries.map(checkedQuote))).filter(Boolean);
  return Response.json(quotes, { headers: { "Cache-Control": "no-store" } });
}

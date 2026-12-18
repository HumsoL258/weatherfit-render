import catalog from "../../../../../shared/offers.json";
import { checkedQuote } from "@/lib/offer-source";
import { auditFor } from "@/lib/offer-audit-state";
import { applyPolicy, offerPolicy, offerStatus } from "@/lib/offer-policy";

const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const client = params.get("client") === "android" ? "android" : "web";
  if (params.get("status") === "1")
    return Response.json(offerStatus(client), { headers });
  const ids = new Set(params.getAll("id"));
  const entries = catalog.items.filter((o) => ids.has(o.id));
  if (!entries.length || entries.length !== ids.size || entries.length > 6)
    return Response.json(
      { error: "请选择清单内的商品" },
      { status: 400, headers },
    );

  const auto = params.get("auto") === "1";
  const before = offerPolicy(client);
  const authorized = entries.filter(
    (o) =>
      before.details.has(o.id) &&
      (!auto || before.details.get(o.id)?.source === "licensed"),
  );
  if (authorized.length === 0) return Response.json([], { headers });
  const quotes = await Promise.all(
    authorized.map((o) => checkedQuote(o, auditFor(o, before.audit))),
  );
  // An operator or a user can flag an item while a remote price is loading.
  const after = offerPolicy(client);
  return Response.json(
    quotes
      .map((q) => q && applyPolicy(q, after.details.get(q.id), auto))
      .filter(Boolean),
    { headers },
  );
}

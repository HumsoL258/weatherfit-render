import { extraOffers, knownSourceId } from "@/lib/shop-sources";
import { flagOffer, readShopBody, recentLiveId } from "@/lib/shop-store";
import { offerStatus } from "@/lib/offer-policy";
import catalog from "../../../../../shared/offers.json";

export function GET(req: Request) {
  const client =
    new URL(req.url).searchParams.get("client") === "android"
      ? "android"
      : "web";
  const status = offerStatus(client);
  const pilotPercent = Number(process.env.WEATHERFIT_SHOP_PILOT || 0);
  const pilot =
    status.enabled &&
    status.licensed.length >= 2 &&
    Number.isInteger(pilotPercent) &&
    pilotPercent >= 0 &&
    pilotPercent <= 100
      ? pilotPercent
      : 0;
  return Response.json(
    {
      ...status,
      liveDisabled: process.env.WEATHERFIT_LIVE_DISABLED === "1",
      brandsDisabled: process.env.WEATHERFIT_BRANDS_DISABLED === "1",
      brands: extraOffers(client, status.enabled),
      disabled: !status.enabled,
      pilot,
      approved: status.licensed,
      images: status.displayImages,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
export async function POST(req: Request) {
  const row = await readShopBody(req, 3);
  if (
    row?.type !== "report" ||
    (!catalog.items.some((o) => o.id === row.product) &&
      !knownSourceId(row.product) &&
      !recentLiveId(row.product))
  )
    return Response.json({ error: "暂无法提交，请稍后重试" }, { status: 400 });
  flagOffer(row.product);
  return Response.json({ received: true });
}

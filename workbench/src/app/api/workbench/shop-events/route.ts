import { knownSourceId } from "@/lib/shop-sources";
import catalog from "../../../../../shared/offers.json";
import { readShopBody, shopDb } from "@/lib/shop-store";

const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const types = [
  "eligible",
  "show",
  "trial",
  "decide_original",
  "decide_new",
  "wish",
  "open",
  "owned",
  "wear",
  "dismiss",
  "similar",
  "disturb",
  "fail",
  "return",
  "search",
  "visit",
  "hide",
  "revisit",
];
const channels = [
  "direct",
  "schedule",
  "wishlist",
  "interview",
  "campus",
  "video",
  "xiaohongshu",
  "share",
];
let prune = 0;
export async function POST(req: Request) {
  const body = await readShopBody(req, 180);
  const invalid = () =>
    Response.json({ error: "记录格式无效" }, { status: 400 });
  if (
    !body ||
    Object.keys(body).some(
      (k) =>
        ![
          "visitor",
          "session",
          "group",
          "product",
          "type",
          "client",
          "count",
          "channel",
          "reason",
        ].includes(k),
    )
  )
    return invalid();
  const {
    visitor,
    session,
    group,
    product = "",
    type,
    client,
    count = 0,
    channel,
    reason = "",
  } = body;
  if (
    ![visitor, session].every((v) => typeof v === "string" && uuid.test(v)) ||
    !["web", "android"].includes(client) ||
    !channels.includes(channel) ||
    !["A", "B", "baseline"].includes(group) ||
    !types.includes(type) ||
    !Number.isInteger(count) ||
    count < 0 ||
    count > 3 ||
    ![
      "",
      "conditions",
      "no_match",
      "unavailable",
      "expired",
      "link",
      "budget",
      "disabled",
      "network",
    ].includes(reason) ||
    (product !== "" &&
      !catalog.items.some((o) => o.id === product) &&
      !knownSourceId(product))
  )
    return invalid();
  const db = shopDb(),
    now = Date.now();
  if (prune < now) {
    db.prepare("DELETE FROM events WHERE ts<?").run(now - 90 * 86400000);
    prune = now + 86400000;
  }
  db.prepare(
    "INSERT OR IGNORE INTO events(visitor,session,client,channel,arm,type,product,n,reason,ts) VALUES(?,?,?,?,?,?,?,?,?,?)",
  ).run(
    visitor,
    session,
    client,
    channel,
    group,
    type,
    product,
    count,
    reason,
    now,
  );
  return new Response(null, { status: 204 });
}

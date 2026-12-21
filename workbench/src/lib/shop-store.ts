import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";

let connection: DatabaseSync | undefined;
export function shopDb() {
  if (connection) return connection;
  const directory = resolve(
    /*turbopackIgnore: true*/ process.env.WEATHERFIT_DATA || ".local-data",
  );
  mkdirSync(/*turbopackIgnore: true*/ directory, {
    recursive: true,
    mode: 0o700,
  });
  const db = new DatabaseSync(
    resolve(/*turbopackIgnore: true*/ directory, "shopping.sqlite"),
  );
  db.exec(
    "PRAGMA busy_timeout=4000; PRAGMA journal_mode=WAL;" +
      "CREATE TABLE IF NOT EXISTS reports (id TEXT PRIMARY KEY, opened INTEGER NOT NULL, resolved INTEGER, verdict TEXT);" +
      "CREATE TABLE IF NOT EXISTS events (visitor TEXT, session TEXT, client TEXT, channel TEXT, arm TEXT, type TEXT, product TEXT, n INTEGER, reason TEXT, ts INTEGER, PRIMARY KEY(visitor, session, type, product, reason));" +
      "CREATE TABLE IF NOT EXISTS live_results (id TEXT PRIMARY KEY, checked INTEGER NOT NULL);" +
      "CREATE INDEX IF NOT EXISTS shopping_time ON events(ts);",
  );
  connection = db;
  return db;
}
export function isOfferBlocked(id: string) {
  return !!shopDb()
    .prepare(
      "SELECT 1 FROM reports WHERE id=? AND (resolved IS NULL OR verdict='block')",
    )
    .get(id);
}
export function blockedOffers() {
  return shopDb()
    .prepare("SELECT id FROM reports WHERE resolved IS NULL OR verdict='block'")
    .all()
    .map((row) => String(row.id));
}
export function flagOffer(id: string) {
  shopDb()
    .prepare(
      "INSERT INTO reports (id,opened) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET opened=excluded.opened,resolved=NULL,verdict=NULL WHERE reports.resolved IS NOT NULL AND reports.verdict='restore'",
    )
    .run(id, Date.now());
}
// Remember just verified IDs so that reports cannot create arbitrary blocks.
// No search terms, pricing, user information or cached results are stored.
export function rememberLiveIds(ids: string[]) {
  const db = shopDb(),
    now = Date.now();
  db.prepare("DELETE FROM live_results WHERE checked < ?").run(now - 86400000);
  const save = db.prepare(
    "INSERT OR REPLACE INTO live_results(id,checked) VALUES(?,?)",
  );
  for (const id of ids) save.run(id, now);
}
export function recentLiveId(id: unknown) {
  return (
    typeof id === "string" &&
    !!shopDb()
      .prepare("SELECT 1 FROM live_results WHERE id=? AND checked>=?")
      .get(id, Date.now() - 86400000)
  );
}
const rates = new Map<string, number>();
let minute = 0;
export function allowShopRequest(req: Request, limit: number) {
  const now = Math.floor(Date.now() / 60000);
  if (now !== minute) {
    rates.clear();
    minute = now;
  }
  const ip =
    req.headers.get("x-real-ip") ??
    req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ??
    "local";
  const key = String(limit) + createHash("sha256").update(ip).digest("hex");
  const n = rates.get(key) ?? 0;
  if (n >= limit || rates.size > 12000) return false;
  rates.set(key, n + 1);
  return true;
}
export async function readShopBody(req: Request, limit: number) {
  if (
    !allowShopRequest(req, limit) ||
    req.headers.get("sec-fetch-site") === "cross-site" ||
    !req.headers.get("content-type")?.startsWith("application/json") ||
    Number(req.headers.get("content-length")) > 1400
  )
    return null;
  const reader = req.body?.getReader();
  if (!reader) return null;
  try {
    let len = 0,
      body = "";
    const decoder = new TextDecoder();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      len += value.length;
      if (len > 1400) return null;
      body += decoder.decode(value, { stream: true });
    }
    const row = JSON.parse(body + decoder.decode());
    return row && typeof row === "object" && !Array.isArray(row) ? row : null;
  } catch {
    return null;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

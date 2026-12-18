import "./offer-modules.mjs";
import { summarize } from "./shop-metrics.mjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, existsSync, unlinkSync, rmdirSync } from "node:fs";

const day = 86400000,
  now = 100 * day,
  ts = now - 36 * day;
const event = (type, patch = {}) => ({
  type,
  ts,
  visitor: "one",
  session: "s",
  arm: "B",
  client: "web",
  channel: "video",
  product: "sku1",
  ...patch,
});
const rows = [
  event("eligible"),
  event("show", { ts: ts - 25, n: 2 }),
  event("trial"),
  event("disturb"),
  event("decide_original"),
  event("decide_new"),
  event("open"),
  event("wish"),
  event("owned"),
  event("wear", { ts: ts + 30 * day }),
  event("return", { ts: ts + 31 * day }),
  event("owned", { product: "sku2" }),
  event("wear", { product: "sku2", ts: ts + 31 * day }),
  event("eligible", { session: "later", ts: ts + 2 * day }),
  event("eligible", { visitor: "two" }),
  event("fail", { visitor: "two", reason: "network" }),
  event("decide_original", { visitor: "two", ts: ts + day + 1 }),
  event("eligible", { visitor: "three", arm: "A" }),
  event("wish", { visitor: "three", arm: "A" }),
  event("open", { visitor: "three", arm: "A" }),
  event("eligible", { visitor: "four", channel: "direct", ts: now }),
  event("eligible", { client: "android" }),
  event("eligible", {
    ts: ts - 10 * day,
    arm: "baseline",
    visitor: "two",
    session: "base",
  }),
  event("eligible", { ts: ts - 93 * day, visitor: "expired" }),
];
const report = summarize(rows.reverse(), now, { web: { video: 60 } });
const { A, B, baseline } = report.web.groups;
assert.equal(baseline.users, 1);
assert.deepEqual(B.decisions24h, { count: 1, total: 2, rate: 0.5 });
assert.equal(B.users, 3);
assert.equal(B.pending24h, 1);
assert.equal(B.both, 1);
assert.equal(B.failures.network, 1);
assert.equal(B.supply.rate, 0.5);
assert.equal(B.revisit7d.rate, 0.5);
assert.equal(B.disturbed.rate, 1);
assert.equal(B.trialToSelection.rate, 1);
assert.equal(B.recordedWear30d.rate, 0.5);
assert.equal(B.returned, 1);
assert.equal(report.web.channels.video.costPerFirstDecision, 60);
assert.equal(A.decisions24h.rate, 0);
assert.equal(A.supply.rate, null);
assert.equal(report.web.experiment.meetsDecisionThreshold, null);
assert.equal(report.android.groups.B.users, 1);
assert.equal(report.android.groups.B.decisions24h.rate, 0);
assert.equal(summarize([], now).web.groups.baseline.decisions24h.rate, null);
assert.ok(!JSON.stringify(report).includes("sku1"));
const dir = mkdtempSync(join(tmpdir(), "shopping-test-"));
process.env.WEATHERFIT_DATA = dir;
const { shopDb } = await import("../src/lib/shop-store.ts");
try {
  const prefix = existsSync(
    new URL("../src/app/api/workbench/shop-events/route.ts", import.meta.url),
  )
    ? "workbench/"
    : "";
  const { POST } = await import(
    "../src/app/api/" + prefix + "shop-events/route.ts"
  );
  const body = {
    visitor: randomUUID(),
    session: randomUUID(),
    client: "web",
    group: "B",
    channel: "campus",
    type: "eligible",
  };
  const submit = async (patch = {}, site = "same-origin") =>
    (
      await POST(
        new Request("https://example.org/", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "sec-fetch-site": site,
          },
          body: JSON.stringify({ ...body, ...patch }),
        }),
      )
    ).status;
  assert.equal(await submit(), 204);
  assert.equal(await submit(), 204);
  assert.equal(await submit({ message: "example" }), 400);
  assert.equal(await submit({ product: "https://example.org/" }), 400);
  assert.equal(await submit({ count: 4 }), 400);
  assert.equal(await submit({}, "cross-site"), 400);
  assert.equal(shopDb().prepare("SELECT COUNT(*) AS n FROM events").get().n, 1);
  assert.equal(await submit({ type: "decide_original" }), 204);
  const data = shopDb().prepare("SELECT * FROM events").all();
  assert.equal(
    summarize(data, Date.now() + day + 1).web.groups.B.decisions24h.rate,
    1,
  );
} finally {
  shopDb().close();
  for (const suffix of ["", "-wal", "-shm"]) {
    const path = join(dir, "shopping.sqlite" + suffix);
    if (existsSync(path)) unlinkSync(path);
  }
  rmdirSync(dir);
}
console.log(
  "Opt-in event validation, deduplication, first-session decisions, cohorts, spend, 7d returns and 30d wear passed",
);

// Node 24. Read-only. Output contains aggregate counts only.
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const day = 86400000;
const ratio = (n, d) => ({ count: n, total: d, rate: d ? n / d : null });
const by = (rows, key) => Map.groupBy(rows, (r) => r[key]);
const any = (rows, type) => rows.some((r) => r.type === type);
const within = (ev, first, window) =>
  ev.ts >= first.ts - 5000 && ev.ts <= first.ts + window;

// Baseline and randomized periods have separate first sessions. Subsequent
// visits do not change a participant's original assignment or attribution.
function measure(people, now) {
  let decided = 0,
    original = 0,
    added = 0,
    both = 0,
    mature = 0;
  let visited = 0,
    week = 0,
    shown = 0,
    disturbed = 0,
    supply = 0,
    requests = 0;
  let trial = 0,
    chosen = 0,
    owned = 0,
    eligible30 = 0,
    worn = 0,
    returned = 0;
  const failures = {},
    actions = {};
  for (const { first, sessions, events } of people) {
    const initial = events.filter(
      (r) => r.session === first.session && within(r, first, day),
    );
    if (now - first.ts >= day) {
      mature++;
      const old = any(initial, "decide_original");
      const fresh = any(initial, "decide_new");
      if (old || fresh) decided++;
      if (old) original++;
      if (fresh) added++;
      if (old && fresh) both++;
    }
    if (now - first.ts >= 7 * day) {
      week++;
      if (
        sessions.some(
          (s) => s.ts >= first.ts + day && s.ts <= first.ts + 7 * day,
        )
      )
        visited++;
    }
    for (const type of ["open", "wish", "search", "similar", "dismiss", "hide"])
      actions[type] = (actions[type] ?? 0) + Number(any(events, type));
    if (any(events, "show")) {
      shown++;
      if (any(events, "disturb")) disturbed++;
    }
    const trials = events.filter((r) => r.type === "trial" && r.product);
    if (trials.length) {
      trial++;
      if (
        events.some(
          (r) =>
            r.type === "decide_new" &&
            trials.some(
              (t) =>
                t.session === r.session &&
                t.product === r.product &&
                r.ts >= t.ts - 5000,
            ),
        )
      )
        chosen++;
    }
    for (const rows of by(events, "session").values()) {
      const fail = rows.find((r) => r.type === "fail");
      if (fail)
        failures[fail.reason || "unknown"] =
          (failures[fail.reason || "unknown"] ?? 0) + 1;
      if (first.arm === "A" || !(fail || any(rows, "show"))) continue;
      requests++;
      if (rows.some((r) => r.type === "show" && r.n >= 2)) supply++;
    }
    for (const rows of by(
      events.filter((r) => r.product),
      "product",
    ).values()) {
      const item = rows.find((r) => r.type === "owned");
      if (!item) continue;
      owned++;
      if (rows.some((r) => r.type === "return" && r.ts >= item.ts)) returned++;
      if (now - item.ts < 30 * day) continue;
      eligible30++;
      if (
        rows.some(
          (r) =>
            r.type === "wear" && r.ts >= item.ts && r.ts <= item.ts + 30 * day,
        )
      )
        worn++;
    }
  }
  return {
    users: people.length,
    pending24h: people.length - mature,
    decisions24h: ratio(decided, mature),
    original,
    withNew: added,
    both,
    supply: ratio(supply, requests),
    disturbed: ratio(disturbed, shown),
    trialToSelection: ratio(chosen, trial),
    revisit7d: ratio(visited, week),
    owned,
    returned,
    recordedWear30d: ratio(worn, eligible30),
    unobservedWear: eligible30 - worn,
    actions,
    failures,
  };
}

function compare(groups, start, now) {
  const p = groups.baseline.decisions24h.rate;
  // Normal approximation, equal allocation, two-sided alpha .05, power .80.
  const delta = 0.05,
    m = p + delta / 2;
  const target =
    p > 0 && p < 1 - delta
      ? Math.ceil(
          ((1.96 * Math.sqrt(2 * m * (1 - m)) +
            0.842 * Math.sqrt(p * (1 - p) + (p + delta) * (1 - p - delta))) /
            delta) **
            2,
        )
      : null;
  const a = groups.A.decisions24h,
    b = groups.B.decisions24h;
  const lift = a.total && b.total ? b.rate - a.rate : null;
  const large = [a, b].every((x) => x.count >= 5 && x.total - x.count >= 5);
  const pooled = (a.count + b.count) / (a.total + b.total || 1);
  const z = large
    ? lift / Math.sqrt(pooled * (1 - pooled) * (1 / a.total + 1 / b.total))
    : null;
  return {
    samplePerArmEstimate: target,
    observedDays: start == null ? 0 : Math.floor((now - start) / day),
    absoluteLift: lift,
    z,
    meetsDecisionThreshold:
      target &&
      z != null &&
      now - start >= 14 * day &&
      Math.min(a.total, b.total) >= target
        ? lift >= delta && z > 1.96
        : null,
  };
}

export function summarize(rows, now = Date.now(), costs = {}) {
  const result = {};
  const ordered = rows
    .filter((r) => r.ts <= now && r.ts >= now - 90 * day)
    .sort((a, b) => a.ts - b.ts);
  for (const client of ["web", "android"]) {
    const cohorts = [],
      newVisitors = [];
    for (const records of by(
      ordered.filter((r) => r.client === client),
      "visitor",
    ).values()) {
      const eligible = records.filter((r) => r.type === "eligible");
      if (!eligible.length) continue;
      for (const segment of Map.groupBy(
        eligible,
        (r) => r.arm === "baseline",
      ).values()) {
        const first = segment[0],
          sessions = segment.filter((r) => r.arm === first.arm);
        const ids = new Set(sessions.map((s) => s.session));
        const events = records.filter(
          (r) => r.arm === first.arm && ids.has(r.session),
        );
        const entry = { first, sessions, events };
        cohorts.push(entry);
        if (first === eligible[0]) newVisitors.push(entry);
      }
    }
    const groups = Object.fromEntries(
      ["baseline", "A", "B"].map((arm) => [
        arm,
        measure(
          cohorts.filter((c) => c.first.arm === arm),
          now,
        ),
      ]),
    );
    const channels = {};
    for (const [name, entries] of Map.groupBy(
      newVisitors,
      (c) => c.first.channel,
    )) {
      const report = measure(entries, now);
      const spend = costs[client]?.[name];
      const valid = Number.isFinite(spend) && spend >= 0;
      channels[name] = {
        ...report,
        spend: valid ? spend : null,
        costPerFirstDecision:
          valid && report.decisions24h.count && !report.pending24h
            ? spend / report.decisions24h.count
            : null,
      };
    }
    const firstTest = ordered.find(
      (r) =>
        r.client === client && r.type === "eligible" && r.arm !== "baseline",
    );
    result[client] = {
      groups,
      channels,
      experiment: compare(groups, firstTest?.ts, now),
    };
  }
  return result;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const file = resolve(
    process.env.WEATHERFIT_DATA || ".local-data",
    "shopping.sqlite",
  );
  const costs = process.argv[2]
    ? JSON.parse(readFileSync(process.argv[2], "utf8").replace(/^\uFEFF/, ""))
    : {};
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const now = Date.now();
    const rows = db
      .prepare(
        "SELECT visitor,session,client,channel,arm,type,product,n,reason,ts FROM events WHERE ts>=? ORDER BY ts",
      )
      .all(now - 90 * day);
    console.log(
      JSON.stringify(
        {
          asOf: new Date(now).toISOString(),
          lookbackDays: 90,
          ...summarize(rows, now, costs),
        },
        null,
        2,
      ),
    );
  } finally {
    db.close();
  }
}

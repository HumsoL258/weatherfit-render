import { fork } from "node:child_process";
import {
  readFile,
  mkdir,
  writeFile,
  rename,
  unlink,
  stat,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const self = fileURLToPath(import.meta.url);
const hour = 3600_000;
const day = (ts) => new Date(ts + 8 * hour).toISOString().slice(0, 10);
const disabled = () =>
  process.env.WEATHERFIT_OFFERS_DISABLED === "1" ||
  process.env.WEATHERFIT_OFFER_AUDIT_DISABLED === "1";

async function doneToday(dir) {
  try {
    const { checked } = JSON.parse(
      await readFile(join(dir, "latest.json"), "utf8"),
    );
    return day(Date.parse(checked)) === day(Date.now());
  } catch {
    return false;
  }
}

// The host only starts a child when the daily check is due. No calls to
// shopping providers include user data, customer IDs, or links outside the list.
export function startOfferAudit() {
  if (disabled()) return;
  const dir = resolve(
    process.env.WEATHERFIT_DATA || ".local-data",
    "offer-audit",
  );
  let running = false;
  const tick = async () => {
    if (disabled() || running || (await doneToday(dir))) return;
    running = true;
    try {
      const child = fork(self, ["--scheduled"], {
        execArgv: [],
        timeout: 240000,
      });
      child.on("error", () =>
        console.warn("无法启动商品巡检，请检查 Node 环境"),
      );
      child.once("close", (code) => {
        running = false;
        if (code !== 0) console.warn("商品巡检未通过，请核查巡检日志");
      });
    } catch {
      running = false;
      console.warn("商品巡检暂未启动");
    }
  };
  const startup = setTimeout(tick, 30_000);
  const interval = setInterval(tick, hour);
  startup.unref();
  interval.unref();
  return () => {
    clearTimeout(startup);
    clearInterval(interval);
  };
}

async function sweep(scheduled) {
  if (disabled()) {
    console.log("商品巡检已暂停");
    return;
  }
  await import("./offer-modules.mjs");
  const { default: catalog } = await import("../shared/offers.json", {
    with: { type: "json" },
  });
  const { fetchQuote } = await import("../src/lib/offer-source.ts");
  const { auditDirectory, auditState, auditResult, auditFor } =
    await import("../src/lib/offer-audit-state.ts");
  const dir = auditDirectory();
  const lock = join(dir, "running");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const age = await stat(lock)
    .then((s) => Date.now() - s.mtimeMs)
    .catch(() => 0);
  if (age > 10 * 60_000) await unlink(lock).catch(() => {});
  try {
    await writeFile(lock, String(process.pid), { flag: "wx", mode: 0o600 });
  } catch (e) {
    if (e.code === "EEXIST") return;
    throw e;
  }
  try {
    if (scheduled && (await doneToday(dir))) return;
    const previous = auditState();
    const items = {};
    let verified = 0;
    for (let i = 0; i < catalog.items.length; i += 3) {
      await Promise.all(
        catalog.items.slice(i, i + 3).map(async (o) => {
          const q = await fetchQuote(o);
          const old = auditFor(o, previous);
          const row = auditResult(o, q, old);
          if (q) {
            const previousPrice = old?.quote?.price ?? o.price;
            if (q.price !== previousPrice) row.previousPrice = previousPrice;
            if (q.images.length !== o.images.length) row.mediaChanged = true;
            verified++;
          }
          items[o.id] = row;
        }),
      );
    }
    const checked = new Date().toISOString();
    const json = JSON.stringify({ checked, items }, null, 2) + "\n";
    const pending = join(dir, "pending-" + process.pid + ".json");
    await writeFile(join(dir, checked.replace(/:/g, "-") + ".json"), json, {
      flag: "wx",
      mode: 0o600,
    });
    await writeFile(pending, json, { mode: 0o600 });
    await rename(pending, join(dir, "latest.json"));
    console.log("商品巡检", checked, verified + "/" + catalog.items.length);
    for (const [id, row] of Object.entries(items)) {
      if (row.status !== "ok" || row.mediaChanged || row.previousPrice)
        console.warn(
          id,
          row.status,
          row.stopped ? "停用" : "",
          row.mediaChanged ? "复查图片" : "",
          row.previousPrice ? "标价变化" : "",
        );
    }
    if (
      verified !== catalog.items.length ||
      Object.values(items).some((r) => r.mediaChanged)
    )
      process.exitCode = 1;
  } finally {
    await unlink(lock).catch(() => {});
  }
}

if (process.argv[1] && resolve(process.argv[1]) === self) {
  await sweep(process.argv.includes("--scheduled"));
}

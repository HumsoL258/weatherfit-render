// Local operator CLI. This module is deliberately not exposed through an HTTP route.
import "./offer-modules.mjs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { catalogRows, extraOffers } from "../src/lib/shop-sources.ts";
import brands from "../shared/brand-products.json" with { type: "json" };
import catalog from "../shared/offers.json" with { type: "json" };

const external = (id) =>
  [...brands.items, ...catalogRows("web"), ...catalogRows("android")].find(
    (o) => o.id === id,
  );
const [action = "list", id, operator, reason, ...extra] = process.argv.slice(2);
const usage = [
  "node scripts/review-product.mjs list [pending|blocked|all]",
  "node scripts/review-product.mjs history [商品ID]",
  'node scripts/review-product.mjs block 商品ID 审核员代号 "核验依据"',
  'node scripts/review-product.mjs restore 商品ID 审核员代号 "核验依据"',
].join("\n");
const fmt = (ms) => new Date(ms).toISOString();

async function review(db) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS product_review_history (" +
      "seq INTEGER PRIMARY KEY, product TEXT NOT NULL, opened INTEGER NOT NULL, " +
      "decided INTEGER NOT NULL, reviewer TEXT NOT NULL, reason TEXT NOT NULL, " +
      "decision TEXT NOT NULL, proof TEXT NOT NULL);" +
      "CREATE INDEX IF NOT EXISTS product_review_id ON product_review_history(product,seq);",
  );
  if (action === "list") {
    const where = new Map([
      ["pending", "resolved IS NULL"],
      ["blocked", "verdict='block'"],
      ["all", "1=1"],
    ]).get(id || "pending");
    if (!where || operator !== undefined) throw Error(usage);
    const rows = db
      .prepare("SELECT * FROM reports WHERE " + where + " ORDER BY opened ASC")
      .all();
    for (const row of rows) {
      const item =
        catalog.items.find((o) => o.id === row.id) ?? external(row.id);
      console.log(
        row.id,
        row.resolved === null
          ? "待审"
          : row.verdict === "block"
            ? "保持停用"
            : "已解除举报限制",
        fmt(row.opened),
        item?.name ?? "已移出清单",
        item?.variant ?? "",
        item?.shop ?? "",
        item?.sku ?? "",
      );
    }
    console.log("共", rows.length, "条记录");
    return;
  }
  if (action === "history") {
    if (operator !== undefined) throw Error(usage);
    const rows = db
      .prepare(
        "SELECT * FROM product_review_history WHERE ? IS NULL OR product=? ORDER BY seq DESC LIMIT 100",
      )
      .all(id ?? null, id ?? null);
    for (const { opened, decided, proof, ...row } of rows)
      console.log(
        JSON.stringify({
          ...row,
          opened: fmt(opened),
          decided: fmt(decided),
          proof: JSON.parse(proof),
        }),
      );
    console.log("最近", rows.length, "条审核记录");
    return;
  }
  if (
    !["restore", "block"].includes(action) ||
    !id ||
    !operator ||
    !reason?.trim() ||
    extra.length
  )
    throw Error(usage);
  if (
    !/^[\p{L}\p{N}_.-]{1,48}$/u.test(operator) ||
    /[\u0000-\u001f]|https?:\/\//i.test(reason) ||
    reason.length > 300
  )
    throw Error(
      "请使用审核员代号和 300 字以内的核验依据，避免写入网址、密钥和个人数据。",
    );
  const item = catalog.items.find((o) => o.id === id) ?? external(id);
  if (!item) throw Error("未找到商品，请使用清单 id。");
  const current = () => db.prepare("SELECT * FROM reports WHERE id=?").get(id);
  const before = current();
  if (action === "restore" && (!before || before.verdict === "restore"))
    throw Error("没有待解除的举报或停用记录。");
  const { fetchQuote } = await import("../src/lib/offer-source.ts");
  const { offerPolicy } = await import("../src/lib/offer-policy.ts");
  const proof = {
    sku: item.sku,
    shopId: item.shopId,
    shop: item.shop,
    variant: item.variant,
  };
  let decision = action;
  if (action === "restore" && item.url) {
    if (!brands.items.some((o) => o.id === id))
      throw Error("授权渠道需重新审核并以新的在售记录替换。");
    const audit = spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL("./check-brand-products.mjs", import.meta.url)),
        id,
      ],
      { stdio: "inherit", timeout: 65000 },
    );
    if (audit.status !== 0) {
      decision = "failed";
      proof.error = "官网复核未通过";
    } else {
      proof.checked = new Date().toISOString();
      proof.price = item.price;
    }
  } else if (action === "restore") {
    // This must not use a cache or offline snapshot, or hold a SQLite write lock over the network.
    const quote = await fetchQuote(item);
    if (!quote || quote.snapshot || quote.id !== id) {
      decision = "failed";
      proof.error =
        quote === null
          ? "商品、店铺、规格或报价不符"
          : "未取得可核验的实时标价";
    } else {
      proof.checked = quote.checked;
      proof.price = quote.price;
      proof.images = quote.images.length;
      if (quote.images.length !== item.images.length) {
        decision = "failed";
        proof.error = "相册与人工选图不一致，请先重新核对商品图";
      }
    }
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    const row = current();
    if (
      row?.opened !== before?.opened ||
      row?.resolved !== before?.resolved ||
      row?.verdict !== before?.verdict
    )
      throw Error("审核期间记录已变更，请重新查看后再处理。");
    const now = Date.now();
    const opened = before && before.verdict !== "restore" ? before.opened : now;
    if (decision !== "failed") {
      db.prepare(
        "INSERT INTO reports (id,opened,resolved,verdict) VALUES (?,?,?,?) " +
          "ON CONFLICT(id) DO UPDATE SET opened=excluded.opened,resolved=excluded.resolved,verdict=excluded.verdict",
      ).run(id, opened, now, decision);
    }
    db.prepare(
      "INSERT INTO product_review_history (product,opened,decided,reviewer,reason,decision,proof) VALUES (?,?,?,?,?,?,?)",
    ).run(
      id,
      opened,
      now,
      operator,
      reason.trim(),
      decision,
      JSON.stringify(proof),
    );
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  if (decision === "failed")
    throw Error(proof.error + "。原停用状态保留，已记录失败原因。");
  if (decision === "block") console.log(id, "已保持停用，核验依据已留档。");
  else {
    console.log(
      id,
      "实时核验通过，已解除举报限制。其他停用及授权规则继续生效。",
    );
    for (const platform of ["web", "android"])
      console.log(
        platform,
        (
          item.url
            ? extraOffers(platform, offerPolicy(platform).enabled).some(
                (o) => o.id === id,
              )
            : offerPolicy(platform).details.has(id)
        )
          ? "允许按规则查询"
          : "仍受渠道、巡检或权限限制",
      );
  }
}

if (action === "--help" || action === "help") console.log(usage);
else {
  const { shopDb } = await import("../src/lib/shop-store.ts");
  const db = shopDb();
  try {
    await review(db);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    db.close();
  }
}

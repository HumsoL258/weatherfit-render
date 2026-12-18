import "./offer-modules.mjs";
import { readFileSync } from "node:fs";
import catalog from "../shared/offers.json" with { type: "json" };

const [action, file] = process.argv.slice(2);
if (action === "template") {
  console.log(
    JSON.stringify(
      {
        version: 1,
        grants: catalog.items.map(({ id, sku, shopId, shop, name }) => ({
          id,
          sku,
          shopId,
          shop,
          name,
          evidence: "",
          expires: "",
          clients: [],
          scopes: [],
        })),
      },
      null,
      2,
    ),
  );
} else if (action === "check" && file) {
  const { parseGrants } = await import("../src/lib/offer-policy.ts");
  const items = parseGrants(readFileSync(file, "utf8"));
  let expired = 0;
  for (const [id, grant] of items) {
    const valid = Date.parse(grant.expires) > Date.now();
    if (!valid) expired++;
    console.log(
      id,
      valid ? "有效期内" : "已到期",
      grant.clients.join("/"),
      grant.scopes.join("/"),
    );
  }
  console.log(
    "许可清单共",
    items.size,
    "条，已到期",
    expired,
    "条。请另行核对原始许可文件。",
  );
  if (expired) process.exitCode = 1;
} else {
  console.error(
    "使用 node scripts/offer-grants.mjs template 或 node scripts/offer-grants.mjs check 文件路径",
  );
  process.exitCode = 1;
}

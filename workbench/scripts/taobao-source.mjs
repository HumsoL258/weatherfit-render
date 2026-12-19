// Node 24. Operator-only material search. No chat, wardrobe data or browser cookies.
import { createHmac, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import "./offer-modules.mjs";
const { parseProductLink } = await import("../src/lib/weatherfit.ts");
const endpoint = "https://eco.taobao.com/router/rest";
const selections = {
  interview: "通勤 单排扣 西装外套",
  cardigan: "通勤 针织 开衫",
};
export function ready(env) {
  return Boolean(
    env.WEATHERFIT_TBK_APP_KEY?.trim() &&
    env.WEATHERFIT_TBK_APP_SECRET?.trim() &&
    /^[1-9]\d*$/.test(env.WEATHERFIT_TBK_ADZONE_ID || ""),
  );
}
export async function searchTaobao(selection, env = process.env, send = fetch) {
  if (!Object.hasOwn(selections, selection))
    throw Error("请选择 interview 或 cardigan");
  if (!ready(env)) throw Error("未配置淘宝联盟应用及推广位，未向平台发送请求");
  const args = {
    app_key: env.WEATHERFIT_TBK_APP_KEY,
    adzone_id: env.WEATHERFIT_TBK_ADZONE_ID,
    method: "taobao.tbk.dg.material.optional.upgrade",
    format: "json",
    v: "2.0",
    q: selections[selection],
    page_no: "1",
    page_size: "20",
    timestamp: new Date(Date.now() + 8 * 3600000)
      .toISOString()
      .slice(0, 19)
      .replace("T", " "),
    sign_method: "hmac",
  };
  const input = Object.keys(args)
    .sort()
    .map((k) => k + args[k])
    .join("");
  args.sign = createHmac("md5", env.WEATHERFIT_TBK_APP_SECRET)
    .update(input, "utf8")
    .digest("hex")
    .toUpperCase();
  const res = await send(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded;charset=utf-8",
    },
    body: new URLSearchParams(args),
    redirect: "error",
    signal: AbortSignal.timeout(8500),
  });
  if (!res.ok) throw Error("淘宝联盟请求未完成，HTTP " + res.status);
  const data = await res.json();
  if (data.error_response)
    throw Error(
      "淘宝联盟未批准本次调用，请核实应用、推广位和权限。" +
        String(data.error_response.code || "").slice(0, 8),
    );
  const rows =
    data?.tbk_dg_material_optional_upgrade_response?.result_list?.map_data;
  if (!Array.isArray(rows)) return [];
  const checked = new Date().toISOString();
  return rows.slice(0, 20).flatMap((row) => {
    const basics = row.item_basic_info,
      target = row.publish_info?.click_url;
    if (typeof target !== "string" || !basics?.title || !row.item_id) return [];
    const parsed = parseProductLink(
      target.startsWith("//") ? "https:" + target : target,
    );
    if (!parsed || !["淘宝", "天猫"].includes(parsed.market)) return [];
    // A discount estimate isn't a verified ordinary price. All drafts stay ineligible.
    return [
      {
        ...parsed,
        id: "partner-tbk-" + String(row.item_id),
        sku: String(row.item_id),
        shop: basics.shop_title || "",
        name: basics.title,
        checked,
        category: "外套",
        kind: selection === "cardigan" ? "开衫" : "西装",
        fit: "",
        color: "",
        price: null,
        priceType: "unverified",
        available: false,
        ad: true,
        commission: true,
        clients: [],
        scopes: [],
        evidence: "",
        expires: "",
      },
    ];
  });
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    if (!process.argv[2] || process.argv[2] === "status")
      console.log(
        ready(process.env)
          ? "已配置，需调用平台核实权限"
          : "未配置淘宝联盟应用及推广位。未请求或发布任何商品。",
      );
    else {
      const items = await searchTaobao(process.argv[2]);
      const dir = resolve(
        process.env.WEATHERFIT_DATA || ".local-data",
        "shop-drafts",
      );
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const filename = join(dir, randomUUID() + ".json");
      writeFileSync(filename, JSON.stringify({ version: 1, items }, null, 2), {
        flag: "wx",
        mode: 0o600,
      });
      console.log(items.length + " 条待审草稿，未发布", filename);
    }
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}

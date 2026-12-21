import catalog from "../../shared/offers.json";
// A product may arrive from a share sheet, a normal web page or a tracking URL.
// Keep real variant parameters, never collapse unrelated search or short URLs.
export function productKey(input: string) {
  try {
    const url = new URL(input);
    const host = url.hostname;
    const path = url.pathname;
    const q = url.searchParams;
    const variant =
      q.get("skuId") || q.get("sku_id") || q.get("sku") || q.get("spec_id");
    if (
      (host === "www.hm.com.cn" && path === "/items/espier-detail") ||
      (host === "m.hm.com.cn" && path === "/pages/item/espier-detail")
    ) {
      const number = q.get("article_number") || q.get("id");
      if (number && /^\d+$/.test(number)) return "hm/" + number;
    }
    if (host === "www.zara.cn") {
      const number = path.match(/-p(\d{7,12})\.html$/)?.[1];
      if (number)
        return ["zara", number, q.get("v1") || "", variant || ""].join("/");
    }
    const jd =
      /^(?:item\.jd\.com|item\.m\.jd\.com)$/.test(host) &&
      path.match(/^\/(?:product\/)?([\w-]+)\.html$/);
    if (jd) {
      const row = catalog.items.find(
        (o) => o.id === jd[1] || ("sku" in o && o.sku === jd[1]),
      );
      const sku = row && "sku" in row ? row.sku : "";
      return (
        "jd/" +
        (row?.id ?? jd[1]) +
        (variant && variant !== jd[1] && variant !== sku ? "/" + variant : "")
      );
    }
    for (const [service, domain, param] of [
      ["taobao", /(^|\.)(?:taobao|tmall)\.com$/, "id"],
      ["pdd", /(^|\.)(?:yangkeduo|pinduoduo)\.com$/, "goods_id"],
    ] as const) {
      if (domain.test(host) && q.get(param)?.match(/^\d+$/))
        return [service, q.get(param), variant || ""].join("/");
    }
    for (const k of [...q.keys()])
      if (
        /^(utm_.+|spm|from|scm|share_id|shareToken|source|cu|clickid)$/i.test(k)
      )
        q.delete(k);
    q.sort();
    return url.href;
  } catch {
    return input;
  }
}
export const sameProduct = (a: string | undefined, b: string) =>
  !!a && productKey(a) === productKey(b);

// The reviewed JD desktop URL remains the quote/audit identity. Visitor links
// use the retail SKU page instead. Never guess a SKU for an unknown variant,
// a third-party shop, a search page or a short link.
export function productDestination(input: string): string {
  if (
    !/^https:\/\/item\.jd\.com\/(?:product\/)?[\w-]+\.html(?:[?#]|$)/i.test(
      input,
    )
  )
    return input;
  const key = productKey(input);
  const row = catalog.items.find((item) => key === "jd/" + item.id);
  return row && /^\d{8,16}$/.test(row.sku)
    ? "https://item.m.jd.com/product/" + row.sku + ".html"
    : input;
}

export function productId(link?: string) {
  const key = productKey(link || "");
  return key.startsWith("jd/") ? key.split("/")[1] : undefined;
}

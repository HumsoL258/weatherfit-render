import { knownBrand, extraOffers } from "@/lib/shop-sources";
import { jdGallery } from "@/lib/product-images";
import { productUrl } from "@/lib/shopping";
import { offerPolicy } from "@/lib/offer-policy";
import { productId, sameProduct } from "@/lib/product-key";
import catalog from "../../../../../shared/offers.json";
import { parseProductLink } from "@/lib/weatherfit";

const imageDomains = [
  "360buyimg.com",
  "jd.com",
  "alicdn.com",
  "tbcdn.cn",
  "pddpic.com",
  "yangkeduo.com",
];

function safeImage(value: string, base: string) {
  if (!value.trim()) return undefined;
  try {
    const url = new URL(value, base);
    return url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      imageDomains.some(
        (domain) =>
          url.hostname === domain || url.hostname.endsWith(`.${domain}`),
      )
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}

function clean(value: string) {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

export async function POST(request: Request) {
  if (Number(request.headers.get("content-length")) > 12000)
    return Response.json({ error: "商品链接过长" }, { status: 413 });
  const body = await request.json().catch(() => null);
  const link =
    typeof body?.link === "string" && body.link.length <= 2000
      ? parseProductLink(body.link)
      : null;
  if (!link)
    return Response.json(
      { error: "请使用支持平台的 HTTPS 商品链接" },
      { status: 400 },
    );
  const client = body?.client === "android" ? "android" : "web";
  try {
    const signal = AbortSignal.timeout(6500);
    let address = link.url;
    for (let hop = 0; hop < 3; hop++) {
      const policy = offerPolicy(client);
      const id = productId(address);
      if (!policy.enabled || (id && policy.blocked.has(id)))
        return Response.json(
          { blocked: true, error: "该商品链接已暂停，请换一条链接。" },
          { status: 410 },
        );
      const current = parseProductLink(address);
      if (!current) break;
      const external = extraOffers(client, policy.enabled).find((o) =>
        sameProduct(o.url, address),
      );
      if (external)
        return Response.json({
          ...external,
          externalId: external.id,
          title: external.name,
          imageUse: external.image ? "reference" : "none",
          tryOnAllowed: false,
          message: "已匹配在册商品。请核对货号和款色，价格以店内为准。",
        });
      if (knownBrand(address))
        return Response.json(
          { blocked: true, error: "官网这款暂未通过复核，请换一款。" },
          { status: 410 },
        );
      if (["H&M", "ZARA", "唯品会"].includes(current.market)) {
        return Response.json({
          ...current,
          message: "已识别来源。请填写商品名称，参考价可手动记录。",
        });
      }
      const known = catalog.items.find((item) =>
        sameProduct(address, productUrl(item)),
      );
      if (known) {
        const details = policy.details.get(known.id);
        return Response.json({
          ...link,
          ...details,
          url: productUrl(known),
          market: "京东",
          title: known.name,
          category: known.category,
          color: known.color,
          image: details?.imageUse !== "none" ? known.images[0] : undefined,
        });
      }
      if (body.checkOnly === true)
        return Response.json({
          ...current,
          imageUse: policy.publicImages ? "reference" : "none",
        });
      const response = await fetch(address, {
        signal,
        redirect: "manual",
        headers: { Accept: "text/html" },
      });
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel();
        const next = new URL(response.headers.get("location") ?? "", address)
          .href;
        if (!parseProductLink(next)) break;
        address = next;
        continue;
      }
      if (
        !response.ok ||
        !response.body ||
        !response.headers.get("content-type")?.includes("text/html")
      )
        break;
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const jd = new URL(address).hostname === "item.jd.com";
      let html = "";
      try {
        while (html.length < (jd ? 400_000 : 140_000)) {
          if (
            jd
              ? /<img\b[^>]{0,1500}\sid=["']spec-img["'][^>]{0,1500}>/i.test(
                  html,
                )
              : html.includes("</head>")
          )
            break;
          const result = await reader.read();
          if (result.done) break;
          html += decoder.decode(result.value, { stream: true });
        }
      } finally {
        await reader.cancel().catch(() => undefined);
      }
      const meta = new Map<string, string>();
      for (const tag of html.slice(0, 180_000).matchAll(/<meta\b[^>]*>/gi)) {
        const parts = Object.fromEntries(
          [...tag[0].matchAll(/(\w[\w-]*)\s*=\s*(["'])(.*?)\2/g)].map(
            (part) => [part[1].toLowerCase(), clean(part[3])],
          ),
        );
        const name = parts.property ?? parts.name;
        if (name && parts.content) meta.set(name.toLowerCase(), parts.content);
      }
      const main = jd ? jdGallery(html)[0] : undefined;
      const image =
        main ??
        [
          "og:image:secure_url",
          "og:image",
          "twitter:image",
          "twitter:image:src",
        ]
          .map((key) => safeImage(meta.get(key) ?? "", address))
          .find(Boolean);
      {
        const title = (
          meta.get("og:title") ??
          meta.get("twitter:title") ??
          clean(html.match(/<title[^>]*>([^<]{1,500})<\/title>/i)?.[1] ?? "")
        ).slice(0, 80);
        // A redirected share URL can resolve to a reviewed product, and a
        // merchant's no-image restriction must apply to variant links too.
        if (
          (!title && !image) ||
          /登录|安全验证|访问受限|验证码|页面不存在|商品已下架/.test(title)
        )
          break;
        const resolved =
          /^(?:item\.taobao\.com|detail\.tmall\.com|mobile\.yangkeduo\.com|item\.jd\.com|item\.m\.jd\.com)$/.test(
            new URL(address).hostname,
          ) &&
          /(?:\/item\.htm\?|\/goods\.html\?|\/product\/|\d+\.html|\/item\.html|\/goods2\.html)/i.test(
            address,
          )
            ? current
            : link;
        const allow =
          policy.publicImages &&
          !(id && policy.details.get(id)?.imageUse === "none");
        return Response.json({
          ...resolved,
          title,
          image: allow ? image : undefined,
          imageUse: allow ? "reference" : "none",
          tryOnAllowed: false,
          ...(allow
            ? {}
            : { message: "保留商品信息，请使用自己有权使用的照片。" }),
        });
      }
      break;
    }
  } catch {
    /* The original link can still be saved. */
  }
  return Response.json({
    ...link,
    message: "暂时读不到商品图，可上传商品页截图并填写名称。",
  });
}

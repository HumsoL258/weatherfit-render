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
      { error: "请填写京东、淘宝、天猫或拼多多的 HTTPS 链接" },
      { status: 400 },
    );
  try {
    const signal = AbortSignal.timeout(6500);
    let address = link.url;
    for (let hop = 0; hop < 3; hop++) {
      const response = await fetch(address, {
        signal,
        redirect: "manual",
        headers: { Accept: "text/html" },
      });
      if (response.status >= 300 && response.status < 400) {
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
      let html = "";
      try {
        while (html.length < 140_000 && !html.includes("</head>")) {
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
      const title = (meta.get("og:title") ?? "").slice(0, 80);
      const image = safeImage(meta.get("og:image") ?? "", address);
      if (title && image) return Response.json({ ...link, title, image });
      break;
    }
  } catch {
    /* The original link can still be saved. */
  }
  return Response.json({
    ...link,
    message: "商品页未开放预览，可填写名称并上传图片。",
  });
}

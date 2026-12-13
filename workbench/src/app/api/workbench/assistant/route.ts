import {
  categories,
  markets,
  occasions,
  localIntent,
  type Intent,
} from "@/lib/weatherfit";

const schema = {
  type: "object",
  additionalProperties: false,
  properties: {
    occasion: { enum: [...occasions, null] },
    dayOffset: { type: "integer" },
    outdoor: { type: "boolean" },
    shopping: { type: "boolean" },
    budget: { type: ["number", "null"] },
    market: { enum: [...markets, null] },
    change: { enum: [...categories, null] },
    lock: { enum: [...categories, null] },
    excludes: { type: "array", items: { type: "string" } },
  },
  required: [
    "occasion",
    "dayOffset",
    "outdoor",
    "shopping",
    "budget",
    "market",
    "change",
    "lock",
    "excludes",
  ],
};

let usageWindow = { at: 0, count: 0 };

export async function POST(request: Request) {
  if (Number(request.headers.get("content-length")) > 12000)
    return Response.json({ error: "穿搭需求过长" }, { status: 413 });
  const body = await request.json().catch(() => null);
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  if (!message || message.length > 500)
    return Response.json(
      { error: "请输入 1–500 字的穿搭需求" },
      { status: 400 },
    );
  const fallback = localIntent(message);
  const key = process.env.SHUAI_API_KEY;
  const local = () => Response.json({ intent: fallback, source: "rules" });
  if (!key) return local();
  const now = Date.now();
  if (now - usageWindow.at > 60000) usageWindow = { at: now, count: 0 };
  if (++usageWindow.count > 25) return local();

  try {
    const response = await fetch(
      "https://api.shuaiapi.com/v1/chat/completions",
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(8500),
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model: process.env.SHUAI_CHAT_MODEL || "gpt-6.2-sol",
          messages: [
            {
              role: "system",
              content:
                "把中文穿搭请求转换为 JSON。today offset=0, tomorrow=1, 后天=2。未提到的选项使用 null 或 false，excludes 只返回明确不穿的品类/颜色/单品词，不能创造商品、链接、天气或具体衣物。",
            },
            { role: "user", content: message },
          ],
          response_format: {
            type: "json_schema",
            json_schema: { name: "wear_intent", strict: true, schema },
          },
          max_completion_tokens: 420,
        }),
      },
    );
    if (!response.ok) return local();
    const data = await response.json();
    const parsed = JSON.parse(
      data.choices[0].message.content,
    ) as Partial<Intent>;
    const intent: Intent = {
      occasion:
        fallback.occasion ??
        (parsed.occasion && occasions.includes(parsed.occasion)
          ? parsed.occasion
          : null),
      dayOffset:
        fallback.dayOffset ||
        Math.min(4, Math.max(0, Math.trunc(Number(parsed.dayOffset) || 0))),
      outdoor: fallback.outdoor || parsed.outdoor === true,
      shopping: fallback.shopping || parsed.shopping === true,
      budget:
        fallback.budget ??
        (Number.isFinite(parsed.budget) && Number(parsed.budget) >= 0
          ? Number(parsed.budget)
          : null),
      market:
        fallback.market ??
        (parsed.market && markets.includes(parsed.market)
          ? parsed.market
          : null),
      change:
        fallback.change ??
        (parsed.change && categories.includes(parsed.change)
          ? parsed.change
          : null),
      lock:
        fallback.lock ??
        (parsed.lock && categories.includes(parsed.lock) ? parsed.lock : null),
      excludes: Array.from(
        new Set([
          ...fallback.excludes,
          ...(Array.isArray(parsed.excludes)
            ? parsed.excludes.filter(
                (term) =>
                  typeof term === "string" &&
                  term.trim().length > 0 &&
                  term.length <= 16,
              )
            : []),
        ]),
      ).slice(0, 8),
    };
    return Response.json({ intent, source: "shuai" });
  } catch {
    return local();
  }
}

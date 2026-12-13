const acceptedImages = new Set(["image/jpeg", "image/png", "image/webp"]);

export function GET() {
  return Response.json({ configured: Boolean(process.env.TRY_ON_SERVICE_URL) });
}

export async function POST(request: Request) {
  const endpoint = process.env.TRY_ON_SERVICE_URL;
  if (!endpoint)
    return Response.json(
      { error: "试衣服务尚未连接，可先查看照片和单品搭配。" },
      { status: 503 },
    );
  if (Number(request.headers.get("content-length")) > 9_000_000)
    return Response.json({ error: "图片总大小不能超过 9 MB" }, { status: 413 });
  const input = await request.formData().catch(() => null);
  const person = input?.get("person");
  const garment = input?.get("garment");
  const category = input?.get("category");
  const valid = (value: unknown): value is File =>
    value instanceof File &&
    acceptedImages.has(value.type) &&
    value.size > 0 &&
    value.size <= 4_000_000;
  if (
    !valid(person) ||
    !valid(garment) ||
    !["tops", "bottoms"].includes(String(category))
  )
    return Response.json(
      { error: "请提供支持的单品及两张 4 MB 以下的图片" },
      { status: 400 },
    );
  const form = new FormData();
  form.append("person", person);
  form.append("garment", garment);
  form.append("category", String(category));
  try {
    const token = process.env.TRY_ON_SERVICE_TOKEN;
    const response = await fetch(endpoint, {
      method: "POST",
      body: form,
      redirect: "error",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: AbortSignal.timeout(75000),
    });
    const type = response.headers.get("content-type")?.split(";")[0] ?? "";
    if (!response.ok || !response.body || !acceptedImages.has(type))
      throw new Error("Trial service failed");
    return new Response(response.body, {
      headers: {
        "Content-Type": type,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return Response.json(
      { error: "试衣服务暂不可用，请稍后再试。" },
      { status: 502 },
    );
  }
}

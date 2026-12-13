import { pinyin } from "pinyin-pro";
import { validCoordinates, weatherLocationKey } from "@/lib/weatherfit";

type Place = {
  name: string;
  latitude: number;
  longitude: number;
  admin1?: string;
  admin2?: string;
  country?: string;
};

async function search(
  name: string,
  china: boolean,
  signal: AbortSignal,
): Promise<Place[]> {
  const query = new URLSearchParams({ name, count: "8", language: "zh" });
  if (china) query.set("countryCode", "CN");
  const response = await fetch(
    `https://geocoding-api.open-meteo.com/v1/search?${query}`,
    { signal, next: { revalidate: 86400 } },
  );
  if (!response.ok) throw new Error("Location search unavailable");
  const { results } = (await response.json()) as { results?: Place[] };
  return Array.isArray(results)
    ? results.filter(
        (place) =>
          typeof place.name === "string" &&
          validCoordinates(place.latitude, place.longitude),
      )
    : [];
}

export async function GET(request: Request) {
  const name = (new URL(request.url).searchParams.get("name") ?? "").trim();
  if (name.length < 2 || name.length > 80) {
    return Response.json(
      { error: "请输入 2–80 字的地点名称" },
      { status: 400 },
    );
  }
  try {
    const signal = AbortSignal.timeout(8000);
    const cnPlace =
      name.match(/(?:省|市)([^省市]{2,})(?:区|县)$/)?.[1] ??
      name.replace(/(?:市|区|县|镇|乡)$/, "");
    const isHan = /^\p{Script=Han}{2,}$/u.test(cnPlace);
    let found = await search(name, false, signal);
    if (!found.length && cnPlace.length >= 2 && cnPlace !== name)
      found = await search(cnPlace, isHan, signal);
    if (!found.length && isHan)
      found = await search(
        pinyin(cnPlace, { toneType: "none", type: "array" }).join(""),
        true,
        signal,
      );
    const locations = Array.from(
      new Map(
        found.map(({ name, latitude, longitude, admin1, admin2, country }) => [
          weatherLocationKey({ latitude, longitude }),
          {
            label: name,
            latitude,
            longitude,
            area: [...new Set([admin2, admin1, country])]
              .filter((value) => value && value !== name)
              .join(" · "),
          },
        ]),
      ).values(),
    ).slice(0, 6);
    return Response.json({ locations });
  } catch {
    return Response.json(
      { error: "暂时无法搜索地点，可填写经纬度" },
      { status: 502 },
    );
  }
}

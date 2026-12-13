import {
  cities,
  validCoordinates,
  type City,
  type Coordinates,
} from "@/lib/weatherfit";

import { fetchForecast } from "@/lib/open-meteo";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const rawLatitude = params.get("latitude");
  const rawLongitude = params.get("longitude");
  const city = params.get("city") ?? "shanghai";
  let location: Coordinates;
  if (rawLatitude !== null || rawLongitude !== null) {
    const latitude = Number(rawLatitude);
    const longitude = Number(rawLongitude);
    if (
      !rawLatitude?.trim() ||
      !rawLongitude?.trim() ||
      !validCoordinates(latitude, longitude)
    ) {
      return Response.json({ error: "请输入有效的经纬度" }, { status: 400 });
    }
    location = { latitude, longitude };
  } else {
    if (!Object.hasOwn(cities, city)) {
      return Response.json({ error: "请选择可用城市" }, { status: 400 });
    }
    location = cities[city as City];
  }
  try {
    const weather = await fetchForecast(
      location,
      AbortSignal.timeout(8000),
      (url, options) => fetch(url, { ...options, cache: "no-store" }),
    );
    return Response.json(weather, {
      headers: { "Cache-Control": "public, max-age=300, s-maxage=600" },
    });
  } catch (error) {
    console.warn(
      "Open-Meteo forecast unavailable",
      error instanceof Error ? error.message : "unexpected error",
    );
    return Response.json({ error: "暂时无法更新天气" }, { status: 502 });
  }
}

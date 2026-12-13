import { searchWeatherLocations } from "@/lib/weather-locations";

export async function GET(request: Request) {
  const name = (new URL(request.url).searchParams.get("name") ?? "").trim();
  if (name.length < 2 || name.length > 80) {
    return Response.json(
      { error: "请输入 2–80 字的地点名称" },
      { status: 400 },
    );
  }
  try {
    const locations = await searchWeatherLocations(
      name,
      AbortSignal.timeout(8000),
      (url, options) => fetch(url, { ...options, cache: "no-store" }),
    );
    return Response.json(
      { locations },
      { headers: { "Cache-Control": "public, max-age=3600" } },
    );
  } catch (error) {
    console.warn(
      "Open-Meteo geocoding unavailable",
      error instanceof Error ? error.message : "unexpected error",
    );
    return Response.json(
      { error: "暂时无法搜索地点，可填写经纬度" },
      { status: 502 },
    );
  }
}

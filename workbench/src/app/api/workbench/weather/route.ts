import {
  cities,
  validCoordinates,
  weatherLocationKey,
  type City,
  type Coordinates,
  type Weather,
} from "@/lib/weatherfit";

type Forecast = {
  current: {
    time: string;
    temperature_2m: number;
    apparent_temperature: number;
    weather_code: number;
    wind_speed_10m: number;
    relative_humidity_2m: number;
  };
  daily: {
    time: string[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
  };
  hourly: {
    time: string[];
    temperature_2m: number[];
    apparent_temperature: number[];
    weather_code: number[];
    precipitation_probability: number[];
  };
};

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
  const locationKey = weatherLocationKey(location);
  const [latitude, longitude] = locationKey.split(",");
  const query = new URLSearchParams({
    latitude,
    longitude,
    timezone: "Asia/Shanghai",
    forecast_days: "5",
    current:
      "temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m",
    hourly:
      "temperature_2m,apparent_temperature,weather_code,precipitation_probability",
    daily: "temperature_2m_max,temperature_2m_min",
  });
  try {
    const response = await fetch(
      `https://api.open-meteo.com/v1/forecast?${query}`,
      { next: { revalidate: 600 }, signal: AbortSignal.timeout(10000) },
    );
    if (!response.ok) throw new Error("Weather unavailable");
    const { current, daily, hourly } = (await response.json()) as Forecast;
    if (
      !Number.isFinite(current.temperature_2m) ||
      !daily.time.length ||
      !hourly.time.length
    )
      throw new Error("Invalid weather response");
    const weather: Weather = {
      locationKey,
      source: "open-meteo",
      current: {
        time: current.time,
        temperature: current.temperature_2m,
        feels: current.apparent_temperature,
        code: current.weather_code,
        wind: current.wind_speed_10m,
        humidity: current.relative_humidity_2m,
        rain:
          hourly.precipitation_probability[
            hourly.time.indexOf(`${current.time.slice(0, 13)}:00`)
          ] ?? 0,
      },
      days: daily.time.map((date, i) => ({
        date,
        high: daily.temperature_2m_max[i],
        low: daily.temperature_2m_min[i],
      })),
      hours: hourly.time
        .map((time, i) => ({
          time,
          temperature: hourly.temperature_2m[i],
          feels: hourly.apparent_temperature[i],
          code: hourly.weather_code[i],
          rain: hourly.precipitation_probability[i] ?? 0,
        }))
        .filter(
          (point) =>
            Number.isFinite(point.temperature) && Number.isFinite(point.feels),
        ),
    };
    return Response.json(weather);
  } catch {
    return Response.json({ error: "暂时无法更新天气" }, { status: 502 });
  }
}

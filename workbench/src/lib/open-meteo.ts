import {
  weatherLocationKey,
  type Coordinates,
  type Weather,
} from "./weatherfit";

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

export async function fetchForecast(
  location: Coordinates,
  signal: AbortSignal,
  requestForecast: typeof fetch = fetch,
): Promise<Weather> {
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

  const response = await requestForecast(
    `https://api.open-meteo.com/v1/forecast?${query}`,
    { signal },
  );
  if (!response.ok)
    throw new Error(`Weather upstream returned HTTP ${response.status}`);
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
  return weather;
}

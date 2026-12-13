import { validCoordinates, weatherLocationKey } from "./weatherfit";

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
  request: typeof fetch,
): Promise<Place[]> {
  const query = new URLSearchParams({ name, count: "8", language: "zh" });
  if (china) query.set("countryCode", "CN");
  const response = await request(
    `https://geocoding-api.open-meteo.com/v1/search?${query}`,
    { signal },
  );
  if (!response.ok)
    throw new Error(`Geocoding upstream returned HTTP ${response.status}`);
  const { results } = (await response.json()) as { results?: Place[] };
  return Array.isArray(results)
    ? results.filter(
        (place) =>
          typeof place.name === "string" &&
          validCoordinates(place.latitude, place.longitude),
      )
    : [];
}

export async function searchWeatherLocations(
  name: string,
  signal: AbortSignal,
  request: typeof fetch = fetch,
) {
  const cnPlace =
    name.match(/(?:省|市)([^省市]{2,})(?:区|县)$/)?.[1] ??
    name.replace(/(?:市|区|县|镇|乡)$/, "");
  const isHan = /^\p{Script=Han}{2,}$/u.test(cnPlace);
  let found = await search(name, false, signal, request);
  if (!found.length && cnPlace.length >= 2 && cnPlace !== name)
    found = await search(cnPlace, isHan, signal, request);
  if (!found.length && isHan) {
    const { pinyin } = await import("pinyin-pro");
    found = await search(
      pinyin(cnPlace, { toneType: "none", type: "array" }).join(""),
      true,
      signal,
      request,
    );
  }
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
  return locations;
}

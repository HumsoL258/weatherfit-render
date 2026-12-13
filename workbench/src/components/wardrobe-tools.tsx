"use client";

import { useState, type FormEvent } from "react";
import {
  Bookmark,
  CalendarDays,
  Luggage,
  MapPin,
  Repeat2,
  Shirt,
  Thermometer,
  Trash2,
} from "lucide-react";
import { fetchForecast } from "@/lib/open-meteo";
import { searchWeatherLocations } from "@/lib/weather-locations";
import {
  buildOutfit,
  cities,
  localDate,
  localIntent,
  weatherLocationKey,
  type CustomLocation,
  type Garment,
  type LookCard,
  type Preferences,
  type WearLog,
  type Weather,
} from "@/lib/weatherfit";
import { Dialog, EmptyState, GarmentPhoto } from "./ui";

const currency = new Intl.NumberFormat("zh-CN", {
  style: "currency",
  currency: "CNY",
  maximumFractionDigits: 2,
});

export function Insights({
  garments,
  logs,
  looks,
  tomorrowIds,
  onEdit,
  onTomorrow,
  onReview,
  onReuse,
  onRemoveLook,
}: {
  garments: Garment[];
  logs: WearLog[];
  looks: LookCard[];
  tomorrowIds: string[];
  onEdit: (item: Garment) => void;
  onTomorrow: (id: string) => void;
  onReview: (id: string, review?: Garment["review"]) => void;
  onReuse: (look: LookCard) => void;
  onRemoveLook: (id: string) => void;
}) {
  const names = new Map<string, Garment[]>();
  const history = new Map<string, Set<string>>();
  for (const item of garments)
    names.set(item.name, [...(names.get(item.name) ?? []), item]);
  for (const log of logs) {
    const ids =
      log.itemIds ??
      log.names.flatMap((name) => {
        const candidates = names.get(name);
        return candidates?.length === 1 ? [candidates[0].id] : [];
      });
    for (const id of ids) {
      if (!history.has(id)) history.set(id, new Set());
      history.get(id)?.add(log.date);
    }
  }
  const cutoff = new Date(`${localDate()}T12:00:00+08:00`);
  // Moving to day one first avoids jumping months for the 29th–31st.
  const month = cutoff.getUTCMonth() - 6;
  const boundary = new Date(Date.UTC(cutoff.getUTCFullYear(), month, 1));
  const lastDay = new Date(
    Date.UTC(boundary.getUTCFullYear(), boundary.getUTCMonth() + 1, 0),
  ).getUTCDate();
  boundary.setUTCDate(Math.min(cutoff.getUTCDate(), lastDay));
  const sixMonths = boundary.toISOString().slice(0, 10);
  const stats = garments
    .map((item) => {
      const dates = [...(history.get(item.id) ?? [])].sort();
      const last = dates.at(-1);
      const idle = Boolean(
        (last ?? item.addedAt) && (last ?? item.addedAt)! < sixMonths,
      );
      return { item, count: dates.length, last, idle };
    })
    .sort(
      (a, b) =>
        Number(b.idle) - Number(a.idle) ||
        b.count - a.count ||
        a.item.name.localeCompare(b.item.name, "zh"),
    );
  const utilized = stats.filter((row) => row.count > 0).length;
  const idleCount = stats.filter((row) => row.idle).length;
  return (
    <div className="insights-stack">
      <section className="quiet-panel">
        <div className="section-heading">
          <div>
            <h2>我的搭配收藏</h2>
            <p>恢复收藏的单品和场景，再用当日天气检查缺口。</p>
          </div>
          <Bookmark size={21} />
        </div>
        {looks.length ? (
          <div className="saved-looks">
            {looks.map((look) => {
              const available = look.itemIds.flatMap((id) =>
                garments.filter((item) => item.id === id),
              );
              return (
                <article className="saved-look" key={look.id}>
                  <div className="saved-look-images">
                    {available.slice(0, 4).map((item) => (
                      <div key={item.id}>
                        <GarmentPhoto name={item.name} image={item.image} />
                      </div>
                    ))}
                  </div>
                  <strong>{look.scene}</strong>
                  <small>
                    {look.date}
                    {look.feels === undefined
                      ? ""
                      : ` · 体感 ${Math.round(look.feels)}°`}
                  </small>
                  <div className="look-controls">
                    <button
                      className="button secondary"
                      disabled={!available.some((item) => item.available)}
                      onClick={() => onReuse(look)}
                    >
                      <Repeat2 size={15} /> 复用搭配
                    </button>
                    <button
                      className="icon-button"
                      aria-label={`移除 ${look.scene} 搭配`}
                      onClick={() => onRemoveLook(look.id)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <p className="form-note insights-note">
            在今日搭配选「收藏搭配」，满意的组合会留在这里。
          </p>
        )}
      </section>
      <section className="quiet-panel">
        <div className="section-heading">
          <div>
            <h2>单品穿着与成本</h2>
            <p>
              {garments.length} 件单品 · {utilized} 件有实穿记录 · {idleCount}{" "}
              件半年未记录穿着
            </p>
          </div>
          <Shirt size={21} />
        </div>
        <p className="form-note insights-note">
          单次成本按购买价除以已记录穿着次数。旧单品缺日期时，先积累穿着记录。
        </p>
        {stats.length ? (
          <div className="inventory-table-wrap">
            <table className="inventory-table">
              <thead>
                <tr>
                  <th>单品</th>
                  <th>穿过</th>
                  <th>单次成本</th>
                  <th>下一步</th>
                </tr>
              </thead>
              <tbody>
                {stats.map(({ item, count, last, idle }) => (
                  <tr key={item.id}>
                    <td>
                      <button
                        className="text-button"
                        onClick={() => onEdit(item)}
                      >
                        {item.name}
                      </button>
                      <small>
                        {idle
                          ? "半年未记录穿着"
                          : last
                            ? `上次 ${last}`
                            : "待记录"}
                        {item.review ? ` · 考虑${item.review}` : ""}
                      </small>
                    </td>
                    <td>{count} 次</td>
                    <td>
                      {item.price !== undefined && count
                        ? currency.format(item.price / count)
                        : item.price === undefined
                          ? "未填购买价"
                          : "待记录"}
                    </td>
                    <td>
                      <div className="inventory-actions">
                        <button
                          className="text-button"
                          aria-pressed={tomorrowIds.includes(item.id)}
                          disabled={
                            !item.available && !tomorrowIds.includes(item.id)
                          }
                          onClick={() => onTomorrow(item.id)}
                        >
                          <CalendarDays size={14} />{" "}
                          {tomorrowIds.includes(item.id)
                            ? "已选穿 · 取消"
                            : "明天穿它"}
                        </button>
                        {(idle || item.review) && (
                          <select
                            aria-label={`${item.name}处置标记`}
                            value={item.review ?? ""}
                            onChange={(event) =>
                              onReview(
                                item.id,
                                (event.target.value ||
                                  undefined) as Garment["review"],
                              )
                            }
                          >
                            <option value="">暂不处理</option>
                            <option>转卖</option>
                            <option>捐赠</option>
                          </select>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={<Shirt size={24} />} title="衣橱还没有单品" />
        )}
      </section>
    </div>
  );
}

export function PackingEditor({
  garments,
  preferences,
  onClose,
}: {
  garments: Garment[];
  preferences: Preferences;
  onClose: () => void;
}) {
  const [destination, setDestination] = useState("");
  const [matches, setMatches] = useState<CustomLocation[]>([]);
  const [duration, setDuration] = useState(3);
  const [departure, setDeparture] = useState(() => localDate());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [forecast, setForecast] = useState<{
    label: string;
    weather: Weather;
  }>();
  const [checked, setChecked] = useState<string[]>([]);

  async function generate(place: CustomLocation) {
    setBusy(true);
    setError("");
    setForecast(undefined);
    setChecked([]);
    const [lat, lon] = weatherLocationKey(place).split(",");
    try {
      const response = await fetch(
        `/api/workbench/weather?latitude=${lat}&longitude=${lon}`,
        { signal: AbortSignal.timeout(9000) },
      ).catch(() => null);
      const weather = response?.ok
        ? ((await response.json()) as Weather)
        : await fetchForecast(place, AbortSignal.timeout(9000));
      setForecast({ label: place.label, weather });
    } catch {
      setError("无法获取目的地预报，请稍后重试。");
    } finally {
      setBusy(false);
    }
  }

  async function search(event: FormEvent) {
    event.preventDefault();
    const name = destination.trim();
    if (!name || busy) return;
    const known = Object.values(cities).find((city) => city.label === name);
    setMatches([]);
    if (known) {
      await generate(known);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        `/api/workbench/locations?name=${encodeURIComponent(name)}`,
        { signal: AbortSignal.timeout(9000) },
      ).catch(() => null);
      const options = response?.ok
        ? ((await response.json()).locations as (CustomLocation & {
            area?: string;
          })[])
        : await searchWeatherLocations(name, AbortSignal.timeout(9000));
      setMatches(
        options
          .map(({ area, ...place }) => ({
            ...place,
            label: area ? `${place.label} · ${area}` : place.label,
          }))
          .slice(0, 5),
      );
      if (!options.length) setError("没有找到目的地，请试试城市或区县名称。");
    } catch {
      setError("地点搜索暂不可用，请稍后再试。");
    } finally {
      setBusy(false);
    }
  }

  const days =
    forecast?.weather.days
      .filter(({ date }) => date >= departure)
      .slice(0, duration)
      .map((day) => ({
        ...day,
        outfit: buildOutfit({
          garments,
          preferences,
          weather: forecast.weather,
          date: day.date,
          intent: { ...localIntent(""), occasion: "旅行途中", outdoor: true },
          plans: [],
          locked: [],
        }),
      })) ?? [];
  const bag = Array.from(
    new Map(
      days.flatMap(({ outfit }) => outfit.items).map((item) => [item.id, item]),
    ).values(),
  );
  const missing = [...new Set(days.flatMap(({ outfit }) => outfit.missing))];
  const rain = days.some(({ outfit }) => outfit.rain);
  return (
    <Dialog title="旅行打包" onClose={onClose}>
      <div className="editor-form">
        <form className="editor-form" onSubmit={search}>
          <div className="field-row">
            <label>
              目的地
              <input
                value={destination}
                onChange={(event) => setDestination(event.target.value)}
                placeholder="例如：厦门"
                minLength={2}
                maxLength={80}
                required
              />
            </label>
            <label>
              出行天数
              <select
                aria-label="出行天数"
                value={duration}
                onChange={(event) => setDuration(Number(event.target.value))}
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option value={n} key={n}>
                    {n} 天
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            出发日期
            <input
              type="date"
              min={localDate()}
              max={localDate(4)}
              required
              value={departure}
              onChange={(event) => {
                setDeparture(event.target.value);
                setChecked([]);
              }}
            />
          </label>
          <button className="button primary" disabled={busy} type="submit">
            <Luggage size={17} />
            {busy ? "查询目的地预报…" : "查询并生成清单"}
          </button>
        </form>
        {matches.length > 0 && (
          <div className="choice-row">
            {matches.map((place) => (
              <button
                className="choice"
                key={weatherLocationKey(place)}
                disabled={busy}
                onClick={() => {
                  setMatches([]);
                  void generate(place);
                }}
              >
                <MapPin size={15} />
                {place.label}
              </button>
            ))}
          </div>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {forecast && (
          <section className="packing-results" aria-label="旅行打包清单">
            <h3>
              {forecast.label} ·{" "}
              {days.length ? `${days.length} 天` : "预报暂未覆盖"}
            </h3>
            <p className="form-note">
              {days.length < duration
                ? `已覆盖所选 ${duration} 天中的 ${days.length} 天，清单会使用已发布的预报。`
                : "按目的地预报与衣橱生成，重复出现的单品已合并。"}
            </p>
            <div className="packing-days">
              {days.map(({ date, low, high }) => (
                <span key={date}>
                  <Thermometer size={14} />
                  {date.slice(5)} {Math.round(low)}–{Math.round(high)}°
                </span>
              ))}
            </div>
            <div className="packing-checklist">
              {[
                ...bag.map((item) => ({ id: item.id, name: item.name })),
                ...(rain ? [{ id: "umbrella", name: "雨伞" }] : []),
              ].map((item) => (
                <label className="check-field" key={item.id}>
                  <input
                    type="checkbox"
                    checked={checked.includes(item.id)}
                    onChange={(event) =>
                      setChecked((previous) =>
                        event.target.checked
                          ? [...previous, item.id]
                          : previous.filter((id) => id !== item.id),
                      )
                    }
                  />
                  {item.name}
                </label>
              ))}
            </div>
            {missing.length > 0 && (
              <p className="form-note">衣橱缺口：{missing.join("、")}</p>
            )}
          </section>
        )}
      </div>
    </Dialog>
  );
}

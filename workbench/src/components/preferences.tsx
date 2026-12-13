"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, ChevronRight, LocateFixed, MapPin, Search } from "lucide-react";
import { searchWeatherLocations } from "@/lib/weather-locations";
import {
  cities,
  measurementFields,
  validCoordinates,
  type City,
  type CustomLocation,
  type Measurements,
} from "@/lib/weatherfit";
import { Dialog } from "./ui";

type LocationResult = CustomLocation & { area: string };

export function LocationEditor({
  city,
  custom,
  onPreset,
  onCustom,
  onClose,
}: {
  city: City;
  custom?: CustomLocation;
  onPreset: (city: City) => void;
  onCustom: (location: CustomLocation) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<LocationResult[]>([]);
  const [finding, setFinding] = useState(false);
  const [locating, setLocating] = useState(false);
  const [message, setMessage] = useState("");
  const [manual, setManual] = useState(false);
  const [label, setLabel] = useState(custom?.label ?? "");
  const [latitude, setLatitude] = useState(
    custom ? String(custom.latitude) : "",
  );
  const [longitude, setLongitude] = useState(
    custom ? String(custom.longitude) : "",
  );
  const [coordinateError, setCoordinateError] = useState("");
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (query.trim().length < 2) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setFinding(true);
    setResults([]);
    setMessage("");
    try {
      const name = query.trim();
      const locations = await fetch(
        `/api/workbench/locations?name=${encodeURIComponent(name)}`,
        { signal: controller.signal },
      )
        .then(async (response) => {
          if (!response.ok) throw new Error("Location proxy unavailable");
          return (await response.json()).locations as LocationResult[];
        })
        .catch(() =>
          searchWeatherLocations(
            name,
            AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
          ),
        );
      if (controller.signal.aborted) return;
      setResults(locations);
      if (!locations.length)
        setMessage("没有找到匹配地点。可改搜附近区县，或填写经纬度。");
    } catch {
      if (!controller.signal.aborted)
        setMessage("地点搜索暂不可用，可填写经纬度。");
    } finally {
      if (!controller.signal.aborted) setFinding(false);
    }
  }

  function selectCoordinates(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const lat = Number(latitude);
    const lon = Number(longitude);
    if (
      !label.trim() ||
      !latitude.trim() ||
      !longitude.trim() ||
      !validCoordinates(lat, lon)
    ) {
      setCoordinateError("请填写地点名称，以及有效的纬度和经度。");
      return;
    }
    onCustom({ label: label.trim(), latitude: lat, longitude: lon });
  }

  function locate() {
    if (!navigator.geolocation) {
      setMessage("此浏览器暂不支持定位，请搜索地点或填写经纬度。");
      return;
    }
    setLocating(true);
    setMessage("");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLabel("我的位置");
        setLatitude(position.coords.latitude.toFixed(3));
        setLongitude(position.coords.longitude.toFixed(3));
        setManual(true);
        setLocating(false);
      },
      () => {
        setLocating(false);
        setMessage("未取得当前位置，请检查浏览器权限，或改为搜索地点。");
      },
      { timeout: 8000, maximumAge: 120000 },
    );
  }

  return (
    <Dialog title="选择天气地点" onClose={onClose}>
      <div className="location-editor">
        <form className="editor-form" onSubmit={search}>
          <label>
            搜索地点
            <div className="joined-input">
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="例如：苏州、海淀区、Xiamen"
                minLength={2}
                maxLength={80}
              />
              <button
                className="button secondary"
                type="submit"
                disabled={finding || query.trim().length < 2}
              >
                <Search size={16} />
                {finding ? "搜索中" : "搜索"}
              </button>
            </div>
          </label>
        </form>
        {message && (
          <p className="form-note" role="status">
            {message}
          </p>
        )}
        {results.length > 0 && (
          <ul className="place-results" aria-label="地点搜索结果">
            {results.map(({ area, ...place }) => (
              <li key={`${place.latitude},${place.longitude}`}>
                <button type="button" onClick={() => onCustom(place)}>
                  <MapPin size={17} />
                  <span>
                    <strong>{place.label}</strong>
                    {area && <small>{area}</small>}
                  </span>
                  <ChevronRight size={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="location-shortcuts">
          <button
            className="text-button"
            type="button"
            onClick={locate}
            disabled={locating}
          >
            <LocateFixed size={16} />
            {locating ? "正在定位…" : "使用当前位置"}
          </button>
          <button
            className="text-button"
            type="button"
            aria-expanded={manual}
            onClick={() => setManual((value) => !value)}
          >
            {manual ? "收起经纬度表单" : "手动填写经纬度"}
          </button>
        </div>
        {manual && (
          <form
            className="editor-form custom-location-form"
            onSubmit={selectCoordinates}
          >
            <label>
              地点名称
              <input
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                placeholder="例如：学校东门"
                maxLength={60}
                required
              />
            </label>
            <div className="field-row">
              <label>
                纬度
                <input
                  type="number"
                  required
                  min={-90}
                  max={90}
                  step="any"
                  value={latitude}
                  onChange={(event) => setLatitude(event.target.value)}
                />
              </label>
              <label>
                经度
                <input
                  type="number"
                  required
                  min={-180}
                  max={180}
                  step="any"
                  value={longitude}
                  onChange={(event) => setLongitude(event.target.value)}
                />
              </label>
            </div>
            {coordinateError && (
              <p className="form-error" role="alert">
                {coordinateError}
              </p>
            )}
            <button className="button primary" type="submit">
              保存地点 <Check size={16} />
            </button>
          </form>
        )}
        <div>
          <h3 className="preference-label">常用城市</h3>
          <div className="city-grid">
            {Object.entries(cities).map(([id, value]) => (
              <button
                className={
                  !custom && city === id ? "choice selected" : "choice"
                }
                type="button"
                key={id}
                aria-pressed={!custom && city === id}
                onClick={() => onPreset(id as City)}
              >
                {value.label}
                {!custom && city === id && <Check size={15} />}
              </button>
            ))}
          </div>
        </div>
      </div>
    </Dialog>
  );
}

export function StyleNotesForm({
  value,
  onSave,
}: {
  value: string;
  onSave: (notes: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  return (
    <form
      className="editor-form preference-notes"
      onSubmit={(event) => {
        event.preventDefault();
        const notes = draft.trim();
        onSave(notes);
        setDraft(notes);
      }}
    >
      <label htmlFor="style-notes">用自己的话描述穿搭风格</label>
      <textarea
        id="style-notes"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        maxLength={300}
        rows={3}
        placeholder="例如：平时喜欢宽松的针织衫和牛仔裤，常穿深灰和驼色，尽量少穿亮色。"
        aria-describedby="style-notes-help"
      />
      <div className="preference-form-footer">
        <p id="style-notes-help" className="form-note">
          描述中的颜色、款式与风格会影响搭配排序。
        </p>
        <button
          className="button secondary"
          type="submit"
          disabled={draft.trim() === value}
        >
          保存风格描述
        </button>
      </div>
    </form>
  );
}

export function MeasurementsForm({
  value,
  onSave,
}: {
  value?: Measurements;
  onSave: (measurements?: Measurements) => void;
}) {
  const [draft, setDraft] = useState(value ?? {});
  return (
    <section
      className="quiet-panel measurements-panel"
      aria-labelledby="measurements-title"
    >
      <div className="section-heading">
        <div>
          <h2 id="measurements-title">身材数据</h2>
          <p>按需填写，试衣时可查看参考尺寸。数据保存在当前浏览器。</p>
        </div>
      </div>
      <form
        className="editor-form"
        onSubmit={(event) => {
          event.preventDefault();
          const cleaned: Measurements = {};
          for (const { key, min, max } of measurementFields) {
            const number = draft[key];
            if (
              number !== undefined &&
              Number.isFinite(number) &&
              number >= min &&
              number <= max
            )
              cleaned[key] = number;
          }
          onSave(Object.keys(cleaned).length > 0 ? cleaned : undefined);
        }}
      >
        <div className="measurement-grid">
          {measurementFields.map(({ key, label, unit, min, max }) => (
            <label key={key} htmlFor={`measure-${key}`}>
              <span>
                {label} <small>{unit}</small>
              </span>
              <input
                id={`measure-${key}`}
                type="number"
                inputMode="decimal"
                min={min}
                max={max}
                step="any"
                placeholder="选填"
                value={draft[key] ?? ""}
                onChange={(event) => {
                  const number = event.target.valueAsNumber;
                  setDraft((previous) => ({
                    ...previous,
                    [key]: Number.isFinite(number) ? number : undefined,
                  }));
                }}
              />
            </label>
          ))}
        </div>
        <div className="preference-form-footer">
          <button
            type="button"
            className="text-button"
            disabled={
              !Object.values(draft).some((number) => number !== undefined)
            }
            onClick={() => {
              setDraft({});
              onSave(undefined);
            }}
          >
            清空身材数据
          </button>
          <button type="submit" className="button secondary">
            保存身材数据
          </button>
        </div>
      </form>
    </section>
  );
}

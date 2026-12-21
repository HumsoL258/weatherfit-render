"use client";

import { canFit } from "@/lib/wish-fitting";
import { sameProduct, productId, productDestination } from "@/lib/product-key";
import type { Tracker, Control } from "./shop-study";
import { useQuotes } from "./use-quotes";
import { createPortal } from "react-dom";
import { productUrl } from "@/lib/shopping";
import catalog from "../../shared/offers.json";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  ArrowDownRight,
  ChevronLeft,
  ChevronRight,
  ImageOff,
  Maximize2,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Droplets,
  ExternalLink,
  Heart,
  Scale,
  ScanLine,
  ImagePlus,
  LockKeyhole,
  LockKeyholeOpen,
  ArrowLeftRight,
  Shirt,
  Sun,
  Wind,
  X,
} from "lucide-react";
import {
  parseProductLink,
  pointsForDay,
  weatherName,
  type Garment,
  type Weather,
  type Wish,
} from "@/lib/weatherfit";

export function Logo() {
  return (
    <span className="logo">
      <span className="logo-mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" fill="none">
          <path
            d="M16 3.5c1.1 7.1 5.4 11.4 12.5 12.5-7.1 1.1-11.4 5.4-12.5 12.5C14.9 21.4 10.6 17.1 3.5 16 10.6 14.9 14.9 10.6 16 3.5Z"
            stroke="currentColor"
            strokeWidth="1.35"
          />
          <path
            d="M16 9.5v13m-6.5-6.5h13"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
          <circle cx="16" cy="16" r="2.1" fill="currentColor" />
        </svg>
      </span>
      <span>
        <strong>衣境</strong>
        <span className="brand-word">weatherfit</span>
      </span>
    </span>
  );
}

export function WeatherIcon({
  code,
  size = 20,
}: {
  code: number;
  size?: number;
}) {
  const Icon =
    code === 0
      ? Sun
      : code <= 2
        ? CloudSun
        : code === 3
          ? Cloud
          : code <= 48
            ? CloudFog
            : code <= 57
              ? CloudDrizzle
              : [71, 73, 75, 77, 85, 86].includes(code)
                ? CloudSnow
                : code >= 95
                  ? CloudLightning
                  : CloudRain;
  return <Icon size={size} strokeWidth={1.55} aria-hidden="true" />;
}

export function WeatherPanel({
  weather,
  locationName,
  day,
  loading,
  onCity,
}: {
  weather: Weather;
  locationName: string;
  day: string;
  loading: boolean;
  onCity: () => void;
}) {
  const range =
    weather.days.find(({ date }) => date === day) ?? weather.days[0];
  return (
    <section
      className="weather-panel"
      aria-label="今日天气"
      aria-busy={loading}
    >
      <div className="weather-top">
        <h2>今日天气</h2>
        <button className="location-link" onClick={onCity}>
          <span className="location-name" title={locationName}>
            {locationName}
          </span>
          <ArrowDownRight size={15} />
        </button>
      </div>
      <div className="weather-current">
        <div>
          <div className="degree">
            {Math.round(weather.current.temperature)}
            <span>°</span>
          </div>
          <p>
            {weatherName(weather.current.code)}
            <span className="weather-divider">·</span>体感{" "}
            {Math.round(weather.current.feels)}°
          </p>
        </div>
        <div className="weather-art">
          <WeatherIcon code={weather.current.code} size={71} />
        </div>
      </div>
      <div className="weather-facts">
        <span>
          {Math.round(range.low)}° / {Math.round(range.high)}°
        </span>
        <span>
          <Wind size={15} />
          {Math.round(weather.current.wind)} km/h
        </span>
        <span>
          <Droplets size={14} />
          {Math.round(weather.current.humidity)}%
        </span>
      </div>
      <div className="weather-hours" aria-label="分时预报">
        {pointsForDay(weather, day).map((point) => (
          <div key={point.time}>
            <span>{point.time.slice(11, 16)}</span>
            <WeatherIcon code={point.code} size={19} />
            <strong>{Math.round(point.temperature)}°</strong>
          </div>
        ))}
      </div>
      <p className="weather-source">
        <span
          className={
            weather.source === "open-meteo" ? "live-dot" : "sample-dot"
          }
        />
        {loading ? (
          "正在更新天气"
        ) : weather.source === "open-meteo" ? (
          <>
            上游更新时间 {weather.current.time.slice(11, 16)} ·{" "}
            <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
              Open-Meteo
            </a>
          </>
        ) : (
          "示例天气 · 实况暂不可用"
        )}
      </p>
    </section>
  );
}

export function Dialog({
  title,
  children,
  onClose,
  wide,
  onStep,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
  onStep?: (direction: number) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? "dialog dialog-wide" : "dialog"}
      aria-labelledby={id}
      onKeyDown={
        onStep
          ? (event) => {
              if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                event.preventDefault();
                onStep(event.key === "ArrowLeft" ? -1 : 1);
              }
            }
          : undefined
      }
      onCancel={(event) => {
        event.stopPropagation();
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="dialog-body">
        <div className="dialog-head">
          <h2 id={id}>{title}</h2>
          <button
            className="icon-button"
            type="button"
            onClick={onClose}
            aria-label="关闭"
          >
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function GarmentPhoto({
  image,
  name,
}: {
  image?: string;
  name: string;
}) {
  const [failedImage, setFailedImage] = useState("");
  return image && failedImage !== image ? (
    <img
      src={image}
      alt={name}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailedImage(image)}
    />
  ) : (
    <Shirt
      size={42}
      strokeWidth={1.15}
      className="no-photo"
      aria-hidden="true"
    />
  );
}

export function OutfitItem({
  item,
  locked,
  onOpen,
  onLock,
  onSwap,
  busy,
}: {
  item: Garment;
  locked: boolean;
  onOpen: () => void;
  onLock: () => void;
  onSwap: () => void;
  busy: boolean;
}) {
  return (
    <article className="garment-card" data-locked={locked}>
      <button
        className="garment-target"
        onClick={onOpen}
        aria-label={`查看${item.name}`}
      >
        <span className="garment-photo">
          <GarmentPhoto image={item.image} name={item.name} />
        </span>
        <span className="garment-text">
          <small>{item.category}</small>
          <strong>{item.name}</strong>
        </span>
      </button>
      <button
        className={`photo-action ${locked ? "photo-action-active" : ""}`}
        onClick={onLock}
        title={locked ? "解锁单品" : "锁定这件，换搭时保留"}
        aria-label={`${locked ? "解锁" : "锁定"}${item.name}`}
        aria-pressed={locked}
      >
        {locked ? <LockKeyhole size={16} /> : <LockKeyholeOpen size={16} />}
      </button>
      <button
        className="swap-piece"
        disabled={busy || locked}
        aria-label={"只换" + item.category}
        title={locked ? "先解锁再换" : "只换" + item.category}
        onClick={onSwap}
      >
        <ArrowLeftRight size={16} />
      </button>
    </article>
  );
}

export function wishImages(item: Wish, checked?: string[]) {
  if (item.isSearch) return [];
  if (checked !== undefined)
    return item.image?.startsWith("data:") ? [item.image, ...checked] : checked;
  return item.image ? [item.image] : [];
}

export function ProductPhoto({
  name,
  images,
  compact = false,
  fallback,
}: {
  name: string;
  images: string[];
  compact?: boolean;
  fallback?: ReactNode;
}) {
  const [failed, setFailed] = useState<string[]>([]);
  const [active, setActive] = useState<string>();
  const available = images.filter((src) => !failed.includes(src));
  const index = Math.max(0, available.indexOf(active ?? ""));
  const current = available[index];
  const move = (by: number) =>
    setActive(available[(index + by + available.length) % available.length]);
  const error = (src: string) =>
    setFailed((prev) => (prev.includes(src) ? prev : [...prev, src]));
  const gallery = available.length > 1;
  if (!current && fallback) return fallback;
  if (!current)
    return (
      <span
        className="product-photo unavailable"
        role="img"
        aria-label="暂无商品参考图"
      >
        <ImageOff size={22} />
        {!compact && "图片暂不可用，可去商品页查看"}
      </span>
    );
  return (
    <>
      <button
        className="product-photo"
        type="button"
        aria-haspopup="dialog"
        aria-label={"查看商品大图 " + name}
        onClick={() => setActive(available[0])}
      >
        <img
          key={available[0]}
          src={available[0]}
          alt={name + " 商品参考图"}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => error(available[0])}
        />
        {!compact && (
          <span className="photo-count">
            <Maximize2 size={13} />
            {gallery ? available.length + " 张" : "查看大图"}
          </span>
        )}
      </button>
      {active &&
        createPortal(
          <Dialog
            title={name}
            onClose={() => setActive(undefined)}
            wide
            onStep={gallery ? move : undefined}
          >
            <div className="product-gallery">
              <img
                key={current}
                src={current}
                alt={name + " 参考图 " + (index + 1)}
                referrerPolicy="no-referrer"
                onError={() => error(current)}
              />
              <div>
                {gallery && (
                  <button
                    className="icon-button"
                    type="button"
                    onClick={() => move(-1)}
                    aria-label="上一张"
                  >
                    <ChevronLeft />
                  </button>
                )}
                <span aria-live="polite">
                  商品参考图
                  {gallery && " · " + (index + 1) + " / " + available.length}
                </span>
                {gallery && (
                  <button
                    className="icon-button"
                    type="button"
                    onClick={() => move(1)}
                    aria-label="下一张"
                  >
                    <ChevronRight />
                  </button>
                )}
              </div>
            </div>
          </Dialog>,
          document.body,
        )}
    </>
  );
}

export function ProductNumber({
  sku,
  shop,
  variant,
}: {
  sku: string;
  shop: string;
  variant: string;
}) {
  const [state, setState] = useState<"ready" | "done" | "manual">("ready");
  return (
    <div className="product-number">
      <button
        className="text-button"
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(sku);
            setState("done");
          } catch {
            setState("manual");
          }
        }}
      >
        {state === "done" ? "已复制商品编号" : "复制商品编号"}
      </button>
      <code>{sku}</code>
      <div aria-live="polite">
        {state === "ready"
          ? "若页面受限，复制编号到京东 App 搜索。"
          : (state === "manual" ? "请长按或选中编号复制。" : "编号已复制。") +
            "在京东搜索后核对 " +
            shop +
            " · " +
            variant}
      </div>
    </div>
  );
}

function wishSource(item: Wish) {
  return !item.isSearch
    ? catalog.items.find((o) => sameProduct(productUrl(o), item.url))
    : undefined;
}
export function useWishOffer(item: Wish, control?: Control) {
  return useSetOffers([item], control)[0];
}
export function useSetOffers(items: Wish[], control?: Control) {
  const ids = items.flatMap((w) => {
    const source = wishSource(w);
    return source ? [source.id] : [];
  });
  const { rows, loading } = useQuotes(ids);
  return items.map((item) => {
    const source = wishSource(item);
    return resolveWish(
      item,
      control,
      source,
      rows.filter((r) => r.id === source?.id),
      !!source && loading,
    );
  });
}
function resolveWish(
  item: Wish,
  control: Control | undefined,
  source: ReturnType<typeof wishSource>,
  rows: ReturnType<typeof useQuotes>["rows"],
  jdLoading: boolean,
) {
  const external =
    item.externalId && !item.live
      ? control?.brands?.find(
          (o) => o.id === item.externalId && sameProduct(o.url, item.url),
        )
      : undefined;
  const loading = item.externalId ? !control : jdLoading;
  const reference = external ?? rows[0];
  // A saved live result can retain its original product link. Its old price
  // is never a current quote or a basis for a verified spending decision.
  const canOpenSaved = !!(
    item.live &&
    item.externalId &&
    control &&
    !control.disabled &&
    !control.liveDisabled &&
    !control.blocked.includes(item.externalId) &&
    (item.market === "京东" || !control.brandsDisabled) &&
    parseProductLink(item.url)?.market === item.market
  );
  const canShowSaved = !!(
    canOpenSaved &&
    control?.publicImages &&
    item.image &&
    /^https:\/\/(?:asset\.hm\.com\.cn\/media\/catalog\/product\/|img\d{1,2}\.360buyimg\.com\/n1\/)/.test(
      item.image,
    )
  );
  const images = item.externalId
    ? wishImages(
        item,
        canShowSaved && item.image
          ? [item.image]
          : external?.image
            ? [external.image]
            : [],
      )
    : source && (!rows[0] || rows[0].imageUse === "none")
      ? item.image?.startsWith("data:")
        ? [item.image]
        : []
      : wishImages(item, rows[0]?.images);
  const withPhoto = {
    ...item,
    image: images[0],
    price: reference?.price ?? item.price,
  };
  const price = reference?.price;
  const missing =
    (!!(item.checked || source || item.externalId) && !price) ||
    !!control?.blocked.includes(item.externalId || productId(item.url) || "");
  const verified = {
    ...item,
    price: missing ? undefined : (price ?? item.price),
    checked: reference?.checked ?? item.checked,
  };
  return {
    source,
    external,
    loading,
    reference,
    images,
    withPhoto,
    canOpenSaved,
    price,
    missing,
    verified,
  };
}

export function WishCard({
  item,
  onRemove,
  onOwned,
  onFit,
  onAdvice,
  onCompare,
  track,
  control,
  onReplace,
}: {
  item: Wish;
  onRemove: () => void;
  onFit: () => void;
  onAdvice: () => void;
  onOwned: (wish: Wish) => void;
  onCompare: (wish: Wish, images: string[]) => void;
  track: Tracker;
  control?: Control;
  onReplace?: (item: Wish) => void;
}) {
  const {
    source,
    external,
    loading,
    reference,
    images,
    withPhoto,
    canOpenSaved,
    price,
    missing,
  } = useWishOffer(item, control);
  return (
    <article className="wish-card">
      <div className="wish-photo">
        {images.length ? (
          <ProductPhoto name={item.name} images={images} />
        ) : (
          <GarmentPhoto name={item.name} />
        )}
      </div>
      <div className="wish-content">
        <small>
          {item.unlinked ? "手动记录" : item.market}
          {item.unlinked
            ? ""
            : item.isSearch
              ? " · 搜索收藏"
              : item.chosen
                ? " · 已选搭配"
                : " · 商品链接"}
          {(reference?.ad || reference?.commission) && " · 广告"}
        </small>
        <h3>{item.name}</h3>
        {item.chosen && item.trial && (
          <p className="form-note">搭配 {item.trial.join("、")}</p>
        )}
        {reference?.commission && <p>通过此链接购买，衣境可能获得佣金</p>}
        {external && (
          <small>
            {external.shop} · 货号 {external.sku}
          </small>
        )}
        {source && !item.checked && missing && (
          <small>{loading ? "核对中…" : "暂未核实原款"}</small>
        )}
        <span>
          {item.category}
          {item.color && " · " + item.color}
          {!item.checked &&
            !source &&
            item.price != null &&
            " · 手填 ¥" + item.price}
          {!item.checked && source && price != null && " · 参考 ¥" + price}
          {item.live &&
            item.checked &&
            item.price != null &&
            " · 收藏时 ¥" + item.price + " · 下单前请复核"}
          {item.checked &&
            !item.live &&
            (loading
              ? " · 核对中…"
              : missing
                ? " · 暂未核实原款"
                : " · 参考 ¥" +
                  price +
                  (price !== item.price
                    ? "（收藏时 ¥" + item.price + "）"
                    : ""))}
        </span>
        {source && !missing && (
          <ProductNumber
            sku={source.sku}
            shop={source.shop}
            variant={source.variant}
          />
        )}
        <div className="wish-actions">
          {item.url && !item.unlinked && (!missing || canOpenSaved) && (
            <a
              target="_blank"
              rel="noreferrer"
              className="text-button"
              onClick={() => {
                if (item.origin)
                  track("open", productId(item.url), 0, "", item.origin);
              }}
              href={item.isSearch ? item.url : productDestination(item.url)}
            >
              {item.isSearch ? "打开搜索" : "打开商品"}
              <ExternalLink size={14} />
            </a>
          )}
          {missing && !canOpenSaved && !loading && onReplace && (
            <button className="text-button" onClick={() => onReplace(item)}>
              找替代款
            </button>
          )}
          {!item.isSearch && (
            <>
              {canFit(item.category) && (
                <button className="text-button wish-fit" onClick={onFit}>
                  <ScanLine size={15} />
                  真人试穿
                </button>
              )}
              <button className="text-button" onClick={onAdvice}>
                <Scale size={15} />
                购买建议
              </button>
              <button
                className="text-button"
                onClick={() => onCompare(withPhoto, images)}
              >
                先试搭
              </button>
              <button
                className="text-button"
                onClick={() => onOwned(withPhoto)}
              >
                加入衣橱
              </button>
            </>
          )}
          <button
            className="icon-button"
            onClick={onRemove}
            aria-label={`移除${item.name}`}
          >
            <Heart size={17} fill="currentColor" />
          </button>
        </div>
      </div>
    </article>
  );
}

export function EmptyState({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span>{icon}</span>
      <h3>{title}</h3>
      {children}
    </div>
  );
}

export async function readImage(file: File) {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 8_000_000
  )
    throw new Error("请选择 8 MB 以下的 JPG、PNG 或 WebP 图片。");
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 900 / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/webp", 0.81);
}

export function PhotoInput({
  image,
  onChange,
  text = "上传单品照片",
  onReading,
}: {
  image?: string;
  onChange: (image: string) => void;
  text?: string;
  onReading?: (reading: boolean) => void;
}) {
  const [error, setError] = useState("");
  return (
    <div>
      <label className={`upload-box ${image ? "has-image" : ""}`}>
        {image ? (
          <img src={image} alt="已选照片" referrerPolicy="no-referrer" />
        ) : (
          <ImagePlus size={24} />
        )}
        <span>
          {image ? "更换照片" : text}
          <small>JPG、PNG、WebP · 8 MB 以内</small>
        </span>
        <input
          aria-label={text}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            const input = event.currentTarget;
            input.value = "";
            onReading?.(true);
            try {
              const value = await readImage(file);
              if (!input.isConnected) return;
              onChange(value);
              setError("");
            } catch (error) {
              setError(
                error instanceof Error
                  ? error.message
                  : "读取失败，请重新选择照片。",
              );
            } finally {
              onReading?.(false);
            }
          }}
        />
      </label>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowRight,
  Check,
  Link2,
  LoaderCircle,
  ScanLine,
  Trash2,
  Upload,
} from "lucide-react";
import {
  categories,
  localDate,
  searchProducts,
  materials,
  measurementFields,
  occasions,
  parseProductLink,
  seasons,
  type Category,
  type Garment,
  type Material,
  type Measurements,
  type Occasion,
  type Plan,
  type Season,
  type Style,
  type Wish,
} from "@/lib/weatherfit";
import { parseShopShare } from "@/lib/shop-query";
import { parseShop } from "@/lib/shopping";
import { Dialog, GarmentPhoto, PhotoInput } from "./ui";

export function GarmentEditor({
  fromWish,
  onReturn,
  item,
  onClose,
  onSave,
  onDelete,
}: {
  fromWish?: boolean;
  onReturn?: () => void;
  item?: Garment;
  onClose: () => void;
  onSave: (item: Garment) => void;
  onDelete: (id: string) => void;
}) {
  const [image, setImage] = useState(item?.image);
  const [confirmRemove, setConfirmRemove] = useState(false);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const name = String(fields.get("name") ?? "").trim();
    if (!name) return;
    const numeric = (key: string) =>
      fields.get(key) === "" ? undefined : Number(fields.get(key));
    onSave({
      ...item,
      id: item?.id ?? crypto.randomUUID(),
      name,
      category: fields.get("category") as Category,
      color: String(fields.get("color") ?? "").trim() || "未标注",
      sizeLabel: String(fields.get("sizeLabel") ?? "").trim(),
      style: fields.get("style") as Style,
      warmth: Number(fields.get("warmth")),
      available: fields.get("available") === "yes",
      image,
      material: fields.get("material") as Material,
      seasons: fields.getAll("seasons") as Season[],
      price: numeric("price"),
      chest: numeric("chest"),
      waist: numeric("waist"),
      addedAt: item ? item.addedAt : localDate(),
    });
  }
  return (
    <Dialog
      title={
        fromWish ? "确认到手 · 核对颜色和尺码" : item ? "编辑单品" : "添加单品"
      }
      onClose={onClose}
    >
      <form className="editor-form" onSubmit={submit}>
        <PhotoInput image={image} onChange={setImage} />
        <label>
          单品名称
          <input
            name="name"
            defaultValue={item?.name}
            placeholder="例如：燕麦色针织衫"
            maxLength={35}
            required
          />
        </label>
        <div className="field-row">
          <label>
            类别
            <select
              name="category"
              aria-label="类别"
              defaultValue={item?.category ?? "上装"}
            >
              {categories.map((category) => (
                <option key={category}>{category}</option>
              ))}
            </select>
          </label>
          <label>
            颜色
            <input
              name="color"
              defaultValue={item?.color}
              placeholder="例如：燕麦色"
              maxLength={15}
            />
          </label>
        </div>
        <div className="field-row">
          <label>
            风格
            <select
              name="style"
              aria-label="风格"
              defaultValue={item?.style ?? "简约"}
            >
              <option>简约</option>
              <option>正式</option>
              <option>休闲</option>
            </select>
          </label>
          <label>
            厚度
            <select
              name="warmth"
              aria-label="厚度"
              defaultValue={item?.warmth ?? 2}
            >
              <option value="1">轻薄</option>
              <option value="2">中等</option>
              <option value="3">加厚</option>
            </select>
          </label>
        </div>
        <div className="field-row">
          <label>
            材质
            <select name="material" defaultValue={item?.material ?? "不确定"}>
              {materials.map((material) => (
                <option key={material}>{material}</option>
              ))}
            </select>
          </label>
          <label>
            购买价（元）
            <input
              name="price"
              type="number"
              min="0"
              max="1000000"
              step="0.01"
              defaultValue={item?.price}
            />
          </label>
        </div>
        <label>
          尺码（可选）
          <input
            name="sizeLabel"
            maxLength={24}
            defaultValue={item?.sizeLabel}
            placeholder="以收到的衣物为准"
          />
        </label>
        <fieldset className="season-field">
          <legend>适穿季节</legend>
          <div className="choice-row">
            {seasons.map((season) => (
              <label className="check-field" key={season}>
                <input
                  type="checkbox"
                  name="seasons"
                  value={season}
                  defaultChecked={item?.seasons?.includes(season)}
                />
                {season}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="field-row">
          <label>
            成衣胸围（cm）
            <input
              name="chest"
              type="number"
              min="20"
              max="400"
              step="0.1"
              defaultValue={item?.chest}
            />
          </label>
          <label>
            成衣腰围（cm）
            <input
              name="waist"
              type="number"
              min="20"
              max="400"
              step="0.1"
              defaultValue={item?.waist}
            />
          </label>
        </div>
        <label>
          可穿状态
          <select
            name="available"
            aria-label="可穿状态"
            defaultValue={item?.available === false ? "no" : "yes"}
          >
            <option value="yes">可穿</option>
            <option value="no">暂不可穿</option>
          </select>
        </label>
        <div className="dialog-footer">
          {!fromWish && onReturn && (
            <button
              type="button"
              className="button secondary"
              onClick={onReturn}
            >
              退回待购
            </button>
          )}
          {item && !fromWish && (
            <button
              type="button"
              className="danger-button"
              onClick={() =>
                confirmRemove ? onDelete(item.id) : setConfirmRemove(true)
              }
            >
              <Trash2 size={16} />
              {confirmRemove ? "确认删除" : "删除单品"}
            </button>
          )}
          <button className="button primary" type="submit">
            <Check size={17} /> {fromWish ? "确认加入衣橱" : "保存单品"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function PlanEditor({
  item,
  defaultDate,
  onClose,
  onSave,
  onDelete,
}: {
  item?: Plan;
  defaultDate?: string;
  onClose: () => void;
  onSave: (plan: Plan) => void;
  onDelete: (id: string) => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const title = String(fields.get("title") ?? "").trim();
    if (!title) return;
    onSave({
      id: item?.id ?? crypto.randomUUID(),
      title,
      date: String(fields.get("date")),
      time: String(fields.get("time")),
      occasion: fields.get("occasion") as Occasion,
      outdoor: fields.get("outdoor") === "on",
    });
  }
  return (
    <Dialog title={item ? "编辑行程" : "新增行程"} onClose={onClose}>
      <form className="editor-form" onSubmit={submit}>
        <label>
          行程名称
          <input
            name="title"
            defaultValue={item?.title}
            placeholder="例如：与客户晚餐"
            maxLength={40}
            required
          />
        </label>
        <div className="field-row">
          <label>
            日期
            <input
              type="date"
              name="date"
              defaultValue={item?.date ?? defaultDate ?? localDate()}
              required
            />
          </label>
          <label>
            时间
            <input
              type="time"
              name="time"
              defaultValue={item?.time ?? "09:00"}
              required
            />
          </label>
        </div>
        <label>
          场合
          <select
            name="occasion"
            aria-label="场合"
            defaultValue={item?.occasion ?? "日常通勤"}
          >
            {occasions.map((occasion) => (
              <option key={occasion}>{occasion}</option>
            ))}
          </select>
        </label>
        <label className="check-field">
          <input
            type="checkbox"
            name="outdoor"
            defaultChecked={item?.outdoor}
          />{" "}
          主要在室外
        </label>
        <div className="dialog-footer">
          {item && (
            <button
              type="button"
              className="danger-button"
              onClick={() => onDelete(item.id)}
            >
              <Trash2 size={16} /> 删除行程
            </button>
          )}
          <button className="button primary" type="submit">
            <Check size={17} /> 保存行程
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function WishEditor({
  onClose,
  onSave,
}: {
  onClose: () => void;
  onSave: (item: Wish) => void;
}) {
  const [link, setLink] = useState("");
  const [index, select] = useState(0);
  const [name, setName] = useState("");
  const [category, choose] = useState<Category>("上装");
  const [price, record] = useState("");
  const [image, setImage] = useState<string>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [resolved, setResolved] = useState<Partial<Wish>>();
  const share = parseShopShare(link);
  const raw = share.urls[index];
  const product = raw ? parseProductLink(raw) : null;
  const market = resolved?.market ?? product?.market ?? share.market;
  function reset(text: string, i = 0) {
    setLink(text);
    select(i);
    setBlocked(false);
    setResolved(undefined);
    record("");
    setNotice("");
    setImage(undefined);
    const parsed = parseShopShare(text);
    const title = parsed.urls.length > 1 ? "" : (parsed.title ?? "");
    setName(title);
    choose(parseShop(title).category ?? "上装");
  }
  async function preview() {
    if (!product || busy) return;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/workbench/product", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ link: product.url }),
        signal: AbortSignal.timeout(8000),
        referrerPolicy: "no-referrer",
      });
      if (response.status === 410) {
        setBlocked(true);
        setNotice("这条商品链接已暂停，请更换链接。");
        return;
      }
      if (!response.ok) throw Error();
      const result = await response.json();
      const canonical = parseProductLink(result.url ?? "") ?? product;
      if (result.title) {
        setName(result.title);
        choose(result.category ?? parseShop(result.title).category ?? category);
      }
      if (result.image)
        setImage((prev) => (prev?.startsWith("data:") ? prev : result.image));
      setResolved({
        ...canonical,
        externalId: result.externalId,
        checked: result.checked,
        price: result.price,
        color: result.color,
      });
      setNotice(result.message ?? "已识别商品，请确认名称和类别。");
    } catch {
      setNotice("暂时读不到商品详情，请核对原链接后重试。");
    } finally {
      setBusy(false);
    }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!product || !name.trim() || blocked || busy) return;
    const selected = resolved?.url
      ? (parseProductLink(resolved.url) ?? product)
      : product;
    setBusy(true);
    try {
      const check = await fetch("/api/workbench/product", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ link: selected.url, checkOnly: true }),
        signal: AbortSignal.timeout(5000),
        referrerPolicy: "no-referrer",
      });
      if (check.status === 410) {
        setBlocked(true);
        setNotice("该商品已暂停，请更换链接。");
        return;
      }
      if (!check.ok) throw Error();
      const verified = await check.json();
      const canonical = parseProductLink(verified.url ?? "") ?? selected;
      onSave({
        id: crypto.randomUUID(),
        ...canonical,
        name: name.trim(),
        category,
        image:
          verified.imageUse === "none" && !image?.startsWith("data:")
            ? undefined
            : image,
        color: verified.color ?? resolved?.color,
        externalId: verified.externalId,
        checked: verified.checked,
        price: verified.price ?? (price ? Number(price) : undefined),
      });
    } catch {
      setNotice("暂时无法核实链接状态，请稍后重试。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="导入商品链接" onClose={onClose}>
      <form className="editor-form" onSubmit={submit}>
        <p className="form-note">
          支持京东、淘宝、天猫、拼多多、唯品会、H&amp;M 和
          ZARA。只提交选中的网址，分享文案在本机解析。
        </p>
        <label>
          商品链接或分享文案
          <div className="joined-input">
            <input
              value={link}
              readOnly={busy}
              onChange={(e) => reset(e.target.value)}
              onPaste={(e) => {
                if (!busy) {
                  e.preventDefault();
                  reset(
                    e.clipboardData
                      .getData("text/plain")
                      .slice(0, 4096)
                      .replace(/\s+/g, " "),
                  );
                }
              }}
              placeholder="粘贴商品链接或分享文案"
              maxLength={4096}
              required
            />
            <button
              type="button"
              className="button secondary"
              disabled={busy || !product || blocked}
              onClick={preview}
            >
              {busy ? (
                <LoaderCircle className="spin" size={16} />
              ) : (
                <Link2 size={16} />
              )}
              识别
            </button>
          </div>
        </label>
        {share.urls.length > 1 && (
          <label>
            请选择要导入的链接
            <select
              value={index}
              disabled={busy}
              onChange={(e) => reset(link, Number(e.target.value))}
            >
              {share.urls.map((url, i) => (
                <option key={url} value={i}>
                  {i + 1} · {parseProductLink(url)?.market} · {url.slice(0, 68)}
                </option>
              ))}
            </select>
          </label>
        )}
        {link && !raw && (
          <div className="form-note" role="status">
            {share.code
              ? "仅识别到淘口令，请到淘宝打开后，复制带网址的分享内容。"
              : "未找到支持的 HTTPS 商品链接。"}
            {share.code && (
              <button
                type="button"
                className="text-button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(share.code!);
                    setNotice("口令已复制，请在淘宝打开。");
                  } catch {
                    setNotice("请长按原文复制口令。");
                  }
                }}
              >
                复制淘口令
              </button>
            )}
            {share.keyword && (
              <a
                target="_blank"
                rel="noreferrer"
                className="text-button"
                href={searchProducts("淘宝", share.keyword, null)}
              >
                在淘宝搜「{share.keyword}」
              </a>
            )}
          </div>
        )}
        {product && (
          <p className="form-note">
            {market} · {new URL(product.url).hostname}{" "}
            {share.urls.length > 1 ? "（已选第 " + (index + 1) + " 条）" : ""}
          </p>
        )}
        {notice && (
          <p className="form-note" role="status">
            {notice}
          </p>
        )}
        <PhotoInput
          image={image}
          onChange={setImage}
          text="上传商品照片或截图（可选）"
        />
        <label>
          商品名称
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="请输入单品名称"
            maxLength={80}
            required
          />
        </label>
        <div className="field-row">
          <label>
            衣物类别
            <select
              name="category"
              aria-label="衣物类别"
              value={category}
              onChange={(e) => choose(e.target.value as Category)}
            >
              {categories.map((category) => (
                <option key={category}>{category}</option>
              ))}
            </select>
          </label>
          <label>
            参考价（元，可选）
            <input
              type="number"
              min="0.01"
              max="99999"
              step="0.01"
              readOnly={resolved?.price != null}
              placeholder="按商品页填写"
              value={resolved?.price ?? price}
              onChange={(e) => record(e.target.value)}
            />
          </label>
        </div>
        <div className="dialog-footer">
          <button
            className="button primary"
            type="submit"
            disabled={busy || blocked || !product || !name.trim()}
          >
            加入待购 <ArrowRight size={17} />
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function TryOnEditor({
  items,
  measurements,
  onClose,
}: {
  items: Garment[];
  measurements?: Measurements;
  onClose: () => void;
}) {
  const candidates = items.filter(
    (item) =>
      item.image &&
      !/^https?:/i.test(item.image) &&
      ["外套", "上装", "下装"].includes(item.category),
  );
  const [selected, setSelected] = useState(candidates[0]?.id ?? "");
  const [person, setPerson] = useState<string>();
  const [result, setResult] = useState<string>();
  const [portrait, setPortrait] = useState<string>();
  const [background, setBackground] = useState("");
  const [style, setStyle] = useState("");
  const [messages, setMessages] = useState<string[]>([]);
  function restart() {
    setPortrait(undefined);
    setMessages([]);
    setBackground("");
    setStyle("");
  }
  useEffect(
    () => () => {
      if (portrait) URL.revokeObjectURL(portrait);
    },
    [portrait],
  );
  const [configured, setConfigured] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const item = candidates.find((garment) => garment.id === selected);
  const sizeReference = measurementFields.filter(
    ({ key }) => measurements?.[key] !== undefined,
  );
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/workbench/studio", { signal: controller.signal })
      .then((response) => response.json())
      .then((value) => setConfigured(value.configured === true))
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  useEffect(
    () => () => {
      if (result) URL.revokeObjectURL(result);
    },
    [result],
  );
  async function generate(photo: boolean) {
    if (!person || !item?.image || busy || (photo && !result)) return;
    setBusy(true);
    setError("");
    try {
      const form = new FormData();
      async function attach(name: string, url: string) {
        const response = await fetch(url);
        if (!response.ok) throw Error("图片读取失败");
        form.append(name, await response.blob(), name + ".jpg");
      }
      form.set("mode", photo ? "portrait" : "views");
      if (photo && result) {
        await attach("views", result);
        if (portrait) await attach("previous", portrait);
        form.set("background", background);
        form.set("style", style);
      } else {
        await Promise.all([
          attach("person", person),
          attach("garment", item.image),
        ]);
      }
      const response = await fetch("/api/workbench/studio", {
        method: "POST",
        headers: { "X-WeatherFit-Studio": "1" },
        body: form,
      });
      if (!response.ok)
        throw Error(
          (await response.json().catch(() => null))?.error ||
            "生成失败，请稍后再试",
        );
      const url = URL.createObjectURL(await response.blob());
      if (photo) {
        setPortrait(url);
        setMessages((prev) => [
          ...prev.slice(-4),
          [background, style].filter(Boolean).join(" · "),
        ]);
        setStyle("");
      } else {
        restart();
        setResult(url);
      }
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "生成失败，请稍后再试。",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="AI 真人试衣间" onClose={onClose}>
      <div className="editor-form">
        <label>
          选择单品
          <select
            aria-label="选择单品"
            value={selected}
            disabled={busy || !candidates.length}
            onChange={(event) => {
              setSelected(event.target.value);
              setResult(undefined);
              restart();
              setError("");
            }}
          >
            {!candidates.length && (
              <option value="">暂无带照片的可试单品</option>
            )}
            {candidates.map((garment) => (
              <option value={garment.id} key={garment.id}>
                {garment.name}
              </option>
            ))}
          </select>
        </label>
        <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0 }}>
          <PhotoInput
            image={person}
            onChange={(value) => {
              setPerson(value);
              setResult(undefined);
              restart();
              setError("");
            }}
            text="上传本人正面全身照"
          />
        </fieldset>
        {sizeReference.length > 0 && (
          <div className="trial-measurements">
            <strong>我的参考尺寸</strong>
            <dl>
              {sizeReference.map(({ key, label, unit }) => (
                <div key={key}>
                  <dt>{label}</dt>
                  <dd>
                    {measurements?.[key]} {unit}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="form-note">选尺码时可对照商品尺码表。</p>
          </div>
        )}
        {item && (
          <div className="try-on-compare">
            <div>
              <GarmentPhoto image={item.image} name={item.name} />
              <small>所选单品</small>
            </div>
            <div>
              {person ? (
                <img src={person} alt="本人原照" />
              ) : (
                <ScanLine size={38} strokeWidth={1.1} />
              )}
              <small>{person ? "本人原照" : "等待上传"}</small>
            </div>
          </div>
        )}
        <p className="form-note">
          {configured === false
            ? "试衣服务尚未连接。你可以先查看本人照片及所选单品。"
            : "请使用已授权的成人照片。生成时照片与单品将交由帅 API 处理。侧面和背面由 AI 推测，不能用于判断尺码。"}
        </p>
        <div className="dialog-footer">
          <button
            className="button primary"
            disabled={!configured || !person || !item || busy}
            onClick={() => generate(false)}
          >
            {busy ? (
              <LoaderCircle className="spin" size={17} />
            ) : (
              <Upload size={17} />
            )}{" "}
            {busy ? "正在生成…" : "生成试穿三视图"}
          </button>
        </div>
        {result && (
          <>
            <strong>正面 · 侧面 · 背面</strong>
            <img
              src={result}
              style={{ width: "100%", borderRadius: 12 }}
              alt="试穿三视图"
            />
            <a href={result} download="衣境-三视图.jpg">
              保存三视图
            </a>
            <h3>AI 照片创作</h3>
            <div role="log">
              {messages.map((m, i) => (
                <p key={i}>{m}</p>
              ))}
            </div>
            {portrait && (
              <>
                <img
                  src={portrait}
                  style={{ width: "100%", borderRadius: 12 }}
                  alt="AI 创作照片"
                />
                <a href={portrait} download="衣境-写真.jpg">
                  保存照片
                </a>
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={restart}
                >
                  从三视图重做
                </button>
              </>
            )}
            <label>
              自定义背景
              <input
                disabled={busy}
                maxLength={120}
                placeholder="例如，清晨的海边"
                value={background}
                onChange={(e) => setBackground(e.target.value)}
              />
            </label>
            <label>
              和摄影助手聊聊
              <textarea
                disabled={busy}
                maxLength={500}
                placeholder="保留这套穿搭，拍一张暖色胶片风的全身照，镜头拉远一些"
                value={style}
                onChange={(e) => setStyle(e.target.value)}
              />
            </label>
            <button
              className="button primary"
              disabled={busy || !(style.trim() || background.trim())}
              onClick={() => generate(true)}
            >
              {busy
                ? "正在生成…"
                : portrait
                  ? "发送并调整照片"
                  : "发送并生成照片"}
            </button>
          </>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}

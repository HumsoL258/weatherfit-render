"use client";
import { useState, useRef, useEffect } from "react";
import {
  Sparkles,
  Camera,
  History,
  RotateCcw,
  Bookmark,
  Plus,
  X,
  Check,
} from "lucide-react";
import {
  categories,
  occasions,
  localDate,
  type Category,
  type Garment,
  type Intent,
  type Occasion,
} from "@/lib/weatherfit";
import {
  type Journal,
  type Memory,
  type Step,
  palette,
  colorFamily,
  colorAdvice,
} from "@/lib/conversation";
import { isExample } from "@/lib/shopping";
import { ChatTurn } from "./chat-turn";
import { Dialog, GarmentPhoto } from "./ui";
import type { DetectedGarment } from "@/lib/album-vision";

type Close = { onClose: () => void };
export function ConversationBar({
  trail,
  question,
  submitted,
  thinking,
  stop,
  reply,
  clarify,
  pending,
  ask,
  undo,
  reset,
  remember,
  items,
  pins,
  wardrobe,
  intent,
  edit,
  unlock,
  active,
  source,
  context,
}: {
  trail: Step[];
  question: string;
  submitted: number;
  thinking: boolean;
  stop: () => void;
  reply: string;
  clarify: string;
  pending: string;
  ask: (s: string) => void;
  undo: () => void;
  reset: () => void;
  remember: () => void;
  items: Garment[];
  pins: string[];
  wardrobe: Garment[];
  intent: Intent;
  edit: (p: Partial<Intent>) => void;
  unlock: (id: string) => void;
  active: boolean;
  source: string;
  context: string;
}) {
  const history = trail.filter((t) => t.question);
  const pill = (name: string, click: () => void, id = name) => (
    <button key={id} onClick={click} aria-label={"移除条件 " + name}>
      {name}
      <X size={12} />
    </button>
  );
  return (
    <div className="consult">
      {question || clarify || thinking ? (
        <ChatTurn
          key={submitted || question}
          submitted={submitted}
          thinking={thinking}
          stop={stop}
          question={question}
          answer={clarify || reply}
          source={source}
          context={context}
        />
      ) : (
        <div className="reply-line" aria-live="polite">
          <Sparkles size={16} aria-label={source} />
          <span key={clarify || reply}>{clarify || reply}</span>
          {context && <small>{context}</small>}
        </div>
      )}
      {active && (
        <div className="consult-controls">
          <div className="filters">
            {!!intent.dayOffset &&
              pill(
                intent.dayOffset === 1
                  ? "明天"
                  : intent.dayOffset === 2
                    ? "后天"
                    : localDate(intent.dayOffset),
                () => edit({ dayOffset: 0 }),
              )}
            {intent.occasion &&
              pill(intent.occasion, () => edit({ occasion: null }))}
            {intent.tone &&
              pill("更" + intent.tone, () => edit({ tone: undefined }))}
            {intent.onlyOwned &&
              pill("仅本人衣橱", () => edit({ onlyOwned: false }))}
            {intent.outdoor && pill("户外", () => edit({ outdoor: false }))}
            {intent.budget !== null &&
              pill("预算 ¥" + intent.budget, () => edit({ budget: null }))}
            {pins.map((id) =>
              pill(
                "锁定 " +
                  (wardrobe.find((g) => g.id === id)?.name ?? "失效单品"),
                () => unlock(id),
                id,
              ),
            )}
            {intent.excludes.map((t) =>
              pill("不穿" + t, () =>
                edit({ excludes: intent.excludes.filter((x) => x !== t) }),
              ),
            )}
            {intent.blockedIds?.map((id) =>
              pill(
                "跳过 " + (wardrobe.find((g) => g.id === id)?.name ?? "单品"),
                () =>
                  edit({
                    blockedIds: intent.blockedIds?.filter((k) => k !== id),
                  }),
                id,
              ),
            )}
          </div>
          <div className="consult-head">
            {history.length > 0 && (
              <details>
                <summary>
                  <History size={15} />前 {history.length} 轮对话
                </summary>
                <div className="past">
                  {history.map((t, i) => (
                    <div key={i}>
                      <div className="chat-question" dir="auto">
                        {t.question}
                      </div>
                      <div className="chat-answer">
                        {t.productReply ??
                          (t.shop.brief?.message === t.question
                            ? t.shop.brief.plan.reason +
                              " " +
                              t.shop.brief.plan.tip
                            : t.reply)}
                      </div>
                    </div>
                  ))}
                </div>
              </details>
            )}
            <div>
              <button type="button" disabled={!trail.length} onClick={undo}>
                <RotateCcw size={14} />
                撤销
              </button>
              <button onClick={reset}>新对话</button>
            </div>
          </div>
        </div>
      )}
      {pending && (
        <button onClick={remember} className="rule-save">
          <Bookmark size={15} />
          确认要记住的偏好
        </button>
      )}
      {/换哪件|指的是哪件/.test(clarify) && (
        <div className="slot-picker">
          {items.map((g) => (
            <button
              key={g.id}
              onClick={() => {
                ask(
                  (clarify.includes("颜色")
                    ? "换个颜色，换"
                    : clarify.includes("哪件？选中")
                      ? "我没有"
                      : "只换") + g.category,
                );
              }}
            >
              {g.category} · {g.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function MemoryEditor({
  journal,
  initial,
  onChange,
  onClose,
}: Close & {
  journal: Journal;
  initial: string;
  onChange: (j: Journal) => void;
}) {
  const parse = initial.match(
    /(不想穿|不穿|别推荐|不要推荐|避开|不喜欢|喜欢|偏爱)([^，。！？,]{1,24})/,
  );
  const [editing, setEditing] = useState<Memory | undefined>();
  const [clear, setClear] = useState(false);
  return (
    <Dialog title="我的偏好记忆" onClose={onClose}>
      <p className="form-note">
        只保存在这个浏览器。关闭后停止使用和新增，手动穿搭偏好不受影响。修改后会重开对话。
      </p>
      <div className="memory-list">
        <button
          className="button secondary"
          role="switch"
          aria-checked={journal.enabled}
          onClick={() => onChange({ ...journal, enabled: !journal.enabled })}
        >
          {journal.enabled ? "关闭长期记忆" : "开启长期记忆"}
        </button>
        {journal.entries.map((r) => (
          <div key={r.id}>
            <span>
              {r.scene || "所有场景"} · {r.kind}
              {r.term}
              <small>手动确认 · {r.created}</small>
            </span>
            <button className="text-button" onClick={() => setEditing(r)}>
              编辑
            </button>
            <button
              className="text-button"
              onClick={() => {
                onChange({
                  ...journal,
                  entries: journal.entries.filter((x) => x.id !== r.id),
                });
                setEditing(undefined);
              }}
            >
              删除
            </button>
          </div>
        ))}
        {!!journal.entries.length && (
          <button
            className="text-button"
            onClick={() => {
              if (clear) {
                onChange({ ...journal, entries: [] });
                setEditing(undefined);
              }
              setClear(!clear);
            }}
          >
            {clear ? "确认清空所有偏好记忆" : "清空记忆"}
          </button>
        )}
      </div>
      <form
        key={editing?.id ?? "new"}
        className="editor-form"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const term = String(f.get("term")).trim();
          if (!term) return;
          const rule: Memory = {
            id: editing?.id ?? crypto.randomUUID(),
            created: localDate(),
            term,
            scene: f.get("scene") as Occasion | "",
            kind: f.get("kind") as Memory["kind"],
          };
          onChange({
            enabled: true,
            entries: [...journal.entries.filter((r) => r.id !== rule.id), rule],
          });
          onClose();
        }}
      >
        <div className="assist-row">
          <label>
            适用场景
            <select
              name="scene"
              defaultValue={
                editing?.scene ?? (/通勤|上班/.test(initial) ? "日常通勤" : "")
              }
            >
              <option value="">所有场景</option>
              {occasions.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            如何使用
            <select
              name="kind"
              defaultValue={
                editing?.kind ??
                (parse && /^(喜欢|偏爱)$/.test(parse[1]) ? "偏爱" : "避开")
              }
            >
              <option>避开</option>
              <option>偏爱</option>
            </select>
          </label>
        </div>
        <label>
          单品、颜色或关键词
          <input
            name="term"
            required
            maxLength={30}
            defaultValue={editing?.term ?? parse?.[2] ?? ""}
            placeholder="例如 高跟鞋、牛仔、粉色"
          />
        </label>
        <p className="form-note">
          每条填一个关键词。避开会排除匹配的衣物，偏爱会提高匹配单品的优先级。
        </p>
        <button className="button primary">
          {journal.enabled ? "确认保存" : "开启并保存这条偏好"}
        </button>
      </form>
    </Dialog>
  );
}

export function CompareLooks({
  variants,
  select,
}: {
  variants: Garment[][];
  select: (g: Garment[], i: number) => void;
}) {
  return (
    <div className="look-options">
      {variants.length < 2 && (
        <p>当前只有这一套可选。试着解除一个锁定，或录入不同款式。</p>
      )}
      {variants.map((items, i) => {
        const diff = items.find((g) => !variants[0].includes(g));
        return (
          <button key={i} onClick={() => select(items, i)}>
            <strong>
              方案 {i + 1} · {diff ? "换" + diff.name : "保留当前搭配"}
            </strong>
            <div>
              {items.map((g) => (
                <span key={g.id} className={g === diff ? "diff" : ""}>
                  <GarmentPhoto name={g.name} image={g.image} />
                </span>
              ))}
            </div>
            <small>
              {diff
                ? diff.style === "正式"
                  ? "更利落，适合需要见人的场合"
                  : diff.style === "休闲"
                    ? "更松弛，适合散步和聚餐"
                    : "减少视觉重点，突出主件"
                : "查看配色与轮廓"}
            </small>
            <div className="swatches">
              {[...new Set(items.map((g) => g.color))].slice(0, 3).map((t) => (
                <small key={t}>
                  <i style={{ background: palette(t) }} />
                  {t}
                </small>
              ))}
            </div>
            <b>沿用第{i + 1}套</b>
          </button>
        );
      })}
    </div>
  );
}

export function AnchorPicker({
  wardrobe,
  initial,
  choose,
  onClose,
  add,
}: Close & {
  wardrobe: Garment[];
  initial: string;
  choose: (g: Garment) => void;
  add: (g: Garment) => void;
}) {
  const [keyword, setKeyword] = useState(initial);
  const [slot, setSlot] = useState<Category>(
    /西装|外套|开衫|风衣/.test(initial)
      ? "外套"
      : /裙|裤/.test(initial)
        ? "下装"
        : /鞋|靴/.test(initial)
          ? "鞋履"
          : /包/.test(initial)
            ? "配饰"
            : "上装",
  );
  return (
    <Dialog title="围绕哪一件来搭？" onClose={onClose}>
      <div className="editor-form">
        <label>
          选衣橱单品，或描述你手边的衣服
          <input
            maxLength={35}
            value={keyword}
            placeholder="例如 黑色西装"
            onChange={(e) => setKeyword(e.target.value)}
          />
        </label>
        <div className="anchor-list">
          {wardrobe
            .filter(
              (g) =>
                g.available &&
                (g.name + g.color + g.category).includes(keyword.trim()),
            )
            .map((g) => (
              <button key={g.id} onClick={() => choose(g)}>
                <GarmentPhoto name={g.name} image={g.image} />
                <span>
                  {g.name}
                  <small>
                    {isExample(g) ? "示例 · " : ""}
                    {g.category}
                  </small>
                </span>
              </button>
            ))}
        </div>
        {keyword.trim() && (
          <>
            <label>
              新单品类别
              <select
                value={slot}
                onChange={(e) => setSlot(e.target.value as Category)}
              >
                {categories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <button
              className="button primary"
              onClick={() =>
                add({
                  name: keyword.trim(),
                  id: crypto.randomUUID(),
                  category: slot,
                  available: true,
                  style: "简约",
                  warmth: 2,
                  color:
                    colorFamily(keyword) === keyword
                      ? "未标注"
                      : colorFamily(keyword),
                })
              }
            >
              <Plus size={16} />
              我有这件，加入衣橱并试搭
            </button>
          </>
        )}
      </div>
    </Dialog>
  );
}

type Mode = "看我这身" | "搭这件" | "复刻参考图";
export function Mirror({
  wardrobe,
  choose,
  add,
  onClose,
}: Close & {
  wardrobe: Garment[];
  choose: (items: Garment[]) => void;
  add: (g: Garment) => void;
}) {
  const [mode, setMode] = useState<Mode>("看我这身");
  const [goal, setGoal] = useState("保留松弛感");
  const [preview, setPreview] = useState("");
  const [before, setBefore] = useState("");
  const [parts, setParts] = useState<DetectedGarment[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const version = useRef(0);
  useEffect(
    () => () => {
      version.current++;
    },
    [],
  );
  async function inspect(file: File) {
    const token = ++version.current;
    setParts([]);
    setBusy(true);
    setError("");
    setPreview("");
    try {
      if (
        file.size > 16 * 1024 * 1024 ||
        !/^image\/(jpeg|png|webp)$/.test(file.type)
      )
        throw Error();
      const url = URL.createObjectURL(file);
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        if (token !== version.current) return;
        const cv = document.createElement("canvas");
        const scale = Math.min(1, 720 / Math.max(img.width, img.height));
        cv.width = img.width * scale;
        cv.height = img.height * scale;
        cv.getContext("2d")!.drawImage(img, 0, 0, cv.width, cv.height);
        setPreview(cv.toDataURL("image/jpeg", 0.88));
      } finally {
        URL.revokeObjectURL(url);
      }
      const { openAlbumVision } = await import("@/lib/album-vision");
      const vision = await openAlbumVision();
      try {
        if (token !== version.current) return;
        const result = await vision.detect(file, true);
        if (token !== version.current) return;
        if (!result.some((p) => p.isolated))
          setError(
            "没能可靠分离衣物。可换一张正面照，或手动标注下方颜色和类别。",
          );
        setParts(result);
      } finally {
        vision.close();
      }
    } catch {
      if (token === version.current)
        setError(
          "读取或识别失败，请换一张 16 MB 以内的 JPG、PNG 或 WebP 图片，或改用文字描述。",
        );
    } finally {
      if (token === version.current) setBusy(false);
    }
  }
  const matched = parts.flatMap((p) => {
    if (!p.category || !p.color.trim()) return [];
    return wardrobe
      .filter(
        (g) =>
          g.available &&
          !isExample(g) &&
          g.category === p.category &&
          colorFamily(g.color) === colorFamily(p.color),
      )
      .slice(0, 1);
  });
  const known = parts.filter((p) => !!p.color.trim());
  const names = known.map((p) => p.color + (p.category || "区域")).join("、");
  function patch(i: number, change: Partial<DetectedGarment>) {
    setParts((list) =>
      list.map((p, index) => (index === i ? { ...p, ...change } : p)),
    );
  }
  return (
    <Dialog title="镜前搭配助手" onClose={onClose}>
      <div className="mirror">
        <div className="consult-links">
          {(["看我这身", "搭这件", "复刻参考图"] as const).map((m) => (
            <button
              key={m}
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
            >
              {m}
            </button>
          ))}
        </div>
        <p className="form-note">
          在本机识别衣物区域与主色，不上传原图。请先裁掉无关人物，可遮脸。关闭后清空预览，只有主动入橱才保存选中的单品图。
        </p>
        {(preview || before) && (
          <div className="mirror-images">
            {before && <img src={before} alt="调整前" />}
            {preview && <img src={preview} alt="当前穿搭" />}
          </div>
        )}
        <label className="button secondary">
          <Camera size={17} />
          {preview ? "重新选图" : "选择照片或拍照"}
          <input
            aria-label="上传穿搭照"
            hidden
            disabled={busy}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void inspect(f);
              e.target.value = "";
            }}
          />
        </label>
        {busy && <p role="status">正在本机识别衣物和颜色…</p>}
        {error && <p role="alert">{error}</p>}
        {parts.map((part, i) => (
          <div className="part" key={i}>
            <img src={part.image} alt={"区域" + (i + 1)} />
            <select
              aria-label={"区域类别" + (i + 1)}
              value={part.category ?? ""}
              onChange={(e) =>
                patch(i, { category: e.target.value as Category })
              }
            >
              <option value="">确认类别</option>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <input
              aria-label={"区域颜色" + (i + 1)}
              placeholder="确认颜色"
              maxLength={12}
              value={part.color}
              onChange={(e) => patch(i, { color: e.target.value })}
            />
            {mode === "搭这件" && (
              <button
                className="text-button"
                disabled={!part.category || !part.color.trim()}
                onClick={() =>
                  add({
                    id: crypto.randomUUID(),
                    available: true,
                    category: part.category!,
                    color: part.color,
                    name: part.color + part.category,
                    image: part.isolated ? part.image : undefined,
                    style: "简约",
                    warmth: part.warmth,
                    seasons: part.seasons,
                  })
                }
              >
                我有这件，入橱并搭配
              </button>
            )}
          </div>
        ))}
        {known.length > 0 && mode === "看我这身" && (
          <>
            <select
              aria-label="穿搭目标"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
            >
              <option>保留松弛感</option>
              <option>通勤更利落</option>
              <option>聚会更有重点</option>
            </select>
            <div className="stylist-reply">
              <b>{names}</b>
              <p>{colorAdvice(known.map((p) => p.color))}</p>
              <p>
                {goal === "通勤更利落"
                  ? "若上衣盖住腰线，试着只收前摆，侧面留松，比较调整前后的轮廓。"
                  : goal === "保留松弛感"
                    ? "先保留宽松的衣摆。如果袖口有堆褶，试着卷两折，露出一点手腕。"
                    : "选一件与主色有反差的配饰做重点，其他配件尽量同色。"}
              </p>
            </div>
            <p className="form-note">
              请先校对颜色与分区。这里只分析配色，无法核实版型、鞋履、材质和身体尺寸。
            </p>
            <button
              className="text-button"
              onClick={() => {
                setBefore(preview);
                setPreview("");
                setParts([]);
                setError("");
              }}
            >
              保留这张，拍调整后对比
            </button>
          </>
        )}
        {known.length > 0 && mode !== "搭这件" && (
          <>
            <p>
              按类别与色系匹配本人衣橱 ·{" "}
              {matched.length
                ? matched.map((g) => g.name).join("、")
                : "没有可用的相似单品"}
            </p>
            {mode === "复刻参考图" && (
              <p>
                保留配色思路，未匹配的部分按现有衣物补齐。无法确认原图款式和长度。
              </p>
            )}
            {!!matched.length && (
              <button
                className="button primary"
                onClick={() => choose(matched)}
              >
                <Check size={16} />
                用相似单品搭一套
              </button>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}

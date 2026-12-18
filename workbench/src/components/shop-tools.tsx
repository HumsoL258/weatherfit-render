"use client";
import { useState } from "react";
import { Dialog } from "./ui";
import type { Category, Garment } from "@/lib/weatherfit";
import { isExample } from "@/lib/shopping";
import { Share2, Copy } from "lucide-react";

export function PrepareLook({
  date,
  wardrobe,
  onClose,
  canShop,
  onStart,
}: {
  date?: string;
  wardrobe: Garment[];
  canShop: boolean;
  onClose: () => void;
  onStart: (ids: string[], added: Garment[], shopping: boolean) => void;
}) {
  const [add, setAdd] = useState(false);
  const [chosen, choose] = useState<Record<string, string>>({});
  const [written, write] = useState<Record<string, string>>({});
  const slots = ["下装", "上装", "鞋履", "外套"] as const;
  const rows = slots.map((category) => ({
    category,
    options: wardrobe
      .filter((g) => g.category === category)
      .sort((a, b) => Number(isExample(a)) - Number(isExample(b))),
  }));
  return (
    <Dialog
      title={date ? date + " · 提前试搭" : "下周面试 · 从一件常穿单品开始"}
      onClose={onClose}
    >
      <form
        className="editor-form"
        onSubmit={(e) => {
          e.preventDefault();
          const ids: string[] = [];
          const added: Garment[] = [];
          for (const { category } of rows) {
            const id = chosen[category];
            if (!id) continue;
            if (id !== "new") {
              ids.push(id);
              continue;
            }
            const name = written[category]?.trim();
            if (!name) return;
            added.push({
              id: crypto.randomUUID(),
              category,
              name,
              color:
                name.match(/黑|白|米|灰|蓝|绿|红|卡其|棕|粉/)?.[0] ?? "未标注",
              warmth: 2,
              style: /衬衫|皮鞋|西装|西裤/.test(name) ? "正式" : "简约",
              available: true,
            });
          }
          onStart(ids, added, canShop && add);
        }}
      >
        <p className="form-note">
          选一件想保留的衣物，其余交给衣境。也可以输入已有衣物，开始时一并保存到本机衣橱。
        </p>
        {rows.map(({ category, options }) => (
          <label key={category}>
            {category}
            <select
              value={chosen[category] ?? ""}
              onChange={(e) =>
                choose({ ...chosen, [category]: e.target.value })
              }
            >
              <option value="">{options.length ? "自动搭配" : "暂缺"}</option>
              <option value="new">输入我已有的{category}</option>
              {options.map((g) => (
                <option value={g.id} key={g.id}>
                  {g.name}
                  {isExample(g) ? "（示例）" : ""}
                </option>
              ))}
            </select>
            {chosen[category] === "new" && (
              <input
                aria-label={"新录入" + category}
                placeholder={"输入" + category + "名称"}
                maxLength={40}
                required
                pattern=".*\S.*"
                value={written[category] ?? ""}
                onChange={(e) =>
                  write({ ...written, [category]: e.target.value })
                }
              />
            )}
          </label>
        ))}
        {canShop && (
          <label className="check-field">
            <input
              type="checkbox"
              checked={add}
              onChange={(e) => setAdd(e.target.checked)}
            />{" "}
            我不急用，也想比较添一件的效果
          </label>
        )}
        <button
          type="submit"
          className="button primary"
          disabled={!wardrobe.length && !Object.values(chosen).includes("new")}
        >
          开始搭配
        </button>
      </form>
    </Dialog>
  );
}
// Only controlled colour and style words can leave the device. No free-form
// garment labels, calendar entries, tracking links or merchant photos.
function shareLabel(g: Garment) {
  const color =
    g.color.match(
      /藏青|深灰|浅灰|卡其|驼|燕麦|黑|白|蓝|米|灰|绿|红|棕|粉|黄/,
    )?.[0] ?? "";
  const kind =
    g.name.match(
      /西装|衬衫|大衣|风衣|牛仔裤|针织衫|西裤|开衫|夹克|乐福鞋|运动鞋|皮鞋|长裤|短裙|连衣裙|棉服/,
    )?.[0] ?? g.category;
  return color + kind;
}
export function ShareLook({
  group,
  category,
  onClose,
  notice,
}: {
  group: Garment[];
  category?: Category;
  onClose: () => void;
  notice: (t: string) => void;
}) {
  const pieces = [
    ...group.map(shareLabel),
    ...(category ? ["试搭一件" + category] : []),
  ];
  const heading = category ? "给衣橱加一件" : "我的衣橱搭配";
  const body =
    heading +
    "\n" +
    pieces.join(" ＋ ") +
    "\n衣境 WeatherFit · weatherfit.online";
  const [hint, setHint] = useState("");
  return (
    <Dialog title="分享前预览" onClose={onClose}>
      <div className="share-card">
        <small>衣境　/　WEATHERFIT</small>
        <h3>{heading}</h3>
        {pieces.map((name, i) => (
          <p key={i}>
            <span>0{i + 1}</span>
            {name}
          </p>
        ))}
        <footer>weatherfit.online</footer>
      </div>
      <p className="form-note">
        仅分享以上搭配文字，隐藏照片、预算、时间、地点和商品链接。
      </p>
      <div className="dialog-footer">
        <button
          className="button secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(body);
              onClose();
              notice("已复制搭配文字");
            } catch {
              setHint(body);
            }
          }}
        >
          <Copy size={16} />
          复制文字
        </button>
        {typeof navigator.share === "function" && (
          <button
            className="button primary"
            onClick={async () => {
              try {
                await navigator.share({ text: body });
                onClose();
              } catch (e) {
                if ((e as Error).name !== "AbortError") setHint(body);
              }
            }}
          >
            <Share2 size={16} />
            确认分享
          </button>
        )}
      </div>
      {hint && (
        <textarea
          className="share-text"
          readOnly
          value={hint}
          onFocus={(e) => e.target.select()}
        />
      )}
    </Dialog>
  );
}

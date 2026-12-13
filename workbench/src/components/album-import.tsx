"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Check, Images, LoaderCircle } from "lucide-react";
import { openAlbumVision, type DetectedGarment } from "@/lib/album-vision";
import {
  categories,
  localDate,
  materials,
  seasons,
  type Category,
  type Garment,
  type Material,
} from "@/lib/weatherfit";
import { Dialog } from "./ui";

type Draft = DetectedGarment & {
  id: string;
  name: string;
  material: Material;
  selected: boolean;
};
const batchSize = 12;

export function AlbumImport({
  onClose,
  onSave,
}: {
  onClose: () => void;
  onSave: (items: Garment[]) => void;
}) {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [progress, setProgress] = useState("");
  const [notice, setNotice] = useState("");
  const session = useRef<AbortController | null>(null);
  useEffect(() => () => session.current?.abort(), []);
  const selected = drafts.filter((draft) => draft.selected);
  const complete = selected.every(
    (draft) => draft.category && draft.name.trim(),
  );

  function change(id: string, values: Partial<Draft>) {
    setDrafts((previous) =>
      previous.map((draft) =>
        draft.id === id ? { ...draft, ...values } : draft,
      ),
    );
  }

  async function process(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length || session.current) return;
    const controller = new AbortController();
    session.current = controller;
    setNotice(
      files.length > batchSize
        ? `每批最多处理 ${batchSize} 张，剩余照片可以继续选择。`
        : "",
    );
    setProgress("正在载入衣物识别模型…");
    let engine: Awaited<ReturnType<typeof openAlbumVision>> | undefined;
    try {
      engine = await openAlbumVision();
      let failed = 0;
      for (const [index, file] of files.slice(0, batchSize).entries()) {
        if (controller.signal.aborted) break;
        setProgress(
          `正在识别 ${index + 1} / ${Math.min(files.length, batchSize)} 张`,
        );
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => setTimeout(resolve, 0)),
        );
        if (controller.signal.aborted) break;
        try {
          const items = await engine.detect(file);
          if (controller.signal.aborted) break;
          setDrafts((previous) => [
            ...previous,
            ...items.map((item) => ({
              ...item,
              id: crypto.randomUUID(),
              name: item.category ? `${item.color}${item.category}` : "",
              material: "不确定" as const,
              selected: item.isolated,
            })),
          ]);
        } catch {
          failed++;
        }
      }
      if (failed && !controller.signal.aborted)
        setNotice(
          `${failed} 张照片无法读取或识别，可用 JPG、PNG 或 WebP 重新选择。`,
        );
    } catch {
      if (!controller.signal.aborted)
        setNotice("识别模型暂未加载成功，请重新选择照片后重试。");
    } finally {
      engine?.close();
      if (session.current === controller) session.current = null;
      if (!controller.signal.aborted) setProgress("");
    }
  }

  function save() {
    if (!selected.length || !complete || progress) return;
    onSave(
      selected.map((draft) => ({
        id: draft.id,
        name: draft.name.trim(),
        category: draft.category!,
        color: draft.color.trim() || "未标注",
        warmth: draft.warmth,
        style: "简约",
        material: draft.material,
        seasons: draft.seasons,
        image: draft.image,
        available: true,
        addedAt: localDate(),
      })),
    );
  }

  return (
    <Dialog title="从相册智能导入" onClose={onClose} wide>
      <div className="editor-form album-editor">
        <p className="sheet-intro">
          挑选几张已有的穿搭照，衣境会在当前设备识别并分离衣物。保存前可以调整标签或跳过单品。
        </p>
        <label className="album-picker">
          <Images size={24} />
          <span>
            <strong>
              {drafts.length ? "继续选择相册照片" : "选择相册照片"}
            </strong>
            <small>支持批量选择，单人照的效果更稳定</small>
          </span>
          <input
            type="file"
            multiple
            accept="image/*"
            aria-label="选择相册照片"
            disabled={Boolean(progress)}
            onChange={process}
          />
        </label>
        {progress && (
          <p className="album-status" role="status">
            <LoaderCircle className="spin" size={17} />
            {progress}
          </p>
        )}
        {notice && (
          <p role="status" className="sheet-intro">
            {notice}
          </p>
        )}
        <div className="album-grid">
          {drafts.map((draft, index) => (
            <article
              className="album-draft"
              key={draft.id}
              aria-label={`候选单品 ${index + 1}`}
            >
              <div className="album-draft-image">
                <img
                  src={draft.image}
                  alt={draft.isolated ? "提取的衣物" : "所选照片预览"}
                />
              </div>
              <div className="album-fields">
                <label className="check-field">
                  <input
                    type="checkbox"
                    checked={draft.selected}
                    onChange={(event) =>
                      change(draft.id, { selected: event.target.checked })
                    }
                  />
                  {draft.isolated ? "加入衣橱" : "使用原照片"}
                </label>
                {draft.selected && (
                  <>
                    <label>
                      名称
                      <input
                        value={draft.name}
                        placeholder="填写单品名称"
                        maxLength={35}
                        onChange={(event) =>
                          change(draft.id, { name: event.target.value })
                        }
                      />
                    </label>
                    <div className="field-row">
                      <label>
                        类别
                        <select
                          value={draft.category ?? ""}
                          onChange={(event) =>
                            change(draft.id, {
                              category: (event.target.value || undefined) as
                                Category | undefined,
                            })
                          }
                        >
                          <option value="">请确认</option>
                          {categories.map((item) => (
                            <option key={item}>{item}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        颜色
                        <input
                          value={draft.color}
                          maxLength={15}
                          onChange={(event) =>
                            change(draft.id, { color: event.target.value })
                          }
                        />
                      </label>
                    </div>
                    <div className="field-row">
                      <label>
                        材质
                        <select
                          value={draft.material}
                          onChange={(event) =>
                            change(draft.id, {
                              material: event.target.value as Material,
                            })
                          }
                        >
                          {materials.map((item) => (
                            <option key={item}>{item}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        厚度
                        <select
                          value={draft.warmth}
                          onChange={(event) =>
                            change(draft.id, {
                              warmth: Number(event.target.value),
                            })
                          }
                        >
                          <option value="1">轻薄</option>
                          <option value="2">中等</option>
                          <option value="3">加厚</option>
                        </select>
                      </label>
                    </div>
                    <fieldset className="season-field">
                      <legend>适穿季节</legend>
                      <div className="choice-row">
                        {seasons.map((season) => (
                          <label key={season} className="check-field">
                            <input
                              type="checkbox"
                              checked={draft.seasons.includes(season)}
                              onChange={(event) =>
                                change(draft.id, {
                                  seasons: event.target.checked
                                    ? [...draft.seasons, season]
                                    : draft.seasons.filter(
                                        (value) => value !== season,
                                      ),
                                })
                              }
                            />
                            {season}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
        {drafts.length > 0 && (
          <div className="dialog-footer">
            <small>
              {!complete
                ? "请为所选单品补齐名称和类别"
                : `已选 ${selected.length} 件`}
            </small>
            <button
              className="button primary"
              type="button"
              disabled={!selected.length || !complete || Boolean(progress)}
              onClick={save}
            >
              <Check size={17} />
              确认入库
            </button>
          </div>
        )}
      </div>
    </Dialog>
  );
}

"use client";

import { Camera, MapPin, Ruler } from "lucide-react";
import {
  type AvatarAppearance,
  type Garment,
  type Measurements,
} from "@/lib/weatherfit";
import { Dialog } from "./ui";

const tones = { 浅肤色: "#e8b49c", 小麦色: "#ba7958", 深肤色: "#744334" };
const colors = {
  燕麦: "#cab294",
  卡其: "#b19b68",
  蓝: "#426484",
  绿: "#61704a",
  黑: "#31333c",
  灰: "#747984",
  白: "#efede4",
  米: "#dfd0ad",
  粉: "#cf9ea3",
  红: "#a9484d",
  紫: "#837192",
  棕: "#785b4d",
  黄: "#d0a650",
  橙: "#ce8057",
};
const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

function garmentColor(item: Garment | undefined, fallback: string) {
  return (
    Object.entries(colors).find(([name]) => item?.color.includes(name))?.[1] ??
    fallback
  );
}

export function FitPreview({
  items,
  measurements = {},
  appearance = { tone: "浅肤色", hair: "短发" },
  onAppearance,
  place,
  condition,
  rainy,
  onClose,
  onPhoto,
  onMeasurements,
}: {
  items: Garment[];
  measurements?: Measurements;
  appearance?: AvatarAppearance;
  onAppearance: (value: AvatarAppearance) => void;
  place: string;
  condition: string;
  rainy: boolean;
  onClose: () => void;
  onPhoto: () => void;
  onMeasurements: () => void;
}) {
  const { tone, hair } = appearance;
  const upper = items.find((item) => item.category === "上装");
  const outer = items.find((item) => item.category === "外套");
  const lower = items.find((item) => item.category === "下装");
  const shoes = items.find((item) => item.category === "鞋履");
  const skin = tones[tone];
  const shoulder = clamp((measurements.shoulder ?? 40) * 0.99, 29, 63);
  const chest = clamp((measurements.chest ?? 88) * 0.43, 29, 63);
  const waist = clamp((measurements.waist ?? 73) * 0.48, 24, 66);
  const hips = clamp((measurements.hips ?? 94) * 0.44, 29, 67);
  const foot = clamp(
    274 + ((measurements.height ?? 170) - 170) * 0.56,
    239,
    316,
  );
  const shortBottom = /短裤|热裤|五分/.test(lower?.name ?? "");
  const shortSleeve = /短袖|半袖|背心/.test((outer ?? upper)?.name ?? "");
  const chestAllowance =
    (outer ?? upper)?.chest !== undefined && measurements.chest !== undefined
      ? (outer ?? upper)!.chest! - measurements.chest
      : undefined;
  const waistAllowance =
    lower?.waist !== undefined && measurements.waist !== undefined
      ? lower.waist - measurements.waist
      : undefined;
  const signed = (value: number) =>
    `${value > 0 ? "+" : ""}${Number(value.toFixed(1))} cm`;
  return (
    <Dialog title="看上身效果" onClose={onClose} wide>
      <div className="fit-layout">
        <div className={`mannequin-stage${rainy ? " rainy" : ""}`}>
          <span>
            <MapPin size={15} />
            {place} · {condition}
          </span>
          <svg
            viewBox="0 0 250 348"
            role="img"
            aria-label="使用身体比例和衣物颜色绘制的人台"
          >
            <ellipse
              cx="125"
              cy={foot + 27}
              rx="69"
              ry="9"
              fill="#526d68"
              opacity=".13"
            />
            {hair === "长发" && (
              <path
                d="M102 63 Q92 43 102 24 Q125 12 148 24 Q157 38 149 86 Q138 96 125 82 Q111 94 101 85Z"
                fill="#342b2a"
              />
            )}
            {[-1, 1].map((side) => (
              <g key={side} transform={`translate(125 0) scale(${side} 1)`}>
                <path
                  d={`M${shoulder - 4} 73 Q${shoulder + 8} 96 ${shoulder + 17} 151`}
                  stroke={skin}
                  strokeWidth="13"
                  strokeLinecap="round"
                  fill="none"
                />
                <path
                  d={`M${hips * 0.47} 165 L${hips * 0.42 + 5} ${foot + 8}`}
                  stroke={skin}
                  strokeWidth={hips * 0.51}
                  strokeLinecap="round"
                />
                {shoes && (
                  <path
                    d={`M${hips * 0.4 - 6} ${foot + 8} Q${hips * 0.4 + 8} ${foot + 2} ${hips * 0.4 + 20} ${foot + 11} L${hips * 0.4 + 20} ${foot + 17} L${hips * 0.4 - 8} ${foot + 17}Z`}
                    fill={garmentColor(shoes, "#464a50")}
                  />
                )}
              </g>
            ))}
            <path
              d={`M${125 - hips} 152 Q125 145 ${125 + hips} 152 L${125 + hips * 0.81} ${shortBottom ? 207 : foot} H131 L125 190 L119 ${shortBottom ? 207 : foot} H${125 - hips * 0.81}Z`}
              fill={garmentColor(lower, "#73878a")}
              opacity={lower ? 1 : 0.35}
            />
            <path
              d={`M${125 - shoulder} 70 L114 63 H136 L${125 + shoulder} 70 L${125 + (shortSleeve ? shoulder + 8 : shoulder + 15)} ${shortSleeve ? 98 : 137} L${125 + (shortSleeve ? chest : shoulder + 2)} ${shortSleeve ? 104 : 141} L${125 + chest - 5} 96 L${125 + waist} 152 Q125 164 ${125 - waist} 152 L${125 - chest + 5} 96 L${125 - (shortSleeve ? chest : shoulder + 2)} ${shortSleeve ? 104 : 141} L${125 - (shortSleeve ? shoulder + 8 : shoulder + 15)} ${shortSleeve ? 98 : 137}Z`}
              fill={garmentColor(outer ?? upper, "#d2b794")}
              opacity={outer || upper ? 1 : 0.35}
            />
            {outer && (
              <path
                d="M117 65 Q125 82 133 65 L129 155 H121Z"
                fill={garmentColor(upper, "#e5ded0")}
              />
            )}
            <rect x="117" y="52" width="16" height="18" rx="6" fill={skin} />
            <ellipse cx="125" cy="40" rx="18" ry="23" fill={skin} />
            {hair !== "无发" && (
              <path
                d="M107 43 Q98 21 119 16 Q146 12 144 42 Q132 39 129 27 Q123 35 109 37Z"
                fill="#342b2a"
              />
            )}
            <path
              d="M116 41h1m16 0h1m-12 9q3 2 6 0"
              stroke="#4b3431"
              strokeWidth="1.5"
              strokeLinecap="round"
              fill="none"
            />
          </svg>
        </div>
        <div className="editor-form">
          <p className="sheet-intro">
            人台按已填写的身体数据调整比例，并预览这套衣物的颜色和大致轮廓。
          </p>
          <div className="field-row">
            <label>
              肤色
              <select
                value={tone}
                onChange={(event) =>
                  onAppearance({
                    ...appearance,
                    tone: event.target.value as AvatarAppearance["tone"],
                  })
                }
              >
                {Object.keys(tones).map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <label>
              发型
              <select
                value={hair}
                onChange={(event) =>
                  onAppearance({
                    ...appearance,
                    hair: event.target.value as AvatarAppearance["hair"],
                  })
                }
              >
                <option>短发</option>
                <option>长发</option>
                <option>无发</option>
              </select>
            </label>
          </div>
          <div className="fit-measures">
            <strong>尺寸余量</strong>
            {chestAllowance === undefined && waistAllowance === undefined && (
              <p>填写身体尺寸与成衣尺寸后，可查看胸围或腰围余量。</p>
            )}
            {chestAllowance !== undefined && (
              <p>胸围余量 {signed(chestAllowance)}</p>
            )}
            {waistAllowance !== undefined && (
              <p>腰围余量 {signed(waistAllowance)}</p>
            )}
            <small>余量是围度之差，实际穿着还受面料弹性和版型影响。</small>
          </div>
          <button
            className="button secondary"
            type="button"
            onClick={onMeasurements}
          >
            <Ruler size={17} />
            编辑身体数据
          </button>
          <button className="button secondary" type="button" onClick={onPhoto}>
            <Camera size={17} />
            查看照片试穿
          </button>
        </div>
      </div>
    </Dialog>
  );
}

import type { Category, Garment, Wish } from "./weatherfit";

// Keep the prompt vocabulary separate from product copy, URLs and user notes.
export const fittingKinds = {
  外套: [
    "西装",
    "开衫",
    "风衣",
    "夹克",
    "冲锋衣",
    "大衣",
    "羽绒服",
    "棉服",
    "运动外套",
    "牛仔外套",
    "防晒衣",
    "皮衣",
    "雨衣",
    "马甲",
    "外套",
  ],
  上装: [
    "连衣裙",
    "背心裙",
    "开衫",
    "衬衫",
    "针织衫",
    "卫衣",
    "毛衣",
    "T恤",
    "背心",
    "运动服",
    "长袖",
    "短袖",
    "上装",
  ],
  下装: [
    "牛仔裤",
    "西裤",
    "休闲裤",
    "运动裤",
    "冲锋裤",
    "瑜伽裤",
    "打底裤",
    "卫裤",
    "九分裤",
    "阔腿裤",
    "短裤",
    "长裤",
    "半身裙",
    "短裙",
    "长裙",
    "裙子",
    "裤子",
    "下装",
  ],
} as const;
export type FittingCategory = keyof typeof fittingKinds;
export function canFit(category: string): category is FittingCategory {
  return Object.hasOwn(fittingKinds, category);
}
export const fittingColors = [
  "金属棕黄色",
  "沙色 / 斑纹",
  "藏青色",
  "卡其色",
  "奶油色",
  "燕麦色",
  "浅貂色",
  "浅米色",
  "米白色",
  "酒红色",
  "绛红色",
  "深棕色",
  "浅棕色",
  "深灰色",
  "浅灰色",
  "深蓝色",
  "浅蓝色",
  "墨绿色",
  "咖啡色",
  "驼色",
  "沙色",
  "米色",
  "黑色",
  "灰色",
  "白色",
  "蓝色",
  "棕色",
  "绿色",
  "黄色",
  "红色",
  "橙色",
  "粉色",
  "紫色",
  "未指定",
];
export function fittingDescription(
  item: Pick<Garment, "name" | "category" | "color">,
) {
  const category = item.category;
  if (!canFit(category)) return;
  const title = item.name
    .replace(/西[装服]裤/gu, "西裤")
    .replace(/西服/gu, "西装")
    .replace(/衬衣/gu, "衬衫")
    .replace(/半裙/gu, "半身裙")
    .replace(/棉衣/gu, "棉服")
    .replace(/t恤/gu, "T恤");
  const kind =
    fittingKinds[category].find((k) => title.includes(k)) ?? category;
  const matchColor = (s: string) =>
    fittingColors.find((c) => s.includes(c) || s === c.replace(/色$/u, ""));
  return {
    category,
    kind,
    color: matchColor(item.color) || matchColor(title) || "未指定",
  };
}
export function validFittingDescription(
  category: string,
  kind: string,
  color: string,
) {
  return (
    canFit(category) &&
    fittingKinds[category].some((k) => k === kind) &&
    fittingColors.includes(color)
  );
}
export function localPhoto(value?: string) {
  return value && /^data:image\/(?:jpeg|png|webp);base64,/i.test(value)
    ? value
    : undefined;
}
export function fittingPhoto(item: Garment | Wish) {
  // Only the built-in wardrobe can use packaged sample images. Merchant images are display-only.
  if (
    "available" in item &&
    item.image &&
    /^\/fashion\/(?:wool|knit|slacks|trench|jeans|shirt|loafers|bag)\.webp$/.test(
      item.image,
    )
  )
    return item.image;
  return localPhoto(item.image);
}
export function garmentFromWish(wish: Wish, addedAt: string): Garment {
  return {
    id: crypto.randomUUID(),
    sourceUrl: wish.url,
    purchase: { ...wish, image: undefined },
    price: wish.price,
    sizeLabel: wish.sizeLabel,
    name: wish.name,
    category: wish.category,
    color: wish.color || "未标注",
    warmth: wish.warmth ?? 2,
    style: wish.style ?? "简约",
    image: localPhoto(wish.image),
    available: true,
    addedAt,
  };
}

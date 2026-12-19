import type { Garment, Wish } from "./weatherfit";
import { fittingDescription, fittingPhoto } from "./wish-fitting";

export type Target = Garment | Wish;
export type Edit = {
  photo?: string;
  version?: string;
  kind?: string;
  color?: string;
};
export type Draft = {
  id: string;
  group: boolean;
  extras: string[];
  edits: Record<string, Edit>;
};
export type Result = {
  primary: Target;
  wishes: Wish[];
  key: string;
  draft: Draft;
  name: string;
  names: string[];
  approx: boolean;
  url: string;
  portrait?: string;
  messages?: string[];
};
export const keyOf = (item: Target) =>
  "available" in item ? item.id : "wish:" + item.id;

// A saved set can contain both wishlist IDs and owned IDs. Preserve the set
// when an order arrives, is returned, or an item is removed from the closet.
export function updateTrials(wishes: Wish[], oldKey: string, next?: Target) {
  return wishes.map((w) => {
    if (!w.trialIds?.includes(oldKey)) return w;
    const entries = w.trialIds.flatMap((id, i) =>
      id === oldKey
        ? next
          ? [{ id: keyOf(next), name: next.name }]
          : []
        : [{ id, name: w.trial?.[i] }],
    );
    const names = entries
      .map((row) => row.name)
      .filter((name): name is string => !!name);
    return {
      ...w,
      trialIds: entries.length ? entries.map((row) => row.id) : undefined,
      trial:
        names.length === entries.length && names.length ? names : undefined,
    };
  });
}
export function companions(primary: Target, items: Target[], ids: string[]) {
  const used = new Set([primary.category]);
  return ids.flatMap((id) => {
    const item = items.find(
      (i) => keyOf(i) === id && (!("available" in i) || i.available),
    );
    if (!item || used.has(item.category)) return [];
    used.add(item.category);
    return [item];
  });
}
export function prepare(item: Target, edits: Draft["edits"]) {
  const id = keyOf(item);
  const edit = edits[id];
  const photo = edit?.photo || fittingPhoto(item);
  const desc = fittingDescription({ ...item, color: item.color || "" });
  const details = desc
    ? {
        category: desc.category,
        kind: edit?.kind || desc.kind,
        color: edit?.color || desc.color,
      }
    : undefined;
  return {
    item,
    id,
    photo,
    details,
    custom: !!edit?.photo,
    signature: [id, photo ? edit?.version || "original" : details],
  };
}
export type Piece = ReturnType<typeof prepare>;

export async function attach(
  form: FormData,
  name: string,
  url: string,
  signal: AbortSignal,
) {
  const response = await fetch(url, { signal });
  if (
    !response.ok ||
    !response.headers.get("Content-Type")?.startsWith("image/")
  )
    throw Error("图片读取失败，请更换照片。");
  form.set(name, await response.blob(), name + ".jpg");
}
export async function tryOnForm(
  person: string,
  pieces: Piece[],
  signal: AbortSignal,
) {
  const form = new FormData();
  await attach(form, "person", person, signal);
  if (pieces.length > 1) {
    form.set("mode", "outfit");
    form.set(
      "pieces",
      JSON.stringify(
        pieces.map((p) =>
          p.photo ? { category: p.item.category } : p.details,
        ),
      ),
    );
    for (const [i, p] of pieces.entries())
      if (p.photo) await attach(form, "piece" + i, p.photo, signal);
  } else {
    const p = pieces[0];
    if (p.photo) {
      form.set("mode", "views");
      await attach(form, "garment", p.photo, signal);
    } else if (p.details) {
      form.set("mode", "estimate");
      for (const [key, value] of Object.entries(p.details))
        form.set(key, value);
    } else throw Error("请先补充照片。");
  }
  return form;
}

import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import catalog from "../shared/offers.json" with { type: "json" };

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith(".") && specifier.endsWith(".json"))
      return {
        ...next(specifier, context),
        importAttributes: { type: "json" },
      };
    if (specifier.startsWith("./") && !specifier.endsWith(".ts"))
      return next(specifier + ".ts", context);
    return next(specifier, context);
  },
});
const { isExample, trialLooks } = await import("../src/lib/shopping.ts");
const { seedGarments } = await import("../src/lib/weatherfit.ts");
const sample = (id) => seedGarments.find((g) => g.id === id);
const copy = (id, name) => ({
  ...sample(id),
  id: "own-" + id,
  image: undefined,
  name,
});
const shirt = { ...copy("shirt", "白衬衫"), color: "白" };
const pants = copy("slacks", "灰西裤");
const shoes = copy("loafers", "黑皮鞋");
const dress = { ...shirt, name: "连衣裙", id: "dress" };
const jacket = catalog.items.find((g) => g.kind === "西装");
const personal = [shirt, pants, shoes];
const demo = ["shirt", "slacks", "loafers"].map(sample);
const fixture = (items, extra = [], missing = []) => ({
  items,
  missing,
  options: items.map((item) => [
    item,
    ...extra.filter((g) => g.category === item.category),
  ]),
});

test("personal garments win across multiple slots even when the initial outfit uses examples", () => {
  const trial = trialLooks(fixture(demo, personal), "外套", [], jacket);
  assert.deepEqual(trial, [personal]);
  assert.deepEqual(trialLooks(fixture(personal, demo), "外套", [], jacket), [
    personal,
  ]);
  assert.deepEqual(trialLooks(fixture(demo), "外套", [], jacket), [demo]);
});

test("pinned pieces survive; blocked, missing and incompatible layers never become a look", () => {
  const thick = { ...shirt, id: "thick", warmth: 3 };
  const washed = { ...shirt, id: "washed", available: false };
  const outfit = fixture(
    [thick, pants, shoes],
    [shirt, washed, copy("jeans", "长裤")],
  );
  assert.deepEqual(trialLooks(outfit, "外套", [pants.id], jacket), [personal]);
  for (const id of [thick.id, "gone"])
    assert.deepEqual(trialLooks(outfit, "外套", [id], jacket), []);
  assert.deepEqual(trialLooks(fixture(personal), "上装", [shirt.id]), []);
  assert.deepEqual(
    trialLooks(fixture([], [], ["上装", "下装", "鞋履"]), "上装", []),
    [],
  );
  assert.deepEqual(
    trialLooks(fixture([shirt, pants], [], ["鞋履"]), "外套", [], jacket),
    [],
  );
  assert.deepEqual(
    trialLooks(fixture([shirt, pants], [], ["鞋履"]), "鞋履", []),
    [[shirt, pants]],
  );
});

test("a dress stays one piece; no shirt replaces a dress without a bottom", () => {
  assert.deepEqual(trialLooks(fixture(personal, [dress]), "外套", [], jacket), [
    personal,
  ]);
  const outfit = fixture([dress, shoes], [shirt]);
  assert.deepEqual(trialLooks(outfit, "外套", [], jacket), [[dress, shoes]]);
  assert.deepEqual(trialLooks(outfit, "上装", []), []);
  assert.deepEqual(trialLooks(outfit, "下装", []), []);
});

test("repeated wardrobe rows do not create visually duplicate choices", () => {
  const duplicates = Array.from({ length: 9 }, (_, i) => ({
    ...shirt,
    id: "copy-" + i,
  }));
  const second = copy("knit", "圆领针织衫");
  const outfit = fixture(personal, [...duplicates, second]);
  const results = trialLooks(outfit, "外套", [], jacket);
  assert.deepEqual(results, [personal, [second, pants, shoes]]);
  assert(!results.flat().some(isExample));
});

test("find a wearable combination even when it needs several changes", () => {
  const bright = personal.map((g, i) => ({
    ...g,
    id: "bright-" + i,
    name: "彩色" + g.name,
    style: "简约",
    color: ["紫", "绿", "橙"][i],
  }));
  const coat = { ...jacket, kind: "风衣", color: "红" };
  assert.deepEqual(trialLooks(fixture(bright, personal), "外套", [], coat), [
    personal,
  ]);
});

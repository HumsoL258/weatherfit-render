import { measurementFields, type Measurements } from "./weatherfit";

// Coarse, dimensionless visual cues. These are not size chart or health assessments.
// Only codes from this vocabulary leave the device. The model never sees raw measurements.
export const bodyCues = {
  stature: {
    petite: "shorter adult stature, compact vertical proportions and shorter limbs",
    medium: "medium adult stature, balanced torso and leg length",
    tall: "tall adult stature, longer torso, arms and legs",
  },
  volume: {
    light: "a naturally slight frame with slender arms and legs",
    medium: "a medium build with natural muscle and soft tissue",
    substantial: "a solid build with substantial upper arms, thighs and calves",
    full: "a visibly full-bodied adult with full arms, torso, thighs and calves",
    veryFull: "a distinctly plus-size, heavy adult build with substantial soft volume throughout the arms, midsection, thighs and calves in all three views",
  },
  shoulders: {
    narrow: "a narrow shoulder span relative to height",
    medium: "a medium shoulder span relative to height",
    broad: "a broad shoulder span and wide upper back relative to height",
  },
  chest: {
    narrow: "a slim upper torso with a small chest circumference",
    medium: "a moderately sized chest and upper torso",
    broad: "a full chest circumference and substantial upper torso",
    full: "a very ample upper torso and full upper back with realistic depth",
  },
  waist: {
    narrow: "a small waist circumference relative to height",
    medium: "a medium waist circumference with a natural abdomen",
    broad: "a wider waist with a softly rounded abdomen in profile",
    full: "a large waist and a prominent rounded abdomen clearly visible from the side, with natural lower belly fullness",
  },
  hips: {
    narrow: "a relatively narrow pelvis and slim thighs",
    medium: "moderate hip width and seat depth",
    broad: "wider hips, fuller seat and thighs",
    full: "very full hips, substantial seat depth and full thighs visible from every angle",
  },
  balance: {
    lower: "the lower body is visibly wider than the upper body, with a pronounced hip curve",
    upper: "the upper torso is broader than the hips, with a straighter lower silhouette",
    even: "similar upper and lower body breadth",
  },
  taper: {
    shaped: "a marked inward waist curve relative to the hips",
    medium: "a moderate natural waist curve",
    straight: "a straighter torso with little waist indentation; no cinching",
  },
} as const;

type Cues = typeof bodyCues;
export type BodyProfile = { -readonly [K in keyof Cues]?: keyof Cues[K] };

export function bodyProfile(measurements?: Measurements): BodyProfile | undefined {
  const values: Measurements = {};
  for (const { key, min, max } of measurementFields) {
    const n = measurements?.[key];
    if (typeof n === "number" && Number.isFinite(n) && n >= min && n <= max)
      values[key] = n;
  }
  const { height, weight, shoulder, chest, waist, hips } = values;
  const profile: BodyProfile = {};
  if (height) profile.stature = height < 161 ? "petite" : height >= 175 ? "tall" : "medium";
  // A missing height must not be imputed into the user record or the prompt.
  // For partial data use approximate absolute width bands; otherwise scale by stature.
  const scale = height ? 166 / height : 1;
  if (weight) {
    const volume = weight * scale * scale;
    profile.volume = volume < 55 ? "light" : volume < 65 ? "medium"
      : volume < 75 ? "substantial" : volume < 88 ? "full" : "veryFull";
  }
  if (shoulder) profile.shoulders = shoulder * scale < 38 ? "narrow" : shoulder * scale >= 42 ? "broad" : "medium";
  function width(value: number, low: number, middle: number, high: number) {
    const relative = value * scale;
    return relative < low ? "narrow" : relative < middle ? "medium"
      : relative < high ? "broad" : "full";
  }
  if (chest) profile.chest = width(chest, 88, 97, 110);
  if (waist) profile.waist = width(waist, 69, 81, 96);
  if (hips) profile.hips = width(hips, 94, 101, 114);
  if (chest && hips) profile.balance = hips / chest > 1.12 ? "lower" : chest / hips > 1.04 ? "upper" : "even";
  if (waist && hips) profile.taper = waist / hips < 0.72 ? "shaped" : waist / hips > 0.85 ? "straight" : "medium";
  return Object.keys(profile).length ? profile : undefined;
}

// Accept a single flat, nonempty map of known codes. No user text in prompts.
export function parseBodyProfile(raw: unknown): BodyProfile | undefined {
  if (typeof raw !== "string" || raw.length > 512) return;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
  const entries = Object.entries(parsed);
  if (!entries.length || raw.match(/"\s*:/g)?.length !== entries.length) return;
  for (const [field, code] of entries) {
    if (!Object.hasOwn(bodyCues, field) || typeof code !== "string" ||
        !Object.hasOwn(bodyCues[field as keyof Cues], code)) return;
  }
  return parsed as BodyProfile;
}

export function bodyDirection(profile: BodyProfile) {
  const details = Object.entries(profile).map(([field, code]) =>
    (bodyCues[field as keyof Cues] as Record<string, string>)[code]);
  return "Keep the adult's face, age, hairstyle and skin tone from reference 1. " +
    "For physique the following target overrides the reference silhouette. Render: " +
    details.join("; ") + ". Preserve unreported traits. Use the same target physique from front, side and back. " +
    "Do not slim, elongate, beautify or impose a standard runway figure. Show natural weight distribution in profile. " +
    "Adapt sleeve and leg length, fabric tension, wrinkles, ease and drape to that figure. Use a natural everyday fit. " +
    "Show a relaxed symmetrical standing pose, arms slightly away from the sides and hands outside pockets. ";
}


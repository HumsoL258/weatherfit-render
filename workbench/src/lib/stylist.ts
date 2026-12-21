import {
  buildOutfit,
  localDate,
  localIntent,
  nearestPoint,
  type Intent,
  type WearLog,
} from "./weatherfit";

export function interpret(message: string, previous: Intent) {
  const next = localIntent(message);
  const followUp =
    next.change ||
    next.lock ||
    /换|更|刚才|这套|这件|继续|替代|那件|还是|太厚|太热|太冷|预算|只看|以内|以下|不买|链接/.test(
      message,
    );
  if (!next.occasion && (followUp || !/今天|明天|后天/.test(message)))
    next.occasion = previous.occasion;
  if (followUp) {
    if (!/今天|今晚|今早/.test(message)) next.dayOffset ||= previous.dayOffset;
    next.outdoor ||= previous.outdoor;
    next.excludes = [...new Set([...previous.excludes, ...next.excludes])];
  }
  const days = message.match(/([1-4一二三四])天后/)?.[1];
  if (days) next.dayOffset = Number(days) || "一二三四".indexOf(days) + 1;
  const weekday = message.match(/下(?:个)?(?:周|星期)([一二三四五六日天末]?)/);
  const today = new Date(localDate()).getUTCDay() || 7;
  if (weekday) {
    const target =
      "一二三四五六日".indexOf(
        weekday[1].replace("天", "日").replace("末", "六"),
      ) + 1;
    next.dayOffset = 7 - today + target;
  } else if (message.includes("周末")) next.dayOffset = Math.max(0, 6 - today);
  return next;
}

type Inputs = Parameters<typeof buildOutfit>[0];

export function stylistContext(inputs: Inputs, logs: WearLog[]) {
  const { date, weather, plans, preferences, current, feedback, intent } =
    inputs;
  const look = buildOutfit(inputs);
  const hours = weather.hours.filter((point) => point.time.startsWith(date));
  const live = weather.source === "open-meteo" && hours.length > 0;
  const schedule = plans
    .filter((plan) => plan.date === date)
    .slice(0, 12)
    .map(({ time, occasion, outdoor }) => ({ time, occasion, outdoor }));
  const times = new Set([
    "08:00",
    "12:00",
    "18:00",
    "21:00",
    ...schedule.map((plan) => plan.time),
  ]);
  const forecast = live
    ? [...times].sort().map((time) => nearestPoint(hours, time))
    : [];
  const slots = look.options.map((group) => {
    const previous = current?.find(
      (item) => item.category === group[0].category,
    );
    return group
      .slice(0, 18)
      .map(
        ({ id, name, category, color, style, material, warmth, seasons }) => ({
          id,
          name,
          category,
          color,
          style,
          material,
          warmth,
          seasons,
          previous: previous?.id === id || undefined,
          feedback: feedback
            ?.filter(
              (entry) => entry.id === id && entry.scene === look.occasion,
            )
            .map((entry) => entry.kind),
        }),
      );
  });
  return {
    date,
    occasion: look.occasion,
    outdoor: intent.outdoor,
    schedule,
    forecast,
    currentWeather: live && date === localDate() ? weather.current : undefined,
    style: intent.tone ?? preferences.style,
    currentRequest: {
      onlyOwned: !!intent.onlyOwned,
      locked: inputs.locked,
      exclude: intent.excludes,
      keepOthers: intent.change,
    },
    styleNotes: preferences.styleNotes?.slice(0, 500),
    sensitivity: preferences.sensitivity,
    feelings: logs
      .filter((log) => log.feedback)
      .slice(-5)
      .map((log) => log.feedback),
    previous: current?.map(({ name, category }) => ({ name, category })),
    slots,
    missing: look.missing,
    shopping:
      preferences.shopping && intent.shopping && look.missing.length > 0,
  };
}

export type StylistContext = ReturnType<typeof stylistContext>;
export type Advice = {
  ids: string[];
  reason: string;
  replacement: string;
  alternative: string | null;
  keyword: string;
};

export function validateAdvice(
  raw: Advice,
  context: StylistContext,
): Advice | undefined {
  if (
    !Array.isArray(raw?.ids) ||
    raw.ids.length !== context.slots.length ||
    new Set(raw.ids).size !== raw.ids.length
  )
    return;
  if (
    !context.slots.every((group, index) =>
      group.some((item) => item.id === raw.ids[index]),
    )
  )
    return;
  const text = (value: unknown, length: number) =>
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= length &&
    !/https?:|www\.|<[^>]*>/i.test(value);
  if (!text(raw.reason, 400) || !text(raw.replacement, 240)) return;
  const alternative = context.slots
    .flat()
    .find((item) => item.id === raw.alternative && !raw.ids.includes(item.id));
  if (raw.alternative && !alternative) return;
  const keyword =
    context.shopping && context.missing.length && text(raw.keyword, 40)
      ? raw.keyword
      : "";
  return {
    ids: raw.ids,
    reason: raw.reason,
    replacement: raw.replacement,
    alternative: alternative?.id ?? null,
    keyword,
  };
}

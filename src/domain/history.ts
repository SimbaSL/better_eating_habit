import { addDays, daysBetween, eachDay, weekStart } from "./dates.js";
import { eatenTotal } from "./day.js";
import { ingredientIcon } from "./icons.js";
import { percentOf, rounded, ZERO } from "./nutrients.js";
import type { Meal, NutrientKey, Nutrients } from "./types.js";

export type RangePreset = "2d" | "7d" | "1m" | "1y";

export interface DateRange {
  from: string;
  to: string;
}

/** Longest range the history view accepts. */
export const MAX_RANGE_DAYS = 366;
/** Above this many days the chart shows weekly averages instead of single days. */
export const DAILY_POINTS_MAX = 31;

export function presetRange(preset: RangePreset, today: string): DateRange {
  const days = { "2d": 2, "7d": 7, "1m": 30, "1y": 365 }[preset];
  return { from: addDays(today, -(days - 1)), to: today };
}

export function validateRange(range: DateRange, today: string): void {
  if (range.from > range.to) throw new RangeError("The start date is after the end date.");
  if (range.to > today) throw new RangeError("The range can't end in the future.");
  if (daysBetween(range.from, range.to) > MAX_RANGE_DAYS) {
    throw new RangeError(`Pick ${MAX_RANGE_DAYS} days or fewer.`);
  }
}

/** A day counts as meeting a target at 90% or more; calories also must not pass 110%. */
export function targetMet(key: NutrientKey, pct: number): boolean {
  return key === "kcal" ? pct >= 90 && pct <= 110 : pct >= 90;
}

export interface HistoryPoint {
  /** First day the point covers. */
  start: string;
  /** Last day the point covers. */
  end: string;
  percent: Nutrients;
  mealCount: number;
  /** True while the point includes today, which isn't over yet. */
  partial: boolean;
}

export interface IngredientCount {
  name: string;
  icon: string;
  meals: number;
}

export interface History {
  range: DateRange;
  granularity: "day" | "week";
  points: HistoryPoint[];
  /** Share of complete days with logged meals that met each target, 0 to 100. */
  daysMetPct: Nutrients;
  daysWithMeals: number;
  topIngredients: IngredientCount[];
}

export function buildHistory(
  meals: readonly Meal[],
  range: DateRange,
  targets: Nutrients,
  today: string,
  topN: number,
): History {
  const byDay = new Map<string, Meal[]>();
  for (const m of meals) {
    if (m.status !== "logged" || m.date < range.from || m.date > range.to) continue;
    const list = byDay.get(m.date) ?? [];
    list.push(m);
    byDay.set(m.date, list);
  }

  const days = eachDay(range.from, range.to).map((date) => {
    const dayMeals = byDay.get(date) ?? [];
    return {
      date,
      eaten: eatenTotal(dayMeals),
      mealCount: dayMeals.length,
      partial: date === today,
    };
  });

  const weekly = days.length > DAILY_POINTS_MAX;
  const points: HistoryPoint[] = weekly
    ? groupWeeks(days, targets)
    : days.map((d) => ({
        start: d.date,
        end: d.date,
        percent: percentOf(rounded(d.eaten), targets),
        mealCount: d.mealCount,
        partial: d.partial,
      }));

  const complete = days.filter((d) => !d.partial && d.mealCount > 0);
  const daysMetPct = { ...ZERO };
  for (const key of ["kcal", "proteinG", "fibreG", "vitaminsPct"] as const) {
    const met = complete.filter((d) => targetMet(key, percentOf(d.eaten, targets)[key])).length;
    daysMetPct[key] = complete.length > 0 ? Math.round((met / complete.length) * 100) : 0;
  }

  return {
    range,
    granularity: weekly ? "week" : "day",
    points,
    daysMetPct,
    daysWithMeals: days.filter((d) => d.mealCount > 0).length,
    topIngredients: topIngredients([...byDay.values()].flat(), topN),
  };
}

function groupWeeks(
  days: { date: string; eaten: Nutrients; mealCount: number; partial: boolean }[],
  targets: Nutrients,
): HistoryPoint[] {
  const groups = new Map<string, typeof days>();
  for (const d of days) {
    const key = weekStart(d.date);
    const list = groups.get(key) ?? [];
    list.push(d);
    groups.set(key, list);
  }
  return [...groups.values()].map((group) => {
    // Average over days that have meals, so a week with a missed log isn't dragged to zero.
    const logged = group.filter((d) => d.mealCount > 0);
    const avg = { ...ZERO };
    for (const d of logged) {
      for (const key of ["kcal", "proteinG", "fibreG", "vitaminsPct"] as const) {
        avg[key] += d.eaten[key] / logged.length;
      }
    }
    const first = group[0];
    const last = group[group.length - 1];
    if (!first || !last) throw new Error("empty week group");
    return {
      start: first.date,
      end: last.date,
      percent: percentOf(rounded(avg), targets),
      mealCount: group.reduce((n, d) => n + d.mealCount, 0),
      partial: group.some((d) => d.partial),
    };
  });
}

/** Ranks ingredients by how many meals they appear in; ties break by name. */
export function topIngredients(meals: readonly Meal[], topN: number): IngredientCount[] {
  const counts = new Map<string, { name: string; meals: number }>();
  for (const meal of meals) {
    const seen = new Set<string>();
    for (const item of meal.items) {
      const key = normalizeName(item.name);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const entry = counts.get(key) ?? { name: item.name.trim(), meals: 0 };
      entry.meals += 1;
      counts.set(key, entry);
    }
  }
  return [...counts.values()]
    .sort((a, b) => b.meals - a.meals || a.name.localeCompare(b.name))
    .slice(0, topN)
    .map((e) => ({ name: e.name, icon: ingredientIcon(e.name), meals: e.meals }));
}

export function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

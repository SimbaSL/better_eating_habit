import { add, percentOf, rounded, sumItems, ZERO } from "./nutrients.js";
import { type Meal, NUTRIENT_KEYS, type NutrientKey, type Nutrients } from "./types.js";

export interface MealView {
  id: string;
  name: string;
  status: Meal["status"];
  loggedAt?: string;
  items: { name: string; grams: number }[];
  nutrients: Nutrients;
  isNext: boolean;
}

export interface DaySummary {
  date: string;
  targets: Nutrients;
  eaten: Nutrients;
  percent: Nutrients;
  kcalLeft: number;
  /** The two nutrients (not calories) furthest below target, most behind first. */
  furthestBehind: NutrientKey[];
  meals: MealView[];
  nextMealId: string | null;
  /** 0 to 100: how much of today's targets is met, each target capped at 100%. Drives HP. */
  targetProgressPct: number;
}

export function sortMeals(meals: readonly Meal[]): Meal[] {
  return [...meals].sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
}

/** The first planned meal. Expects meals already in list order (see sortMeals). */
export function nextMeal(meals: readonly Meal[]): Meal | undefined {
  return meals.find((m) => m.status === "planned");
}

export function eatenTotal(meals: readonly Meal[]): Nutrients {
  return meals
    .filter((m) => m.status === "logged")
    .reduce((acc, m) => add(acc, sumItems(m.items)), { ...ZERO });
}

export function summarizeDay(date: string, meals: readonly Meal[], targets: Nutrients): DaySummary {
  const ordered = sortMeals(meals);
  const eaten = rounded(eatenTotal(ordered));
  const percent = percentOf(eaten, targets);
  const next = nextMeal(ordered);
  const behind = (["proteinG", "fibreG", "vitaminsPct"] as const)
    .filter((k) => percent[k] < 100)
    .sort((a, b) => percent[a] - percent[b])
    .slice(0, 2);

  return {
    date,
    targets,
    eaten,
    percent,
    kcalLeft: Math.max(0, Math.round(targets.kcal - eaten.kcal)),
    targetProgressPct: Math.round(
      NUTRIENT_KEYS.reduce((sum, k) => sum + Math.min(100, percent[k]), 0) / NUTRIENT_KEYS.length,
    ),
    furthestBehind: behind,
    nextMealId: next?.id ?? null,
    meals: ordered.map((m) => ({
      id: m.id,
      name: m.name,
      status: m.status,
      ...(m.loggedAt ? { loggedAt: m.loggedAt } : {}),
      items: m.items.map((i) => ({ name: i.name, grams: Math.round(i.grams) })),
      nutrients: rounded(sumItems(m.items)),
      isNext: m.id === next?.id,
    })),
  };
}

/**
 * What the next meal should roughly bring: an even share of what is left, split over the
 * planned meals, never more than 40% of the daily calories in one sitting.
 */
export function nextMealAim(summary: DaySummary): Nutrients {
  const planned = Math.max(1, summary.meals.filter((m) => m.status === "planned").length);
  const left: Nutrients = {
    kcal: Math.max(0, summary.targets.kcal - summary.eaten.kcal),
    proteinG: Math.max(0, summary.targets.proteinG - summary.eaten.proteinG),
    fibreG: Math.max(0, summary.targets.fibreG - summary.eaten.fibreG),
    vitaminsPct: Math.max(0, summary.targets.vitaminsPct - summary.eaten.vitaminsPct),
  };
  const kcal = Math.min(left.kcal / planned, summary.targets.kcal * 0.4);
  return rounded({
    kcal: Math.round(kcal / 10) * 10,
    proteinG: left.proteinG / planned,
    fibreG: left.fibreG / planned,
    vitaminsPct: left.vitaminsPct / planned,
  });
}

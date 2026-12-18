import { type FoodItem, NUTRIENT_KEYS, type Nutrients } from "./types.js";

export const ZERO: Readonly<Nutrients> = Object.freeze({
  kcal: 0,
  proteinG: 0,
  fibreG: 0,
  vitaminsPct: 0,
});

export function add(a: Nutrients, b: Nutrients): Nutrients {
  return {
    kcal: a.kcal + b.kcal,
    proteinG: a.proteinG + b.proteinG,
    fibreG: a.fibreG + b.fibreG,
    vitaminsPct: a.vitaminsPct + b.vitaminsPct,
  };
}

/** Scales per-100 g values to a portion. */
export function forGrams(per100g: Nutrients, grams: number): Nutrients {
  return scale(per100g, grams / 100);
}

export function scale(n: Nutrients, f: number): Nutrients {
  return {
    kcal: n.kcal * f,
    proteinG: n.proteinG * f,
    fibreG: n.fibreG * f,
    vitaminsPct: n.vitaminsPct * f,
  };
}

export function sumItems(items: readonly FoodItem[]): Nutrients {
  return items.reduce((acc, item) => add(acc, item.nutrients), { ...ZERO });
}

/** Rounds for display: whole kcal and percent, one decimal for grams. */
export function rounded(n: Nutrients): Nutrients {
  return {
    kcal: Math.round(n.kcal),
    proteinG: Math.round(n.proteinG * 10) / 10,
    fibreG: Math.round(n.fibreG * 10) / 10,
    vitaminsPct: Math.round(n.vitaminsPct),
  };
}

/** Percent of target per nutrient, whole numbers. A zero target gives 0. */
export function percentOf(actual: Nutrients, target: Nutrients): Nutrients {
  const out = { ...ZERO };
  for (const key of NUTRIENT_KEYS) {
    out[key] = target[key] > 0 ? Math.round((actual[key] / target[key]) * 100) : 0;
  }
  return out;
}

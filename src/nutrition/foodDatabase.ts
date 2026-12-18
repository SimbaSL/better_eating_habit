import { normalizeName } from "../domain/history.js";
import type { Nutrients } from "../domain/types.js";

/** Looks up nutrients per 100 g for a food name. */
export interface FoodDatabase {
  per100g(name: string): Nutrients | undefined;
}

interface SeedFood {
  names: string[];
  per100g: Nutrients;
}

/**
 * DEVELOPMENT SEED DATA. Rounded, approximate per-100 g values for common foods so the tool
 * works end to end before a real food database is imported. The vitamins figure is a rough
 * score, not a measurement. Replace with an import from Fineli (Finnish Food Composition
 * Database) or USDA FoodData Central once their licences are confirmed.
 */
const SEED: readonly SeedFood[] = [
  { names: ["oats", "oatmeal", "porridge oats"], per100g: n(380, 13, 10, 8) },
  { names: ["porridge"], per100g: n(70, 2.5, 1.7, 2) },
  { names: ["quark", "low-fat quark"], per100g: n(70, 12, 0, 3) },
  { names: ["kefir"], per100g: n(55, 3.4, 0, 4) },
  { names: ["milk"], per100g: n(55, 3.4, 0, 4) },
  { names: ["yogurt", "yoghurt", "natural yogurt"], per100g: n(60, 3.8, 0, 3) },
  { names: ["cheese"], per100g: n(350, 25, 0, 6) },
  { names: ["egg", "eggs", "boiled egg"], per100g: n(140, 12.5, 0, 12) },
  {
    names: ["berries", "blueberries", "bilberries", "frozen berries"],
    per100g: n(50, 0.7, 2.5, 10),
  },
  { names: ["strawberries"], per100g: n(33, 0.7, 2, 25) },
  { names: ["apple"], per100g: n(52, 0.3, 2.4, 4) },
  { names: ["banana"], per100g: n(89, 1.1, 2.6, 6) },
  { names: ["orange"], per100g: n(47, 0.9, 2.4, 30) },
  { names: ["rye bread"], per100g: n(230, 7, 9, 4) },
  { names: ["rye crispbread", "crispbread"], per100g: n(340, 10, 17, 4) },
  { names: ["white bread", "bread"], per100g: n(265, 9, 2.7, 2) },
  { names: ["rice", "cooked rice"], per100g: n(130, 2.7, 0.4, 1) },
  { names: ["pasta", "cooked pasta"], per100g: n(158, 5.8, 1.8, 1) },
  { names: ["potato", "potatoes", "boiled potatoes"], per100g: n(77, 2, 2.2, 8) },
  { names: ["salmon"], per100g: n(200, 20, 0, 15) },
  { names: ["salmon soup"], per100g: n(75, 5, 0.5, 4) },
  { names: ["chicken", "chicken breast"], per100g: n(165, 31, 0, 4) },
  { names: ["lentils", "cooked lentils"], per100g: n(116, 9, 8, 5) },
  { names: ["cucumber"], per100g: n(15, 0.7, 0.5, 3) },
  { names: ["tomato", "tomatoes"], per100g: n(18, 0.9, 1.2, 10) },
  { names: ["lettuce", "salad greens", "green salad"], per100g: n(15, 1.4, 1.3, 15) },
  { names: ["carrot", "carrots"], per100g: n(41, 0.9, 2.8, 30) },
  { names: ["broccoli"], per100g: n(34, 2.8, 2.6, 35) },
  { names: ["cabbage"], per100g: n(25, 1.3, 2.5, 20) },
];

function n(kcal: number, proteinG: number, fibreG: number, vitaminsPct: number): Nutrients {
  return { kcal, proteinG, fibreG, vitaminsPct };
}

export class SeedFoodDatabase implements FoodDatabase {
  private readonly byName = new Map<string, Nutrients>();

  constructor(foods: readonly SeedFood[] = SEED) {
    for (const food of foods) {
      for (const name of food.names) this.byName.set(normalizeName(name), food.per100g);
    }
  }

  per100g(name: string): Nutrients | undefined {
    const key = normalizeName(name);
    return this.byName.get(key) ?? this.byName.get(key.replace(/s$/, ""));
  }
}

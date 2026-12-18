import type { ActivityLevel, Nutrients, Profile } from "./types.js";

const ACTIVITY_FACTOR: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
};

/** Fibre target in grams a day; a common recommendation for adults is 25 to 35 g. */
export const FIBRE_TARGET_G = 30;
/** Vitamins are tracked as a rough score where 100 means the day's needs are covered. */
export const VITAMIN_TARGET_PCT = 100;

/** Basal metabolic rate with the Mifflin-St Jeor equation, in kcal a day. */
export function basalKcal(p: Profile): number {
  const base = 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.ageYears;
  // "unspecified" uses the midpoint of the two published constants.
  const sexConstant = p.sex === "male" ? 5 : p.sex === "female" ? -161 : -78;
  return base + sexConstant;
}

/**
 * Daily targets. A weight-loss goal takes a modest 10% off, never below the basal rate,
 * because the product must not reward eating too little.
 */
export function dailyTargets(p: Profile): Nutrients {
  validateProfile(p);
  const bmr = basalKcal(p);
  const maintenance = bmr * ACTIVITY_FACTOR[p.activity];
  const goalFactor = p.goal === "lose" ? 0.9 : p.goal === "gain" ? 1.1 : 1;
  const kcal = Math.max(bmr, maintenance * goalFactor);

  const activeLife = p.activity === "active" || p.activity === "very_active";
  const proteinPerKg = activeLife || p.goal === "gain" ? 1.6 : 1.2;

  return {
    kcal: Math.round(kcal / 10) * 10,
    proteinG: Math.round(p.weightKg * proteinPerKg),
    fibreG: FIBRE_TARGET_G,
    vitaminsPct: VITAMIN_TARGET_PCT,
  };
}

export function validateProfile(p: Profile): void {
  const problems: string[] = [];
  if (!(p.ageYears >= 16 && p.ageYears <= 100)) problems.push("age must be 16 to 100");
  if (!(p.heightCm >= 120 && p.heightCm <= 230)) problems.push("height must be 120 to 230 cm");
  if (!(p.weightKg >= 35 && p.weightKg <= 250)) problems.push("weight must be 35 to 250 kg");
  if (problems.length > 0) throw new RangeError(`Invalid profile: ${problems.join(", ")}`);
}

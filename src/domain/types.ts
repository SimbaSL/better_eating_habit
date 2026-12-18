/** Nutrient amounts tracked by the tool. Vitamins is a rough "% of daily needs" score. */
export interface Nutrients {
  kcal: number;
  proteinG: number;
  fibreG: number;
  vitaminsPct: number;
}

export type NutrientKey = keyof Nutrients;

export const NUTRIENT_KEYS: readonly NutrientKey[] = ["kcal", "proteinG", "fibreG", "vitaminsPct"];

export type Sex = "female" | "male" | "unspecified";
export type ActivityLevel = "sedentary" | "light" | "moderate" | "active" | "very_active";
export type Goal = "lose" | "maintain" | "gain";

/** Body data the platform passes from the user's profile (never the email). */
export interface Profile {
  ageYears: number;
  sex: Sex;
  heightCm: number;
  weightKg: number;
  activity: ActivityLevel;
  goal: Goal;
}

/** Where a food's numbers came from: the food database, or the vision model's own estimate. */
export type NutrientSource = "database" | "estimate";

export interface FoodItem {
  name: string;
  grams: number;
  nutrients: Nutrients;
  source: NutrientSource;
}

export type MealStatus = "planned" | "logged";

export interface Meal {
  id: string;
  userId: string;
  /** Local calendar date, YYYY-MM-DD, in the user's time zone. */
  date: string;
  name: string;
  /** Position in the day's list; lower comes first. */
  position: number;
  status: MealStatus;
  /** Time the photo was logged, ISO 8601. */
  loggedAt?: string;
  /** Platform storage reference of the meal photo; the tool never keeps the image itself. */
  items: FoodItem[];
}

/** A completed action the platform turns into HP. Ids make reports idempotent. */
/** Latest progress towards today's targets; the platform keeps the newest report per id. */
export interface HpAction {
  id: string;
  type: "day_progress";
  area: "eat";
  date: string;
  /** 0 to 100: mean of each target's percent, each capped at 100. */
  progressPct: number;
}

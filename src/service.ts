import { randomUUID } from "node:crypto";
import type { FoodAi, IdeaSource, MealIdea, PhotoInput } from "./ai/foodAi.js";
import { seasonalProduce } from "./ai/seasonal.js";
import { isIsoDate, todayIn } from "./domain/dates.js";
import { type DaySummary, nextMealAim, summarizeDay } from "./domain/day.js";
import {
  buildHistory,
  type DateRange,
  type History,
  normalizeName,
  presetRange,
  type RangePreset,
  validateRange,
} from "./domain/history.js";
import { dayProgress } from "./domain/hp.js";
import { ingredientIcon } from "./domain/icons.js";
import { forGrams, scale } from "./domain/nutrients.js";
import { dailyTargets } from "./domain/targets.js";
import type { FoodItem, HpAction, Meal, Nutrients, Profile } from "./domain/types.js";
import type { FoodDatabase } from "./nutrition/foodDatabase.js";
import type { MealStore } from "./store/mealStore.js";

/** Who is calling and from where, as the platform tells us on each request. */
export interface UserContext {
  userId: string;
  profile: Profile;
  timeZone: string;
  /** ISO 3166 country code, for seasonal food. */
  country: string;
}

export const MAX_MEALS_PER_DAY = 12;
export const MAX_NAME_LENGTH = 40;
export const MAX_GRAMS = 3000;
export const DEFAULT_MEAL_NAMES = ["Breakfast", "Lunch", "Dinner"];

export interface ActionResult<T> {
  value: T;
  actions: HpAction[];
}

/** A user-facing problem: the message is safe to show as is. */
export class UserInputError extends Error {
  override readonly name = "UserInputError";
}

export class EatingService {
  constructor(
    private readonly store: MealStore,
    private readonly foods: FoodDatabase,
    private readonly ai: FoodAi,
    private readonly now: () => Date = () => new Date(),
  ) {}

  today(ctx: UserContext): string {
    return todayIn(ctx.timeZone, this.now());
  }

  /** The Today screen. A new day starts with breakfast, lunch and dinner planned. */
  async getToday(ctx: UserContext): Promise<DaySummary> {
    const date = this.today(ctx);
    let meals = await this.store.listDay(ctx.userId, date);
    if (meals.length === 0) {
      meals = DEFAULT_MEAL_NAMES.map((name, i) => this.newMeal(ctx, date, name, i));
      for (const m of meals) await this.store.put(m);
    }
    return summarizeDay(date, meals, dailyTargets(ctx.profile));
  }

  async addMeal(ctx: UserContext, rawName: string): Promise<DaySummary> {
    const name = cleanName(rawName);
    const date = this.today(ctx);
    const meals = await this.store.listDay(ctx.userId, date);
    if (meals.length >= MAX_MEALS_PER_DAY) {
      throw new UserInputError(`You can have up to ${MAX_MEALS_PER_DAY} meals a day.`);
    }
    const position = Math.max(-1, ...meals.map((m) => m.position)) + 1;
    await this.store.put(this.newMeal(ctx, date, name, position));
    return this.getToday(ctx);
  }

  async renameMeal(ctx: UserContext, mealId: string, rawName: string): Promise<DaySummary> {
    const meal = await this.mustGet(ctx, mealId);
    meal.name = cleanName(rawName);
    await this.store.put(meal);
    return this.getToday(ctx);
  }

  /** Deleting a logged meal lowers today's progress, and so its HP. */
  async deleteMeal(ctx: UserContext, mealId: string): Promise<ActionResult<DaySummary>> {
    await this.mustGet(ctx, mealId);
    await this.store.delete(ctx.userId, mealId);
    return this.withProgress(ctx);
  }

  /** Analyses a meal photo and logs the meal. The photo itself is not kept. */
  async logMealPhoto(
    ctx: UserContext,
    mealId: string,
    photo: PhotoInput,
  ): Promise<ActionResult<DaySummary>> {
    const meal = await this.mustGet(ctx, mealId);
    const analysis = await this.ai.analyzeMeal(photo);
    if (!analysis.isFood || analysis.items.length === 0) {
      throw new UserInputError("No food found in that photo. Please try another one.");
    }
    meal.items = analysis.items.map((d) => this.toFoodItem(d.name, d.grams, d.estimatePer100g));
    meal.status = "logged";
    meal.loggedAt = this.now().toISOString();
    await this.store.put(meal);
    return this.withProgress(ctx);
  }

  /** Corrects the foods and grams of a meal by hand. */
  async editItems(
    ctx: UserContext,
    mealId: string,
    items: { name: string; grams: number }[],
  ): Promise<ActionResult<DaySummary>> {
    const meal = await this.mustGet(ctx, mealId);
    if (meal.status !== "logged") throw new UserInputError("Add a photo before editing the foods.");
    const previous = new Map(meal.items.map((i) => [normalizeName(i.name), i]));
    meal.items = items.map(({ name, grams }) => {
      const cleaned = cleanFood(name);
      if (!(grams > 0 && grams <= MAX_GRAMS)) {
        throw new UserInputError(`Grams must be 1 to ${MAX_GRAMS}.`);
      }
      const known = this.foods.per100g(cleaned);
      if (known)
        return { name: cleaned, grams, nutrients: forGrams(known, grams), source: "database" };
      // Keep the model's estimate for a food it found, rescaled to the new grams.
      const old = previous.get(cleaned);
      if (old && old.grams > 0) {
        const nutrients = scale(old.nutrients, grams / old.grams);
        return { name: cleaned, grams, nutrients, source: old.source };
      }
      throw new UserInputError(
        `"${cleaned}" isn't in the food list yet. Retake the photo instead.`,
      );
    });
    await this.store.put(meal);
    return this.withProgress(ctx);
  }

  /** Today's summary plus the progress report the platform turns into HP. */
  private async withProgress(ctx: UserContext): Promise<ActionResult<DaySummary>> {
    const value = await this.getToday(ctx);
    return { value, actions: [dayProgress(value)] };
  }

  async scanKitchen(photo: PhotoInput): Promise<{ name: string; icon: string }[]> {
    const found = await this.ai.scanKitchen(photo);
    return [...new Set(found.map(cleanFood))].map((name) => ({ name, icon: ingredientIcon(name) }));
  }

  async suggestNextMeal(
    ctx: UserContext,
    source: IdeaSource,
    ingredients: string[],
  ): Promise<{ mealName: string; aim: Nutrients; ideas: MealIdea[] } | null> {
    const summary = await this.getToday(ctx);
    const next = summary.meals.find((m) => m.isNext);
    if (!next) return null;
    const aim = nextMealAim(summary);
    const month = Number(summary.date.slice(5, 7));
    const ideas = await this.ai.suggestIdeas({
      mealName: next.name,
      aim,
      source,
      ingredients: ingredients.map(cleanFood).slice(0, 40),
      seasonal: seasonalProduce(ctx.country, month),
      country: ctx.country,
    });
    return { mealName: next.name, aim, ideas };
  }

  async getHistory(
    ctx: UserContext,
    range: RangePreset | DateRange,
    topN: 5 | 10,
  ): Promise<History> {
    const today = this.today(ctx);
    const r = typeof range === "string" ? presetRange(range, today) : range;
    if (!isIsoDate(r.from) || !isIsoDate(r.to))
      throw new UserInputError("Dates must be YYYY-MM-DD.");
    try {
      validateRange(r, today);
    } catch (e) {
      throw new UserInputError((e as Error).message);
    }
    const meals = await this.store.listRange(ctx.userId, r.from, r.to);
    return buildHistory(meals, r, dailyTargets(ctx.profile), today, topN);
  }

  private toFoodItem(rawName: string, grams: number, estimate: Nutrients): FoodItem {
    const name = cleanFood(rawName);
    const g = Math.min(MAX_GRAMS, Math.max(1, Math.round(grams)));
    const known = this.foods.per100g(name);
    return known
      ? { name, grams: g, nutrients: forGrams(known, g), source: "database" }
      : { name, grams: g, nutrients: forGrams(clampEstimate(estimate), g), source: "estimate" };
  }

  private newMeal(ctx: UserContext, date: string, name: string, position: number): Meal {
    return {
      id: randomUUID(),
      userId: ctx.userId,
      date,
      name,
      position,
      status: "planned",
      items: [],
    };
  }

  private async mustGet(ctx: UserContext, mealId: string): Promise<Meal> {
    const meal = await this.store.get(ctx.userId, mealId);
    if (!meal) throw new UserInputError("That meal doesn't exist any more.");
    return meal;
  }
}

function cleanName(raw: string): string {
  const name = raw.replace(/\s+/g, " ").trim();
  if (name.length === 0) throw new UserInputError("Give the meal a name.");
  if (name.length > MAX_NAME_LENGTH) {
    throw new UserInputError(`Keep the name to ${MAX_NAME_LENGTH} characters.`);
  }
  return name;
}

function cleanFood(raw: string): string {
  const name = normalizeName(raw).slice(0, 60);
  if (name.length === 0) throw new UserInputError("A food needs a name.");
  return name;
}

/** Keeps model estimates inside physically plausible per-100 g bounds. */
function clampEstimate(e: Nutrients): Nutrients {
  const clamp = (v: number, max: number) =>
    Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : 0;
  return {
    kcal: clamp(e.kcal, 900),
    proteinG: clamp(e.proteinG, 100),
    fibreG: clamp(e.fibreG, 100),
    vitaminsPct: clamp(e.vitaminsPct, 100),
  };
}

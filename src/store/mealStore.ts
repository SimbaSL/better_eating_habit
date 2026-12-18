import type { Meal } from "../domain/types.js";

/**
 * Meal storage, always scoped to one user. A Postgres (Supabase, EU) implementation comes with
 * the platform deployment; the in-memory one serves tests and local runs.
 */
export interface MealStore {
  listDay(userId: string, date: string): Promise<Meal[]>;
  listRange(userId: string, from: string, to: string): Promise<Meal[]>;
  get(userId: string, mealId: string): Promise<Meal | undefined>;
  put(meal: Meal): Promise<void>;
  delete(userId: string, mealId: string): Promise<boolean>;
}

export class InMemoryMealStore implements MealStore {
  private readonly meals = new Map<string, Meal>();

  async listDay(userId: string, date: string): Promise<Meal[]> {
    return this.filter((m) => m.userId === userId && m.date === date);
  }

  async listRange(userId: string, from: string, to: string): Promise<Meal[]> {
    return this.filter((m) => m.userId === userId && m.date >= from && m.date <= to);
  }

  async get(userId: string, mealId: string): Promise<Meal | undefined> {
    const meal = this.meals.get(mealId);
    return meal?.userId === userId ? structuredClone(meal) : undefined;
  }

  async put(meal: Meal): Promise<void> {
    const existing = this.meals.get(meal.id);
    if (existing && existing.userId !== meal.userId)
      throw new Error("meal id belongs to another user");
    this.meals.set(meal.id, structuredClone(meal));
  }

  async delete(userId: string, mealId: string): Promise<boolean> {
    if (this.meals.get(mealId)?.userId !== userId) return false;
    return this.meals.delete(mealId);
  }

  private filter(pred: (m: Meal) => boolean): Meal[] {
    return [...this.meals.values()].filter(pred).map((m) => structuredClone(m));
  }
}

import type { FoodAi, IdeaRequest, MealAnalysis, MealIdea, PhotoInput } from "../src/ai/foodAi.js";
import type { Meal, Profile } from "../src/domain/types.js";
import { SeedFoodDatabase } from "../src/nutrition/foodDatabase.js";
import { EatingService, type UserContext } from "../src/service.js";
import { InMemoryMealStore } from "../src/store/mealStore.js";

export const PROFILE: Profile = {
  ageYears: 30,
  sex: "male",
  heightCm: 180,
  weightKg: 80,
  activity: "moderate",
  goal: "maintain",
};

export function userCtx(userId = "user-aaaa-0001"): UserContext {
  return { userId, profile: PROFILE, timeZone: "Europe/Helsinki", country: "FI" };
}

/** A FoodAi that answers from fixed data and records what it was asked. */
export class FakeFoodAi implements FoodAi {
  meal: MealAnalysis = {
    isFood: true,
    items: [
      { name: "Salmon soup", grams: 400, estimatePer100g: e(1, 1, 1, 1) },
      { name: "Rye bread", grams: 60, estimatePer100g: e(1, 1, 1, 1) },
      { name: "Mystery dip", grams: 50, estimatePer100g: e(200, 4, 2, 10) },
    ],
  };
  kitchen = ["Quark", "frozen berries", "Eggs", "eggs"];
  ideas: MealIdea[] = [
    {
      title: "Quark with berries",
      kcal: 240,
      proteinG: 20,
      fibreG: 4,
      ingredients: ["quark", "berries"],
      shoppingList: [],
      steps: ["Mix."],
    },
  ];
  lastIdeaRequest: IdeaRequest | undefined;
  photos: PhotoInput[] = [];

  async analyzeMeal(photo: PhotoInput): Promise<MealAnalysis> {
    this.photos.push(photo);
    return structuredClone(this.meal);
  }
  async scanKitchen(photo: PhotoInput): Promise<string[]> {
    this.photos.push(photo);
    return [...this.kitchen];
  }
  async suggestIdeas(request: IdeaRequest): Promise<MealIdea[]> {
    this.lastIdeaRequest = request;
    return structuredClone(this.ideas);
  }
}

function e(kcal: number, proteinG: number, fibreG: number, vitaminsPct: number) {
  return { kcal, proteinG, fibreG, vitaminsPct };
}

/** 2026-12-17 10:00 in Helsinki. */
export const NOW = new Date("2026-12-17T08:00:00Z");

export function makeService(ai = new FakeFoodAi(), now = () => NOW) {
  const store = new InMemoryMealStore();
  return { service: new EatingService(store, new SeedFoodDatabase(), ai, now), store, ai };
}

export const PHOTO: PhotoInput = { kind: "base64", data: "AAAA", mediaType: "image/jpeg" };

export function loggedMeal(partial: Partial<Meal> & Pick<Meal, "id" | "date">): Meal {
  return {
    userId: "user-aaaa-0001",
    name: "Lunch",
    position: 0,
    status: "logged",
    items: [],
    ...partial,
  };
}

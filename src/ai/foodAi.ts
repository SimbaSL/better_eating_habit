import type { Nutrients } from "../domain/types.js";

export type ImageMediaType = "image/jpeg" | "image/png" | "image/webp";

/**
 * A photo, either as a short-lived https link from the platform's storage or, for uploads from
 * the Today screen, inline base64.
 */
export type PhotoInput =
  { kind: "url"; url: string } | { kind: "base64"; data: string; mediaType: ImageMediaType };

export interface DetectedFood {
  name: string;
  grams: number;
  /** The model's own per-100 g estimate, used only when the food database has no match. */
  estimatePer100g: Nutrients;
}

export interface MealAnalysis {
  /** False when the photo shows no food; items is then empty. */
  isFood: boolean;
  items: DetectedFood[];
}

export type IdeaSource = "kitchen" | "shop";

export interface IdeaRequest {
  mealName: string;
  aim: Nutrients;
  source: IdeaSource;
  /** Foods the user has at home (kitchen mode). */
  ingredients: string[];
  /** Produce in season for the user's country and month (shop mode). */
  seasonal: string[];
  country: string;
}

export interface MealIdea {
  title: string;
  kcal: number;
  proteinG: number;
  fibreG: number;
  ingredients: string[];
  /** Foods to buy, in shop mode. */
  shoppingList: string[];
  steps: string[];
}

/** Everything the tool asks of a model. The Claude implementation is in claudeFoodAi.ts. */
export interface FoodAi {
  analyzeMeal(photo: PhotoInput): Promise<MealAnalysis>;
  scanKitchen(photo: PhotoInput): Promise<string[]>;
  suggestIdeas(request: IdeaRequest): Promise<MealIdea[]>;
}

/** The model declined or returned nothing usable. Shown to the user as a retry message. */
export class FoodAiError extends Error {
  override readonly name = "FoodAiError";
}

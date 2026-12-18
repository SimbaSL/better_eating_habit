import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import {
  type FoodAi,
  FoodAiError,
  type IdeaRequest,
  type MealAnalysis,
  type MealIdea,
  type PhotoInput,
} from "./foodAi.js";

export const DEFAULT_MODEL = "claude-opus-5-5";

const per100g = z.object({
  kcal: z.number(),
  proteinG: z.number(),
  fibreG: z.number(),
  vitaminsPct: z.number(),
});

const MealAnalysisSchema = z.object({
  isFood: z.boolean(),
  items: z.array(z.object({ name: z.string(), grams: z.number(), estimatePer100g: per100g })),
});

const KitchenSchema = z.object({ ingredients: z.array(z.string()) });

const IdeasSchema = z.object({
  ideas: z.array(
    z.object({
      title: z.string(),
      kcal: z.number(),
      proteinG: z.number(),
      fibreG: z.number(),
      ingredients: z.array(z.string()),
      shoppingList: z.array(z.string()),
      steps: z.array(z.string()),
    }),
  ),
});

const MEAL_PROMPT = `You look at a photo of a meal for a nutrition diary.
List each food you can see as a simple, common English name (for example "rye bread", "salmon soup", "cucumber"), with your best estimate of the grams on the plate.
For each food also estimate per 100 g: kcal, protein in grams, fibre in grams, and vitaminsPct, a rough 0 to 100 score of how much of an adult's daily vitamin needs 100 g covers.
Group sauces and dressings as one item. If the photo shows no food, set isFood to false and return no items.`;

const KITCHEN_PROMPT = `You look at a photo of someone's fridge, cupboard or kitchen counter.
List the foods you can clearly identify, as simple common English names, one per entry, at most 30. Skip drinks other than milk and kefir, and anything you can't identify with confidence.`;

const IDEAS_PROMPT = `You suggest three simple meal ideas for a nutrition app.
Each idea should take under 20 minutes, fit the calorie aim within about 10%, and help with protein and fibre.
Give kcal, proteinG and fibreG for the whole portion, the ingredients, and three to five short steps.
Never suggest skipping a meal or eating less than the aim.`;

/** Claude-backed implementation of {@link FoodAi}, using structured outputs. */
export class ClaudeFoodAi implements FoodAi {
  constructor(
    private readonly client: Anthropic = new Anthropic(),
    private readonly model: string = DEFAULT_MODEL,
  ) {}

  async analyzeMeal(photo: PhotoInput): Promise<MealAnalysis> {
    return this.ask(MealAnalysisSchema, MEAL_PROMPT, photo, "Analyse this meal.", "medium");
  }

  async scanKitchen(photo: PhotoInput): Promise<string[]> {
    const out = await this.ask(KitchenSchema, KITCHEN_PROMPT, photo, "What food is here?", "low");
    return out.ingredients.slice(0, 30);
  }

  async suggestIdeas(req: IdeaRequest): Promise<MealIdea[]> {
    const where =
      req.source === "kitchen"
        ? `Use mainly these foods the user has at home: ${req.ingredients.join(", ") || "(none listed)"}. Basic pantry items such as oil, salt and spices are fine. Leave shoppingList empty.`
        : `The user will shop in ${req.country}. Prefer these foods that are in season there now: ${req.seasonal.join(", ")}. Put what to buy in shoppingList.`;
    const text = `Meal: ${req.mealName}.
Aim: about ${req.aim.kcal} kcal, ${req.aim.proteinG} g protein, ${req.aim.fibreG} g fibre.
${where}`;
    const out = await this.ask(IdeasSchema, IDEAS_PROMPT, undefined, text, "low");
    return out.ideas.slice(0, 3);
  }

  private async ask<T extends z.ZodType>(
    schema: T,
    system: string,
    photo: PhotoInput | undefined,
    text: string,
    effort: "low" | "medium",
  ): Promise<z.infer<T>> {
    const content: Anthropic.Beta.BetaContentBlockParam[] = [];
    if (photo) content.push(imageBlock(photo));
    content.push({ type: "text", text });

    const response = await this.client.beta.messages.parse({
      model: this.model,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort, format: betaZodOutputFormat(schema) },
      system,
      messages: [{ role: "user", content }],
    });

    if (response.stop_reason === "refusal") {
      throw new FoodAiError("The photo couldn't be analysed. Please try another photo.");
    }
    if (response.parsed_output == null) {
      throw new FoodAiError("The answer couldn't be read. Please try again.");
    }
    return response.parsed_output;
  }
}

function imageBlock(photo: PhotoInput): Anthropic.Beta.BetaImageBlockParam {
  return photo.kind === "url"
    ? { type: "image", source: { type: "url", url: photo.url } }
    : { type: "image", source: { type: "base64", media_type: photo.mediaType, data: photo.data } };
}

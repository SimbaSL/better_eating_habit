import { describe, expect, it } from "vitest";
import { FoodAiError } from "../src/ai/foodAi.js";
import { MAX_MEALS_PER_DAY, UserInputError } from "../src/service.js";
import { FakeFoodAi, loggedMeal, makeService, PHOTO, userCtx } from "./helpers.js";

describe("EatingService", () => {
  it("starts a new day with breakfast, lunch and dinner", async () => {
    const { service } = makeService();
    const day = await service.getToday(userCtx());
    expect(day.date).toBe("2026-12-17");
    expect(day.meals.map((m) => m.name)).toEqual(["Breakfast", "Lunch", "Dinner"]);
    expect(day.meals[0]?.isNext).toBe(true);
    expect(day.kcalLeft).toBe(2760);
  });

  it("logs a photo: database numbers first, model estimates otherwise, day progress for HP", async () => {
    const { service } = makeService();
    const ctx = userCtx();
    const lunch = (await service.getToday(ctx)).meals[1];
    if (!lunch) throw new Error("no lunch");

    const { value, actions } = await service.logMealPhoto(ctx, lunch.id, PHOTO);
    const logged = value.meals.find((m) => m.id === lunch.id);
    expect(logged?.status).toBe("logged");
    // 400 g salmon soup (75/100 g) + 60 g rye bread (230/100 g) + 50 g dip estimated at 200/100 g.
    expect(logged?.nutrients.kcal).toBe(300 + 138 + 100);
    // Progress: kcal 538/2760 = 19%, protein, fibre, vitamins below target too; mean, capped.
    expect(actions).toEqual([
      {
        id: "day_progress:2026-12-17",
        type: "day_progress",
        area: "eat",
        date: "2026-12-17",
        progressPct: value.targetProgressPct,
      },
    ]);

    // Retaking the photo reports the same day id with the same progress, so HP is not doubled.
    const again = await service.logMealPhoto(ctx, lunch.id, PHOTO);
    expect(again.actions).toEqual(actions);
  });

  it("rejects photos without food", async () => {
    const ai = new FakeFoodAi();
    ai.meal = { isFood: false, items: [] };
    const { service } = makeService(ai);
    const meal = (await service.getToday(userCtx())).meals[0];
    await expect(service.logMealPhoto(userCtx(), meal?.id ?? "", PHOTO)).rejects.toThrow(
      UserInputError,
    );
  });

  it("passes model failures through as FoodAiError", async () => {
    const ai = new FakeFoodAi();
    ai.analyzeMeal = async () => {
      throw new FoodAiError("declined");
    };
    const { service } = makeService(ai);
    const meal = (await service.getToday(userCtx())).meals[0];
    await expect(service.logMealPhoto(userCtx(), meal?.id ?? "", PHOTO)).rejects.toThrow(
      FoodAiError,
    );
  });

  it("lowers today's progress again when a logged meal is deleted", async () => {
    const { service } = makeService();
    const ctx = userCtx();
    const [breakfast, lunch] = (await service.getToday(ctx)).meals;
    if (!breakfast || !lunch) throw new Error("missing meals");
    const after = await service.logMealPhoto(ctx, breakfast.id, PHOTO);
    expect(after.actions[0]?.progressPct).toBeGreaterThan(0);

    const planned = await service.deleteMeal(ctx, lunch.id);
    expect(planned.actions[0]?.progressPct).toBe(after.actions[0]?.progressPct);
    const logged = await service.deleteMeal(ctx, breakfast.id);
    expect(logged.actions).toEqual([
      {
        id: "day_progress:2026-12-17",
        type: "day_progress",
        area: "eat",
        date: "2026-12-17",
        progressPct: 0,
      },
    ]);
    expect(logged.value.meals.map((m) => m.name)).toEqual(["Dinner"]);
  });

  it("keeps users apart", async () => {
    const { service } = makeService();
    const mine = (await service.getToday(userCtx("user-aaaa-0001"))).meals[0];
    const other = userCtx("user-bbbb-0002");
    await expect(service.renameMeal(other, mine?.id ?? "", "Hack")).rejects.toThrow(UserInputError);
    await expect(service.deleteMeal(other, mine?.id ?? "")).rejects.toThrow(UserInputError);
    const theirs = await service.getToday(other);
    expect(theirs.meals.map((m) => m.id)).not.toContain(mine?.id);
  });

  it("adds, names and limits meals", async () => {
    const { service } = makeService();
    const ctx = userCtx();
    const day = await service.addMeal(ctx, "  Pre-gym   snack ");
    expect(day.meals.at(-1)?.name).toBe("Pre-gym snack");
    await expect(service.addMeal(ctx, "   ")).rejects.toThrow(UserInputError);
    await expect(service.addMeal(ctx, "x".repeat(41))).rejects.toThrow(UserInputError);
    for (let i = day.meals.length; i < MAX_MEALS_PER_DAY; i++) await service.addMeal(ctx, `M${i}`);
    await expect(service.addMeal(ctx, "One too many")).rejects.toThrow(UserInputError);
  });

  it("edits items: database foods recalculate, estimates rescale, unknown foods are refused", async () => {
    const { service } = makeService();
    const ctx = userCtx();
    const meal = (await service.getToday(ctx)).meals[0];
    if (!meal) throw new Error("no meal");
    await service.logMealPhoto(ctx, meal.id, PHOTO);

    const { value: day } = await service.editItems(ctx, meal.id, [
      { name: "Rye bread", grams: 100 },
      { name: "Mystery dip", grams: 25 },
    ]);
    expect(day.meals.find((m) => m.id === meal.id)?.nutrients.kcal).toBe(230 + 50);
    await expect(service.editItems(ctx, meal.id, [{ name: "unicorn", grams: 10 }])).rejects.toThrow(
      UserInputError,
    );
    await expect(
      service.editItems(ctx, meal.id, [{ name: "Rye bread", grams: 0 }]),
    ).rejects.toThrow(UserInputError);
  });

  it("dedupes kitchen foods and adds icons", async () => {
    const { service } = makeService();
    expect(await service.scanKitchen(PHOTO)).toEqual([
      { name: "quark", icon: "🥛" },
      { name: "frozen berries", icon: "🫐" },
      { name: "eggs", icon: "🥚" },
    ]);
  });

  it("asks for ideas for the next meal with seasonal food", async () => {
    const { service, ai } = makeService();
    const out = await service.suggestNextMeal(userCtx(), "shop", []);
    expect(out?.mealName).toBe("Breakfast");
    expect(ai.lastIdeaRequest?.seasonal).toContain("kale");
    expect(ai.lastIdeaRequest?.aim.kcal).toBe(920);
  });

  it("returns history and validates custom ranges", async () => {
    const { service, store } = makeService();
    await store.put(
      loggedMeal({
        id: "11111111-1111-4111-8111-111111111111",
        date: "2026-12-15",
        items: [
          {
            name: "egg",
            grams: 100,
            nutrients: { kcal: 140, proteinG: 12.5, fibreG: 0, vitaminsPct: 12 },
            source: "database",
          },
        ],
      }),
    );
    const h = await service.getHistory(userCtx(), "7d", 5);
    expect(h.points).toHaveLength(7);
    expect(h.topIngredients[0]?.name).toBe("egg");
    await expect(
      service.getHistory(userCtx(), { from: "2026-12-20", to: "2026-12-21" }, 5),
    ).rejects.toThrow(UserInputError);
    await expect(
      service.getHistory(userCtx(), { from: "nope", to: "2026-12-01" }, 5),
    ).rejects.toThrow(UserInputError);
  });
});

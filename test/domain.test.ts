import { describe, expect, it } from "vitest";
import { addDays, daysBetween, isIsoDate, todayIn, weekStart } from "../src/domain/dates.js";
import { nextMealAim, summarizeDay } from "../src/domain/day.js";
import {
  buildHistory,
  presetRange,
  targetMet,
  topIngredients,
  validateRange,
} from "../src/domain/history.js";
import { ingredientIcon } from "../src/domain/icons.js";
import { basalKcal, dailyTargets } from "../src/domain/targets.js";
import type { FoodItem, Meal, Nutrients } from "../src/domain/types.js";
import { loggedMeal, PROFILE } from "./helpers.js";

const N = (kcal: number, proteinG: number, fibreG = 0, vitaminsPct = 0): Nutrients => ({
  kcal,
  proteinG,
  fibreG,
  vitaminsPct,
});
const item = (name: string, nutrients: Nutrients): FoodItem => ({
  name,
  grams: 100,
  nutrients,
  source: "database",
});

describe("targets", () => {
  it("uses Mifflin-St Jeor with the activity factor", () => {
    expect(basalKcal(PROFILE)).toBe(1780);
    expect(dailyTargets(PROFILE)).toEqual({
      kcal: 2760,
      proteinG: 96,
      fibreG: 30,
      vitaminsPct: 100,
    });
  });

  it("never sets a weight-loss target below the basal rate", () => {
    const t = dailyTargets({ ...PROFILE, activity: "sedentary", goal: "lose" });
    expect(t.kcal).toBeGreaterThanOrEqual(basalKcal(PROFILE));
  });

  it("uses more protein for active people", () => {
    expect(dailyTargets({ ...PROFILE, activity: "active" }).proteinG).toBe(128);
  });

  it("rejects impossible body data", () => {
    expect(() => dailyTargets({ ...PROFILE, weightKg: 5 })).toThrow(RangeError);
  });
});

describe("dates", () => {
  it("validates and moves dates", () => {
    expect(isIsoDate("2026-02-29")).toBe(false);
    expect(isIsoDate("2028-02-29")).toBe(true);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(daysBetween("2026-12-11", "2026-12-17")).toBe(7);
    expect(weekStart("2026-12-17")).toBe("2026-12-14");
    expect(weekStart("2026-12-20")).toBe("2026-12-14");
  });

  it("takes today from the user's time zone", () => {
    const lateUtc = new Date("2026-12-17T23:30:00Z");
    expect(todayIn("Europe/Helsinki", lateUtc)).toBe("2026-12-18");
    expect(todayIn("America/New_York", lateUtc)).toBe("2026-12-17");
  });
});

describe("day summary", () => {
  const targets = N(2000, 100, 30, 100);
  const meals: Meal[] = [
    loggedMeal({ id: "b", date: "d", position: 1, items: [item("oats", N(400, 20, 6, 10))] }),
    loggedMeal({ id: "c", date: "d", position: 3, status: "planned" }),
    loggedMeal({ id: "a", date: "d", position: 2, status: "planned" }),
  ];

  it("totals logged meals and picks the next meal by list order", () => {
    const s = summarizeDay("d", meals, targets);
    expect(s.kcalLeft).toBe(1600);
    expect(s.eaten.proteinG).toBe(20);
    expect(s.nextMealId).toBe("a");
    expect(s.meals.map((m) => m.id)).toEqual(["b", "a", "c"]);
    expect(s.furthestBehind).toEqual(["vitaminsPct", "proteinG"]);
  });

  it("splits what is left over the planned meals, capped at 40% of the day", () => {
    const aim = nextMealAim(summarizeDay("d", meals, targets));
    expect(aim.kcal).toBe(800);
    expect(aim.proteinG).toBe(40);
  });

  it("has no next meal when everything is logged", () => {
    expect(summarizeDay("d", [meals[0] as Meal], targets).nextMealId).toBeNull();
  });
});

describe("history", () => {
  const targets = N(2000, 100, 30, 100);
  const day = (date: string, kcal: number, names: string[], id = date) =>
    loggedMeal({ id, date, items: names.map((n) => item(n, N(kcal / names.length, 50))) });

  it("builds presets ending today", () => {
    expect(presetRange("7d", "2026-12-17")).toEqual({ from: "2026-12-11", to: "2026-12-17" });
    expect(presetRange("1y", "2026-12-17").from).toBe("2025-12-18");
  });

  it("refuses ranges that are reversed, in the future or too long", () => {
    expect(() => validateRange({ from: "2026-12-10", to: "2026-12-01" }, "2026-12-17")).toThrow();
    expect(() => validateRange({ from: "2026-12-10", to: "2026-12-18" }, "2026-12-17")).toThrow();
    expect(() => validateRange({ from: "2024-01-01", to: "2026-12-17" }, "2026-12-17")).toThrow();
  });

  it("shows days for short ranges and marks today as partial", () => {
    const h = buildHistory(
      [day("2026-12-16", 2000, ["egg"]), day("2026-12-17", 500, ["egg"])],
      presetRange("2d", "2026-12-17"),
      targets,
      "2026-12-17",
      5,
    );
    expect(h.granularity).toBe("day");
    expect(h.points.map((p) => [p.start, p.percent.kcal, p.partial])).toEqual([
      ["2026-12-16", 100, false],
      ["2026-12-17", 25, true],
    ]);
    // Only the complete day counts towards "days on target".
    expect(h.daysMetPct.kcal).toBe(100);
  });

  it("averages weeks over logged days for long ranges", () => {
    const h = buildHistory(
      [day("2026-11-30", 2000, ["egg"]), day("2026-12-01", 1000, ["egg"])],
      { from: "2026-10-19", to: "2026-12-17" },
      targets,
      "2026-12-17",
      5,
    );
    expect(h.granularity).toBe("week");
    const week = h.points.find((p) => p.start === "2026-11-30");
    expect(week?.percent.kcal).toBe(75);
    expect(week?.mealCount).toBe(2);
  });

  it("ranks ingredients by meals, once per meal, with icons", () => {
    const top = topIngredients(
      [
        day("1", 0, ["Milk", "egg"], "m1"),
        day("2", 0, ["milk", "milk"], "m2"),
        day("3", 0, ["apple", "egg"], "m3"),
        day("4", 0, ["milk"], "m4"),
      ],
      2,
    );
    expect(top).toEqual([
      { name: "Milk", icon: "🥛", meals: 3 },
      { name: "egg", icon: "🥚", meals: 2 },
    ]);
  });

  it("judges calories as a band and the rest as a floor", () => {
    expect(targetMet("kcal", 95)).toBe(true);
    expect(targetMet("kcal", 120)).toBe(false);
    expect(targetMet("proteinG", 140)).toBe(true);
  });

  it("maps icons by keyword", () => {
    expect(ingredientIcon("Steak")).toBe("🥩");
    expect(ingredientIcon("Salmon soup")).toBe("🐟");
    expect(ingredientIcon("something odd")).toBe("🍽️");
  });
});

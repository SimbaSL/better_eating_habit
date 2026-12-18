import type { HpAction } from "./types.js";

/**
 * HP contract with the Better Human platform (see docs/ARCHITECTURE.md):
 * the tool only reports actions; the platform awards HP, applies the daily limit and keeps
 * the totals. Ids are stable, so a retried report is never counted twice.
 */
export const HP_ACTIONS_META_KEY = "betterhuman.app/actions";
export const HP_TOTALS_META_KEY = "betterhuman.app/hp";

export function mealLogged(mealId: string): HpAction {
  return { id: `meal_logged:${mealId}`, type: "meal_logged", mealId };
}

/** Sent when a logged meal is deleted, so the platform takes its HP back. */
export function mealUnlogged(mealId: string): HpAction {
  return {
    id: `meal_unlogged:${mealId}`,
    type: "meal_unlogged",
    mealId,
    reverses: `meal_logged:${mealId}`,
  };
}

/** HP totals the platform sends with each call, for the HP pill. */
export interface HpTotals {
  today: number;
  dailyLimit: number;
  week: number;
}

import type { DaySummary } from "./day.js";
import type { HpAction } from "./types.js";

/**
 * HP contract with the Better Human platform (see docs/ARCHITECTURE.md). The tool reports how
 * much of today's targets is met; the platform turns that into HP (100% = 10 HP, 70% = 7 HP,
 * at most 10 a day per area) and keeps the totals. The action id is one per user day, and the
 * platform keeps the latest report for an id, so retries never double count and deleting a
 * meal lowers the day's progress (and its HP) again.
 */
export const HP_ACTIONS_META_KEY = "betterhuman.app/actions";
export const HP_TOTALS_META_KEY = "betterhuman.app/hp";

export function dayProgress(day: DaySummary): HpAction {
  return {
    id: `day_progress:${day.date}`,
    type: "day_progress",
    area: "eat",
    date: day.date,
    progressPct: day.targetProgressPct,
  };
}

/** HP totals the platform sends with each call, for the HP pill. */
export interface HpTotals {
  today: number;
  dailyLimit: number;
  week: number;
}

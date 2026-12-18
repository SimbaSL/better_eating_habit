import { z } from "zod";
import { isValidTimeZone } from "../domain/dates.js";
import type { HpTotals } from "../domain/hp.js";
import { validateProfile } from "../domain/targets.js";
import type { Profile } from "../domain/types.js";
import type { UserContext } from "../service.js";

/**
 * Headers the Better Human platform adds when it forwards a call (see docs/ARCHITECTURE.md).
 * The platform authenticates the user; this tool only ever sees an opaque user id.
 */
export const HEADERS = {
  user: "x-better-human-user",
  profile: "x-better-human-profile",
  hp: "x-better-human-hp",
  timeZone: "x-better-human-tz",
  country: "x-better-human-country",
} as const;

const USER_ID = /^[A-Za-z0-9_-]{8,64}$/;

const ProfileSchema = z.object({
  ageYears: z.number().int(),
  sex: z.enum(["female", "male", "unspecified"]),
  heightCm: z.number(),
  weightKg: z.number(),
  activity: z.enum(["sedentary", "light", "moderate", "active", "very_active"]),
  goal: z.enum(["lose", "maintain", "gain"]),
});

const HpSchema = z.object({
  today: z.number().int().min(0),
  dailyLimit: z.number().int().min(0),
  week: z.number().int().min(0),
});

/** Used only when DEV_ALLOW_ANON is on, so the tool runs without the platform. */
export const DEV_PROFILE: Profile = {
  ageYears: 35,
  sex: "unspecified",
  heightCm: 170,
  weightKg: 70,
  activity: "moderate",
  goal: "maintain",
};

export class ContextError extends Error {
  override readonly name = "ContextError";
}

export interface RequestContext {
  user: UserContext;
  hp: HpTotals | null;
}

type HeaderGetter = (name: string) => string | undefined;

export function contextFromHeaders(get: HeaderGetter, devMode: boolean): RequestContext {
  const userId = get(HEADERS.user) ?? (devMode ? "dev-user-0001" : undefined);
  if (!userId || !USER_ID.test(userId)) throw new ContextError("missing or invalid user id");

  const profile = parseJson(get(HEADERS.profile), ProfileSchema) ?? (devMode ? DEV_PROFILE : null);
  if (!profile) throw new ContextError("missing or invalid profile");
  try {
    validateProfile(profile);
  } catch (e) {
    throw new ContextError((e as Error).message);
  }

  const tz = get(HEADERS.timeZone) ?? "Europe/Helsinki";
  if (!isValidTimeZone(tz)) throw new ContextError("invalid time zone");
  const country = (get(HEADERS.country) ?? "FI").toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) throw new ContextError("invalid country");

  return {
    user: { userId, profile, timeZone: tz, country },
    hp: parseJson(get(HEADERS.hp), HpSchema),
  };
}

function parseJson<T>(raw: string | undefined, schema: z.ZodType<T>): T | null {
  if (!raw || raw.length > 2000) return null;
  try {
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

import { z } from "zod";
import { isValidTimeZone } from "../domain/dates.js";
import type { HpTotals } from "../domain/hp.js";
import { validateProfile } from "../domain/targets.js";
import type { Profile } from "../domain/types.js";
import type { UserContext } from "../service.js";

/**
 * The platform puts the user context in each request's `params._meta` under this key, so the
 * contract does not depend on the transport (see docs/ARCHITECTURE.md). The platform
 * authenticates the user; this tool only ever sees an opaque user id, never an email.
 */
export const CONTEXT_META_KEY = "betterhuman.app/context";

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

const ContextSchema = z.object({
  userId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  profile: ProfileSchema,
  hp: HpSchema.optional(),
  timeZone: z.string().max(64).default("Europe/Helsinki"),
  country: z
    .string()
    .regex(/^[A-Za-z]{2}$/)
    .default("FI"),
});

/** Reads the user context from a request's `params._meta`. */
export function contextFromMeta(meta: unknown, devMode: boolean): RequestContext {
  const raw = (meta as Record<string, unknown> | undefined)?.[CONTEXT_META_KEY];
  if (raw === undefined && devMode) {
    return {
      user: {
        userId: "dev-user-0001",
        profile: DEV_PROFILE,
        timeZone: "Europe/Helsinki",
        country: "FI",
      },
      hp: null,
    };
  }
  const parsed = ContextSchema.safeParse(raw);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path.join(".") || "context";
    throw new ContextError(`missing or invalid ${field}`);
  }
  const { userId, profile, hp, timeZone, country } = parsed.data;
  try {
    validateProfile(profile);
  } catch (e) {
    throw new ContextError((e as Error).message);
  }
  if (!isValidTimeZone(timeZone)) throw new ContextError("invalid time zone");
  return {
    user: { userId, profile, timeZone, country: country.toUpperCase() },
    hp: hp ?? null,
  };
}

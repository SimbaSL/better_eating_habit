import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import {
  RESOURCE_MIME_TYPE,
  registerAppResource,
  registerAppTool,
} from "@modelcontextprotocol/ext-apps/server";
import { type CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { FoodAiError } from "../ai/foodAi.js";
import { HP_ACTIONS_META_KEY, HP_TOTALS_META_KEY } from "../domain/hp.js";
import { DEFAULT_ICON, ICONS } from "../domain/icons.js";
import type { HpAction } from "../domain/types.js";
import {
  type EatingService,
  MAX_GRAMS,
  MAX_NAME_LENGTH,
  type UserContext,
  UserInputError,
} from "../service.js";
import type { RequestContext } from "./context.js";
import { MEDIA_TYPES, toPhotoInput } from "./photo.js";

export const TODAY_URI = "ui://better-eating-habit/today.html";
const VERSION = "0.1.0";

export interface ServerOptions {
  /** Hosts photo links may point at; empty allows any https host (local development). */
  photoHosts: readonly string[];
  /** Logs unexpected errors; user-facing messages never include their details. */
  log: (message: string, error: unknown) => void;
}

/** Builds the widget HTML once: the ext-apps browser bundle must be inlined (iframe CSP). */
export function loadTodayHtml(widgetPath: string): string {
  const require = createRequire(import.meta.url);
  const bundle = readFileSync(
    require.resolve("@modelcontextprotocol/ext-apps/app-with-deps"),
    "utf8",
  ).replace(/export\{([^}]+)\};?\s*$/, (_m, body: string) => {
    const pairs = body.split(",").map((p) => {
      const [local, exported] = p.split(" as ").map((s) => s.trim());
      return `${exported ?? local}:${local}`;
    });
    return `globalThis.ExtApps={${pairs.join(",")}};`;
  });
  const icons = `const ICONS=${JSON.stringify(ICONS)},DEFAULT_ICON=${JSON.stringify(DEFAULT_ICON)};`;
  return readFileSync(widgetPath, "utf8")
    .replace("/*__EXT_APPS_BUNDLE__*/", () => bundle)
    .replace("/*__ICONS__*/", () => icons);
}

const mealId = z.string().uuid().describe("Meal id from open_today");
const photoShape = {
  photoUrl: z
    .string()
    .max(2048)
    .optional()
    .describe("https link to the photo in Better Human storage"),
  photoBase64: z.string().max(7_000_000).optional().describe("Inline photo, base64"),
  mediaType: z.enum(MEDIA_TYPES).optional(),
};

/**
 * One server per request: the user context in the call's _meta fixes the user for the whole
 * call, so no tool can reach another user's meals.
 */
export function buildServer(
  service: EatingService,
  ctx: RequestContext | null,
  todayHtml: string,
  options: ServerOptions,
): McpServer {
  const server = new McpServer({ name: "better-eating-habit", version: VERSION });
  // The HTTP layer only builds a context for tools/call, so handlers can rely on it.
  const user = ctx?.user as UserContext;

  const run = async (work: () => Promise<{ value: unknown; actions?: HpAction[] }>) => {
    if (!ctx) return fail("Missing user context.");
    try {
      const { value, actions = [] } = await work();
      return ok(value, actions, ctx);
    } catch (e) {
      if (e instanceof UserInputError || e instanceof FoodAiError) return fail(e.message);
      options.log("tool call failed", e);
      return fail("Something went wrong. Please try again.");
    }
  };

  registerAppTool(
    server,
    "open_today",
    {
      title: "Better Eating Habit: today",
      description:
        "Opens the Better Eating Habit Today screen: calories and protein, fibre and vitamins so far, the user's meals with the next meal, and eating history. Returns the same data as JSON.",
      annotations: { readOnlyHint: true },
      _meta: { ui: { resourceUri: TODAY_URI } },
    },
    () => run(async () => ({ value: await service.getToday(user) })),
  );

  registerAppTool(
    server,
    "add_meal",
    {
      description: "Adds a named meal to today's list, at the end.",
      inputSchema: { name: z.string().max(MAX_NAME_LENGTH * 2) },
      _meta: { ui: { resourceUri: TODAY_URI } },
    },
    ({ name }) => run(async () => ({ value: await service.addMeal(user, name) })),
  );

  registerAppTool(
    server,
    "rename_meal",
    {
      description: "Renames one of today's meals.",
      inputSchema: { mealId, name: z.string().max(MAX_NAME_LENGTH * 2) },
      annotations: { idempotentHint: true },
      _meta: { ui: { resourceUri: TODAY_URI } },
    },
    (a) => run(async () => ({ value: await service.renameMeal(user, a.mealId, a.name) })),
  );

  registerAppTool(
    server,
    "delete_meal",
    {
      description: "Deletes a meal. Today's progress, and so its HP, goes down with it.",
      inputSchema: { mealId },
      annotations: { destructiveHint: true },
      _meta: { ui: { resourceUri: TODAY_URI } },
    },
    (a) => run(() => service.deleteMeal(user, a.mealId)),
  );

  registerAppTool(
    server,
    "log_meal_photo",
    {
      description:
        "Logs a meal from a photo: finds the foods and grams, estimates calories, protein, fibre and vitamins, and marks the meal as eaten. Reports today's target progress for HP.",
      inputSchema: { mealId, ...photoShape },
      _meta: { ui: { resourceUri: TODAY_URI } },
    },
    (a) => run(() => service.logMealPhoto(user, a.mealId, toPhotoInput(a, options.photoHosts))),
  );

  registerAppTool(
    server,
    "edit_meal_items",
    {
      description: "Corrects the foods and grams of a logged meal.",
      inputSchema: {
        mealId,
        items: z
          .array(z.object({ name: z.string().max(60), grams: z.number().min(1).max(MAX_GRAMS) }))
          .min(1)
          .max(30),
      },
      annotations: { idempotentHint: true },
      _meta: { ui: { resourceUri: TODAY_URI } },
    },
    (a) => run(() => service.editItems(user, a.mealId, a.items)),
  );

  registerAppTool(
    server,
    "scan_kitchen",
    {
      description: "Finds the foods in a photo of the user's fridge, cupboard or counter.",
      inputSchema: photoShape,
      annotations: { readOnlyHint: true },
      _meta: { ui: { resourceUri: TODAY_URI, visibility: ["app"] } },
    },
    (a) =>
      run(async () => ({ value: await service.scanKitchen(toPhotoInput(a, options.photoHosts)) })),
  );

  registerAppTool(
    server,
    "suggest_next_meal",
    {
      description:
        "Suggests three ideas for the user's next meal from what is left of today's targets, either from foods at home (kitchen) or as a seasonal shopping list (shop).",
      inputSchema: {
        source: z.enum(["kitchen", "shop"]),
        ingredients: z.array(z.string().max(60)).max(40).default([]),
      },
      annotations: { readOnlyHint: true },
      _meta: { ui: { resourceUri: TODAY_URI } },
    },
    (a) =>
      run(async () => ({ value: await service.suggestNextMeal(user, a.source, a.ingredients) })),
  );

  registerAppTool(
    server,
    "get_history",
    {
      description:
        "Eating history for a range: preset 2d, 7d, 1m or 1y, or from/to dates. Gives daily (or weekly, past a month) percent of targets and the top ingredients.",
      inputSchema: {
        preset: z.enum(["2d", "7d", "1m", "1y"]).optional(),
        from: z.string().optional(),
        to: z.string().optional(),
        top: z.union([z.literal(5), z.literal(10)]).default(5),
      },
      annotations: { readOnlyHint: true },
      _meta: { ui: { resourceUri: TODAY_URI } },
    },
    (a) =>
      run(async () => {
        const range = a.from && a.to ? { from: a.from, to: a.to } : (a.preset ?? "7d");
        return { value: await service.getHistory(user, range, a.top) };
      }),
  );

  registerAppResource(server, "Better Eating Habit: today", TODAY_URI, {}, async () => ({
    contents: [{ uri: TODAY_URI, mimeType: RESOURCE_MIME_TYPE, text: todayHtml }],
  }));

  return server;
}

function ok(value: unknown, actions: HpAction[], ctx: RequestContext): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(value) }],
    _meta: {
      ...(actions.length > 0 ? { [HP_ACTIONS_META_KEY]: actions } : {}),
      ...(ctx.hp ? { [HP_TOTALS_META_KEY]: ctx.hp } : {}),
    },
  };
}

function fail(message: string): CallToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}

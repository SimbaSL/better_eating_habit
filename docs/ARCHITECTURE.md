# Architecture

```
Better Human platform ──POST /mcp (bearer + headers)──▶ http.ts ─▶ server.ts (MCP tools)
                                                                      │
                                                         service.ts (EatingService)
                                     ┌──────────────┬──────────────┼──────────────┐
                                domain/*      nutrition/      ai/ (Claude)     store/
                              (pure logic)  foodDatabase.ts  claudeFoodAi.ts  mealStore.ts
```

- `src/domain` is pure: targets (Mifflin-St Jeor), the day summary, history and HP actions.
- `src/service.ts` holds the use cases and all input limits.
- `src/ai` hides Claude behind the `FoodAi` interface (tests use a fake).
- `src/mcp` adapts the service to MCP: request context, photo input checks, tools.
- `widget/today.html` is the Today screen. It is vanilla JS and talks to the server only
  through `app.callServerTool`.

The server is stateless: each POST builds a fresh `McpServer` and transport for the
request's user. GET and DELETE on `/mcp` return 405.

## Platform headers

| Header | Content |
|---|---|
| `Authorization` | `Bearer <PLATFORM_TOKEN>`, compared in constant time. |
| `x-better-human-user` | Opaque user id, `[A-Za-z0-9_-]{8,64}`. No names or emails. |
| `x-better-human-profile` | JSON profile: age, sex, height, weight, activity, goal. |
| `x-better-human-hp` | JSON `{today, dailyLimit, week}`: the user's HP in the Eat area. |
| `x-better-human-tz` | IANA time zone (default `Europe/Helsinki`). |
| `x-better-human-country` | ISO country code for seasonal produce (default `FI`). |

The platform collects the explicit health-data consent and sends the profile only after
the user gave it. Without a valid profile the tool refuses the call.

## HP contract

The platform owns HP. This tool only reports actions and displays totals.

1. Each call carries the user's current HP (`x-better-human-hp`).
2. Tool results list actions in `_meta["betterhuman.app/actions"]`, each with a stable id
   (`meal_logged:<mealId>`), so a retried report can't be counted twice.
3. The platform awards HP (10 per action, up to the daily limit) and replies with what it
   awarded and the new totals.
4. Deleting a logged meal reports `meal_unlogged:<mealId>`, which reverses that award.
5. `_meta["betterhuman.app/hp"]` echoes the totals the tool was given, for the widget.

## Tools

| Tool | Does |
|---|---|
| `open_today` | Today's summary and meals; opens the widget. |
| `log_meal_photo` | Analyses a meal photo and logs the meal (reports `meal_logged`). |
| `add_meal`, `rename_meal`, `delete_meal` | Manage the day's named meals. |
| `edit_meal_items` | Fix foods and grams after analysis. |
| `scan_kitchen` | Lists foods seen in a fridge or cupboard photo (widget only). |
| `suggest_next_meal` | Three ideas that fit what is left of today. |
| `get_history` | Daily or weekly percent of target, days on target and top foods. |

Photos come as an https link (limited to `PHOTO_HOSTS`) or inline base64 (jpeg, png or
webp, at most 5 MB).

## Next steps

- Postgres store (Supabase) behind `MealStore`.
- Import Fineli or FoodData Central after the licence check.
- Seasonal tables for the testers' countries.
- Hook up the platform's HP award endpoint and an end-to-end test against it.

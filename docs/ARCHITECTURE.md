# Architecture

```
Better Human platform ──POST /mcp (bearer + _meta)──▶ http.ts ─▶ server.ts (MCP tools)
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

## Auth and user context

Every request carries `Authorization: Bearer <PLATFORM_TOKEN>` (compared in constant time).
OAuth 2.1 with the platform as the authorization server comes in M2.

The user context travels inside the MCP request itself, in `params._meta`, so the contract
does not depend on the transport:

```json
{
  "jsonrpc": "2.0", "id": 7, "method": "tools/call",
  "params": {
    "name": "open_today", "arguments": {},
    "_meta": {
      "betterhuman.app/context": {
        "userId": "opaque-id-from-platform",
        "profile": { "ageYears": 30, "sex": "female", "heightCm": 168, "weightKg": 62,
                     "activity": "moderate", "goal": "maintain" },
        "hp": { "today": 3, "dailyLimit": 10, "week": 21 },
        "timeZone": "Europe/Helsinki",
        "country": "FI"
      }
    }
  }
}
```

- `userId` is opaque (`[A-Za-z0-9_-]{8,64}`). No names or emails ever reach the tool.
- The platform collects the explicit health-data consent and sends the profile only after
  the user gave it. `timeZone` defaults to Europe/Helsinki and `country` to FI.
- Only `tools/call` needs the context. `initialize`, `tools/list` and `resources/read` work
  without it. A tool call without a valid context gets HTTP 400.

## HP contract

The platform owns HP. This tool reports progress and displays totals; it never stores or
computes HP.

1. Each call carries the user's current HP for the Eat area (`hp` in the context above).
2. Results that change today's meals (log, edit, delete) report today's progress in
   `_meta["betterhuman.app/actions"]`:
   `{ "id": "day_progress:2026-12-18", "type": "day_progress", "area": "eat",
   "date": "2026-12-18", "progressPct": 64 }`.
3. `progressPct` is the mean of today's four targets (calories, protein, fibre, vitamins),
   each capped at 100%. The platform turns it into HP: 100% = 10 HP, 70% = 7 HP, at most 10
   a day for the area. Eating less never earns HP.
4. The id is one per user day and the platform keeps the latest report for it, so a retry
   never counts twice and deleting a meal lowers the day's HP again.
5. `_meta["betterhuman.app/hp"]` echoes the totals the tool was given, for the widget.

## Photos

Photos live in the platform's EU storage and are deleted one day after analysis. The tool
gets a short-lived https link (or inline base64), sends it to Claude for analysis, and keeps
neither the photo nor the link.

## Tools

| Tool | Does |
|---|---|
| `open_today` | Today's summary and meals; opens the widget. |
| `log_meal_photo` | Analyses a meal photo and logs the meal (reports day progress). |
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
- Pass the platform's shared contract test (connect, list tools, open the screen, report
  and reverse progress) and open the server in MCP Inspector.

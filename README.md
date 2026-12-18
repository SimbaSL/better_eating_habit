# Better Eating Habit

An MCP app for the Better Human platform. Snap a meal, see what you still need today
(calories, protein, fibre, vitamins), and get ideas for the next meal from what is in
your kitchen or from a seasonal shopping list.

It is an MCP server (Streamable HTTP, stateless) with one interactive widget, the
**Today** screen, rendered inline by MCP Apps hosts. Hosts without MCP Apps still get
the JSON result of each tool.

## Run it

Needs Node 22.

```bash
npm ci
cp .env.example .env        # then fill in the values
npm run build && npm start  # http://127.0.0.1:3000/mcp
```

| Variable | Meaning |
|---|---|
| `PORT` | Port to listen on (default 3000). |
| `BIND_HOST` | Interface to bind (default 0.0.0.0, or 127.0.0.1 in dev mode). |
| `ALLOWED_HOSTS` | Comma-separated Host header allowlist (DNS-rebinding guard). |
| `PLATFORM_TOKEN` | Bearer token the Better Human platform sends. Required unless dev mode. |
| `ANTHROPIC_API_KEY` | Claude API key for photo analysis and meal ideas. |
| `PHOTO_HOSTS` | Comma-separated hosts photo links may point at. Empty allows any https host. |
| `DEV_ALLOW_ANON` | `1` lets requests without platform headers use a dev user. Ignored in production. |

## Develop

```bash
npm test          # vitest
npm run typecheck # tsc strict
npm run lint      # biome
```

CI runs all three plus the build on every pull request.

## How it fits the platform

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the tools, the platform headers
and the HP (human point) contract.

## Status

- The food values in `src/nutrition/foodDatabase.ts` are **approximate development seed
  data**. They will be replaced by an import of a public food database (Fineli or USDA
  FoodData Central) once the licence is checked.
- Meals are kept in memory. A Postgres store is next.
- Seasonal produce lists exist for Finland only.

Numbers are estimates. They are not medical advice.

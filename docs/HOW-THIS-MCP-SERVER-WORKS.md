# How this MCP server works

A step-by-step walk through how Better Eating Habit is built as an MCP server with an
MCP Apps screen. Read it with the code open; each step names the file.

## 1. The model: hosts, clients, servers

MCP has three roles:

- **Host**: the app the user sees. Here it is the Better Human platform (later also Claude
  or any other MCP Apps host).
- **Client**: the part of the host that speaks MCP to one server. The platform runs one
  client per tool.
- **Server**: this repo. It offers **tools** (functions the model or screen can call) and
  **resources** (read-only content, here the HTML of the Today screen).

Messages are JSON-RPC 2.0. The ones this server answers:

| Method | What it does here |
|---|---|
| `initialize` | Handshake: names, versions, capabilities. |
| `tools/list` | Lists the 9 tools with their JSON Schema inputs. |
| `tools/call` | Runs one tool and returns its result. |
| `resources/read` | Returns the Today screen HTML (`ui://better-eating-habit/today.html`). |

## 2. Transport: Streamable HTTP, stateless (`src/http.ts`)

MCP can run over stdio (local process) or **Streamable HTTP** (remote). We use HTTP so the
platform can call us over the network.

- Every message is a `POST /mcp` with a JSON-RPC body. The reply is JSON (or an SSE
  stream for long responses).
- We run **stateless**: no session id, no server memory between requests. For each POST
  we build a fresh `McpServer` plus `NodeStreamableHTTPServerTransport`, handle the one
  message, and close them. That keeps scaling and restarts trivial.
- `GET` and `DELETE /mcp` (used for server-sent streams and session teardown) return 405,
  because a stateless server has neither.
- `createMcpExpressApp` from `@modelcontextprotocol/express` gives an Express app with
  Host-header checks (DNS-rebinding protection) and a JSON body limit.

Auth sits in front: `requirePlatform` checks `Authorization: Bearer <PLATFORM_TOKEN>`
with a constant-time compare. In M2 this becomes OAuth 2.1.

## 3. Who is calling: `_meta` (`src/mcp/context.ts`)

Every MCP request may carry `params._meta`, a free-form object for metadata that is not a
tool argument. The platform puts the user context there under one namespaced key,
`betterhuman.app/context` (user id, profile, HP, time zone, country).

`contextFromMeta` validates it with zod. The HTTP layer reads it only for `tools/call`,
so `tools/list` and `resources/read` work without a user. Putting it in `_meta` instead of
HTTP headers means the same contract works over stdio or any other transport.

## 4. Tools (`src/mcp/server.ts`)

Each tool is registered with a name, a description (what the model reads to decide when to
call it), a zod input schema (turned into JSON Schema for `tools/list`), annotations
(`readOnlyHint`, `destructiveHint`, `idempotentHint`) and a handler.

```ts
registerAppTool(server, "rename_meal", {
  description: "Renames one of today's meals.",
  inputSchema: { mealId, name: z.string().max(80) },
  annotations: { idempotentHint: true },
  _meta: { ui: { resourceUri: TODAY_URI } },
}, (a) => run(async () => ({ value: await service.renameMeal(user, a.mealId, a.name) })));
```

A handler returns a `CallToolResult`:

- `content`: what the model sees. We send the data as JSON text, so hosts without a
  screen still work.
- `isError: true` with a readable message for user mistakes (`UserInputError`). Unknown
  errors are logged and replaced by a generic message, so internals never leak.
- `_meta`: extra data for the host. We put the HP report and HP totals here (step 6).

Handlers stay thin: they call `EatingService` (`src/service.ts`), which holds the rules
and talks to the store, the food database and Claude. That keeps MCP details out of the
domain code and makes the service easy to test.

## 5. The screen: MCP Apps (`widget/today.html`)

MCP Apps is the extension that lets a server ship UI.

1. The server registers a **resource** with a `ui://` URI and the MIME type
   `text/html;profile=mcp-app` (`registerAppResource`).
2. Each tool points at it with `_meta.ui.resourceUri`. When the host calls the tool, it
   loads that resource into a **sandboxed iframe** and passes the tool result in.
3. Inside the iframe, the `App` class from `@modelcontextprotocol/ext-apps` talks to the
   host over `postMessage`:
   - `app.ontoolresult` receives results;
   - `app.callServerTool({ name, arguments })` calls our tools *through the host*, so the
     host still adds auth and the user context.
4. The iframe's CSP blocks outside scripts, so `loadTodayHtml` inlines the ext-apps
   browser bundle (and the food emoji table) into the HTML once at startup.
5. A tool only the screen should use (`scan_kitchen`) sets `visibility: ["app"]`, which
   hides it from the model.

The screen builds its DOM with `textContent` only (no `innerHTML` with data), because tool
results include text from the model and the user.

## 6. HP: reporting progress, not awarding points (`src/domain/hp.ts`)

The platform owns HP. After a change to today's meals, the tool adds one action to the
result's `_meta["betterhuman.app/actions"]`:

```json
{ "id": "day_progress:2026-12-18", "type": "day_progress", "area": "eat",
  "date": "2026-12-18", "progressPct": 64 }
```

The platform keeps the latest report per id and turns `progressPct` into HP (100% = 10).
One id per day makes retries harmless and lets a deletion lower HP again. The HP totals the
platform sent in come back in `_meta["betterhuman.app/hp"]` for the HP pill.

## 7. Claude inside a tool (`src/ai/claudeFoodAi.ts`)

The tool calls the Claude API itself for photo analysis and meal ideas. It uses
structured outputs (a zod schema) so the answer parses into typed data, checks for a
refusal, and keeps numbers from the food database whenever the food is known. The model
only estimates when the database has no match.

## 8. Testing it

- `test/mcp.test.ts` starts the real HTTP app on a random port and sends JSON-RPC:
  401 without the token, `tools/list`, `resources/read`, a tool call with `_meta`, and
  the HP report.
- `test/service.test.ts` and `test/domain.test.ts` test the rules with a fake Claude.
- To poke at it by hand: run `DEV_ALLOW_ANON=1 npm run dev`, then
  `npx @modelcontextprotocol/inspector` and connect to `http://127.0.0.1:3000/mcp`
  (Streamable HTTP). You can list tools, call them and read the screen resource.

## 9. Where to go next

- MCP specification: https://modelcontextprotocol.io/specification
- MCP Apps (UI) extension: https://github.com/modelcontextprotocol/ext-apps
- TypeScript SDK: https://github.com/modelcontextprotocol/typescript-sdk

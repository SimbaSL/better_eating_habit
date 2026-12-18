import { fileURLToPath } from "node:url";
import { ClaudeFoodAi } from "./ai/claudeFoodAi.js";
import { createApp } from "./http.js";
import { loadTodayHtml } from "./mcp/server.js";
import { SeedFoodDatabase } from "./nutrition/foodDatabase.js";
import { EatingService } from "./service.js";
import { InMemoryMealStore } from "./store/mealStore.js";

const env = process.env;
const devMode = env.DEV_ALLOW_ANON === "1" && env.NODE_ENV !== "production";
const port = Number(env.PORT ?? 3000);
const bindHost = env.BIND_HOST ?? (devMode ? "127.0.0.1" : "0.0.0.0");
const list = (v: string | undefined) =>
  v
    ? v
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

const service = new EatingService(
  new InMemoryMealStore(),
  new SeedFoodDatabase(),
  new ClaudeFoodAi(),
);
const todayHtml = loadTodayHtml(fileURLToPath(new URL("../widget/today.html", import.meta.url)));

const app = createApp(service, todayHtml, {
  platformToken: env.PLATFORM_TOKEN || undefined,
  devMode,
  bindHost,
  allowedHosts:
    list(env.ALLOWED_HOSTS).length > 0 ? list(env.ALLOWED_HOSTS) : ["localhost", "127.0.0.1"],
  photoHosts: list(env.PHOTO_HOSTS),
  log: (message, error) => console.error(message, error),
});

app.listen(port, bindHost, () => {
  console.log(
    `Better Eating Habit MCP server on http://${bindHost}:${port}/mcp${devMode ? " (dev mode)" : ""}`,
  );
});

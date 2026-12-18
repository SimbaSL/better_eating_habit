import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/http.js";
import { CONTEXT_META_KEY, contextFromMeta } from "../src/mcp/context.js";
import { toPhotoInput } from "../src/mcp/photo.js";
import { loadTodayHtml, TODAY_URI } from "../src/mcp/server.js";
import { UserInputError } from "../src/service.js";
import { makeService, PROFILE } from "./helpers.js";

const TOKEN = "test-token-1234567890";
const USER = "user-aaaa-0001";

describe("photo input", () => {
  it("accepts https links from allowed hosts only", () => {
    expect(toPhotoInput({ photoUrl: "https://photos.example/a.jpg" }, ["photos.example"])).toEqual({
      kind: "url",
      url: "https://photos.example/a.jpg",
    });
    expect(() => toPhotoInput({ photoUrl: "http://photos.example/a.jpg" }, [])).toThrow(
      UserInputError,
    );
    expect(() =>
      toPhotoInput({ photoUrl: "https://evil.example/a.jpg" }, ["photos.example"]),
    ).toThrow(UserInputError);
  });

  it("checks inline photos for type, encoding and size", () => {
    expect(toPhotoInput({ photoBase64: "QUJD", mediaType: "image/png" }, []).kind).toBe("base64");
    expect(() => toPhotoInput({ photoBase64: "QUJD", mediaType: "image/gif" }, [])).toThrow();
    expect(() => toPhotoInput({ photoBase64: "<script>", mediaType: "image/png" }, [])).toThrow();
    const big = "A".repeat(7_000_000);
    expect(() => toPhotoInput({ photoBase64: big, mediaType: "image/png" }, [])).toThrow(
      /too large/,
    );
    expect(() => toPhotoInput({}, [])).toThrow(/Add a photo/);
    expect(() =>
      toPhotoInput(
        { photoUrl: "https://a.example/x", photoBase64: "QUJD", mediaType: "image/png" },
        [],
      ),
    ).toThrow(/one photo/);
  });
});

describe("request context", () => {
  const meta = (c: Record<string, unknown>) => ({ [CONTEXT_META_KEY]: c });
  const good = { userId: USER, profile: PROFILE };

  it("reads the user, profile and HP from the request's _meta", () => {
    const ctx = contextFromMeta(
      meta({ ...good, hp: { today: 3, dailyLimit: 10, week: 21 }, country: "fi" }),
      false,
    );
    expect(ctx.user.userId).toBe(USER);
    expect(ctx.user.country).toBe("FI");
    expect(ctx.user.timeZone).toBe("Europe/Helsinki");
    expect(ctx.hp).toEqual({ today: 3, dailyLimit: 10, week: 21 });
  });

  it("refuses missing or malformed data outside dev mode", () => {
    expect(() => contextFromMeta(undefined, false)).toThrow(/context/);
    expect(() => contextFromMeta(meta({ ...good, userId: "../etc" }), false)).toThrow(/userId/);
    expect(() => contextFromMeta(meta({ userId: USER, profile: {} }), false)).toThrow(/profile/);
    expect(() => contextFromMeta(meta({ ...good, timeZone: "Mars/Base" }), false)).toThrow(
      /time zone/,
    );
  });

  it("fills in a dev user and profile in dev mode", () => {
    expect(contextFromMeta(undefined, true).user.userId).toBe("dev-user-0001");
  });
});

describe("MCP over HTTP", () => {
  let base = "";
  let close = () => {};

  beforeAll(async () => {
    const { service } = makeService();
    const html = loadTodayHtml(fileURLToPath(new URL("../widget/today.html", import.meta.url)));
    const app = createApp(service, html, {
      platformToken: TOKEN,
      devMode: false,
      bindHost: "127.0.0.1",
      allowedHosts: ["127.0.0.1", "localhost"],
      photoHosts: [],
      log: () => {},
    });
    const server = app.listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    close = () => server.close();
  });
  afterAll(() => close());

  let nextId = 1;
  // What the platform adds to every tools/call it forwards.
  const withContext = (params: unknown) => ({
    ...(params as object),
    _meta: {
      [CONTEXT_META_KEY]: {
        userId: USER,
        profile: PROFILE,
        hp: { today: 3, dailyLimit: 10, week: 21 },
      },
    },
  });
  async function rpc(method: string, params: unknown, auth = `Bearer ${TOKEN}`) {
    const res = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: auth,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params: withContext(params) }),
    });
    const text = await res.text();
    const json = text.startsWith("{")
      ? JSON.parse(text)
      : JSON.parse(
          text
            .split("\n")
            .find((l) => l.startsWith("data:"))
            ?.slice(5) ?? "null",
        );
    return { status: res.status, json };
  }

  it("refuses calls without the platform token", async () => {
    const { status } = await rpc("tools/list", {}, "Bearer wrong-token-000000000");
    expect(status).toBe(401);
  });

  it("lists the tools and links them to the Today screen", async () => {
    const { status, json } = await rpc("tools/list", {});
    expect(status).toBe(200);
    const names = json.result.tools.map((t: { name: string }) => t.name);
    expect(names).toEqual(
      expect.arrayContaining(["open_today", "log_meal_photo", "delete_meal", "get_history"]),
    );
    const open = json.result.tools.find((t: { name: string }) => t.name === "open_today");
    expect(open._meta.ui.resourceUri).toBe(TODAY_URI);
  });

  it("serves the Today screen with the app bundle inlined", async () => {
    const { json } = await rpc("resources/read", { uri: TODAY_URI });
    const content = json.result.contents[0];
    expect(content.mimeType).toBe("text/html;profile=mcp-app");
    expect(content.text).toContain("globalThis.ExtApps=");
    expect(content.text).not.toContain("__EXT_APPS_BUNDLE__");
    expect(content.text).not.toContain("__ICONS__");
  });

  it("returns today's data with the HP totals, and reports HP actions", async () => {
    const today = await rpc("tools/call", { name: "open_today", arguments: {} });
    const result = today.json.result;
    expect(result._meta["betterhuman.app/hp"]).toEqual({ today: 3, dailyLimit: 10, week: 21 });
    const day = JSON.parse(result.content[0].text);
    expect(day.meals).toHaveLength(3);

    const logged = await rpc("tools/call", {
      name: "log_meal_photo",
      arguments: { mealId: day.meals[0].id, photoBase64: "QUJD", mediaType: "image/jpeg" },
    });
    const [action] = logged.json.result._meta["betterhuman.app/actions"];
    expect(action).toMatchObject({ id: `day_progress:${day.date}`, type: "day_progress" });
    expect(action.progressPct).toBeGreaterThan(0);
  });

  it("needs the user context for tool calls only", async () => {
    const post = (method: string, params: unknown) =>
      fetch(`${base}/mcp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${TOKEN}`,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
      });
    expect((await post("tools/list", {})).status).toBe(200);
    expect((await post("tools/call", { name: "open_today", arguments: {} })).status).toBe(400);
  });

  it("turns user mistakes into readable tool errors", async () => {
    const { json } = await rpc("tools/call", {
      name: "add_meal",
      arguments: { name: "   " },
    });
    expect(json.result.isError).toBe(true);
    expect(json.result.content[0].text).toBe("Give the meal a name.");
  });
});

import { timingSafeEqual } from "node:crypto";
import { createMcpExpressApp } from "@modelcontextprotocol/express";
import { NodeStreamableHTTPServerTransport } from "@modelcontextprotocol/node";
import type { Express, NextFunction, Request, Response } from "express";
import { ContextError, contextFromMeta, type RequestContext } from "./mcp/context.js";
import { buildServer, type ServerOptions } from "./mcp/server.js";
import type { EatingService } from "./service.js";

export interface HttpOptions extends ServerOptions {
  /** Shared secret the platform sends as a bearer token. Required unless devMode. */
  platformToken: string | undefined;
  /** Local development: no token needed, a fixed dev user and profile. */
  devMode: boolean;
  /** Host names the server answers to (DNS rebinding protection). */
  allowedHosts: string[];
  bindHost: string;
}

export function createApp(service: EatingService, todayHtml: string, opts: HttpOptions): Express {
  if (!opts.devMode && !opts.platformToken) {
    throw new Error("PLATFORM_TOKEN must be set (or DEV_ALLOW_ANON=1 for local development)");
  }

  const app = createMcpExpressApp({
    host: opts.bindHost,
    allowedHosts: opts.allowedHosts,
    jsonLimit: "8mb",
  });

  app.get("/healthz", (_req, res) => {
    res.json({ ok: true });
  });

  app.post("/mcp", requirePlatform(opts), async (req: Request, res: Response) => {
    // Only tool calls need the user. tools/list, resources/read and initialize work without.
    let ctx: RequestContext | null = null;
    try {
      if (req.body?.method === "tools/call") {
        ctx = contextFromMeta(req.body.params?._meta, opts.devMode);
      }
    } catch (e) {
      if (e instanceof ContextError) {
        res.status(400).json({ error: "bad_request", message: e.message });
        return;
      }
      throw e;
    }
    const server = buildServer(service, ctx, todayHtml, opts);
    const transport = new NodeStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });

  // Stateless server: no SSE stream or session to resume or delete.
  app.all("/mcp", (_req, res) => {
    res.status(405).set("Allow", "POST").json({ error: "method_not_allowed" });
  });

  return app;
}

function requirePlatform(opts: HttpOptions) {
  const expected = opts.platformToken ? Buffer.from(opts.platformToken) : undefined;
  return (req: Request, res: Response, next: NextFunction) => {
    if (!expected) {
      if (opts.devMode) return next();
      res.status(401).json({ error: "unauthorized" });
      return;
    }
    const header = req.get("authorization") ?? "";
    const given = Buffer.from(header.startsWith("Bearer ") ? header.slice(7) : "");
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      res.status(401).set("WWW-Authenticate", "Bearer").json({ error: "unauthorized" });
      return;
    }
    next();
  };
}

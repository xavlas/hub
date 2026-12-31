// HTTP server of section 6.1: node:http, POST /mcp (Streamable HTTP, stateless, JSON responses), GET /health.
// Authentication happens before anything reaches the MCP layer.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { LIMITS } from "../contract/index.ts";
import { type AppRoutes, appRoute } from "./app.ts";
import { readJsonBody } from "./body.ts";
import { keysRoute } from "./keys.ts";
import { errorData, log } from "./log.ts";
import { authenticated, sendError, sendJson } from "./respond.ts";
import { neo4jAnswers, towerRoute } from "./tower.ts";

export { readJsonBody } from "./body.ts";
export { bearerOf } from "./respond.ts";

import { buildMcpServer } from "./tools.ts";
import type { AppContext } from "./types.ts";

async function health(ctx: AppContext, res: ServerResponse): Promise<void> {
  const neo4j = await neo4jAnswers(ctx);
  let queueLength = 0;
  try {
    queueLength = ctx.submissions.queueLength();
  } catch (e) {
    log("warn", "queue length unavailable", errorData(e));
  }
  sendJson(res, neo4j ? 200 : 503, {
    ok: neo4j,
    neo4j,
    queue_length: queueLength,
    catalog: ctx.catalog.list().map((o) => o.ref),
    version: ctx.config.version,
  });
}

async function mcp(ctx: AppContext, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const principal = authenticated(ctx.principals, req, res);
  if (principal === null) return;
  const body = await readJsonBody(req, LIMITS.httpBodyBytes);
  if (!body.ok) {
    sendError(
      res,
      body.status,
      body.status === 413 ? "LIMIT_EXCEEDED" : "INVALID_ARGUMENT",
      body.message,
      body.status === 413
        ? `Keep a request under ${LIMITS.httpBodyBytes} bytes: split the items into several submission_append calls.`
        : "Send a JSON-RPC message as the request body.",
    );
    return;
  }
  const server = buildMcpServer(ctx, principal);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, body.value);
}

async function route(ctx: AppContext, routes: AppRoutes, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", "http://localhost");
  const path = url.pathname;
  if (path === "/mcp") {
    if (req.method !== "POST") {
      req.resume();
      sendError(
        res,
        405,
        "INVALID_ARGUMENT",
        `${req.method ?? "?"} is not supported on /mcp`,
        "The MCP endpoint is stateless: send every JSON-RPC message with POST.",
        { allow: "POST" },
      );
      return;
    }
    await mcp(ctx, req, res);
    return;
  }
  if (path === "/health" && (req.method === "GET" || req.method === "HEAD")) {
    await health(ctx, res);
    return;
  }
  if (await keysRoute(ctx, req, res, path)) return;
  if (await towerRoute(ctx, req, res, url)) return;
  if (await appRoute(ctx, routes, req, res, url)) return;
  req.resume();
  sendError(
    res,
    404,
    "NOT_FOUND",
    `no route for ${req.method ?? "?"} ${path}`,
    "The endpoints are POST /mcp, GET /health, /app/keys, the tower routes under /app/api/ and the frontend under /app.",
  );
}

export function createHttpServer(ctx: AppContext, routes: AppRoutes = {}): Server {
  return createServer((req, res) => {
    route(ctx, routes, req, res).catch((e: unknown) => {
      log("error", "http request failed", { path: req.url, ...errorData(e) });
      if (!res.headersSent) sendError(res, 500, "INTERNAL", "unexpected server error");
      else res.end();
    });
  });
}

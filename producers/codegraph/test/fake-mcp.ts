// A minimal MCP server over Streamable HTTP (JSON responses, stateless), on 127.0.0.1, to test the real SDK client
// and the producer's CLI without the KanopAI server. It speaks the wire protocol the M6 server speaks (DESIGN.md 6.1).
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { ErrorCode } from "@kanopai/server/contract";

export class FakeToolError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

/** Return this from a handler to send an arbitrary tools/call result. */
export class RawResult {
  readonly result: unknown;
  constructor(result: unknown) {
    this.result = result;
  }
}

export type Handler = (args: Record<string, unknown>) => unknown | Promise<unknown>;

export interface FakeMcp {
  url: string;
  healthUrl: string;
  calls: { tool: string; args: Record<string, unknown>; authorization: string | undefined }[];
  health: { status: number };
  close(): Promise<void>;
}

async function body(req: IncomingMessage): Promise<string> {
  const parts: Buffer[] = [];
  for await (const p of req) parts.push(p as Buffer);
  return Buffer.concat(parts).toString("utf8");
}

function json(res: ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(value));
}

export async function startFakeMcp(apiKey: string, tools: Record<string, Handler>): Promise<FakeMcp> {
  const calls: FakeMcp["calls"] = [];
  const health = { status: 200 };
  const server: Server = createServer(async (req, res) => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    if (path === "/health") return json(res, health.status, { ok: health.status === 200 });
    if (path !== "/mcp") return json(res, 404, { error: "not found" });
    if (req.method !== "POST") {
      res.writeHead(405, { allow: "POST" });
      return res.end();
    }
    const authorization = req.headers.authorization;
    if (authorization !== `Bearer ${apiKey}`) {
      return json(res, 401, {
        error: {
          code: "UNAUTHENTICATED",
          message: "unknown or missing API key",
          hint: "Send Authorization: Bearer <key>.",
        },
      });
    }
    const message = JSON.parse(await body(req)) as { id?: number; method: string; params?: Record<string, unknown> };
    if (message.id === undefined) {
      res.writeHead(202);
      return res.end();
    }
    const reply = (result: unknown) => json(res, 200, { jsonrpc: "2.0", id: message.id, result });
    if (message.method === "initialize") {
      return reply({
        protocolVersion: message.params?.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: "fake-kanopai", version: "0.0.0" },
      });
    }
    if (message.method !== "tools/call") {
      return json(res, 200, { jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "method not found" } });
    }
    const name = String(message.params?.name);
    const args = (message.params?.arguments ?? {}) as Record<string, unknown>;
    calls.push({ tool: name, args, authorization });
    const handler = tools[name];
    try {
      if (handler === undefined) throw new FakeToolError("NOT_FOUND", `no tool ${name}`);
      const out = await handler(args);
      if (out instanceof RawResult) return reply(out.result);
      return reply({ content: [{ type: "text", text: JSON.stringify(out) }], structuredContent: out });
    } catch (e) {
      if (!(e instanceof FakeToolError)) throw e;
      const error = { code: e.code, message: e.message, hint: `hint for ${e.code}` };
      return reply({
        isError: true,
        content: [{ type: "text", text: JSON.stringify({ error }) }],
        structuredContent: { error },
      });
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    healthUrl: `http://127.0.0.1:${port}/health`,
    calls,
    health,
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}

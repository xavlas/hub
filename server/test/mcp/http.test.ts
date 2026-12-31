import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, describe, expect, it } from "vitest";
import { LIMITS } from "../../src/contract/index.ts";
import { bearerOf } from "../../src/mcp/http.ts";
import { type AppContext, createHttpServer } from "../../src/mcp/index.ts";
import { type Call, fakeContext, IMPORTER, PERSON } from "./fakes.ts";

const servers: Server[] = [];
afterEach(async () => {
  for (const s of servers.splice(0)) {
    s.closeAllConnections();
    await new Promise((resolve) => s.close(resolve));
  }
});

async function start(ctx: AppContext): Promise<string> {
  const server = createHttpServer(ctx);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const INIT = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } },
};
const HEADERS = { "content-type": "application/json", accept: "application/json, text/event-stream" };

describe("bearerOf", () => {
  it("extracts the key of a Bearer header only", () => {
    expect(bearerOf("Bearer abc")).toBe("abc");
    expect(bearerOf("bearer  abc ")).toBe("abc");
    expect(bearerOf("Basic abc")).toBeUndefined();
    expect(bearerOf("Bearer")).toBeUndefined();
    expect(bearerOf(undefined)).toBeUndefined();
  });
});

describe("POST /mcp", () => {
  it("answers 401 before MCP without a key or with an unknown key", async () => {
    const calls: Call[] = [];
    const url = await start(fakeContext({ calls }));
    for (const auth of [undefined, "Bearer wrong", "Basic dev-operator-key"]) {
      const res = await fetch(`${url}/mcp`, {
        method: "POST",
        headers: { ...HEADERS, ...(auth === undefined ? {} : { authorization: auth }) },
        body: JSON.stringify(INIT),
      });
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toMatch(/^Bearer/);
      const body = (await res.json()) as { error: { code: string; hint: string } };
      expect(body.error.code).toBe("UNAUTHENTICATED");
      expect(body.error.hint).toMatch(/Authorization: Bearer/);
    }
    expect(calls).toEqual([]);
  });

  it("answers 413 above the body limit and 400 for a body that is not JSON", async () => {
    const url = await start(fakeContext());
    const big = await fetch(`${url}/mcp`, {
      method: "POST",
      headers: { ...HEADERS, authorization: "Bearer dev-operator-key" },
      body: "x".repeat(LIMITS.httpBodyBytes + 1),
    });
    expect(big.status).toBe(413);
    expect(((await big.json()) as { error: { code: string } }).error.code).toBe("LIMIT_EXCEEDED");
    const bad = await fetch(`${url}/mcp`, {
      method: "POST",
      headers: { ...HEADERS, authorization: "Bearer dev-operator-key" },
      body: "{not json",
    });
    expect(bad.status).toBe(400);
  });

  it("answers 405 with Allow: POST on GET and DELETE", async () => {
    const url = await start(fakeContext());
    for (const method of ["GET", "DELETE"]) {
      const res = await fetch(`${url}/mcp`, { method, headers: { authorization: "Bearer dev-operator-key" } });
      expect(res.status).toBe(405);
      expect(res.headers.get("allow")).toBe("POST");
    }
  });

  it("serves MCP statelessly to the SDK client, as the authenticated principal", async () => {
    const calls: Call[] = [];
    const url = await start(fakeContext({ calls }));
    for (const [key, principal] of [
      ["dev-operator-key", PERSON],
      ["dev-steward-key", IMPORTER],
    ] as const) {
      const client = new Client({ name: "t", version: "1" });
      await client.connect(
        new StreamableHTTPClientTransport(new URL(`${url}/mcp`), {
          requestInit: { headers: { Authorization: `Bearer ${key}` } },
        }),
      );
      const { tools } = await client.listTools();
      expect(tools).toHaveLength(32);
      const who = await client.callTool({ name: "whoami", arguments: {} });
      expect((who.structuredContent as { principal: { id: string } }).principal.id).toBe(principal.id);
      const list = await client.callTool({ name: "list_submissions", arguments: { mine: true } });
      expect(list.isError).toBeFalsy();
      await client.close();
    }
    const lists = calls.filter((c) => c.method === "list").map((c) => (c.args[1] as { id: string }).id);
    expect(lists).toEqual(["operator", "steward"]);
  });
});

describe("other routes", () => {
  it("GET /health answers 200 with the queue, catalog and version when Neo4j answers", async () => {
    const url = await start(fakeContext());
    const res = await fetch(`${url}/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      neo4j: true,
      queue_length: 2,
      catalog: ["anchors@1.0.0", "technical@1.0.0"],
      version: "0.1.0-test",
    });
  });

  it("GET /health answers 503 when Neo4j does not answer", async () => {
    const url = await start(fakeContext({ neo4jUp: false }));
    const res = await fetch(`${url}/health`);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ ok: false, neo4j: false });
  });

  it("answers 404 elsewhere", async () => {
    const url = await start(fakeContext());
    expect((await fetch(`${url}/`)).status).toBe(404);
    expect((await fetch(`${url}/mcp/extra`, { method: "POST" })).status).toBe(404);
  });
});

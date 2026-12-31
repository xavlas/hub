// The MCP client against the fake hub: typed answers, the bearer and Accept headers, the bounded limits, every
// kind of failure as a KanopaiError with its code and hint.
import { LIMITS } from "@kanopai/server/contract";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, KanopaiError, setHubOrigin } from "../src/mcp/client.ts";
import { onKeyRejected, readKey, storeKey } from "../src/mcp/key.ts";
import { FAKE_KEY, type FakeMcp, startFakeMcp } from "./fake-mcp.ts";
import { APP, task } from "./fixtures/toyapp.ts";

let hub: FakeMcp;
beforeAll(async () => {
  hub = await startFakeMcp();
});
afterAll(() => hub.close());

const connect = () => {
  setHubOrigin(hub.origin);
  storeKey(FAKE_KEY);
};

async function failure(p: Promise<unknown>): Promise<KanopaiError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof KanopaiError) return e;
    throw e;
  }
  throw new Error("the call did not fail");
}

describe("call", () => {
  it("returns the tool's structured content, typed on the contract, with the stored key", async () => {
    connect();
    const r = await call("find_anchors", { anchor_type: "application" });
    expect(r.items.map((a) => a.natural_key)).toEqual([APP, "application:sampleapp"]);
    expect(hub.calls.at(-1)).toMatchObject({
      tool: "find_anchors",
      args: { anchor_type: "application" },
      authorization: `Bearer ${FAKE_KEY}`,
    });
  });

  it("uses the key given instead of the stored one", async () => {
    setHubOrigin(hub.origin);
    const r = await call("whoami", {}, { key: FAKE_KEY });
    expect(r.principal.id).toBe("operator");
    expect(readKey()).toBeNull();
  });

  it("lowers a page size or a depth above the contract's limits", async () => {
    connect();
    await call("find_elements", { graph_id: "anchors", limit: 1000 });
    expect(hub.calls.at(-1)?.args.limit).toBe(LIMITS.pageMax);
    await call("traverse", {
      start: { id: task("check-order").id },
      classes: ["precedes"],
      direction: "out",
      depth: 9,
    });
    expect(hub.calls.at(-1)?.args.depth).toBe(4);
  });

  it("surfaces a tool error with the hub's code and hint", async () => {
    connect();
    const e = await failure(call("get_element", { ref: { id: "n-missing" } }));
    expect(e).toMatchObject({ code: "NOT_FOUND", message: 'no element {"id":"n-missing"}' });
    expect(e.hint).toMatch(/find_elements/);
  });

  it("reads the SDK's plain-text refusals (unknown tool, invalid arguments) as INVALID_ARGUMENT", async () => {
    connect();
    const e = await failure(call("no_such_tool" as "whoami", {}));
    expect(e.code).toBe("INVALID_ARGUMENT");
    expect(e.message).toMatch(/Tool no_such_tool not found/);
  });

  it("turns a refused key into UNAUTHENTICATED, clears it and wakes the key gate", async () => {
    setHubOrigin(hub.origin);
    storeKey("wrong-key");
    const rejected = vi.fn();
    const off = onKeyRejected(rejected);
    const e = await failure(call("whoami", {}));
    off();
    expect(e).toMatchObject({ code: "UNAUTHENTICATED", status: 401 });
    expect(rejected).toHaveBeenCalledOnce();
    expect(readKey()).toBeNull();
  });

  it("turns an unreachable hub into NETWORK", async () => {
    setHubOrigin("http://127.0.0.1:9");
    const e = await failure(call("whoami", {}, { key: FAKE_KEY }));
    expect(e.code).toBe("NETWORK");
  });

  it("reads an answer sent as server-sent events", async () => {
    const answer = { jsonrpc: "2.0", id: 0, result: { structuredContent: { principal: { id: "sse" } } } };
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const id = (JSON.parse(String(init?.body)) as { id: number }).id;
      return new Response(`event: message\ndata: ${JSON.stringify({ ...answer, id })}\n\n`, {
        headers: { "content-type": "text/event-stream" },
      });
    });
    try {
      const r = await call("whoami", {}, { key: FAKE_KEY });
      expect(r.principal.id).toBe("sse");
      const headers = fetchSpy.mock.calls[0]?.[1]?.headers as Record<string, string>;
      expect(headers.Accept).toBe("application/json, text/event-stream");
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

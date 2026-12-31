import { afterEach, describe, expect, it } from "vitest";
import { createClient, ToolCallError, toolErrorOf } from "../src/client.ts";
import { type FakeMcp, FakeToolError, RawResult, startFakeMcp } from "./fake-mcp.ts";

let fake: FakeMcp | null = null;
afterEach(async () => {
  await fake?.close();
  fake = null;
});

describe("createClient", () => {
  it("calls tools over Streamable HTTP with the bearer key and returns the structured result", async () => {
    fake = await startFakeMcp("k1", {
      whoami: () => ({ principal: { id: "codegraph-pilot", kind: "tool" } }),
      get_catalog: () => new RawResult({ content: [{ type: "text", text: JSON.stringify({ ontologies: [] }) }] }),
    });
    const client = await createClient(fake.url, "k1");
    try {
      const me = await client.call("whoami", {});
      expect(me.principal.id).toBe("codegraph-pilot");
      // Without structuredContent the JSON text is the result.
      expect(await client.call("get_catalog", {})).toEqual({ ontologies: [] });
    } finally {
      await client.close();
    }
    expect(fake.calls.map((c) => [c.tool, c.authorization])).toEqual([
      ["whoami", "Bearer k1"],
      ["get_catalog", "Bearer k1"],
    ]);
  });

  it("throws the ToolError of an isError result", async () => {
    fake = await startFakeMcp("k1", {
      submission_append: () => {
        throw new FakeToolError("CONFLICT", "seq 3 was appended with other content");
      },
      submission_close: () =>
        new RawResult({
          isError: true,
          content: [{ type: "text", text: "MCP error -32602: Input validation error: seq" }],
        }),
    });
    const client = await createClient(fake.url, "k1");
    try {
      const e = await client.call("submission_append", { submission_id: "s", seq: 3, items: [] }).catch((x) => x);
      expect(e).toBeInstanceOf(ToolCallError);
      expect((e as ToolCallError).code).toBe("CONFLICT");
      expect((e as ToolCallError).error).toEqual({
        code: "CONFLICT",
        message: "seq 3 was appended with other content",
        hint: "hint for CONFLICT",
      });
      expect((e as Error).message).toContain("submission_append: CONFLICT");
      const v = await client.call("submission_close", { submission_id: "s" }).catch((x) => x);
      expect((v as ToolCallError).code).toBe("INVALID_ARGUMENT");
      expect((v as ToolCallError).error.message).toContain("Input validation error");
    } finally {
      await client.close();
    }
  });

  it("turns the server's 401 into an UNAUTHENTICATED ToolCallError", async () => {
    fake = await startFakeMcp("k1", {});
    const e = await createClient(fake.url, "wrong-key").catch((x) => x);
    expect(e).toBeInstanceOf(ToolCallError);
    expect((e as ToolCallError).error).toMatchObject({
      code: "UNAUTHENTICATED",
      message: "unknown or missing API key",
    });
  });
});

describe("toolErrorOf", () => {
  it("reads structuredContent.error, then the JSON text, else falls back to INTERNAL", () => {
    const error = { code: "FORBIDDEN", message: "m", hint: "h" };
    expect(toolErrorOf({ structuredContent: { error } })).toEqual(error);
    expect(
      toolErrorOf({
        content: [{ type: "text", text: JSON.stringify({ error: { code: "NOT_FOUND", message: "x" } }) }],
      }),
    ).toEqual({
      code: "NOT_FOUND",
      message: "x",
      hint: "Check the id or natural key; find_elements and search_existing list what exists.",
    });
    expect(toolErrorOf({ content: [{ type: "text", text: "boom" }] })).toMatchObject({
      code: "INTERNAL",
      message: "boom",
    });
    expect(toolErrorOf({ structuredContent: { error: { code: "NOPE" } }, content: [] }).code).toBe("INTERNAL");
  });
});

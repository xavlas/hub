import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { z } from "zod";
import type { Principal, ToolError, ToolInputs, ToolName } from "../../src/contract/index.ts";
import { DEFAULT_HINTS, ERROR_CODES, LIMITS } from "../../src/contract/index.ts";
import { McpToolError } from "../../src/mcp/errors.ts";
import { type AppContext, buildMcpServer, TOOL_NAMES } from "../../src/mcp/index.ts";
import { setLogSink } from "../../src/mcp/log.ts";
import { INPUTS, OUTPUTS } from "../../src/mcp/schemas.ts";
import { type Call, fakeContext, PERSON, VALID_ARGS } from "./fakes.ts";

const DESIGN_ORDER = [
  // 6.4
  "describe_contract",
  "whoami",
  "get_catalog",
  "get_ontology",
  "list_graphs",
  "get_graph",
  "find_anchors",
  "anchor_neighbourhood",
  "traverse",
  "find_elements",
  "get_element",
  "get_evidence",
  "get_history",
  "list_gaps",
  "list_pending_decisions",
  "run_view",
  "get_completeness",
  "search_existing",
  "list_submissions",
  "get_submission",
  "get_submission_diff",
  "list_notifications",
  // 6.5
  "validate_delta",
  "submit",
  "submission_open",
  "submission_append",
  "submission_close",
  "withdraw_submission",
  "review_submission",
  "propose",
  "record_proposal_instruction",
  "decide_proposal",
];

let logs: string[] = [];
let restore: (line: string) => void;
beforeEach(() => {
  logs = [];
  restore = setLogSink((line) => logs.push(line));
});
afterEach(() => {
  setLogSink(restore);
});

async function connected(ctx: AppContext, principal: Principal = PERSON): Promise<Client> {
  const server = buildMcpServer(ctx, principal);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(clientSide);
  return client;
}

function errorOf(value: unknown): ToolError {
  const result = value as { content?: unknown; isError?: unknown };
  expect(result.isError).toBe(true);
  const content = result.content as { type: string; text: string }[];
  return (JSON.parse(content[0]?.text ?? "{}") as { error: ToolError }).error;
}

describe("TOOL_NAMES", () => {
  it("has exactly the 32 tools of sections 6.4 and 6.5, in that order", () => {
    expect(TOOL_NAMES).toHaveLength(32);
    expect([...TOOL_NAMES]).toEqual(DESIGN_ORDER);
    expect(new Set(TOOL_NAMES).size).toBe(32);
    expect(Object.keys(INPUTS).sort()).toEqual([...TOOL_NAMES].sort());
    expect(Object.keys(OUTPUTS).sort()).toEqual([...TOOL_NAMES].sort());
  });
});

describe("tools/list", () => {
  it("lists the 32 tools with a description, input and output schemas and annotations", async () => {
    const client = await connected(fakeContext());
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(DESIGN_ORDER);
    for (const t of tools) {
      expect(t.description?.length ?? 0, t.name).toBeGreaterThan(80);
      expect(t.title, t.name).toBeTruthy();
      expect(t.inputSchema.type, t.name).toBe("object");
      expect(t.outputSchema?.type, t.name).toBe("object");
      const readOnly = DESIGN_ORDER.indexOf(t.name) < 22 || t.name === "validate_delta";
      expect(t.annotations?.readOnlyHint, t.name).toBe(readOnly);
      expect(t.annotations?.destructiveHint, t.name).toBe(false);
      expect(t.annotations?.openWorldHint, t.name).toBe(false);
      expect(typeof t.annotations?.idempotentHint, t.name).toBe("boolean");
    }
    const traverse = tools.find((t) => t.name === "traverse");
    expect(traverse?.inputSchema.required).toEqual(expect.arrayContaining(["start", "classes", "direction", "depth"]));
    await client.close();
  });

  it("publishes open output schemas, so that additive fields never break a client", async () => {
    const client = await connected(fakeContext());
    const { tools } = await client.listTools();
    for (const t of tools) expect(t.outputSchema?.additionalProperties, t.name).not.toBe(false);
    await client.close();
  });
});

describe("every tool", () => {
  it("accepts its documented arguments and returns a result valid against its output schema", async () => {
    const calls: Call[] = [];
    const client = await connected(fakeContext({ calls }));
    await client.listTools(); // the client then validates every structuredContent against the output schema
    for (const name of TOOL_NAMES) {
      const result = await client.callTool({ name, arguments: VALID_ARGS[name] as Record<string, unknown> });
      expect(result.isError, `${name}: ${JSON.stringify(result.content)}`).toBeFalsy();
      expect(result.structuredContent, name).toBeDefined();
      const text = (result.content as { text: string }[])[0]?.text ?? "";
      expect(JSON.parse(text), name).toEqual(result.structuredContent);
      expect(OUTPUTS[name].safeParse(result.structuredContent).success, name).toBe(true);
    }
    expect(logs.filter((l) => l.includes('"error"'))).toEqual([]);
    await client.close();
  });

  it("passes the authenticated principal and the arguments to M4 and M5", async () => {
    const calls: Call[] = [];
    const client = await connected(fakeContext({ calls }));
    await client.callTool({ name: "submit", arguments: VALID_ARGS.submit as unknown as Record<string, unknown> });
    await client.callTool({ name: "list_notifications", arguments: VALID_ARGS.list_notifications });
    await client.callTool({ name: "get_submission_diff", arguments: VALID_ARGS.get_submission_diff });
    const submit = calls.find((c) => c.method === "submit");
    expect(submit?.args[0]).toEqual(PERSON);
    expect(submit?.args[1]).toEqual(VALID_ARGS.submit.header);
    expect(submit?.args[2]).toEqual(VALID_ARGS.submit.items);
    expect(calls.find((c) => c.method === "listNotifications")?.args).toEqual([VALID_ARGS.list_notifications, PERSON]);
    expect(calls.find((c) => c.method === "diffSection")?.args).toEqual([
      VALID_ARGS.get_submission_diff.submission_id,
      "impacts",
      undefined,
      500,
    ]);
    await client.close();
  });

  it("whoami returns the principal and nothing else", async () => {
    const client = await connected(fakeContext(), { ...PERSON, secret: "key" } as Principal);
    const r = await client.callTool({ name: "whoami", arguments: {} });
    expect(r.structuredContent).toEqual({ principal: PERSON });
    await client.close();
  });

  it("describe_contract serves the read-layer access of the configuration", async () => {
    const client = await connected(fakeContext());
    const r = await client.callTool({ name: "describe_contract", arguments: {} });
    const read = (r.structuredContent as { read_layer: { bolt_url: string; user: string } }).read_layer;
    expect(read).toMatchObject({ bolt_url: "bolt://localhost:7687", user: "kanopai_reader" });
    await client.close();
  });
});

describe("input schemas", () => {
  const BAD: [ToolName, Record<string, unknown>][] = [
    ["get_ontology", {}],
    ["get_ontology", { name: "technical", format: "xml" }],
    ["list_graphs", { limit: 101 }],
    ["list_graphs", { limit: 0 }],
    ["get_graph", { graphId: "technical/pilot" }],
    ["find_anchors", { anchor_type: "planet" }],
    ["anchor_neighbourhood", { anchor_id: "application:pilot", direction: "up" }],
    ["traverse", { start: { id: "n-1" }, classes: [], direction: "out", depth: 1 }],
    ["traverse", { start: { id: "n-1" }, classes: ["depends_on"], direction: "out", depth: 5 }],
    ["traverse", { start: { id: "n-1" }, classes: ["calls"], direction: "out", depth: 1 }],
    ["traverse", { start: { id: "n-1", key: "k" }, classes: ["depends_on"], direction: "out", depth: 1 }],
    ["traverse", { start: { id: "n-1" }, classes: ["depends_on"], direction: "out", depth: 1, limit: 2001 }],
    [
      "traverse",
      {
        start: { id: "n-1" },
        classes: ["depends_on"],
        direction: "out",
        depth: 1,
        graphs: Array(LIMITS.traverseGraphs + 1).fill("g"),
      },
    ],
    ["find_elements", { graph_id: "g", limit: 201 }],
    ["find_elements", { graph_id: "g", status: "unknown" }],
    ["find_elements", { graph_id: "g", attributes: { decorators: ["a"] } }],
    ["search_existing", { anchor_id: "application:pilot", types: Array(21).fill("t") }],
    ["get_element", { ref: {} }],
    ["get_element", { ref: { anchor: "" } }],
    ["get_evidence", { ref: { id: "n-1" }, limit: 501 }],
    ["get_history", { ref: { id: "n-1" }, limit: 101 }],
    ["list_gaps", { graph_id: "g", gap_reasons: ["laziness"] }],
    ["search_existing", { text: "x" }],
    ["list_submissions", { status: "done" }],
    ["get_submission_diff", { submission_id: "s", section: "everything" }],
    ["validate_delta", { header: { graph: "g", ontology: "o@1" }, items: [] }],
    ["validate_delta", { header: { graph: "g", ontology: "o@1", title: "t", replace: "graph" }, items: [] }],
    ["submit", { header: { graph: "g", ontology: "o@1", title: "t" }, items: [{ op: "create_node" }] }],
    [
      "submit",
      { header: { graph: "g", ontology: "o@1", title: "t" }, items: [{ op: "upsert_node", key: "k", type: "t" }] },
    ],
    [
      "submit",
      {
        header: { graph: "g", ontology: "o@1", title: "t" },
        items: [{ op: "upsert_node", key: "k", type: "t", evidence: [{ family: "rumour", target: { uri: "x" } }] }],
      },
    ],
    [
      "submit",
      {
        header: { graph: "g", ontology: "o@1", title: "t" },
        items: [{ op: "upsert_node", key: "k", type: "t", attributes: { m: { nested: 1 } }, evidence: [{ ref: "r" }] }],
      },
    ],
    ["submission_append", { submission_id: "s", seq: -1, items: [] }],
    ["review_submission", { submission_id: "s", decision: "maybe", comment: "" }],
    ["propose", { title: "t" }],
    ["record_proposal_instruction", { proposal: { id: "p" }, verdict: "great", summary: "s" }],
    ["decide_proposal", { proposal: { id: "p" }, outcome: "deferred", rationale: "r" }],
  ];
  it.each(BAD)("%s rejects %j", async (name, args) => {
    const calls: Call[] = [];
    const client = await connected(fakeContext({ calls }));
    const r = await client.callTool({ name, arguments: args });
    expect(r.isError).toBe(true);
    expect((r.content as { text: string }[])[0]?.text).toMatch(/Input validation error/);
    expect(calls).toEqual([]);
    await client.close();
  });

  it("keeps unknown fields of delta items for the ontology validation", () => {
    const parsed = INPUTS.submit.parse({
      header: { graph: "g", ontology: "o@1", title: "t" },
      items: [{ op: "upsert_node", key: "k", type: "t", atributes: { x: 1 }, evidence: [{ ref: "r" }] }],
    });
    expect(parsed.items[0]).toHaveProperty("atributes");
  });
});

describe("errors", () => {
  it.each(ERROR_CODES.filter((c) => c !== "INTERNAL"))("maps a thrown %s to a ToolError with a hint", async (code) => {
    const thrown = Object.assign(new Error(`failure ${code}`), { code, hint: "", details: { why: code } });
    const client = await connected(fakeContext({ read: { getGraph: () => Promise.reject(thrown) } }));
    await client.listTools();
    const r = await client.callTool({ name: "get_graph", arguments: { graph_id: "g" } });
    expect(r.structuredContent).toBeUndefined();
    expect(errorOf(r)).toEqual({ code, message: `failure ${code}`, hint: DEFAULT_HINTS[code], details: { why: code } });
    await client.close();
  });

  it("keeps the hint given by the module", async () => {
    const thrown = new McpToolError("NOT_FOUND", "no element n-1", "Use search_existing.");
    const client = await connected(fakeContext({ read: { getElement: () => Promise.reject(thrown) } }));
    const r = await client.callTool({ name: "get_element", arguments: { ref: { id: "n-1" } } });
    expect(errorOf(r)).toEqual({ code: "NOT_FOUND", message: "no element n-1", hint: "Use search_existing." });
    await client.close();
  });

  it("maps anything else to INTERNAL and logs it", async () => {
    const client = await connected(fakeContext({ read: { listGraphs: () => Promise.reject(new TypeError("boom")) } }));
    const r = await client.callTool({ name: "list_graphs", arguments: {} });
    const e = errorOf(r);
    expect(e.code).toBe("INTERNAL");
    expect(e.hint).toBe(DEFAULT_HINTS.INTERNAL);
    expect(logs.some((l) => l.includes("tool failed") && l.includes("boom"))).toBe(true);
    await client.close();
  });

  it("reports a result that does not match the output schema as INTERNAL", async () => {
    const client = await connected(fakeContext({ read: { getGraph: async () => ({ id: 3 }) } }));
    const r = await client.callTool({ name: "get_graph", arguments: { graph_id: "g" } });
    expect(errorOf(r).code).toBe("INTERNAL");
    expect(logs.some((l) => l.includes("does not match its output schema"))).toBe(true);
    await client.close();
  });

  it("answers PARTITION_REQUIRED for find_elements without graph_id", async () => {
    const calls: Call[] = [];
    const client = await connected(fakeContext({ calls }));
    const r = await client.callTool({ name: "find_elements", arguments: { type: "method" } });
    expect(errorOf(r)).toMatchObject({ code: "PARTITION_REQUIRED", hint: DEFAULT_HINTS.PARTITION_REQUIRED });
    expect(calls).toEqual([]);
    await client.close();
  });

  it("answers PARTITION_REQUIRED for list_gaps without graph_id or anchor_id, INVALID_ARGUMENT with both", async () => {
    const client = await connected(fakeContext());
    expect(errorOf(await client.callTool({ name: "list_gaps", arguments: {} })).code).toBe("PARTITION_REQUIRED");
    const both = await client.callTool({ name: "list_gaps", arguments: { graph_id: "g", anchor_id: "application:x" } });
    expect(errorOf(both).code).toBe("INVALID_ARGUMENT");
    const byAnchor = await client.callTool({ name: "list_gaps", arguments: { anchor_id: "application:x" } });
    expect(byAnchor.isError).toBeFalsy();
    await client.close();
  });

  it("answers PARTITION_REQUIRED for list_pending_decisions without graph_id or anchor_id, INVALID_ARGUMENT with both", async () => {
    const calls: Call[] = [];
    const client = await connected(fakeContext({ calls }));
    const none = await client.callTool({ name: "list_pending_decisions", arguments: {} });
    expect(errorOf(none).code).toBe("PARTITION_REQUIRED");
    const both = await client.callTool({
      name: "list_pending_decisions",
      arguments: { graph_id: "g", anchor_id: "application:x" },
    });
    expect(errorOf(both).code).toBe("INVALID_ARGUMENT");
    expect(calls).toEqual([]);
    const tooMany = await client.callTool({
      name: "list_pending_decisions",
      arguments: { anchor_id: "application:x", limit: LIMITS.pendingPageMax + 1 },
    });
    expect(tooMany.isError).toBe(true);
    const unknownNature = await client.callTool({
      name: "list_pending_decisions",
      arguments: { anchor_id: "application:x", natures: ["gossip"] },
    });
    expect(unknownNature.isError).toBe(true);
    const ok = await client.callTool({ name: "list_pending_decisions", arguments: { anchor_id: "application:x" } });
    expect(ok.isError).toBeFalsy();
    expect(calls.map((c) => c.method)).toEqual(["listPendingDecisions"]);
    await client.close();
  });

  it("lists run_view read-only and passes the view, its parameters and the page to the read API", async () => {
    const calls: Call[] = [];
    const client = await connected(fakeContext({ calls }));
    const { tools } = await client.listTools();
    const t = tools.find((x) => x.name === "run_view");
    expect(t?.annotations?.readOnlyHint).toBe(true);
    expect(Object.keys(t?.inputSchema.properties ?? {})).toEqual(["view", "draft", "parameters", "cursor", "limit"]);
    expect(Object.keys((t?.outputSchema?.properties as Record<string, unknown>) ?? {})).toEqual(
      expect.arrayContaining(["view", "columns", "rows", "truncated", "next_cursor", "elapsed_ms", "applying_graphs"]),
    );
    const tooMany = await client.callTool({
      name: "run_view",
      arguments: { view: "view:process_bpmn", limit: LIMITS.viewRows + 1 },
    });
    expect(tooMany.isError).toBe(true);
    const unknown = await client.callTool({ name: "run_view", arguments: { draft: { text: "RETURN 1" } } });
    expect(unknown.isError).toBe(true);
    expect(calls).toEqual([]);
    const args = { view: "view:process_bpmn", parameters: { graph: "process/pilot" }, limit: 10 };
    const ok = await client.callTool({ name: "run_view", arguments: args });
    expect(ok.isError).toBeFalsy();
    expect(calls).toEqual([{ method: "runView", args: [args] }]);
    await client.close();
  });

  it("lets a key that may propose to graph views try a draft, and no key that only reads", async () => {
    const args = { draft: { cypher: "RETURN 1 AS n" } };
    const calls: Call[] = [];
    const reader = await connected(fakeContext({ calls }), { ...PERSON, write: { graphs: [], anchors: [] } });
    const refused = await reader.callTool({ name: "run_view", arguments: args });
    expect(refused.isError).toBe(true);
    expect((refused.content as { text: string }[])[0]?.text).toContain("draft_right");
    expect(calls).toEqual([]);
    await reader.close();
    const proposer = await connected(fakeContext({ calls }), { ...PERSON, write: { graphs: ["*"], anchors: [] } });
    expect((await proposer.callTool({ name: "run_view", arguments: args })).isError).toBeFalsy();
    expect(calls).toEqual([{ method: "runView", args: [args] }]);
    await proposer.close();
  });

  it("lists list_pending_decisions read-only, with its input and output schemas", async () => {
    const client = await connected(fakeContext());
    const { tools } = await client.listTools();
    const t = tools.find((x) => x.name === "list_pending_decisions");
    expect(t?.annotations?.readOnlyHint).toBe(true);
    expect(Object.keys(t?.inputSchema.properties ?? {})).toEqual([
      "graph_id",
      "anchor_id",
      "natures",
      "audiences",
      "triage",
      "cursor",
      "limit",
    ]);
    expect(Object.keys((t?.outputSchema?.properties as Record<string, unknown>) ?? {})).toEqual(
      expect.arrayContaining(["items", "next_cursor", "counts", "applying_graphs"]),
    );
    await client.close();
  });

  it("answers LIMIT_EXCEEDED above the item limit, before calling M4", async () => {
    const calls: Call[] = [];
    const client = await connected(fakeContext({ calls }));
    const item = { op: "remove", ref: { id: "n-1" } };
    const items = Array(LIMITS.appendItems + 1).fill(item);
    const header = { graph: "g", ontology: "o@1", title: "t" };
    for (const [name, args] of [
      ["submit", { header, items }],
      ["validate_delta", { header, items }],
      ["submission_append", { submission_id: "s", seq: 0, items }],
    ] as const) {
      const r = await client.callTool({ name, arguments: args as unknown as Record<string, unknown> });
      expect(errorOf(r).code, name).toBe("LIMIT_EXCEEDED");
    }
    expect(calls).toEqual([]);
    await client.close();
  });

  it("refuses an approval without diff_hash", async () => {
    const calls: Call[] = [];
    const client = await connected(fakeContext({ calls }));
    const r = await client.callTool({
      name: "review_submission",
      arguments: { submission_id: "s", decision: "approve", comment: "ok" },
    });
    expect(errorOf(r).code).toBe("INVALID_ARGUMENT");
    const reject = await client.callTool({
      name: "review_submission",
      arguments: { submission_id: "s", decision: "reject", comment: "no" },
    });
    expect(reject.isError).toBeFalsy();
    expect(calls.map((c) => c.method)).toEqual(["review"]);
    await client.close();
  });
});

// Compile-time check (pnpm lint type-checks tests): what a schema accepts can be handed to M4 and M5 as the
// contract type. The other direction (documented arguments are accepted) is checked at run time with VALID_ARGS:
// loose objects carry an index signature that contract interfaces lack, which TypeScript cannot relate.
type Out<N extends ToolName> = z.output<NonNullable<(typeof INPUTS)[N]>>;
type Checked = Exclude<ToolName, "describe_contract" | "whoami" | "get_catalog" | "find_elements">;
const _parsedIsContract: { [N in Checked]: (v: Out<N>) => ToolInputs[N] } = {} as {
  [N in Checked]: (v: Out<N>) => Out<N>;
};
void _parsedIsContract;

describe("error results", () => {
  it("carry no structuredContent, because the SDK client validates it against the output schema even on errors", async () => {
    const server = new McpServer({ name: "probe", version: "1" });
    server.registerTool("probe", { outputSchema: OUTPUTS.get_graph }, async () => ({
      isError: true,
      content: [{ type: "text" as const, text: "{}" }],
      structuredContent: { error: { code: "NOT_FOUND", message: "m", hint: "h" } },
    }));
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: "test", version: "1" });
    await client.connect(clientSide);
    await client.listTools();
    await expect(client.callTool({ name: "probe", arguments: {} })).rejects.toThrow(/output schema/);
    await client.close();
  });
});

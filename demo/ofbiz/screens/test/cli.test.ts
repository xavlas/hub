// runProducer end to end on the toy fixture: parse reads the technical graph through a fake MCP server, writes the delta,
// submit sends it in chunks; exit codes follow the other producers (0, 3 pending_review, 4 input, 5 anchors).
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SubmissionStatus } from "@kanopai/server/contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runProducer } from "../src/cli.ts";
import { type FakeMcp, startFakeMcp } from "./fake-mcp.ts";
import { type HubState, hub } from "./hub.ts";
import { type Toy, toy } from "./toy.ts";

const KEY = "test-ofbiz-screens-key";

let dir: string;
let fixture: Toy;
let fake: FakeMcp | null = null;
let out: string[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ofbiz-screens-cli-"));
  fixture = toy();
  out = [];
  vi.spyOn(console, "log").mockImplementation((m: unknown) => void out.push(String(m)));
  vi.spyOn(console, "error").mockImplementation((m: unknown) => void out.push(`ERR ${String(m)}`));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fake?.close();
  fake = null;
  fixture.cleanup();
  rmSync(dir, { recursive: true, force: true });
});

async function server(
  opts: { graphs?: string[]; anchors?: string[]; final?: SubmissionStatus; siblings?: Record<string, string[]> } = {},
): Promise<HubState> {
  const { state, handlers } = hub(fixture.root, opts);
  fake = await startFakeMcp(KEY, handlers);
  return state;
}

function env(extra: Record<string, string> = {}): Record<string, string> {
  return {
    APP: "ofbiz-toy",
    CODEBASE: fixture.root,
    WORKDIR: dir,
    DELTA_FILE: join(dir, "delta.ndjson"),
    KANOPAI_MCP_URL: fake?.url ?? "http://127.0.0.1:9/mcp",
    KANOPAI_API_KEY: KEY,
    ON_BEHALF_OF: "operator",
    POLL_SECONDS: "0.01",
    ANCHOR_WAIT_SECONDS: "2",
    CHUNK_SIZE: "20",
    ...extra,
  };
}

describe("kanopai-demo-ofbiz-screens", () => {
  it("parse reads the technical graph through the MCP, writes the delta and prints its counts", async () => {
    await server();
    const code = await runProducer(["parse"], env());
    expect(out.filter((l) => l.startsWith("ERR"))).toEqual([]);
    expect(code).toBe(0);
    const lines = readFileSync(join(dir, "delta.ndjson"), "utf8").trim().split("\n");
    expect(JSON.parse(lines[0] as string).header).toMatchObject({
      graph: "web_ui/ofbiz-toy",
      ontology: "web_ui@1.2.0",
    });
    expect(lines).toHaveLength(50);
    expect(out).toContainEqual(
      "nodes: entry_point 3, template 5, unresolved_reference 11; node gaps: unresolved_target 8, unsupported_format 3",
    );
    expect(out).toContainEqual(
      expect.stringMatching(/^requests: 3; events: java 1, service 1; code_implements 2 linked/),
    );
    expect(out).toContainEqual(
      expect.stringMatching(/^code calls: 2 resolved, 4 gaps \(4 service actions, 2 scripts\); resolved 33 %$/),
    );
    expect(out).toContainEqual(expect.stringMatching(/^targets: 7 resolved \(0 by a guess\), 3 gaps/));
    const tools = new Set(fake?.calls.map((c) => c.tool));
    expect([...tools].sort()).toEqual(["get_element", "get_graph", "traverse"]);
    expect(fake?.calls.every((c) => c.authorization === `Bearer ${KEY}`)).toBe(true);
  });

  it("checks the graph of another application once, and writes the link to its template when the hub holds the node", async () => {
    fixture.cleanup();
    fixture = toy({}, true);
    const decorator = "template:framework/common/widget/CommonScreens.xml#GlobalDecorator";
    await server({ siblings: { "web_ui/ofbiz-framework": [decorator] } });
    expect(await runProducer(["parse"], env())).toBe(0);
    const items = readFileSync(join(dir, "delta.ndjson"), "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    const link = items.find((i) => i.op === "upsert_link" && i.target?.graph === "web_ui/ofbiz-framework");
    expect(link).toMatchObject({ type: "includes", target: { key: decorator, graph: "web_ui/ofbiz-framework" } });
    const calls = fake?.calls.map((c) => c.tool) ?? [];
    expect(calls.filter((t) => t === "list_graphs")).toHaveLength(1);
    expect(fake?.calls.find((c) => c.tool === "list_graphs")?.args).toMatchObject({ ontology: "web_ui" });
    expect(out).toContainEqual(expect.stringMatching(/^other applications' graphs: 1 links to a template/));
  });

  it("falls back to a gap and still exits 0 when the hub has no graph for the other application", async () => {
    fixture.cleanup();
    fixture = toy({}, true);
    await server();
    expect(await runProducer(["run"], env())).toBe(0);
    expect(out).toContainEqual(expect.stringMatching(/web_ui\/ofbiz-framework 1 \(graph not on the hub\)/));
    expect(out).toContainEqual(expect.stringMatching(/^submission s-1 applied/));
  });

  it("run submits the delta in chunks and exits 0 when it is applied", async () => {
    const state = await server();
    expect(await runProducer(["run"], env())).toBe(0);
    expect(state.headers[0]).toMatchObject({
      graph: "web_ui/ofbiz-toy",
      ontology: "web_ui@1.2.0",
      replace_scope: "graph",
    });
    expect(state.appended).toHaveLength(49);
    expect(fake?.calls.filter((c) => c.tool === "submission_append")).toHaveLength(3);
    expect(out).toContainEqual(expect.stringMatching(/^submission s-1 applied/));
  });

  it("submit sends a delta file of its own, and exits 3 when the instruction is pending review", async () => {
    const state = await server({ final: "pending_review" });
    expect(await runProducer(["parse"], env())).toBe(0);
    expect(await runProducer(["submit"], env())).toBe(3);
    expect(state.appended).toHaveLength(49);
    expect(out).toContainEqual(expect.stringContaining("review: required (breaks_elsewhere)"));
  });

  it("exits 5 when an anchor is missing, and 4 when the technical graph or the delta file is unreadable", async () => {
    await server({ anchors: ["application:ofbiz-toy"] });
    expect(await runProducer(["run"], env({ ANCHOR_WAIT_SECONDS: "0" }))).toBe(5);
    expect(out).toContainEqual(expect.stringContaining("anchors repository:ofbiz do not exist"));
    await fake?.close();
    await server({ graphs: [] });
    expect(await runProducer(["parse"], env())).toBe(4);
    expect(out).toContainEqual(expect.stringContaining("graph technical/ofbiz does not exist on the hub"));
    writeFileSync(join(dir, "bad.ndjson"), "not a header\n");
    expect(await runProducer(["submit", join(dir, "bad.ndjson")], env())).toBe(4);
    expect(await runProducer(["submit", join(dir, "missing.ndjson")], env())).toBe(4);
  });

  it("exits 4 for an application with no component, 1 for a bad configuration, and prints its usage", async () => {
    await server();
    expect(await runProducer(["parse"], env({ APP: "ofbiz-order" }))).toBe(4);
    expect(out).toContainEqual(expect.stringContaining("no component of the application ofbiz-order"));
    expect(await runProducer(["parse"], env({ APP: "" }))).toBe(1);
    expect(await runProducer(["parse"], env({ CHUNK_SIZE: "0" }))).toBe(1);
    expect(await runProducer(["parse"], env({ TECHNICAL_GRAPH: "technical" }))).toBe(1);
    expect(await runProducer(["parse"], env({ KANOPAI_API_KEY: "" }))).toBe(1);
    expect(await runProducer(["--help"], env())).toBe(0);
    expect(out.some((l) => l.startsWith("usage: kanopai-demo-ofbiz-screens"))).toBe(true);
    expect(await runProducer(["nothing"], env())).toBe(1);
    expect(await runProducer([], env())).toBe(1);
  });

  it("takes REPO and COMPONENTS and WEBAPP from the environment", async () => {
    await server({ graphs: ["technical/shop"], anchors: ["application:ofbiz-toy", "repository:shop"] });
    const code = await runProducer(["parse"], env({ REPO: "shop", COMPONENTS: "toy", WEBAPP: "toy" }));
    expect(code).toBe(0);
    const header = JSON.parse(readFileSync(join(dir, "delta.ndjson"), "utf8").split("\n")[0] as string).header;
    expect(header.scope).toEqual(["application:ofbiz-toy", "repository:shop"]);
    expect(fake?.calls.some((c) => c.tool === "get_graph" && c.args.graph_id === "technical/shop")).toBe(true);
  });
});

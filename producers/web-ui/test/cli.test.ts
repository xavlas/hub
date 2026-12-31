// runProducer end to end on the toy fixture: parse reads the technical graph through a fake MCP server, writes the
// delta, submit sends it in chunks; exit codes follow the other producers (0, 3 pending_review, 4 input, 5 anchors).
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SubmissionStatus } from "@kanopai/server/contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runProducer } from "../src/cli.ts";
import { type FakeMcp, startFakeMcp } from "./fake-mcp.ts";
import { type ToyHubState, toyHub } from "./toy-hub.ts";
import { TOY_ROOT } from "./toy-technical.ts";

const KEY = "test-web-ui-key";

let dir: string;
let fake: FakeMcp | null = null;
let out: string[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "web-ui-cli-"));
  out = [];
  vi.spyOn(console, "log").mockImplementation((m: unknown) => void out.push(String(m)));
  vi.spyOn(console, "error").mockImplementation((m: unknown) => void out.push(`ERR ${String(m)}`));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fake?.close();
  fake = null;
  rmSync(dir, { recursive: true, force: true });
});

async function server(
  opts: { graphs?: string[]; anchors?: string[]; final?: SubmissionStatus; webUiVersion?: string } = {},
): Promise<ToyHubState> {
  const { state, handlers } = toyHub(opts);
  fake = await startFakeMcp(KEY, handlers);
  return state;
}

function env(extra: Record<string, string> = {}): Record<string, string> {
  return {
    APP: "toyapp",
    CODEBASE: TOY_ROOT,
    WORKDIR: dir,
    DELTA_FILE: join(dir, "delta.ndjson"),
    KANOPAI_MCP_URL: fake?.url ?? "http://127.0.0.1:9/mcp",
    KANOPAI_API_KEY: KEY,
    ON_BEHALF_OF: "operator",
    POLL_SECONDS: "0.01",
    ANCHOR_WAIT_SECONDS: "2",
    CHUNK_SIZE: "50",
    ...extra,
  };
}

describe("kanopai-web-ui", () => {
  it("parse reads the technical graph through the MCP, writes the delta and prints its counts", async () => {
    await server();
    const code = await runProducer(["parse"], env());
    expect(out.filter((l) => l.startsWith("ERR"))).toEqual([]);
    expect(code).toBe(0);
    const lines = readFileSync(join(dir, "delta.ndjson"), "utf8").trim().split("\n");
    expect(JSON.parse(lines[0] as string).header).toMatchObject({ graph: "web_ui/toyapp", ontology: "web_ui@1.4.0" });
    expect(lines).toHaveLength(171);
    expect(out).toContainEqual(
      "nodes: entry_point 23, template 23, unresolved_reference 7; node gaps: external_dependency 1, unresolved_target 6",
    );
    expect(out).toContainEqual(
      expect.stringMatching(/^requests: 34 resolved \(7 by a guess\), 5 gaps, 2 ignored; resolved 87 %$/),
    );
    expect(out).toContainEqual(
      expect.stringMatching(/^entry points: jaxrs_route 3, servlet 3, .*soap_operation 3.*; CXF servlets 1$/),
    );
    const tools = new Set(fake?.calls.map((c) => c.tool));
    expect([...tools].sort()).toEqual(["get_graph", "traverse"]);
    expect(fake?.calls.every((c) => c.authorization === `Bearer ${KEY}`)).toBe(true);
  });

  it("run submits the delta in chunks and exits 0 when it is applied", async () => {
    const state = await server();
    expect(await runProducer(["run"], env())).toBe(0);
    expect(state.headers[0]).toMatchObject({ graph: "web_ui/toyapp", replace_scope: "graph" });
    expect(state.appended).toHaveLength(170);
    expect(fake?.calls.filter((c) => c.tool === "submission_append")).toHaveLength(4);
  });

  it("keeps the version of an existing graph: web_ui@1.0.0 gets no CXF endpoint, and the log says how to migrate", async () => {
    await server({ webUiVersion: "1.0.0" });
    expect(await runProducer(["parse"], env())).toBe(0);
    const lines = readFileSync(join(dir, "delta.ndjson"), "utf8").trim().split("\n");
    expect(JSON.parse(lines[0] as string).header).toMatchObject({ ontology: "web_ui@1.0.0" });
    expect(lines.some((l) => l.includes("jaxrs_route") || l.includes("soap_operation"))).toBe(false);
    expect(out).toContainEqual(expect.stringContaining("web_ui/toyapp is written in web_ui@1.0.0"));
    expect(out).toContainEqual(
      expect.stringMatching(/^ignored: .*jaxrs_route_needs_1_1_0 3.*soap_operation_needs_1_1_0 3/),
    );
    expect(fake?.calls.some((c) => c.tool === "get_graph" && c.args.graph_id === "web_ui/toyapp")).toBe(true);
  });

  it("an existing graph in web_ui@1.1.0 keeps it, and ONTOLOGY migrates a 1.0.0 graph (the kernel reviews the replace)", async () => {
    await server({ webUiVersion: "1.1.0" });
    expect(await runProducer(["parse"], env())).toBe(0);
    expect(readFileSync(join(dir, "delta.ndjson"), "utf8")).toContain('"ontology":"web_ui@1.1.0"');
    await fake?.close();
    await server({ webUiVersion: "1.0.0" });
    expect(await runProducer(["parse"], env({ ONTOLOGY: "web_ui@1.1.0" }))).toBe(0);
    expect(readFileSync(join(dir, "delta.ndjson"), "utf8")).toContain('"ontology":"web_ui@1.1.0"');
    expect(await runProducer(["parse"], env({ ONTOLOGY: "functional@1.0.0" }))).toBe(1);
    expect(out).toContainEqual(expect.stringContaining("ONTOLOGY=functional@1.0.0 is invalid"));
  });

  it("submit exits 3 when the submission waits for a review", async () => {
    await server({ final: "pending_review" });
    expect(await runProducer(["parse"], env())).toBe(0);
    expect(await runProducer(["submit"], env())).toBe(3);
    expect(out).toContainEqual(expect.stringContaining("review: required (breaks_elsewhere)"));
  });

  it("exits 4 when the technical graph does not exist, 5 when the anchors stay missing, 1 without APP", async () => {
    await server({ graphs: [] });
    expect(await runProducer(["parse"], env())).toBe(4);
    expect(out).toContainEqual(expect.stringContaining("graph technical/toyapp does not exist on the hub"));
    await fake?.close();
    await server({ anchors: [] });
    expect(await runProducer(["parse"], env())).toBe(0);
    expect(await runProducer(["submit"], env({ ANCHOR_WAIT_SECONDS: "0" }))).toBe(5);
    expect(await runProducer(["parse"], { ...env(), APP: "" })).toBe(1);
    expect(out).toContainEqual(expect.stringContaining("APP is required"));
    expect(await runProducer(["submit", join(dir, "missing.ndjson")], env())).toBe(4);
  });

  it("prints its usage", async () => {
    expect(await runProducer(["--help"], {})).toBe(0);
    expect(out[0]).toMatch(/^usage: kanopai-web-ui/);
    expect(await runProducer(["nope"], {})).toBe(1);
  });
});

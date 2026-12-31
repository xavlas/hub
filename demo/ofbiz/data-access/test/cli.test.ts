// runProducer end to end on the toy component: scan reads both graphs through a fake MCP server and writes the delta,
// submit sends it; exit codes follow the other producers (0 applied, 3 pending_review, 4 input, 5 anchors).
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DeltaItem, SubmissionHeader, SubmissionStatus } from "@kanopai/server/contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type FakeMcp, FakeToolError, startFakeMcp } from "../../../../producers/data-access/test/fake-mcp.ts";
import { diff, summary } from "../../../../producers/data-access/test/summaries.ts";
import { runProducer } from "../src/cli.ts";
import { TOY_EXCLUDE, TOY_ROOT, toyDatabaseNodes, toyTechnicalFiles } from "./fakes.ts";

const KEY = "dev-demo-key";

let dir: string;
let fake: FakeMcp | null = null;
let out: string[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ofbiz-da-cli-"));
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

interface State {
  headers: SubmissionHeader[];
  appended: DeltaItem[];
}

async function server(opts: { graphs?: string[]; anchors?: string[]; final?: SubmissionStatus } = {}): Promise<State> {
  const graphs = new Set(opts.graphs ?? ["technical/ofbiz", "database/ofbiz"]);
  const anchors = new Set(opts.anchors ?? ["application:ofbiz", "repository:ofbiz"]);
  const files = toyTechnicalFiles();
  const state: State = { headers: [], appended: [] };
  const final = opts.final ?? "applied";
  const element = (key: string, type: string, attributes: Record<string, unknown> = {}) => ({
    natural_key: key,
    type,
    kind: "node",
    status: "asserted",
    attributes,
    retired: false,
  });
  fake = await startFakeMcp(KEY, {
    get_graph: (a) => {
      if (!graphs.has(a.graph_id as string)) throw new FakeToolError("NOT_FOUND", `no graph ${a.graph_id}`);
      return { id: a.graph_id, state: "active" };
    },
    find_elements: (a) => ({
      items: toyDatabaseNodes()
        .filter((n) => a.graph_id === n.graph && n.type === a.type)
        .map((n) => element(n.key, n.type)),
      next_cursor: null,
      applying_graphs: [],
    }),
    get_element: (a) => {
      const ref = a.ref as { key?: string; anchor?: string };
      if (ref.anchor) {
        if (!anchors.has(ref.anchor)) throw new FakeToolError("NOT_FOUND", `no anchor ${ref.anchor}`);
        return { natural_key: ref.anchor, retired: false };
      }
      const key = ref.key as string;
      if (key.startsWith("file:") && files[key.slice("file:".length)]) return element(key, "file");
      throw new FakeToolError("NOT_FOUND", `no node ${key}`);
    },
    traverse: (a) => {
      const key = (a.start as { key: string }).key;
      const f = files[key.slice("file:".length)];
      if (!f) throw new FakeToolError("NOT_FOUND", `no node ${key}`);
      return {
        start: element(key, "file"),
        nodes: f.symbols.map((s) =>
          element(s.key, s.type, {
            name: s.name,
            qualified_name: s.qualifiedName,
            start_line: s.startLine,
            end_line: s.endLine,
          }),
        ),
        links: [],
        frontier: [],
        truncated: false,
        applying_graphs: [],
      };
    },
    find_anchors: (a) => ({
      items: [...anchors]
        .filter((x) => x.startsWith(`${a.anchor_type}:`))
        .map((natural_key) => ({ natural_key, retired: false })),
      next_cursor: null,
      applying_graphs: [],
    }),
    submission_open: (a) => {
      state.headers.push(a.header as SubmissionHeader);
      return {
        submission_id: "s-1",
        limits: { append_items: 5000, append_bytes: 8 * 1024 * 1024, submission_items: 2_000_000 },
      };
    },
    submission_append: (a) => {
      const items = a.items as DeltaItem[];
      state.appended.push(...items);
      return {
        seq: a.seq,
        accepted: items.length,
        total_items: state.appended.length,
        errors: [],
        error_count: 0,
        warnings: [],
        warning_count: 0,
      };
    },
    submission_close: () => summary("instructing", { item_count: state.appended.length }),
    get_submission: () => ({
      ...summary(final, {
        graph_id: "data_access/ofbiz",
        item_count: state.appended.length,
        graph_version_after: final === "applied" ? 1 : null,
      }),
      diff: diff(),
    }),
  });
  return state;
}

function env(extra: Record<string, string> = {}): Record<string, string> {
  return {
    CODEBASE: TOY_ROOT,
    EXCLUDE_DIRS: TOY_EXCLUDE.join(","),
    WORKDIR: dir,
    DELTA_FILE: join(dir, "out", "delta.ndjson"),
    KANOPAI_MCP_URL: fake?.url ?? "http://127.0.0.1:9/mcp",
    KANOPAI_API_KEY: KEY,
    ON_BEHALF_OF: "operator",
    POLL_SECONDS: "0.01",
    ANCHOR_WAIT_SECONDS: "2",
    CHUNK_SIZE: "3",
    ...extra,
  };
}

const deltaLines = () =>
  readFileSync(join(dir, "out", "delta.ndjson"), "utf8")
    .trim()
    .split("\n");

describe("scan", () => {
  it("reads both graphs with the key, writes the delta and prints the counts, and submits nothing", async () => {
    const state = await server();
    expect(await runProducer(["scan"], env())).toBe(0);
    const lines = deltaLines();
    expect((JSON.parse(lines[0] as string) as { header: SubmissionHeader }).header).toMatchObject({
      graph: "data_access/ofbiz",
      ontology: "data_access@1.3.0",
      scope: ["application:ofbiz", "repository:ofbiz"],
    });
    expect(lines).toHaveLength(1 + 7);
    expect(state.headers).toEqual([]);
    expect(fake?.calls.every((c) => c.authorization === `Bearer ${KEY}`)).toBe(true);
    expect(
      out.some((l) => l.startsWith("accesses read by form and usage: EntityQuery.from read 2, findList read 1")),
    ).toBe(true);
    expect(out.some((l) => l.startsWith("links by usage: read 4, write 1"))).toBe(true);
    expect(out.some((l) => l.includes("not written (no technical node for the XML file): none"))).toBe(true);
  });

  it("accepts parse as an alias, and a delta file argument", async () => {
    await server();
    expect(await runProducer(["parse", join(dir, "elsewhere.ndjson")], env())).toBe(0);
    expect(readFileSync(join(dir, "elsewhere.ndjson"), "utf8").split("\n")[0]).toContain('"data_access/ofbiz"');
  });

  it("exits 4 when a graph does not exist on the hub", async () => {
    await server({ graphs: ["technical/ofbiz"] });
    expect(await runProducer(["scan"], env())).toBe(4);
    expect(out.join("\n")).toMatch(/graph database\/ofbiz does not exist on the hub/);
  });

  it("needs an API key", async () => {
    await server();
    expect(await runProducer(["scan"], env({ KANOPAI_API_KEY: "" }))).toBe(1);
    expect(out.join("\n")).toMatch(/KANOPAI_API_KEY is required/);
  });
});

describe("run", () => {
  it("scans then submits the delta in chunks, as data_access/ofbiz", async () => {
    const state = await server();
    expect(await runProducer(["run"], env())).toBe(0);
    expect(state.headers).toHaveLength(1);
    expect(state.headers[0]).toMatchObject({ graph: "data_access/ofbiz", replace_scope: "graph" });
    expect(state.appended).toHaveLength(7);
    expect(fake?.calls.filter((c) => c.tool === "submission_append")).toHaveLength(3);
    expect(out.some((l) => /^submission s-1 applied \(graph data_access\/ofbiz version 1\)/.test(l))).toBe(true);
  });

  it("exits 3 when the submission waits for a review", async () => {
    await server({ final: "pending_review" });
    expect(await runProducer(["run"], env())).toBe(3);
  });

  it("exits 5 when an anchor is missing", async () => {
    await server({ anchors: ["application:ofbiz"] });
    expect(await runProducer(["run"], env({ ANCHOR_WAIT_SECONDS: "0" }))).toBe(5);
    expect(out.join("\n")).toMatch(/anchors repository:ofbiz do not exist/);
  });

  it("exits 4 when the delta file to submit does not exist", async () => {
    await server();
    expect(await runProducer(["submit", join(dir, "missing.ndjson")], env())).toBe(4);
  });
});

describe("usage", () => {
  it("prints the usage for help and fails on an unknown command", async () => {
    expect(await runProducer(["--help"], {})).toBe(0);
    expect(out.join("\n")).toMatch(/usage: kanopai-demo-ofbiz-data-access/);
    expect(await runProducer(["frobnicate"], {})).toBe(1);
  });
});

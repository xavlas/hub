// runProducer end to end on the fixtures: scan reads the technical graph and the earlier run through a fake MCP server
// (paged find_elements), writes the delta, submit sends it; exit codes follow the other producers.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DeltaItem, SubmissionHeader, SubmissionStatus } from "@kanopai/server/contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runProducer } from "../src/cli.ts";
import { type FakeMcp, FakeToolError, startFakeMcp } from "./fake-mcp.ts";
import { CODEBASE, TECH_NODES } from "./fixture.ts";
import { diff, summary } from "./summaries.ts";

const KEY = "dev-scan-key";
const PAGE = 3;

let work: string;
let fake: FakeMcp | null = null;
let out: string[];

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), "kanopai-descriptors-cli-"));
  out = [];
  vi.spyOn(console, "log").mockImplementation((m: unknown) => void out.push(String(m)));
  vi.spyOn(console, "error").mockImplementation((m: unknown) => void out.push(`ERR ${String(m)}`));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fake?.close();
  fake = null;
  rmSync(work, { recursive: true, force: true });
});

interface State {
  headers: SubmissionHeader[];
  appended: DeltaItem[];
}

function element(n: (typeof TECH_NODES)[number]) {
  return {
    id: `n-${n.key}`,
    graph_id: "technical/pilot",
    natural_key: n.key,
    type: n.type,
    label: n.type === "file" ? n.file : n.name,
    status: "asserted",
    attributes:
      n.type === "file"
        ? { path: n.file }
        : { file_path: n.file, qualified_name: n.name, name: n.name.replace(/^.*::/, "") },
    retired: false,
  };
}

/** A find_elements page of PAGE items, so that the producer has to follow next_cursor. */
function paged(list: unknown[], cursor: unknown) {
  const from = typeof cursor === "string" ? Number(cursor) : 0;
  const next = from + PAGE < list.length ? String(from + PAGE) : null;
  return { items: list.slice(from, from + PAGE), next_cursor: next, applying_graphs: [] };
}

async function server(opts: { dataAccessVersion?: string; final?: SubmissionStatus; noDataAccess?: boolean } = {}) {
  const state: State = { headers: [], appended: [] };
  const final = opts.final ?? "applied";
  fake = await startFakeMcp(KEY, {
    get_graph: (a) => {
      if (a.graph_id === "technical/pilot")
        return { id: a.graph_id, ontology: "technical", ontology_version: "1.0.0", version: 10, state: "active" };
      if (a.graph_id === "data_access/pilot" && !opts.noDataAccess)
        return {
          id: a.graph_id,
          ontology: "data_access",
          ontology_version: opts.dataAccessVersion ?? "1.2.0",
          version: 5,
          state: "active",
        };
      throw new FakeToolError("NOT_FOUND", `no graph ${a.graph_id}`);
    },
    find_elements: (a) => {
      if (a.graph_id === "data_access/pilot") {
        // An earlier run wrote a descriptor that is no longer read.
        if (a.kind === "node" && a.type === "descriptor")
          return paged([{ natural_key: "file:JSON/Gone.json", type: "descriptor", retired: false }], a.cursor);
        return paged([], a.cursor);
      }
      const prefix = typeof a.natural_key_prefix === "string" ? a.natural_key_prefix : "";
      const list = TECH_NODES.filter((n) => n.type === a.type && n.key.startsWith(prefix)).map(element);
      return paged(list, a.cursor);
    },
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
      ...summary(final, { item_count: state.appended.length, graph_version_after: final === "applied" ? 6 : null }),
      diff: diff(),
    }),
  });
  return state;
}

function env(extra: Record<string, string> = {}): Record<string, string> {
  return {
    CODEBASE,
    WORKDIR: work,
    DELTA_FILE: join(work, "delta.ndjson"),
    KANOPAI_MCP_URL: fake?.url ?? "http://127.0.0.1:9/mcp",
    KANOPAI_API_KEY: KEY,
    ON_BEHALF_OF: "operator",
    POLL_SECONDS: "0.01",
    WAIT_SECONDS: "2",
    CHUNK_SIZE: "7",
    ...extra,
  };
}

function delta(): { header: SubmissionHeader; items: DeltaItem[] } {
  const lines = readFileSync(join(work, "delta.ndjson"), "utf8").trim().split("\n");
  return {
    header: (JSON.parse(lines[0] as string) as { header: SubmissionHeader }).header,
    items: lines.slice(1).map((l) => JSON.parse(l) as DeltaItem),
  };
}

describe("kanopai-descriptors scan", () => {
  it("resolves both ends through paged reads, writes the delta and prints the counts", async () => {
    await server();
    expect(await runProducer(["scan"], env())).toBe(0);
    const { header, items } = delta();
    expect(header).toMatchObject({ graph: "data_access/pilot", ontology: "data_access@1.2.0" });
    expect(items.filter((i) => i.op === "upsert_link" && i.type === "descriptor_binding")).toHaveLength(17);
    // The descriptor of the earlier run is removed; the scanner's links are never read, so never touched.
    expect(items.filter((i) => i.op === "remove")).toEqual([
      { op: "remove", ref: { key: "file:JSON/Gone.json" }, reason: "descriptor no longer read" },
    ]);
    expect(out).toContain("bindings 17: resolved both ends 14, source unresolved 2, target unresolved 2");
    expect(out).toContainEqual(expect.stringMatching(/^descriptors read 2 /));
    const tools = new Set(fake?.calls.map((c) => c.tool));
    expect([...tools].sort()).toEqual(["find_elements", "get_graph"]);
    expect(fake?.calls.some((c) => c.args.cursor === String(PAGE))).toBe(true);
    expect(fake?.calls.every((c) => c.authorization === `Bearer ${KEY}`)).toBe(true);
  });

  it("still writes the delta on a graph that is not migrated yet, and says why submit will refuse it", async () => {
    await server({ dataAccessVersion: "1.1.0" });
    expect(await runProducer(["scan"], env())).toBe(0);
    expect(delta().items.some((i) => i.op === "remove")).toBe(false);
    expect(out.join("\n")).toMatch(/is at data_access@1\.1\.0, the descriptor types need data_access@1\.2\.0/);
    expect(fake?.calls.some((c) => c.tool === "find_elements" && c.args.graph_id === "data_access/pilot")).toBe(false);
  });

  it("exits 4 when the data-access graph does not exist (the scanner's graph is never created here)", async () => {
    await server({ noDataAccess: true });
    expect(await runProducer(["scan"], env())).toBe(4);
    expect(out.join("\n")).toMatch(/graph data_access\/pilot does not exist on the hub/);
  });
});

describe("kanopai-descriptors submit and run", () => {
  it("submits every item in chunks as a pure delta and exits 0 when applied", async () => {
    const state = await server();
    expect(await runProducer(["run"], env())).toBe(0);
    expect(state.appended).toHaveLength(delta().items.length);
    expect(state.headers[0]?.replace_scope).toBeUndefined();
    expect(out).toContain("submission s-1 applied (graph data_access/pilot version 6)");
  });

  it("exits 4 before opening a submission when the graph is not at 1.2.0", async () => {
    await server();
    expect(await runProducer(["scan"], env())).toBe(0);
    await fake?.close();
    const state = await server({ dataAccessVersion: "1.1.0" });
    expect(await runProducer(["submit"], env())).toBe(4);
    expect(state.headers).toEqual([]);
  });

  it("exits 3 when the submission waits for review, 4 on a missing delta, 1 on an unknown command", async () => {
    await server({ final: "pending_review" });
    expect(await runProducer(["run"], env())).toBe(3);
    expect(await runProducer(["submit", join(work, "missing.ndjson")], env())).toBe(4);
    expect(await runProducer(["parse"], env())).toBe(1);
    expect(await runProducer(["--help"], env())).toBe(0);
    expect(out.join("\n")).toMatch(/usage: kanopai-descriptors/);
  });
});

// runProducer end to end on the synthetic codebase: scan reads both graphs through a fake MCP server, writes the
// delta, submit sends it; exit codes follow the other producers (0 applied, 3 pending_review, 4 input, 5 anchors).
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { DeltaItem, SubmissionHeader, SubmissionStatus } from "@kanopai/server/contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runProducer } from "../src/cli.ts";
import type { DbNode } from "../src/hub.ts";
import { type FakeMcp, FakeToolError, startFakeMcp } from "./fake-mcp.ts";
import { databaseIndex, technicalIndex, writeCodebase } from "./fixture.ts";
import { diff, summary } from "./summaries.ts";

const KEY = "dev-scan-key";

let root: string;
let fake: FakeMcp | null = null;
let out: string[];

beforeEach(() => {
  root = writeCodebase();
  out = [];
  vi.spyOn(console, "log").mockImplementation((m: unknown) => void out.push(String(m)));
  vi.spyOn(console, "error").mockImplementation((m: unknown) => void out.push(`ERR ${String(m)}`));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fake?.close();
  fake = null;
  rmSync(root, { recursive: true, force: true });
});

interface State {
  headers: SubmissionHeader[];
  appended: DeltaItem[];
}

async function server(
  opts: {
    graphs?: string[];
    anchors?: string[];
    final?: SubmissionStatus;
    truncate?: boolean;
    /** The nodes each database graph holds (default: the pilot's database in database/pilot). */
    databases?: Record<string, DbNode[]>;
  } = {},
): Promise<State> {
  const graphs = new Set(opts.graphs ?? ["technical/pilot", "database/pilot"]);
  const anchors = new Set(opts.anchors ?? ["application:pilot", "repository:pilot"]);
  const databases = opts.databases ?? { "database/pilot": [...databaseIndex().nodes()] };
  const tech = technicalIndex();
  const state: State = { headers: [], appended: [] };
  const final = opts.final ?? "applied";
  const element = (key: string, type: string) => ({
    natural_key: key,
    type,
    status: "asserted",
    attributes: {},
    retired: false,
  });
  fake = await startFakeMcp(KEY, {
    list_graphs: (a) => ({
      items: [...graphs]
        .filter((g) => a.ontology === "database" && g.startsWith("database/") && anchors.has(a.anchor_id as string))
        .sort()
        .map((id) => ({ id, ontology: "database", scope: [a.anchor_id] })),
      next_cursor: null,
      applying_graphs: [],
    }),
    get_graph: (a) => {
      if (!graphs.has(a.graph_id as string)) throw new FakeToolError("NOT_FOUND", `no graph ${a.graph_id}`);
      return { id: a.graph_id, state: "active" };
    },
    find_elements: async (a) => {
      if (a.graph_id === "technical/pilot") {
        // Methods labelled with their qualified name, as CodeGraph's are (the fallback of a truncated file).
        const f = await tech.symbols("Libraries/LibPilcadll/PilcaDll/CPaiement.cpp");
        const items = (f?.symbols ?? [])
          .filter((x) => x.type === a.type && x.qualifiedName.includes(a.label_contains as string))
          .map((x) => ({
            ...element(x.key, x.type),
            attributes: { name: x.name, qualified_name: x.qualifiedName, start_line: x.startLine, end_line: x.endLine },
          }));
        return { items, next_cursor: null, applying_graphs: [] };
      }
      return {
        items: (databases[a.graph_id as string] ?? [])
          .filter((n) => n.type === a.type)
          .map((n) => element(n.key, n.type)),
        next_cursor: null,
        applying_graphs: [],
      };
    },
    get_element: async (a) => {
      const ref = a.ref as { key?: string; anchor?: string };
      if (ref.anchor) {
        if (!anchors.has(ref.anchor)) throw new FakeToolError("NOT_FOUND", `no anchor ${ref.anchor}`);
        return { natural_key: ref.anchor, retired: false };
      }
      const key = ref.key as string;
      if (key.startsWith("file:")) {
        const f = await tech.file(key.slice("file:".length));
        if (!f) throw new FakeToolError("NOT_FOUND", `no node ${key}`);
        return { ...element(key, "file"), kind: "node" };
      }
      const s = await tech.node(key);
      if (!s) throw new FakeToolError("NOT_FOUND", `no node ${key}`);
      return { ...element(key, s.type), kind: "node", attributes: { name: s.name } };
    },
    traverse: async (a) => {
      const key = (a.start as { key: string }).key;
      const f = await tech.symbols(key.slice("file:".length));
      if (!f) throw new FakeToolError("NOT_FOUND", `no node ${key}`);
      if (opts.truncate && key.endsWith("CPaiement.cpp")) {
        return {
          start: element(key, "file"),
          nodes: [],
          links: [],
          frontier: [],
          truncated: true,
          applying_graphs: [],
        };
      }
      return {
        start: element(key, "file"),
        nodes: f.symbols.map((s) => ({
          ...element(s.key, s.type),
          attributes: { name: s.name, qualified_name: s.qualifiedName, start_line: s.startLine, end_line: s.endLine },
        })),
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
        item_count: state.appended.length,
        graph_version_after: final === "applied" ? 1 : null,
        review:
          final === "pending_review"
            ? {
                required: true,
                reasons: ["breaks_elsewhere"],
                mode: null,
                decided_by: null,
                decided_at: null,
                comment: null,
              }
            : { required: false, reasons: [], mode: "auto", decided_by: null, decided_at: null, comment: null },
      }),
      diff: diff(),
    }),
  });
  return state;
}

function env(extra: Record<string, string> = {}): Record<string, string> {
  return {
    CODEBASE: root,
    WORKDIR: root,
    DELTA_FILE: join(root, "out", "delta.ndjson"),
    KANOPAI_MCP_URL: fake?.url ?? "http://127.0.0.1:9/mcp",
    KANOPAI_API_KEY: KEY,
    ON_BEHALF_OF: "operator",
    POLL_SECONDS: "0.01",
    ANCHOR_WAIT_SECONDS: "2",
    CHUNK_SIZE: "7",
    ...extra,
  };
}

function deltaLines(): string[] {
  return readFileSync(join(root, "out", "delta.ndjson"), "utf8")
    .split("\n")
    .filter((l) => l !== "");
}

describe("kanopai-data-access scan", () => {
  it("reads both graphs through the MCP, writes the delta and prints its counts", async () => {
    await server();
    expect(await runProducer(["scan"], env())).toBe(0);
    const lines = deltaLines();
    expect(JSON.parse(lines[0] as string).header).toMatchObject({ graph: "data_access/pilot" });
    expect(out).toContainEqual(expect.stringMatching(/^read \d+ nodes of database\/pilot in \d+ pages/));
    expect(out).toContainEqual(expect.stringMatching(/^links by source: .*technical\/method \d+.*unindexed_file \d+/));
    const tools = new Set(fake?.calls.map((c) => c.tool));
    expect([...tools].sort()).toEqual(["find_elements", "get_element", "get_graph", "list_graphs", "traverse"]);
    expect(fake?.calls.every((c) => c.authorization === `Bearer ${KEY}`)).toBe(true);
  });

  it("finds the methods of a file that traverse truncates by their label, so statements keep their method", async () => {
    await server({ truncate: true });
    expect(await runProducer(["scan"], env())).toBe(0);
    const sources = deltaLines()
      .slice(1)
      .map((l) => JSON.parse(l) as DeltaItem)
      .filter((i) => i.op === "upsert_link" && JSON.stringify(i.source).includes("CPaiement"))
      .map((i) => (i as { source: { key: string } }).source.key);
    expect(sources.length).toBeGreaterThan(0);
    expect(new Set(sources)).toEqual(new Set(["method:Libraries/LibPilcadll/PilcaDll/CPaiement.cpp#CPaiement::Lire"]));
    expect(fake?.calls.some((c) => c.tool === "find_elements" && c.args.label_contains === "CPaiement::")).toBe(true);
  });

  it("scans without a database graph, keeping every table as a gap, and says what to run first", async () => {
    await server({ graphs: ["technical/pilot"] });
    expect(await runProducer(["scan"], env())).toBe(0);
    expect(out.join("\n")).toMatch(/no database graph of application:pilot .*kanopai producer database run/);
    const header = JSON.parse(deltaLines()[0] as string).header as SubmissionHeader;
    expect(header.perimeter?.covers).toContain("no database graph (tables kept as gaps)");
  });

  it("exits 4 when the technical graph is not on the hub, naming the commands to run first", async () => {
    await server({ graphs: [] });
    expect(await runProducer(["scan"], env())).toBe(4);
    expect(out.join("\n")).toMatch(/graph technical\/pilot does not exist on the hub: run first kanopai index/);
  });

  describe("with one database graph per schema", () => {
    const AUDIT = "database/pilot-audit";
    const databases = () => ({
      "database/pilot": [...databaseIndex().nodes()],
      [AUDIT]: [{ graph: AUDIT, key: "table:AUDIT_LOG", type: "table", gap: false, attributes: {} } satisfies DbNode],
    });
    const readGraphs = () => new Set(fake?.calls.filter((c) => c.tool === "find_elements").map((c) => c.args.graph_id));

    it("reads the database graphs of the application when DATABASE_GRAPH is not set", async () => {
      await server({ graphs: ["technical/pilot", "database/pilot", AUDIT, "database/other"], databases: databases() });
      expect(await runProducer(["scan"], env())).toBe(0);
      const listed = fake?.calls.filter((c) => c.tool === "list_graphs") ?? [];
      expect(listed.map((c) => c.args)).toEqual([{ anchor_id: "application:pilot", ontology: "database", limit: 100 }]);
      expect(out).toContain(
        "database graphs of application:pilot: database/other, database/pilot, database/pilot-audit",
      );
      expect(out).toContainEqual(
        expect.stringMatching(/^read \d+ nodes of database\/other, database\/pilot, database\/pilot-audit in /),
      );
      expect(readGraphs()).toEqual(new Set(["database/other", "database/pilot", AUDIT]));
    });

    it("reads the graphs of DATABASE_GRAPH, in that order, without listing the hub's graphs", async () => {
      await server({ graphs: ["technical/pilot", "database/pilot", AUDIT], databases: databases() });
      expect(await runProducer(["scan"], env({ DATABASE_GRAPH: `${AUDIT}, database/pilot` }))).toBe(0);
      expect(fake?.calls.some((c) => c.tool === "list_graphs")).toBe(false);
      expect(out).toContainEqual(
        expect.stringMatching(/^read \d+ nodes of database\/pilot-audit, database\/pilot in /),
      );
      const header = JSON.parse(deltaLines()[0] as string).header as SubmissionHeader;
      expect(header.perimeter?.covers).toContain("targets in database/pilot-audit, database/pilot");
    });

    it("exits 4 when a graph of DATABASE_GRAPH is not on the hub", async () => {
      await server({ graphs: ["technical/pilot", "database/pilot"], databases: databases() });
      expect(await runProducer(["scan"], env({ DATABASE_GRAPH: `database/pilot,${AUDIT}` }))).toBe(4);
      expect(out.join("\n")).toMatch(/graph database\/pilot-audit does not exist on the hub/);
    });
  });

  it("needs a key even for the dry run", async () => {
    await server();
    expect(await runProducer(["scan"], env({ KANOPAI_API_KEY: "" }))).toBe(1);
  });
});

describe("kanopai-data-access submit and run", () => {
  it("submits every item in chunks and exits 0 when applied", async () => {
    const state = await server();
    expect(await runProducer(["run"], env())).toBe(0);
    expect(state.appended).toHaveLength(deltaLines().length - 1);
    expect(state.headers[0]).toMatchObject({ ontology: "data_access@1.2.0", replace_scope: "graph" });
    expect(out).toContain("submission s-1 applied (graph data_access/pilot version 1)");
  });

  it("exits 3 when the submission waits for review, 5 without anchors, 4 on a missing delta", async () => {
    await server({ final: "pending_review" });
    expect(await runProducer(["run"], env())).toBe(3);
    await fake?.close();
    await server({ anchors: ["application:pilot"] });
    expect(await runProducer(["run"], env({ ANCHOR_WAIT_SECONDS: "0" }))).toBe(5);
    expect(await runProducer(["submit", join(root, "missing.ndjson")], env())).toBe(4);
  });

  it("prints its usage and refuses an unknown command", async () => {
    expect(await runProducer(["--help"], env())).toBe(0);
    expect(await runProducer(["parse"], env())).toBe(1);
    expect(out.join("\n")).toMatch(/usage: kanopai-data-access/);
  });
});

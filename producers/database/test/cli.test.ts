// runProducer end to end on the synthetic fixtures: parse writes the delta, submit sends it to a fake MCP server, and the
// exit codes follow the CodeGraph producer (0 applied, 3 pending_review, 4 unreadable input, 5 anchors missing).
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DeltaItem, SubmissionHeader, SubmissionStatus } from "@kanopai/server/contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runProducer } from "../src/cli.ts";
import { type FakeMcp, FakeToolError, startFakeMcp } from "./fake-mcp.ts";
import { FIXTURES } from "./recorder.ts";
import { diff, summary } from "./summaries.ts";

const KEY = "dev-ddl-key";

let tmp: string;
let fake: FakeMcp | null = null;
let out: string[];

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "kanopai-database-cli-"));
  out = [];
  vi.spyOn(console, "log").mockImplementation((m: unknown) => void out.push(String(m)));
  vi.spyOn(console, "error").mockImplementation((m: unknown) => void out.push(`ERR ${String(m)}`));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fake?.close();
  fake = null;
  rmSync(tmp, { recursive: true, force: true });
});

interface Server {
  headers: SubmissionHeader[];
  appended: DeltaItem[];
  seqs: number[];
}

async function server(
  opts: { anchors?: string[]; final?: SubmissionStatus; dataAccess?: Record<string, string[]> | null } = {},
): Promise<Server> {
  const anchors = new Set(opts.anchors ?? ["application:pilot", "repository:pilot"]);
  const state: Server = { headers: [], appended: [], seqs: [] };
  const final = opts.final ?? "applied";
  const unknown = opts.dataAccess === undefined ? {} : opts.dataAccess;
  fake = await startFakeMcp(KEY, {
    ...(unknown === null
      ? {}
      : {
          list_graphs: (a: Record<string, unknown>) => ({
            items: (a.ontology === "database" ? ["database/pilot"] : Object.keys(unknown)).map((id) => ({ id })),
            next_cursor: null,
          }),
          // One name per page, so that the paging is read too.
          find_elements: (a: Record<string, unknown>) => {
            if (a.type === "undefined_object")
              return {
                items: [{ natural_key: "undefined:PAYT" }, { natural_key: "undefined:NOWHERE" }],
                next_cursor: null,
              };
            const names = unknown[a.graph_id as string] ?? [];
            const k = Number(a.cursor ?? 0);
            const next = k + 1 < names.length ? String(k + 1) : null;
            return {
              items: names.slice(k, k + 1).map((n) => ({
                natural_key: `unresolved:${n}`,
                attributes: { expected_kind: n.includes(".") ? "column" : "relation" },
              })),
              next_cursor: next,
            };
          },
        }),
    find_anchors: (a) => ({
      items: [...anchors]
        .filter((x) => x.startsWith(`${a.anchor_type}:`))
        .map((natural_key) => ({ natural_key, retired: false })),
      next_cursor: null,
      applying_graphs: [],
    }),
    get_element: (a) => {
      // The unknown name the schema graph held before this reading, and that the code points at.
      if ((a.ref as { key?: string }).key === "undefined:PAYT")
        return {
          links_summary: [
            { class: "depends_on", direction: "in", graph_id: "data_access/pilot", count: 4 },
            { class: "depends_on", direction: "in", graph_id: "database/pilot", count: 1 },
          ],
        };
      const id = (a.ref as { anchor: string }).anchor;
      if (!anchors.has(id)) throw new FakeToolError("NOT_FOUND", `no anchor ${id}`);
      return { natural_key: id, retired: false };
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
      state.seqs.push(a.seq as number);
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
                reasons: ["unknown_anchors"],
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
    CODEBASE: FIXTURES,
    SCHEMA_DIR: "Bases/Dev",
    WORKDIR: tmp,
    DELTA_FILE: join(tmp, "delta.ndjson"),
    KANOPAI_MCP_URL: fake?.url ?? "http://127.0.0.1:9/mcp",
    KANOPAI_API_KEY: KEY,
    ON_BEHALF_OF: "operator",
    POLL_SECONDS: "0.01",
    ANCHOR_WAIT_SECONDS: "2",
    CHUNK_SIZE: "500",
    ...extra,
  };
}

function deltaLines(path: string): string[] {
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((l) => l !== "");
}

describe("kanopai-database parse", () => {
  it("writes the delta as NDJSON, header first, and prints counts by type and gap reason", async () => {
    expect(await runProducer(["parse"], env())).toBe(0);
    const lines = deltaLines(join(tmp, "delta.ndjson"));
    expect(JSON.parse(lines[0] as string).header).toMatchObject({
      graph: "database/pilot",
      on_behalf_of: { person: "operator" },
    });
    expect(out).toContainEqual(expect.stringMatching(new RegExp(`^delta .*delta\\.ndjson: ${lines.length - 1} items`)));
    expect(out).toContainEqual(expect.stringMatching(/^nodes by type: column \d+, .*table 12/));
    expect(out).toContainEqual(expect.stringMatching(/^gaps by reason: .*parse_failure 2.*unsupported_format 1/));
  });

  it("writes to the path given on the command line", async () => {
    const path = join(tmp, "elsewhere", "d.ndjson");
    expect(await runProducer(["parse", path], env())).toBe(0);
    expect(deltaLines(path).length).toBeGreaterThan(1000);
  });

  it("exits 4 when the schema directory does not exist, and 1 on a bad configuration", async () => {
    expect(await runProducer(["parse"], env({ SCHEMA_DIR: "Bases/Nowhere" }))).toBe(4);
    expect(await runProducer(["parse"], env({ SCHEMA_DIR: "/elsewhere" }))).toBe(1);
    expect(out.join("\n")).toMatch(/not inside CODEBASE/);
  });
});

describe("kanopai-database submit and run", () => {
  it("submits every item of the delta file in chunks and exits 0 when applied", async () => {
    expect(await runProducer(["parse"], env())).toBe(0);
    const items = deltaLines(join(tmp, "delta.ndjson")).length - 1;
    const state = await server();
    expect(await runProducer(["submit"], env())).toBe(0);
    expect(state.appended).toHaveLength(items);
    expect(state.seqs).toEqual([0, 1, 2, 3]);
    expect(state.headers[0]).toMatchObject({
      graph: "database/pilot",
      ontology: "database@1.1.0",
      replace_scope: "graph",
    });
    expect(out).toContain("submission s-1 applied (graph database/pilot version 1)");
    expect(fake?.calls.every((c) => c.authorization === `Bearer ${KEY}`)).toBe(true);
  });

  // SPAYT is a sequence of the schema: it does not answer code that looked for a table.
  it("names the graphs to read again: the code kept names that the schema now defines", async () => {
    await server({
      dataAccess: {
        "data_access/pilot": ["BRANCH", "CNTRY.CNTRY_IDEN", "SPAYT", "NOWHERE"],
        "data_access/other": ["NOWHERE"],
      },
    });
    expect(await runProducer(["run"], env())).toBe(0);
    const line =
      "graph to read again once this one is applied: data_access/pilot keeps as unknown 3 names that this schema defines (BRANCH, CNTRY.CNTRY_IDEN, PAYT)";
    expect(out.filter((l) => l.startsWith("graph"))).toEqual([line]);
    out = [];
    const sent = fake?.calls.length ?? 0;
    expect(await runProducer(["check"], env())).toBe(0);
    expect(out).toEqual([line]);
    expect(new Set(fake?.calls.slice(sent).map((c) => c.tool))).toEqual(
      new Set(["list_graphs", "find_elements", "get_element"]),
    );
  });

  it("does not fail a submission when the check cannot be made", async () => {
    await server({ dataAccess: null });
    expect(await runProducer(["run"], env())).toBe(0);
    expect(out.join("\n")).toMatch(/graphs to read again: not checked .*run the check command/);
  });

  it("exits 3 when the submission waits for review", async () => {
    await server({ final: "pending_review" });
    expect(await runProducer(["run"], env())).toBe(3);
    expect(out).toContain("review: required (unknown_anchors)");
  });

  it("exits 5 when the anchors do not exist", async () => {
    await server({ anchors: ["application:pilot"] });
    expect(await runProducer(["run"], env({ ANCHOR_WAIT_SECONDS: "0" }))).toBe(5);
    expect(out.join("\n")).toMatch(/anchors repository:pilot do not exist/);
  });

  it("exits 4 on a file that is not a delta, and 1 without an API key", async () => {
    const bad = join(tmp, "bad.ndjson");
    writeFileSync(bad, "not json\n");
    await server();
    expect(await runProducer(["submit", bad], env())).toBe(4);
    expect(await runProducer(["submit", join(tmp, "missing.ndjson")], env())).toBe(4);
    expect(await runProducer(["submit"], env({ KANOPAI_API_KEY: "" }))).toBe(1);
  });

  it("prints its usage and refuses an unknown command", async () => {
    expect(await runProducer(["--help"], env())).toBe(0);
    expect(await runProducer(["index"], env())).toBe(1);
    expect(out.join("\n")).toMatch(/usage: kanopai-database/);
  });
});

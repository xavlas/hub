// runProducer end to end on the toy fixture: parse writes the delta and prints the counts the load step reads, submit
// sends it as a pure delta in chunks; exit codes follow the other readers (0, 3 pending_review, 4 input, 5 anchors).
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DeltaItem, SubmissionHeader, SubmissionStatus } from "@kanopai/server/contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type FakeMcp, FakeToolError, type Handler, startFakeMcp } from "../../screens/test/fake-mcp.ts";
import { diff, summary } from "../../screens/test/summaries.ts";
import { runProducer } from "../src/cli.ts";
import { type Toy, toy } from "./toy.ts";

const KEY = "test-ofbiz-groovy-key";

let dir: string;
let fixture: Toy;
let fake: FakeMcp | null = null;
let out: string[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ofbiz-groovy-cli-"));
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

interface State {
  headers: SubmissionHeader[];
  appended: DeltaItem[];
}

async function server(opts: { graphs?: string[]; anchors?: string[]; final?: SubmissionStatus } = {}): Promise<State> {
  const graphs = new Set(opts.graphs ?? ["technical/ofbiz"]);
  const anchors = new Set(opts.anchors ?? ["application:ofbiz", "repository:ofbiz"]);
  const final = opts.final ?? "applied";
  const state: State = { headers: [], appended: [] };
  const handlers: Record<string, Handler> = {
    get_graph: (a) => {
      if (!graphs.has(a.graph_id as string)) throw new FakeToolError("NOT_FOUND", `no graph ${a.graph_id}`);
      return { id: a.graph_id, state: "active" };
    },
    find_anchors: (a) => ({
      items: [...anchors]
        .filter((x) => x.startsWith(`${a.anchor_type}:`))
        .map((natural_key) => ({ natural_key, retired: false })),
      next_cursor: null,
      applying_graphs: [],
    }),
    get_element: (a) => {
      const ref = a.ref as { anchor?: string };
      if (ref.anchor === undefined || !anchors.has(ref.anchor)) throw new FakeToolError("NOT_FOUND", "no element");
      return { natural_key: ref.anchor, retired: false, kind: "node" };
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
      ...summary(final, {
        item_count: state.appended.length,
        graph_version_after: final === "applied" ? 2 : null,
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
  };
  fake = await startFakeMcp(KEY, handlers);
  return state;
}

function env(extra: Record<string, string> = {}): Record<string, string> {
  return {
    APP: "ofbiz",
    CODEBASE: fixture.root,
    WORKDIR: dir,
    DELTA_FILE: join(dir, "delta.ndjson"),
    KANOPAI_MCP_URL: fake?.url ?? "http://127.0.0.1:9/mcp",
    KANOPAI_API_KEY: KEY,
    ON_BEHALF_OF: "operator",
    POLL_SECONDS: "0.01",
    ANCHOR_WAIT_SECONDS: "2",
    CHUNK_SIZE: "5",
    ...extra,
  };
}

describe("kanopai-demo-ofbiz-groovy", () => {
  it("parse checks the graph, writes the delta and prints the counts the load step reads", async () => {
    await server();
    expect(await runProducer(["parse"], env())).toBe(0);
    expect(out.filter((l) => l.startsWith("ERR"))).toEqual([]);
    const lines = readFileSync(join(dir, "delta.ndjson"), "utf8").trim().split("\n");
    expect(JSON.parse(lines[0] as string).header).toMatchObject({
      graph: "technical/ofbiz",
      ontology: "technical@1.2.0",
    });
    expect(lines).toHaveLength(1 + 3 + 6 + 6);
    expect(out).toContainEqual(expect.stringMatching(/^delta .*delta\.ndjson: 15 items$/));
    expect(out).toContainEqual("nodes: class 1, file 3, function 3, method 2");
    expect(out).toContainEqual("links: contains 6");
    expect(out).toContainEqual(expect.stringContaining("symbols: 1 classes, interfaces, enums and traits"));
    expect(new Set(fake?.calls.map((c) => c.tool))).toEqual(new Set(["get_graph"]));
    expect(fake?.calls.every((c) => c.authorization === `Bearer ${KEY}`)).toBe(true);
  });

  it("run submits the delta in chunks as a pure delta and exits 0 when it is applied", async () => {
    const state = await server();
    expect(await runProducer(["run"], env())).toBe(0);
    expect(state.headers[0]).toMatchObject({ graph: "technical/ofbiz", ontology: "technical@1.2.0" });
    expect(state.headers[0]?.replace_scope).toBeUndefined();
    expect(state.appended).toHaveLength(15);
    expect(fake?.calls.filter((c) => c.tool === "submission_append")).toHaveLength(3);
    expect(out).toContainEqual(expect.stringMatching(/^submission s-1 applied/));
  });

  it("submit exits 3 when the instruction is pending review", async () => {
    await server({ final: "pending_review" });
    expect(await runProducer(["parse"], env())).toBe(0);
    expect(await runProducer(["submit"], env())).toBe(3);
  });

  it("exits 5 when an anchor is missing, and 4 when the graph or the delta file is unreadable", async () => {
    await server({ anchors: ["application:ofbiz"] });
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

  it("exits 1 for a bad configuration, and prints its usage and the warning about a re-submit of the index", async () => {
    await server();
    expect(await runProducer(["parse"], env({ APP: "" }))).toBe(1);
    expect(await runProducer(["parse"], env({ CHUNK_SIZE: "0" }))).toBe(1);
    expect(await runProducer(["parse"], env({ TECHNICAL_GRAPH: "technical" }))).toBe(1);
    expect(await runProducer(["parse"], env({ KANOPAI_API_KEY: "" }))).toBe(1);
    expect(await runProducer(["--help"], env())).toBe(0);
    expect(out.some((l) => l.startsWith("usage: kanopai-demo-ofbiz-groovy"))).toBe(true);
    expect(out.join("\n")).toContain("retires these nodes");
    expect(await runProducer(["nothing"], env())).toBe(1);
    expect(await runProducer([], env())).toBe(1);
  });
});

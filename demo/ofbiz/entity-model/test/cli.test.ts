// runCli end to end on the toy fixture: parse writes the delta, submit sends it to a fake MCP server of the field
// producers' tests (producers/database/test), and the exit codes follow the other producers.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DeltaItem, SubmissionHeader, SubmissionStatus } from "@kanopai/server/contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type FakeMcp, FakeToolError, startFakeMcp } from "../../../../producers/database/test/fake-mcp.ts";
import { diff, summary } from "../../../../producers/database/test/summaries.ts";
import { configFromEnv, runCli } from "../src/cli.ts";
import { ROOT } from "./ontology-check.ts";

const KEY = "dev-ddl-key";
const TOY = join(ROOT, "fixtures/toy-ofbiz");

let tmp: string;
let fake: FakeMcp | null = null;
let out: string[];

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "kanopai-ofbiz-cli-"));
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

async function server(opts: { anchors?: string[]; final?: SubmissionStatus } = {}): Promise<Server> {
  const anchors = new Set(opts.anchors ?? ["application:ofbiz", "repository:ofbiz"]);
  const state: Server = { headers: [], appended: [], seqs: [] };
  const final = opts.final ?? "applied";
  fake = await startFakeMcp(KEY, {
    find_anchors: (a) => ({
      items: [...anchors]
        .filter((x) => x.startsWith(`${a.anchor_type}:`))
        .map((natural_key) => ({ natural_key, retired: false })),
      next_cursor: null,
      applying_graphs: [],
    }),
    get_element: (a) => {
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
        graph_id: "database/ofbiz",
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
    CODEBASE: TOY,
    WORKDIR: tmp,
    DELTA_FILE: join(tmp, "delta.ndjson"),
    KANOPAI_MCP_URL: fake?.url ?? "http://127.0.0.1:9/mcp",
    KANOPAI_API_KEY: KEY,
    ON_BEHALF_OF: "operator",
    POLL_SECONDS: "0.01",
    ANCHOR_WAIT_SECONDS: "2",
    CHUNK_SIZE: "30",
    ...extra,
  };
}

const deltaLines = (path: string): string[] =>
  readFileSync(path, "utf8")
    .split("\n")
    .filter((l) => l !== "");

describe("kanopai-ofbiz-entity-model parse", () => {
  it("writes the delta as NDJSON, header first, and logs the counts", async () => {
    expect(await runCli(["parse"], env())).toBe(0);
    const lines = deltaLines(join(tmp, "delta.ndjson"));
    expect(JSON.parse(lines[0] as string).header).toMatchObject({
      graph: "database/ofbiz",
      scope: ["application:ofbiz", "repository:ofbiz"],
      on_behalf_of: { person: "operator" },
    });
    expect(out).toContainEqual(expect.stringMatching(new RegExp(`^delta .*delta\\.ndjson: ${lines.length - 1} items`)));
    expect(out).toContainEqual(
      expect.stringMatching(/^entities: 3; fields: 18 \(2 from extend-entity\); extends: 1 applied, 0 unresolved/),
    );
    expect(out).toContainEqual(
      expect.stringMatching(/^relations: 3 one, 1 one-nofk, 1 many not written.*4 column_references links/),
    );
    expect(out).toContainEqual(expect.stringMatching(/^views: 1; view columns: 10/));
    expect(out).toContainEqual(expect.stringMatching(/17 mapped, 1 kept as logical types \(toy-channel 1\)/));
    expect(out).toContainEqual(
      expect.stringMatching(/^gaps: 1 tables and 1 columns declared; by reason: unresolved_target 3/),
    );
  });

  it("writes to the path given on the command line", async () => {
    const path = join(tmp, "elsewhere", "d.ndjson");
    expect(await runCli(["parse", path], env())).toBe(0);
    expect(deltaLines(path).length).toBe(85);
  });

  it("exits 4 when the codebase does not exist, and 1 on a bad configuration or command", async () => {
    expect(await runCli(["parse"], env({ CODEBASE: join(tmp, "nowhere") }))).toBe(4);
    expect(await runCli(["parse"], env({ APP: "Bad App" }))).toBe(1);
    expect(out.join("\n")).toMatch(/APP=Bad App is invalid/);
    expect(await runCli(["parse"], env({ DATABASE_GRAPH: "database/other" }))).toBe(1);
    expect(await runCli(["frobnicate"], env())).toBe(1);
    expect(await runCli([], env())).toBe(1);
  });

  it("takes the application, repository, schema owner and graph from the environment", () => {
    const c = configFromEnv({
      CODEBASE: TOY,
      APP: "ofbiz-order",
      REPO: "ofbiz",
      SCHEMA_OWNER: "ORD",
      DATABASE_GRAPH: "database/ofbiz-order-audit",
    });
    expect(c).toMatchObject({ app: "ofbiz-order", repo: "ofbiz", owner: "ORD", graph: "database/ofbiz-order-audit" });
    expect(configFromEnv({}).graph).toBe("database/ofbiz");
  });
});

describe("kanopai-ofbiz-entity-model submit and run", () => {
  it("submits every item of the delta file in chunks and exits 0 when applied", async () => {
    expect(await runCli(["parse"], env())).toBe(0);
    const items = deltaLines(join(tmp, "delta.ndjson")).length - 1;
    const state = await server();
    expect(await runCli(["submit"], env())).toBe(0);
    expect(state.appended).toHaveLength(items);
    expect(state.seqs).toEqual([0, 1, 2]);
    expect(state.headers[0]).toMatchObject({
      graph: "database/ofbiz",
      ontology: "database@1.1.0",
      replace_scope: "graph",
    });
    expect(out).toContain("submission s-1 applied (graph database/ofbiz version 1)");
    expect(fake?.calls.every((c) => c.authorization === `Bearer ${KEY}`)).toBe(true);
  });

  it("parses then submits with run", async () => {
    const state = await server();
    expect(await runCli(["run"], env())).toBe(0);
    expect(state.appended).toHaveLength(84);
  });

  it("exits 3 when the submission waits for review", async () => {
    await server({ final: "pending_review" });
    expect(await runCli(["run"], env())).toBe(3);
    expect(out).toContain("review: required (unknown_anchors)");
  });

  it("exits 5 when the anchors do not exist", async () => {
    await server({ anchors: ["application:ofbiz"] });
    expect(await runCli(["run"], env({ ANCHOR_WAIT_SECONDS: "0" }))).toBe(5);
    expect(out.join("\n")).toMatch(/anchors repository:ofbiz do not exist/);
  });

  it("exits 4 for a missing delta file and 1 without an API key", async () => {
    await server();
    expect(await runCli(["submit", join(tmp, "absent.ndjson")], env())).toBe(4);
    expect(await runCli(["submit"], env({ KANOPAI_API_KEY: "" }))).toBe(1);
    expect(out.join("\n")).toMatch(/KANOPAI_API_KEY is required/);
  });
});

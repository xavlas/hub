// runProducer end to end against a fake MCP server, on the committed real index: exit codes of DESIGN.md 8.2.
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DeltaItem, SubmissionHeader, SubmissionStatus } from "@kanopai/server/contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runProducer } from "../src/cli.ts";
import { writeFakeCodegraph } from "./fake-codegraph.ts";
import { type FakeMcp, FakeToolError, startFakeMcp } from "./fake-mcp.ts";
import { diff, summary } from "./summaries.ts";
import { SyntheticIndex } from "./synthetic.ts";

const FIXTURE = fileURLToPath(new URL("fixtures/pilot-excerpt.db", import.meta.url));
const KEY = "dev-codegraph-key";

let tmp: string;
let fake: FakeMcp | null = null;
let out: string[];

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "kanopai-cli-"));
  out = [];
  vi.spyOn(console, "log").mockImplementation((m: unknown) => void out.push(String(m)));
  vi.spyOn(console, "error").mockImplementation((m: unknown) => void out.push(`ERR ${String(m)}`));
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await fake?.close();
  fake = null;
  rmSync(tmp, { recursive: true, force: true });
});

function placeIndex(source = FIXTURE): void {
  mkdirSync(join(tmp, "pilot", ".codegraph"), { recursive: true });
  copyFileSync(source, join(tmp, "pilot", ".codegraph", "codegraph.db"));
}

interface Server {
  headers: SubmissionHeader[];
  appended: DeltaItem[];
  seqs: number[];
}

async function server(opts: { anchors?: string[]; final?: SubmissionStatus } = {}): Promise<Server> {
  const anchors = new Set(opts.anchors ?? ["application:pilot", "repository:pilot"]);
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
    WORKDIR: tmp,
    KANOPAI_MCP_URL: fake?.url ?? "http://127.0.0.1:9/mcp",
    KANOPAI_API_KEY: KEY,
    ON_BEHALF_OF: "operator",
    POLL_SECONDS: "0.01",
    ANCHOR_WAIT_SECONDS: "2",
    CHUNK_SIZE: "500",
    ...extra,
  };
}

describe("runProducer submit", () => {
  it("submits the whole index in chunks and exits 0 when the submission is applied", async () => {
    placeIndex();
    const state = await server();
    expect(await runProducer(["submit"], env())).toBe(0);
    expect(state.appended).toHaveLength(1417);
    expect(state.seqs).toEqual([0, 1, 2]);
    expect(state.headers[0]).toMatchObject({
      graph: "technical/pilot",
      scope: ["application:pilot", "repository:pilot"],
      replace_scope: "graph",
      on_behalf_of: { person: "operator" },
    });
    expect(out).toContain("submission s-1 applied (graph technical/pilot version 1)");
    expect(out.at(-1)).toBe("completeness symbols_are_contained: 0 violations");
    expect(fake?.calls.every((c) => c.authorization === `Bearer ${KEY}`)).toBe(true);
  });

  it("exits 3 when the submission waits for review, with the reasons printed", async () => {
    placeIndex();
    await server({ final: "pending_review" });
    expect(await runProducer(["submit"], env())).toBe(3);
    expect(out).toContain("review: required (breaks_elsewhere)");
  });

  it("exits 1 when the submission is invalid", async () => {
    placeIndex();
    await server({ final: "invalid" });
    expect(await runProducer(["submit"], env())).toBe(1);
  });

  it("exits 5 when the anchors do not exist, before opening anything", async () => {
    placeIndex();
    const state = await server({ anchors: ["application:pilot"] });
    expect(await runProducer(["submit"], env({ ANCHOR_WAIT_SECONDS: "0" }))).toBe(5);
    expect(state.headers).toHaveLength(0);
    expect(out.find((l) => l.startsWith("ERR"))).toMatch(/repository:pilot do not exist.*ask a steward/);
  });

  it("exits 4 on an unsupported index without contacting the server", async () => {
    const old = new SyntheticIndex({ version: "1.6.0", schema: 9, extraction: "25" });
    placeIndex(old.done());
    old.remove();
    await server();
    expect(await runProducer(["submit"], env())).toBe(4);
    expect(fake?.calls).toHaveLength(0);
    expect(out.join("\n")).toMatch(/only CodeGraph 1\.6\.2 indexes/);
  });

  it("exits 1 when the server never becomes healthy, or without an API key", async () => {
    placeIndex();
    await server();
    (fake as FakeMcp).health.status = 503;
    expect(await runProducer(["submit"], env({ ANCHOR_WAIT_SECONDS: "0" }))).toBe(1);
    expect(out.join("\n")).toMatch(/not healthy/);
    expect(await runProducer(["submit"], env({ KANOPAI_API_KEY: "" }))).toBe(1);
    expect(out.join("\n")).toMatch(/KANOPAI_API_KEY is required/);
  });
});

describe("runProducer index and usage", () => {
  it("indexes the codebase into the work volume and checks the index", async () => {
    const fakeBin = writeFakeCodegraph(tmp, FIXTURE);
    vi.stubEnv("CODEGRAPH_BIN", fakeBin.bin);
    const codebase = join(tmp, "codebase");
    mkdirSync(codebase);
    expect(await runProducer(["index"], { WORKDIR: join(tmp, "work"), CODEBASE: codebase })).toBe(0);
    expect(out.join("\n")).toMatch(
      /CodeGraph 1\.6\.2 index .*33 files, 349 nodes, 493 edges, 376 unresolved references/,
    );
  });

  it("exits 4 when CodeGraph produced an unsupported index", async () => {
    const old = new SyntheticIndex({ version: "1.6.0", schema: 9, extraction: "25" });
    const fakeBin = writeFakeCodegraph(tmp, old.done());
    vi.stubEnv("CODEGRAPH_BIN", fakeBin.bin);
    const codebase = join(tmp, "codebase");
    mkdirSync(codebase);
    expect(await runProducer(["index"], { WORKDIR: join(tmp, "work"), CODEBASE: codebase })).toBe(4);
    old.remove();
  });

  it("prints the usage", async () => {
    expect(await runProducer([], {})).toBe(1);
    expect(await runProducer(["deploy"], {})).toBe(1);
    expect(out.join("\n")).toContain('unknown command "deploy"');
    expect(await runProducer(["--help"], {})).toBe(0);
    expect(await runProducer(["submit"], { CHUNK_SIZE: "9000" })).toBe(1);
    expect(out.join("\n")).toMatch(/CHUNK_SIZE=9000 is invalid/);
  });
});

// runCli end to end against a fake MCP server: validate calls validate_delta only; submit validates, then opens,
// appends in chunks, closes, polls and prints the diff. Exit codes: 0 valid or applied, 2 invalid, 3 pending_review,
// 4 delta file unreadable, 1 anything else.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DeltaItem, SubmissionHeader, SubmissionStatus, ValidationReport } from "@kanopai/server/contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runCli } from "../src/cli.ts";
import { type FakeMcp, startFakeMcp } from "./fake-mcp.ts";
import { HEADER, ITEMS, writeDelta } from "./sample.ts";
import { diff, summary } from "./summaries.ts";

const KEY = "dev-functional-key";

let tmp: string;
let path: string;
let fake: FakeMcp | null = null;
let out: string[];

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "kanopai-functional-cli-"));
  path = join(tmp, "SPEC900.ndjson");
  writeDelta(path);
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

interface State {
  validated: { header: SubmissionHeader; items: DeltaItem[] }[];
  headers: SubmissionHeader[];
  appended: DeltaItem[];
  seqs: number[];
}

function report(items: DeltaItem[], over: Partial<ValidationReport> = {}): ValidationReport {
  return {
    valid: true,
    errors: [],
    warnings: [],
    unknown_anchors: [],
    endpoint_resolution: items.flatMap((it, index) =>
      it.op === "upsert_link" ? [{ index, source_id: "n-a", target_id: "n-b", exists: true }] : [],
    ),
    evidence_resolution: items.flatMap((it, index) =>
      it.op === "remove"
        ? []
        : it.evidence.map((e) => ({
            index,
            declared: "ref" in e ? ("tool" as const) : e.family,
            effective:
              "ref" in e ? ("tool" as const) : e.family === "document" && "uri" in e.target ? "inference" : e.family,
            resolution: "ref" in e || "uri" in e.target ? ("not_applicable" as const) : ("resolved" as const),
          })),
    ),
    ...over,
  };
}

async function server(opts: { final?: SubmissionStatus; invalid?: boolean; diffHash?: string } = {}): Promise<State> {
  const state: State = { validated: [], headers: [], appended: [], seqs: [] };
  const final = opts.final ?? "applied";
  fake = await startFakeMcp(KEY, {
    validate_delta: (a) => {
      const items = a.items as DeltaItem[];
      state.validated.push({ header: a.header as SubmissionHeader, items });
      if (!opts.invalid) return report(items);
      return report(items, {
        valid: false,
        errors: [
          {
            seq: null,
            index: 1,
            key: "requirement:S_TEST_900_010",
            code: "missing_required",
            path: "attributes.description",
            message: "attribute description is required",
            hint: "Give it.",
          },
        ],
        unknown_anchors: ["application:nowhere"],
      });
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
    submission_close: () => summary("instructing", { graph_id: "functional/pilot", item_count: state.appended.length }),
    get_submission: () => ({
      ...summary(final, {
        graph_id: "functional/pilot",
        item_count: state.appended.length,
        graph_version_after: final === "applied" ? 1 : null,
        diff_hash: opts.diffHash ?? "h-123",
        review:
          final === "pending_review"
            ? {
                required: true,
                reasons: ["introduces_contradiction"],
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
    KANOPAI_MCP_URL: fake?.url ?? "http://127.0.0.1:9/mcp",
    KANOPAI_API_KEY: KEY,
    POLL_SECONDS: "0.01",
    CHUNK_SIZE: "4",
    ...extra,
  };
}

describe("kanopai-functional validate", () => {
  it("counts the delta, calls validate_delta once with the whole delta, and submits nothing", async () => {
    const state = await server();
    expect(await runCli(["validate", path], env())).toBe(0);
    expect(state.validated).toHaveLength(1);
    expect(state.validated[0]?.items).toEqual(ITEMS);
    expect(state.headers).toHaveLength(0);
    expect(fake?.calls.map((c) => c.tool)).toEqual(["validate_delta"]);
    expect(out).toContainEqual(expect.stringMatching(/^delta .*SPEC900\.ndjson: 6 items for functional\/pilot/));
    expect(out).toContain("validate_delta: valid (1 batch), 0 errors, 0 warnings (none)");
    expect(out).toContain(
      "evidence declared->effective: document->document (resolved) 5, inference->inference (not_applicable) 1",
    );
  });

  it("exits 2 on validation errors and prints them with their line in the delta file", async () => {
    await server({ invalid: true });
    expect(await runCli(["validate", path], env())).toBe(2);
    expect(out).toContain(
      "  error line 3 requirement:S_TEST_900_010: missing_required at attributes.description: attribute description is required (hint: Give it.)",
    );
    expect(out).toContain("unknown anchors: application:nowhere");
  });

  it("validates a delta of more than 5000 items with its nodes in every batch, and counts their errors once", async () => {
    const node: DeltaItem = {
      op: "upsert_node",
      key: "requirement:R_1",
      type: "requirement",
      attributes: { requirement_id: "R_1", description: "d", document: "SPEC900", section: "1" },
      evidence: [{ family: "document", target: { element: { key: "document:SPEC900" } } }],
    };
    const links: DeltaItem[] = Array.from({ length: 5000 }, (_, i) => ({
      op: "upsert_link",
      key: `concerns-${i}`,
      type: "concerns",
      source: { key: "requirement:R_1" },
      target: { key: `column:T.C${i}`, graph: "database/pilot" },
      attributes: { role: "cited" },
      evidence: [{ family: "document", target: { element: { key: "document:SPEC900" } } }],
    }));
    writeDelta(path, [node, ...links]);
    const state = await server({ invalid: true });
    expect(await runCli(["validate", path], env())).toBe(2);
    expect(state.validated.map((v) => v.items.length)).toEqual([5000, 2]);
    expect(state.validated.every((v) => v.items[0]?.op === "upsert_node")).toBe(true);
    expect(out).toContainEqual(
      expect.stringMatching(/^validate_delta: INVALID \(2 batches, the 1 nodes repeated in each\), 2 errors/),
    );
    expect(out.join("\n")).not.toMatch(/each batch is validated alone/);
  });

  it("validates consecutive batches and says so when the nodes alone exceed a call", async () => {
    const many: DeltaItem[] = Array.from({ length: 5001 }, (_, i) => ({
      op: "upsert_node",
      key: `requirement:R_${i}`,
      type: "requirement",
      attributes: { requirement_id: `R_${i}`, description: "d", document: "SPEC900", section: "1" },
      evidence: [{ family: "document", target: { element: { key: "document:SPEC900" } } }],
    }));
    writeDelta(path, many);
    const state = await server();
    expect(await runCli(["validate", path], env())).toBe(0);
    expect(state.validated.map((v) => v.items.length)).toEqual([5000, 1]);
    expect(out.join("\n")).toMatch(/each batch is validated alone/);
  });
});

describe("kanopai-functional submit", () => {
  it("validates, appends every item in chunks with seq from 0, polls and prints the diff; exits 0 when applied", async () => {
    const state = await server();
    const diffFile = join(tmp, "diff.json");
    expect(await runCli(["submit", path], env({ ON_BEHALF_OF: "operator", DIFF_FILE: diffFile }))).toBe(0);
    expect(fake?.calls.map((c) => c.tool).slice(0, 2)).toEqual(["validate_delta", "submission_open"]);
    expect(state.appended).toEqual(ITEMS);
    expect(state.seqs).toEqual([0, 1]);
    expect(state.headers[0]).toEqual({ ...HEADER, on_behalf_of: { person: "operator" } });
    expect(state.validated[0]?.header.on_behalf_of).toEqual({ person: "operator" });
    expect(out).toContain("submission s-1 applied (graph functional/pilot version 1)");
    expect(out).toContain("diff_hash: h-123");
    expect(out).toContain("introduced: gap 2, hypothesis 8; resolved: none");
    expect(out).toContain("by type: concerns {created 4}, requirement {created 4}");
    expect(JSON.parse(readFileSync(diffFile, "utf8"))).toMatchObject({
      id: "s-1",
      status: "applied",
      diff_hash: "h-123",
    });
    expect(fake?.calls.every((c) => c.authorization === `Bearer ${KEY}`)).toBe(true);
  });

  it("exits 3 when the submission waits for review, and prints the reasons and the diff_hash to approve", async () => {
    await server({ final: "pending_review", diffHash: "h-review" });
    expect(await runCli(["submit", path], env())).toBe(3);
    expect(out).toContain("review: required (introduces_contradiction)");
    expect(out).toContain("diff_hash: h-review");
  });

  it("exits 2 and opens no submission when validation fails", async () => {
    const state = await server({ invalid: true });
    expect(await runCli(["submit", path], env())).toBe(2);
    expect(state.headers).toHaveLength(0);
  });

  it("exits 2 when the server instructs the submission as invalid", async () => {
    await server({ final: "invalid" });
    expect(await runCli(["submit", path], env())).toBe(2);
  });
});

describe("kanopai-functional usage and input errors", () => {
  it("exits 4 on a file that is not a delta, 1 without an API key, and prints its usage", async () => {
    await server();
    const bad = join(tmp, "bad.ndjson");
    writeFileSync(bad, "not json\n");
    expect(await runCli(["submit", bad], env())).toBe(4);
    expect(await runCli(["validate", join(tmp, "missing.ndjson")], env())).toBe(4);
    expect(await runCli(["submit", path], env({ KANOPAI_API_KEY: "" }))).toBe(1);
    expect(await runCli(["submit"], env())).toBe(1);
    expect(await runCli(["index", path], env())).toBe(1);
    expect(await runCli(["--help"], env())).toBe(0);
    expect(out.join("\n")).toMatch(/usage: kanopai-functional/);
    expect(out.join("\n")).toMatch(/unknown command "index"/);
    expect(fake?.calls).toHaveLength(0);
  });

  it("refuses an invalid number in the environment", async () => {
    expect(await runCli(["validate", path], env({ CHUNK_SIZE: "0" }))).toBe(1);
    expect(out.join("\n")).toMatch(/CHUNK_SIZE=0 is invalid/);
  });
});

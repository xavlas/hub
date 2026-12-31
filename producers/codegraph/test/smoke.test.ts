// The smoke test's checks against fakes of the MCP, the read layer and podman-compose (the real run is pnpm smoke).
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { SubmissionSummary, ToolInputs, ToolName, ToolOutputs } from "@kanopai/server/contract";
import { RELATION_CLASSES } from "@kanopai/server/contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type McpCallClient, ToolCallError } from "../src/client.ts";
import { runSmokeWith, type SmokeDeps } from "../src/smoke-checks.ts";
import { diff, summary } from "./summaries.ts";

const NODES = 163_387;
let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "kanopai-smoke-"));
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(tmp, { recursive: true, force: true });
});

const zero = { created: 0, updated: 0, unchanged: 0, reaffirmed: 0, revived: 0, retired: 0 };

function world(over: { graphNodes?: number; latest?: SubmissionSummary["status"]; noApplied?: boolean } = {}) {
  const applied: SubmissionSummary[] = over.noApplied
    ? []
    : [
        summary("applied", {
          id: "s-1",
          created_at: "2026-10-13T15:00:00Z",
          closed_at: "2026-10-13T15:01:00Z",
          instructed_at: "2026-10-13T15:01:40Z",
          applied_at: "2026-10-13T15:03:10Z",
        }),
      ];
  const all: SubmissionSummary[] = over.latest ? [summary(over.latest, { id: "s-0" })] : [];
  const diffs = new Map([
    [
      "s-1",
      diff({
        totals: {
          items: 661_428,
          nodes: { ...zero, created: NODES },
          links: { ...zero, created: 498_041 },
          evidence: { created: 2, reresolved: 0 },
        },
      }),
    ],
    [
      "s-2",
      diff({
        totals: {
          items: 661_428,
          nodes: { ...zero, reaffirmed: NODES },
          links: { ...zero, reaffirmed: 498_041 },
          evidence: { created: 2, reresolved: 0 },
        },
      }),
    ],
  ]);
  const handlers: { [N in ToolName]?: (a: ToolInputs[N], key: string) => unknown } = {
    whoami: () => ({ principal: { id: "reader", kind: "tool" } }),
    list_submissions: (a) => ({ items: a.status === "applied" ? applied : [...all, ...applied], next_cursor: null }),
    get_submission: (a) => ({
      ...(applied.find((s) => s.id === a.submission_id) as SubmissionSummary),
      diff: diffs.get(a.submission_id) ?? null,
    }),
    get_catalog: () => ({ ontologies: [{ name: "anchors" }, { name: "governance" }, { name: "technical" }] }),
    describe_contract: () => ({ relation_classes: RELATION_CLASSES.map((name) => ({ name })) }),
    find_anchors: () => ({ items: [{ natural_key: "application:pilot" }], next_cursor: null }),
    anchor_neighbourhood: () => ({
      graphs_in_scope: [{ id: "technical/pilot" }],
      links: { items: [{ link: { type: "application_has_repository" } }], next_cursor: null },
    }),
    get_graph: () => ({
      counts: {
        nodes: over.graphNodes ?? NODES,
        links: 498_041,
        by_gap_reason: { external_dependency: 1, unresolved_target: 2, parse_failure: 3 },
      },
    }),
    find_elements: () => ({
      items: Array.from({ length: 5 }, (_, i) => ({
        natural_key: `method:m${i}`,
        confidence: "asserted",
        explanation: { level_basis: "tool" },
      })),
    }),
    traverse: () => ({ nodes: [{}, {}], links: [{ class: "depends_on" }], truncated: false }),
    list_gaps: () => ({
      items: { items: [{}], next_cursor: null },
      counts: { by_status: {}, by_gap_reason: { unresolved_target: 2 } },
    }),
    get_evidence: () => ({
      supports: [
        { id: "e-1", family: "tool", note: 'CodeGraph 1.6.2 index of pilot; built by "codegraph init" in 112.4 s' },
      ],
      locator: { file_path: "a.cpp", start_line: 3 },
    }),
    get_history: () => ({ items: [{ kind: "created", principal: "codegraph-pilot" }] }),
    get_completeness: () => ({
      results: [
        { constraint: "symbols_are_contained", violations: 0 },
        { constraint: "files_have_language", violations: 0 },
        { constraint: "references_resolved_or_gap", violations: 0 },
      ],
    }),
    validate_delta: (_a, key) => {
      if (key === "dev-reader-key")
        throw new ToolCallError("validate_delta", { code: "FORBIDDEN", message: "no write right", hint: "h" });
      return { valid: false, errors: [{ code: "unknown_type", hint: 'call get_ontology("technical")' }] };
    },
  };
  const client = (key: string): McpCallClient => ({
    async call<N extends ToolName>(tool: N, args: ToolInputs[N]): Promise<ToolOutputs[N]> {
      const h = handlers[tool] as ((a: ToolInputs[N], key: string) => unknown) | undefined;
      if (!h) throw new Error(`unexpected ${tool}`);
      return h(args, key) as ToolOutputs[N];
    },
    async close() {},
  });
  const commands: string[][] = [];
  const deps: SmokeDeps = {
    connect: async (_url, key) => client(key),
    bolt: async <T>(cypher: string) => {
      if (cypher.includes("ORDER BY c DESC")) return [{ id: "n-1", key: "method:a.cpp#A::f", c: 42 }] as T[];
      if (cypher.includes("[r:DEPENDS_ON]"))
        return [
          { confidence: "asserted", c: 300 },
          { confidence: "hypothesis", c: 12 },
        ] as T[];
      if (cypher.includes("[r:CONTAINS]")) return [{ confidence: "asserted", c: 100 }] as T[];
      if (cypher.includes("r.confidence")) return [] as T[];
      return [{ c: NODES }] as T[];
    },
    runCommand: async (command, args) => {
      commands.push([command, ...args]);
      applied.push(
        summary("applied", {
          id: "s-2",
          created_at: "2026-10-13T16:00:00Z",
          review: { ...summary("applied").review, mode: "auto" },
        }),
      );
      return 0;
    },
    writerKey: "dev-codegraph-key",
    appliedWaitMs: 50,
    pollMs: 1,
  };
  return { deps, commands };
}

const options = (out: string, reindex = false) => ({
  mcpUrl: "http://localhost:3000/mcp",
  apiKey: "dev-reader-key",
  boltUrl: "bolt://localhost:7687",
  boltUser: "kanopai_reader",
  boltPassword: "kanopai-dev-reader",
  reindex,
  composeFile: "compose/podman-compose.yml",
  out,
});

describe("runSmokeWith", () => {
  it("passes every check of DESIGN.md 12.4 and writes the measurement file", async () => {
    const { deps, commands } = world();
    const out = join(tmp, "docs", "smoke-pilot.md");
    const result = await runSmokeWith(options(out, true), deps);
    expect(result.checks.filter((c) => !c.ok)).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.checks.map((c) => c.name.split(".")[0])).toEqual([
      "connect to the MCP",
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
      "10",
      "11",
      "12",
      "13",
    ]);
    expect(result.checks.find((c) => c.name.startsWith("11."))?.detail).toContain("KANOPAI_SMOKE_WRITER_KEY");
    expect(commands).toEqual([
      ["podman-compose", "-f", "compose/podman-compose.yml", "run", "--rm", "--no-deps", "producer-codegraph"],
    ]);
    const md = readFileSync(out, "utf8");
    expect(md).toContain("Result: **passed**");
    expect(md).toContain("| CodeGraph index (producer run facts) | 112.4 s |");
    expect(md).toContain("| Upload (open to close) | 60.0 s |");
    expect(md).toContain("| Instruction (close to instructed) | 40.0 s |");
    expect(md).toContain("| Apply (instructed to applied) | 90.0 s |");
    expect(md).toContain(`"reaffirmed":${NODES}`);
    expect(md).toContain("| `s-1` | n/a | 0 | 60.0 s | 40.0 s | 90.0 s |");
    expect(md).toContain("| `s-2` | n/a | 0 | n/a | n/a | n/a |");
    expect(md).toContain(
      'Active links by confidence (read layer): {"asserted":400,"hypothesis":12}; 12 links at hypothesis.',
    );
  });

  it("keeps the hand-written observations of the previous measurement file", async () => {
    const out = join(tmp, "smoke-pilot.md");
    writeFileSync(out, "# Smoke test on pilot\n\nold generated part\n\n## Observations\n\nWritten by hand.\n");
    const result = await runSmokeWith(options(out), world().deps);
    expect(result.ok).toBe(true);
    const md = readFileSync(out, "utf8");
    expect(md).not.toContain("old generated part");
    expect(md).toContain("Result: **passed**");
    expect(md.endsWith("\n## Observations\n\nWritten by hand.\n")).toBe(true);
  });

  it("fails the check whose expectation does not hold, and the run", async () => {
    const { deps } = world({ graphNodes: 12 });
    const out = join(tmp, "smoke.md");
    const result = await runSmokeWith(options(out), deps);
    expect(result.ok).toBe(false);
    expect(result.checks.filter((c) => !c.ok).map((c) => c.name)).toEqual(["4. graph counts"]);
    expect(readFileSync(out, "utf8")).toContain("Result: **failed**");
    expect(readFileSync(out, "utf8")).toContain("Not run (set KANOPAI_SMOKE_REINDEX=1).");
  });

  it("stops waiting when the latest submission failed", async () => {
    const { deps } = world({ noApplied: true, latest: "invalid" });
    const result = await runSmokeWith(options(join(tmp, "smoke.md")), deps);
    expect(result.checks[1]).toMatchObject({ ok: false, detail: "latest submission s-0 is invalid" });
  });
});

describe("pnpm smoke (src/smoke.ts)", () => {
  it("exits non-zero and still writes the measurement file when the MCP does not answer", () => {
    const out = join(tmp, "smoke-pilot.md");
    const run = spawnSync(process.execPath, [fileURLToPath(new URL("../src/smoke.ts", import.meta.url))], {
      encoding: "utf8",
      timeout: 60_000,
      env: { ...process.env, KANOPAI_MCP_URL: "http://127.0.0.1:9/mcp", KANOPAI_SMOKE_OUT: out },
    });
    expect(run.status, run.stderr).toBe(1);
    expect(run.stdout).toMatch(/^FAIL connect to the MCP: /m);
    expect(readFileSync(out, "utf8")).toContain("Result: **failed**");
  });
});

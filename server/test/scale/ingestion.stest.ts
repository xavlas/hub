// Scale test of DESIGN.md 12.5 (pnpm test:scale, not part of pnpm test): a synthetic technical submission of about
// 600,000 elements through SubmissionService against the test Neo4j, then the same index again (the re-index path:
// lookups, reaffirmation, scope stream). The ingestion runs in a child process under the server's heap cap
// (--max-old-space-size=768, DESIGN.md 5.12): if the heap does not fit, the child dies and the test fails. Durations
// and heap peaks are written to docs/measurements/ingestion.md.
// KANOPAI_SCALE_ELEMENTS sets the element count (default 600000); KANOPAI_SCALE_REINDEX=0 skips the second run.
import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LIMITS } from "../../src/contract/index.ts";
import type { Store } from "../../src/store/index.ts";
import { resetDb, TEST_NEO4J_IMAGE, testStore, testStoreConfig } from "../neo4j/harness.ts";
import { ROOT, service } from "../submission/helpers.ts";
import { seedAnchors } from "../submission/scenario.ts";
import { CALLS_PER_METHOD, METHODS_PER_FILE, PER_FILE, type RunResult } from "./ingest.ts";

const TARGET = Number(process.env.KANOPAI_SCALE_ELEMENTS ?? 600_000);
const REINDEX = process.env.KANOPAI_SCALE_REINDEX !== "0";
const HEAP_CAP_MB = 768;
const FILES = Math.ceil(TARGET / PER_FILE);
const ITEMS = FILES * PER_FILE;
const NODES = FILES * (1 + METHODS_PER_FILE);
const RUNS = REINDEX ? ["synthetic index", "synthetic re-index"] : ["synthetic index"];

let store: Store;
let results: RunResult[] = [];
let child: { code: number | null; signal: string | null; stderr: string; ms: number } | null = null;

function runChild(): Promise<{ code: number | null; signal: string | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [`--max-old-space-size=${HEAP_CAP_MB}`, join(import.meta.dirname, "ingest.ts")], {
      env: {
        ...process.env,
        KANOPAI_SCALE_STORE: JSON.stringify(testStoreConfig()),
        KANOPAI_SCALE_FILES: String(FILES),
        KANOPAI_SCALE_RUNS: RUNS.join(","),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    p.stdout.on("data", (b: Buffer) => {
      stdout += b.toString("utf8");
    });
    p.stderr.on("data", (b: Buffer) => {
      stderr += b.toString("utf8");
    });
    p.on("error", reject);
    p.on("close", (code, signal) => resolve({ code, signal, stdout, stderr }));
  });
}

beforeAll(async () => {
  store = await testStore();
  await resetDb(store);
  await seedAnchors(await service(store));
  const started = Date.now();
  const r = await runChild();
  child = { code: r.code, signal: r.signal, stderr: r.stderr.slice(-4000), ms: Date.now() - started };
  results = r.stdout
    .split("\n")
    .filter((l) => l.startsWith("RESULT "))
    .map((l) => JSON.parse(l.slice("RESULT ".length)) as RunResult);
});

afterAll(async () => {
  if (results.length > 0) await writeReport();
  await store?.close();
});

describe(`ingestion of ${ITEMS} synthetic technical elements under a ${HEAP_CAP_MB} MB heap (DESIGN.md 12.5)`, () => {
  it("completes in a process capped at 768 MB of heap", () => {
    expect(child?.signal ?? null, child?.stderr).toBeNull();
    expect(child?.code, child?.stderr).toBe(0);
    expect(results.map((r) => r.label)).toEqual(RUNS);
  });

  it("instructs and applies the new graph in one queue job", () => {
    const run = results[0];
    expect(run?.failure ?? null).toBeNull();
    expect(run?.status).toBe("applied");
    expect(run?.items).toBe(ITEMS);
    expect(run?.diff?.graph_created).toBe(true);
    expect(run?.diff?.totals.nodes.created).toBe(NODES);
    expect(run?.diff?.totals.links.created).toBe(ITEMS - NODES);
    expect(run?.diff?.review.required).toBe(false);
  });

  it.runIf(REINDEX)("re-instructs the same index as a reaffirmation that writes nothing", () => {
    const run = results[1];
    expect(run?.status).toBe("applied");
    expect(run?.diff?.totals.nodes).toMatchObject({ created: 0, updated: 0, retired: 0, reaffirmed: NODES });
    expect(run?.diff?.totals.links).toMatchObject({ created: 0, updated: 0, retired: 0, reaffirmed: ITEMS - NODES });
    expect(run?.diff?.breaks_elsewhere.total).toBe(0);
  });
});

async function writeReport(): Promise<void> {
  const s = (ms: number | null) => (ms === null ? "n/a" : (ms / 1000).toFixed(1));
  const rate = (n: number, ms: number | null) => (ms && ms > 0 ? String(Math.round((n * 1000) / ms)) : "n/a");
  const rows = results.map(
    (r) =>
      `| ${r.label} | ${r.status} | ${r.items} | ${s(r.append_ms)} | ${s(r.instruct_ms)} | ${s(r.apply_ms)} | ` +
      `${rate(r.items, r.instruct_ms)} | ${rate(r.items, r.apply_ms)} | ${r.heap_peak_mb.toFixed(0)} |`,
  );
  const text = `# Ingestion measurement (pnpm test:scale)

Written by \`server/test/scale/ingestion.stest.ts\` (DESIGN.md 12.5) on ${new Date().toISOString()}.

- Synthetic technical graph: ${FILES} files, ${METHODS_PER_FILE} methods per file, one \`contains\` link per method and
  ${CALLS_PER_METHOD} \`calls\` links per method (${NODES} nodes, ${ITEMS - NODES} links), all citing one shared \`tool\`
  evidence, the shape of a CodeGraph run.
- Submitted through \`SubmissionService\` in appends of ${LIMITS.appendItems} items, in a child process started with
  \`node --max-old-space-size=${HEAP_CAP_MB}\` (the server's cap, DESIGN.md 5.12); auto-approved, so instruction and
  apply run in the same queue job; apply in transactions of ${LIMITS.writeBatch} rows.
- The second run re-submits the same index with \`replace_scope: "graph"\`: every element is reaffirmed, nothing is
  written but the graph record.
- Neo4j: \`${TEST_NEO4J_IMAGE}\` from the integration harness; Node ${process.version}. The child process
  ${child?.code === 0 ? "completed" : `exited with code ${child?.code} (signal ${child?.signal})`} in
  ${((child?.ms ?? 0) / 1000).toFixed(0)} s.
- Heap peak: \`process.memoryUsage().heapUsed\` sampled every 100 ms in the child, garbage included; staying under
  the cap is what the run proves.

| Run | Status | Items | Append (s) | Instruction (s) | Apply (s) | Instruction (items/s) | Apply (items/s) | Heap peak (MB) |
|---|---|---|---|---|---|---|---|---|
${rows.join("\n")}
`;
  await writeFile(join(ROOT, "docs/measurements/ingestion.md"), text, "utf8");
}

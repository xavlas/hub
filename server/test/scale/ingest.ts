// Child process of ingestion.stest.ts: ingests the synthetic technical graph through SubmissionService, under the
// server's heap cap (node --max-old-space-size=768, DESIGN.md 5.12), and prints one "RESULT <json>" line per run.
// Running out of heap kills the process, which is how the scale test fails on memory.
import type { DeltaItem, GraphDiff } from "../../src/contract/index.ts";
import { LIMITS } from "../../src/contract/index.ts";
import type { StoreConfig } from "../../src/store/index.ts";
import { connect } from "../../src/store/index.ts";
import { contains, file, method, P, service, technicalHeader } from "../submission/helpers.ts";

export const METHODS_PER_FILE = 60;
export const CALLS_PER_METHOD = 3;
/** One file, its methods, their containment links and their calls. */
export const PER_FILE = 1 + METHODS_PER_FILE * (2 + CALLS_PER_METHOD);

export interface RunResult {
  label: string;
  submission_id: string;
  status: string;
  failure: string | null;
  items: number;
  append_ms: number;
  instruct_ms: number | null;
  apply_ms: number | null;
  heap_peak_mb: number;
  diff: GraphDiff | null;
}

const path = (f: number) => `src/mod${f % 97}/file${f}.cpp`;
const qn = (f: number, m: number) => `Class${f}::method${m}`;

/** The items in a fixed order (nodes, then containment, then calls), generated lazily. */
function* items(files: number): Generator<DeltaItem> {
  for (let f = 0; f < files; f++) {
    yield file(path(f));
    for (let m = 0; m < METHODS_PER_FILE; m++) yield method(path(f), qn(f, m), 10 + m * 12);
  }
  for (let f = 0; f < files; f++) for (let m = 0; m < METHODS_PER_FILE; m++) yield contains(path(f), qn(f, m));
  for (let f = 0; f < files; f++) {
    for (let m = 0; m < METHODS_PER_FILE; m++) {
      for (const step of [1, 7, 31].slice(0, CALLS_PER_METHOD)) {
        const g = (f + step) % files;
        const n = (m + step) % METHODS_PER_FILE;
        yield {
          op: "upsert_link",
          type: "calls",
          source: { key: `method:${path(f)}#${qn(f, m)}` },
          target: { key: `method:${path(g)}#${qn(g, n)}` },
          attributes: { occurrences: 1, strong_occurrences: 1, max_confidence: 0.9 },
          evidence: [{ ref: "run" }],
        };
      }
    }
  }
}

function* chunks(files: number, size: number): Generator<DeltaItem[]> {
  let chunk: DeltaItem[] = [];
  for (const it of items(files)) {
    chunk.push(it);
    if (chunk.length === size) {
      yield chunk;
      chunk = [];
    }
  }
  if (chunk.length > 0) yield chunk;
}

async function main(): Promise<void> {
  const config = JSON.parse(process.env.KANOPAI_SCALE_STORE ?? "null") as StoreConfig | null;
  if (!config) throw new Error("KANOPAI_SCALE_STORE (a StoreConfig as JSON) is required");
  const files = Number(process.env.KANOPAI_SCALE_FILES ?? 0);
  const labels = (process.env.KANOPAI_SCALE_RUNS ?? "synthetic index").split(",");
  const timings = new Map<string, number>();
  const store = await connect(config);
  try {
    const svc = await service(store, {
      // Real time: the parent seeded the anchors with the test clock, whose submission ids would repeat here.
      now: () => new Date(),
      log: (message, data) => {
        if ((message === "instructed" || message === "applied") && typeof data?.submission === "string")
          timings.set(`${message}:${data.submission}`, Number(data.ms));
      },
    });
    for (const label of labels) {
      let peak = process.memoryUsage().heapUsed;
      const sampler = setInterval(() => {
        peak = Math.max(peak, process.memoryUsage().heapUsed);
      }, 100);
      try {
        const started = Date.now();
        const { submission_id: id } = await svc.open(P.codegraph, technicalHeader(label));
        let seq = 0;
        let total = 0;
        for (const chunk of chunks(files, LIMITS.appendItems)) {
          const r = await svc.append(P.codegraph, id, seq++, chunk);
          if (r.error_count > 0) throw new Error(`append ${seq - 1}: ${JSON.stringify(r.errors.slice(0, 3))}`);
          total += chunk.length;
        }
        const appendMs = Date.now() - started;
        await svc.close(P.codegraph, id);
        await svc.idle();
        const s = await svc.get(id);
        const result: RunResult = {
          label,
          submission_id: id,
          status: s.status,
          failure: s.failure,
          items: total,
          append_ms: appendMs,
          instruct_ms: timings.get(`instructed:${id}`) ?? null,
          apply_ms: timings.get(`applied:${id}`) ?? null,
          heap_peak_mb: Math.max(peak, process.memoryUsage().heapUsed) / (1024 * 1024),
          diff: s.diff,
        };
        process.stdout.write(`RESULT ${JSON.stringify(result)}\n`);
      } finally {
        clearInterval(sampler);
      }
    }
  } finally {
    await store.close();
  }
}

if (import.meta.main) {
  main().catch((e: unknown) => {
    process.stderr.write(`${e instanceof Error ? (e.stack ?? e.message) : String(e)}\n`);
    process.exitCode = 1;
  });
}

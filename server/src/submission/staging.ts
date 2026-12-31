// Staging on disk (DESIGN.md 5.2): <dataDir>/submissions/<id>/ holds the header, the appended parts, the
// validation feedback, the plan written by instruction and the reviewer's report.
import { createReadStream, createWriteStream, type WriteStream } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";

export const PLAN_FILES = {
  evidence: "evidence.ndjson",
  nodes: "nodes.ndjson",
  retire: "retire.ndjson",
  postNodes: "post-nodes.ndjson",
  evidenceUpdates: "evidence-updates.ndjson",
  events: "events.ndjson",
  graph: "graph.json",
  links: (cls: string) => `links-${cls}.ndjson`,
  postLinks: (cls: string) => `post-links-${cls}.ndjson`,
} as const;

export const REPORT_FILES = {
  impacts: "impacts.ndjson",
  duplicates: "duplicates.ndjson",
  atypical: "atypical.ndjson",
  retired: "retired.ndjson",
  statusTransitions: "status-transitions.ndjson",
} as const;

export interface StagingMeta {
  /** Kernel-built governance submissions are exempt from graph write rights (5.11). */
  exempt_rights: boolean;
  /** The principal has no write right on the graph: only add_evidence items are accepted (5.1). */
  evidence_only: boolean;
}

export class SubmissionDir {
  readonly root: string;
  constructor(dataDir: string, id: string) {
    this.root = join(dataDir, "submissions", id);
  }
  get parts(): string {
    return join(this.root, "parts");
  }
  get plan(): string {
    return join(this.root, "plan");
  }
  get report(): string {
    return join(this.root, "report");
  }
  path(...segments: string[]): string {
    return join(this.root, ...segments);
  }
  partFile(seq: number, suffix: "ndjson" | "sha256" | "errors.ndjson" | "warnings.ndjson" | "result.json"): string {
    return join(this.parts, `${seq}.${suffix}`);
  }
  planFile(name: string): string {
    return join(this.plan, name);
  }
  reportFile(name: string): string {
    return join(this.report, name);
  }
  /** Fails with EEXIST when the directory exists: an id collision must not take over another submission. */
  async create(header: unknown, meta: StagingMeta): Promise<void> {
    await mkdir(dirname(this.root), { recursive: true });
    await mkdir(this.root);
    await mkdir(this.parts);
    await writeJsonAtomic(this.path("header.json"), header);
    await writeJsonAtomic(this.path("staging.json"), meta);
  }
  async header<T>(): Promise<T> {
    return readJson<T>(this.path("header.json"));
  }
  async meta(): Promise<StagingMeta> {
    return readJson<StagingMeta>(this.path("staging.json"));
  }
  /** Sequence numbers of the completed parts (the .sha256 marker is written last), sorted. */
  async partSeqs(): Promise<number[]> {
    let names: string[];
    try {
      names = await readdir(this.parts);
    } catch {
      return [];
    }
    return names
      .filter((n) => n.endsWith(".sha256"))
      .map((n) => Number(n.slice(0, -".sha256".length)))
      .filter((n) => Number.isInteger(n))
      .sort((a, b) => a - b);
  }
  async resetPlan(): Promise<void> {
    await rm(this.plan, { recursive: true, force: true });
    await rm(this.report, { recursive: true, force: true });
    await mkdir(this.plan, { recursive: true });
    await mkdir(this.report, { recursive: true });
  }
  /** Terminal state: parts/ and plan/ go, the header, the feedback files and report/ stay (5.2). */
  async cleanupTerminal(): Promise<void> {
    await rm(this.parts, { recursive: true, force: true });
    await rm(this.plan, { recursive: true, force: true });
  }
}

export async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

export async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, "utf8")) as T;
}

/** Write then rename, so a crash never leaves a half-written file under the final name. */
export async function writeJsonAtomic(path: string, value: unknown): Promise<void> {
  await writeTextAtomic(path, JSON.stringify(value));
}

export async function writeTextAtomic(path: string, text: string): Promise<void> {
  const tmp = `${path}.tmp`;
  await writeFile(tmp, text, "utf8");
  await rename(tmp, path);
}

export async function writeNdjsonAtomic(path: string, rows: readonly unknown[]): Promise<void> {
  await writeTextAtomic(path, rows.map((r) => `${JSON.stringify(r)}\n`).join(""));
}

/** Streams the lines of an NDJSON file; a missing file is empty. */
export async function* readNdjson<T>(path: string): AsyncGenerator<T> {
  if (!(await exists(path))) return;
  const rl = createInterface({
    input: createReadStream(path, { encoding: "utf8" }),
    crlfDelay: Number.POSITIVE_INFINITY,
  });
  for await (const line of rl) {
    if (line.length > 0) yield JSON.parse(line) as T;
  }
}

export async function* readBatches<T>(path: string, size: number, skip = 0): AsyncGenerator<T[]> {
  let batch: T[] = [];
  let index = 0;
  for await (const row of readNdjson<T>(path)) {
    if (index++ < skip) continue;
    batch.push(row);
    if (batch.length >= size) {
      yield batch;
      batch = [];
    }
  }
  if (batch.length > 0) yield batch;
}

/** Page of an NDJSON file by line offset (files are immutable once written). */
export async function readPage<T>(path: string, offset: number, limit: number): Promise<{ rows: T[]; more: boolean }> {
  const rows: T[] = [];
  let index = 0;
  for await (const row of readNdjson<T>(path)) {
    if (index++ < offset) continue;
    if (rows.length === limit) return { rows, more: true };
    rows.push(row);
  }
  return { rows, more: false };
}

/** Buffered append-only NDJSON writer that respects back-pressure. */
export class NdjsonWriter {
  readonly path: string;
  private stream: WriteStream | null = null;
  private buffer: string[] = [];
  private bufferedBytes = 0;
  count = 0;
  constructor(path: string) {
    this.path = path;
  }
  async write(row: unknown): Promise<void> {
    const line = `${JSON.stringify(row)}\n`;
    this.buffer.push(line);
    this.bufferedBytes += line.length;
    this.count++;
    if (this.bufferedBytes >= 1 << 20) await this.flush();
  }
  private async flush(): Promise<void> {
    if (this.buffer.length === 0) return;
    if (this.stream === null) this.stream = createWriteStream(this.path, { flags: "a", encoding: "utf8" });
    const chunk = this.buffer.join("");
    this.buffer = [];
    this.bufferedBytes = 0;
    const stream = this.stream;
    if (!stream.write(chunk)) await new Promise<void>((resolve) => stream.once("drain", () => resolve()));
  }
  async close(): Promise<void> {
    await this.flush();
    const stream = this.stream;
    if (stream === null) {
      await writeFile(this.path, "", { flag: "a" });
      return;
    }
    this.stream = null;
    await new Promise<void>((resolve, reject) => {
      stream.once("error", reject);
      stream.end(() => resolve());
    });
  }
}

/** One writer per file name, created lazily, all closed together. */
export class WriterSet {
  private readonly dir: string;
  private readonly writers = new Map<string, NdjsonWriter>();
  constructor(dir: string) {
    this.dir = dir;
  }
  get(name: string): NdjsonWriter {
    let w = this.writers.get(name);
    if (w === undefined) {
      w = new NdjsonWriter(join(this.dir, name));
      this.writers.set(name, w);
    }
    return w;
  }
  async closeAll(): Promise<void> {
    for (const w of this.writers.values()) await w.close();
    this.writers.clear();
  }
}

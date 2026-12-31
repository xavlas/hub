// scan: read the descriptors, resolve both ends of every binding through the hub, write the delta as NDJSON (first
// line {"header": ...}, then one item per line). The file is the record of what is submitted, and the input of submit.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, createReadStream, mkdirSync, openSync, realpathSync, renameSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import type { DeltaItem, SubmissionHeader } from "@kanopai/server/contract";
import { buildHeader, buildItems, type DeltaCounts, type ResolveCounts, resolveBindings, runIdOf } from "./delta.ts";
import { type ReadFailure, readDescriptors } from "./descriptors.ts";
import type { Previous, TechnicalLookup } from "./hub.ts";

export interface ScanPipelineInput {
  app: string;
  repo: string;
  codebase: string;
  descriptorDir: string;
  technical: TechnicalLookup;
  dataAccessGraph: string;
  /** What an earlier run wrote (null when the graph does not hold the descriptor types yet). */
  previous: Previous | null;
  deltaFile: string;
  onBehalfOf: string | null;
  now?: Date;
}

export interface ScanPipelineResult {
  header: SubmissionHeader;
  resolve: ResolveCounts;
  counts: DeltaCounts;
  failures: ReadFailure[];
  deltaFile: string;
}

export class DeltaFileError extends Error {
  override name = "DeltaFileError";
}

/** The commit when CODEBASE is the root of a git work tree, otherwise the content snapshot (as producers/data-access). */
export function revisionOf(codebase: string, snapshot: string): string {
  const git = (...args: string[]) => {
    const r = spawnSync("git", ["-C", codebase, ...args], { encoding: "utf8" });
    return r.status === 0 ? r.stdout.trim() : "";
  };
  const top = git("rev-parse", "--show-toplevel");
  let same = false;
  try {
    same = top !== "" && realpathSync(top) === realpathSync(codebase);
  } catch {
    same = false;
  }
  const sha = same ? git("rev-parse", "--verify", "HEAD") : "";
  return /^[0-9a-f]{40}$/.test(sha) ? sha : `sha256:${snapshot}`;
}

export async function scanToDelta(
  p: ScanPipelineInput,
  log: (m: string) => void = () => {},
): Promise<ScanPipelineResult> {
  const { descriptors, failures } = readDescriptors(p.codebase, p.descriptorDir);
  for (const f of failures) log(`unreadable descriptor ${f.path}: ${f.reason}`);
  const { resolved, counts: resolve } = await resolveBindings(descriptors, failures, p.technical);
  const hash = createHash("sha256");
  for (const d of descriptors) hash.update(`${d.path}\u0000${d.contentHash}\n`);
  const snapshot = hash.digest("hex");
  const header = buildHeader({
    app: p.app,
    repo: p.repo,
    technicalGraph: p.technical.graph,
    dataAccessGraph: p.dataAccessGraph,
    descriptorDir: p.descriptorDir,
    runId: runIdOf(snapshot, p.now ?? new Date()),
    rev: revisionOf(p.codebase, snapshot),
    counts: resolve,
    onBehalfOf: p.onBehalfOf,
  });
  const { items, counts } = buildItems(resolved, p.technical.graph, p.previous);
  mkdirSync(dirname(p.deltaFile), { recursive: true });
  const tmp = join(dirname(p.deltaFile), `.${Date.now()}.${process.pid}.tmp`);
  const fd = openSync(tmp, "w");
  try {
    writeSync(fd, `${JSON.stringify({ header })}\n`);
    for (let i = 0; i < items.length; i += 1000) {
      writeSync(
        fd,
        `${items
          .slice(i, i + 1000)
          .map((x) => JSON.stringify(x))
          .join("\n")}\n`,
      );
    }
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, p.deltaFile);
  return { header, resolve, counts, failures, deltaFile: p.deltaFile };
}

/** Reads a delta file back: its header, then its items one at a time. */
export async function openDelta(path: string): Promise<{ header: SubmissionHeader; items: AsyncGenerator<DeltaItem> }> {
  const lines = createInterface({
    input: createReadStream(path, { encoding: "utf8" }),
    crlfDelay: Number.POSITIVE_INFINITY,
  })[Symbol.asyncIterator]();
  const first = await lines.next();
  let header: SubmissionHeader | undefined;
  try {
    header = first.done ? undefined : (JSON.parse(first.value) as { header?: SubmissionHeader }).header;
  } catch {
    header = undefined;
  }
  if (header === undefined) {
    lines.return?.();
    throw new DeltaFileError(`${path} is not a delta file: its first line must be {"header": ...}`);
  }
  async function* rest(): AsyncGenerator<DeltaItem> {
    let n = 1;
    for (let l = await lines.next(); !l.done; l = await lines.next()) {
      n++;
      if (l.value.trim() === "") continue;
      try {
        yield JSON.parse(l.value) as DeltaItem;
      } catch {
        throw new DeltaFileError(`${path}:${n}: not a JSON item`);
      }
    }
  }
  return { header, items: rest() };
}

const fmt = (m: Record<string, number>) =>
  Object.entries(m)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k} ${v}`)
    .join(", ") || "none";

/** The counts printed by scan (the dry-run summary). */
export function countLines(r: Pick<ScanPipelineResult, "resolve" | "counts" | "deltaFile">): string[] {
  const c = r.resolve;
  return [
    `descriptors read ${c.descriptors_read} (unreadable ${c.descriptors_failed}, without a bound operation ${c.descriptors_without_bindings}; pcFonction values that name no function ${c.not_function_names})`,
    `bindings ${c.bindings}: resolved both ends ${c.resolved_both_ends}, source unresolved ${c.source_unresolved}, target unresolved ${c.target_unresolved}`,
    `targets in several .pc files, none next to the class: ${c.target_ambiguous}; bindings found in several copies of the DB class: ${c.several_class_copies}`,
    `binding sources by type: ${fmt(c.sources_by_type)}`,
    `delta ${r.deltaFile}: ${r.counts.items} items; nodes ${fmt(r.counts.nodes)}; links ${fmt(r.counts.links)}`,
    `link gaps: ${fmt(r.counts.linkGaps)}; removals of an earlier run: ${fmt(r.counts.removed)}`,
  ];
}

// parse: read the Groovy files, write the delta as NDJSON (first line {"header": ...}, then one item per line), like the
// other readers. Nothing is read from the hub: the delta adds nodes, it resolves no name.
import { closeSync, mkdirSync, openSync, renameSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { openDelta, revisionOf } from "@kanopai/producer-web-ui";
import type { SubmissionHeader } from "@kanopai/server/contract";
import type { GroovyConfig } from "./config.ts";
import { buildHeader, buildItems, type DeltaCounts, runIdOf, TOOL_NAME } from "./delta.ts";
import { type ScanStats, scanGroovy } from "./scan.ts";

export { openDelta };

export type ParseInput = Pick<
  GroovyConfig,
  "app" | "repo" | "codebase" | "exclude" | "technicalGraph" | "onBehalfOf" | "deltaFile"
> & { now?: Date };

export interface ParseResult {
  header: SubmissionHeader;
  counts: DeltaCounts;
  stats: ScanStats;
  deltaFile: string;
}

export function parseToDelta(p: ParseInput, log: (m: string) => void = () => {}): ParseResult {
  const started = Date.now();
  const scan = scanGroovy({ codebase: p.codebase, exclude: p.exclude, log });
  log(`read ${scan.stats.walked} files in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  const runId = runIdOf(scan.snapshot, p.now ?? new Date());
  const uri = `${TOOL_NAME}:${runId}?rev=${revisionOf(p.codebase, scan.snapshot)}`;
  const { items, counts } = buildItems(scan, uri);
  const header = buildHeader({
    app: p.app,
    repo: p.repo,
    technicalGraph: p.technicalGraph,
    runId,
    stats: scan.stats,
    onBehalfOf: p.onBehalfOf,
  });
  mkdirSync(dirname(p.deltaFile), { recursive: true });
  const tmp = join(dirname(p.deltaFile), `.${Date.now()}.${process.pid}.tmp`);
  const fd = openSync(tmp, "w");
  try {
    writeSync(fd, `${JSON.stringify({ header })}\n`);
    for (const x of items) writeSync(fd, `${JSON.stringify(x)}\n`);
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, p.deltaFile);
  return { header, counts, stats: scan.stats, deltaFile: p.deltaFile };
}

const fmt = (m: Record<string, number>) =>
  Object.entries(m)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k} ${v}`)
    .join(", ") || "none";

/** The counts printed by parse and read by the load step: "N items" is the number of items of the delta. */
export function countLines(r: Pick<ParseResult, "counts" | "stats" | "deltaFile">): string[] {
  const c = r.counts;
  const s = r.stats;
  return [
    `delta ${r.deltaFile}: ${c.items} items`,
    `nodes: ${fmt(c.nodes)}`,
    `links: ${fmt(c.links)}`,
    `files: ${s.files} Groovy files of ${s.components} components (${s.lines} lines; ${s.ignoredTests} under src/test left out, ${s.unreadable} unreadable); ${s.filesWithoutSymbol} hold no class and no def (a script of statements only), ${s.unbalancedFiles} with unbalanced braces`,
    `symbols: ${s.classes} classes, interfaces, enums and traits (${fmt(s.byKind)}), ${s.methods} methods, ${s.functions} functions`,
  ];
}

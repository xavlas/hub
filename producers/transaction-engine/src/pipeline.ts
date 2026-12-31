// parse: read the bean files and the Java literals, resolve the classes through the hub, write the delta as NDJSON
// (first line {"header": ...}, then one item per line).
import { closeSync, mkdirSync, openSync, renameSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import type { TechnicalIndex } from "@kanopai/producer-data-access/hub";
import { openDelta, revisionOf } from "@kanopai/producer-web-ui";
import type { SubmissionHeader } from "@kanopai/server/contract";
import type { ProducerConfig } from "./config.ts";
import { buildHeader, buildItems, type DeltaCounts, runIdOf } from "./delta.ts";
import { loadProfile } from "./profile.ts";
import { type ScanStats, scanCodebase } from "./scan.ts";

export { openDelta };

export type ParseInput = Pick<
  ProducerConfig,
  "app" | "repo" | "codebase" | "exclude" | "profile" | "onBehalfOf" | "deltaFile"
> & {
  technical: TechnicalIndex;
  now?: Date;
};

export interface ParseResult {
  header: SubmissionHeader;
  counts: DeltaCounts;
  stats: ScanStats;
  deltaFile: string;
}

export async function parseToDelta(p: ParseInput, log: (m: string) => void = () => {}): Promise<ParseResult> {
  const started = Date.now();
  const scan = await scanCodebase({
    codebase: p.codebase,
    exclude: p.exclude,
    profile: loadProfile(p.profile),
    technical: p.technical,
    log,
  });
  log(`read ${scan.stats.files.walked} files in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  const header = buildHeader({
    app: p.app,
    repo: p.repo,
    technicalGraph: p.technical.graph,
    runId: runIdOf(scan.snapshot, p.now ?? new Date()),
    rev: revisionOf(p.codebase, scan.snapshot),
    stats: scan.stats,
    profile: p.profile,
    onBehalfOf: p.onBehalfOf,
  });
  const { items, counts } = buildItems(scan, p.technical.graph);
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

export function countLines(r: Pick<ParseResult, "counts" | "stats" | "deltaFile">): string[] {
  const c = r.counts;
  const s = r.stats;
  return [
    `delta ${r.deltaFile}: ${c.items} items`,
    `nodes: ${fmt(c.nodes)}`,
    `links: ${fmt(c.links)}`,
    `link gaps: ${fmt(c.linkGaps)}`,
    `links by expected level: ${fmt(c.levels)}`,
    `files: walked ${s.files.walked}, bean files ${s.files.bean_files}, Java ${s.files.java} (${s.files.java_without_technical_node} with a transaction literal and no technical node)`,
    `beans: ${s.beans.read} read, ${s.beans.abstract} abstract, ${s.beans.wrappers} wrappers, ${s.beans.direct_steps} direct steps, ${s.beans.planned_actions} planned actions, ${s.beans.other} of no kind (services, clients)`,
    `unresolved: ${s.gaps.beans} bean references, ${s.gaps.classes} classes; literals naming a transaction: ${s.literals.tool} in an engine call, ${s.literals.inference} elsewhere`,
    `ignored: ${fmt(s.ignored)}`,
  ];
}

// parse: read the repository, resolve the code and the services through the hub, write the delta as NDJSON (first
// line {"header": ...}, then one item per line).
import { closeSync, mkdirSync, openSync, renameSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import type { TechnicalIndex } from "@kanopai/producer-data-access/hub";
import { openDelta, revisionOf } from "@kanopai/producer-web-ui";
import type { SubmissionHeader } from "@kanopai/server/contract";
import type { ProducerConfig } from "./config.ts";
import { buildHeader, buildItems, type DeltaCounts, runIdOf } from "./delta.ts";
import { type ScanStats, type ServiceIndex, scanCodebase } from "./scan.ts";

export { openDelta };

export type ParseInput = Pick<
  ProducerConfig,
  "app" | "repo" | "codebase" | "exclude" | "parts" | "onBehalfOf" | "deltaFile"
> & {
  jobQueue?: ProducerConfig["jobQueue"];
  technical: TechnicalIndex;
  services: ServiceIndex;
  now?: Date;
};

export interface ParseResult {
  header: SubmissionHeader;
  counts: DeltaCounts;
  stats: ScanStats;
  deltaFile: string;
  neverStarted: string[];
}

export async function parseToDelta(p: ParseInput, log: (m: string) => void = () => {}): Promise<ParseResult> {
  const started = Date.now();
  const scan = await scanCodebase({ ...p, log });
  log(`read ${scan.stats.files.walked} files in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  const header = buildHeader({
    app: p.app,
    repo: p.repo,
    technicalGraph: p.technical.graph,
    serviceGraphs: p.services.graphs,
    runId: runIdOf(scan.snapshot, p.now ?? new Date()),
    rev: revisionOf(p.codebase, scan.snapshot),
    stats: scan.stats,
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
  return { header, counts, stats: scan.stats, deltaFile: p.deltaFile, neverStarted: scan.neverStarted };
}

const fmt = (m: Record<string, number>) =>
  Object.entries(m)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k} ${v}`)
    .join(", ") || "none";

export function countLines(r: Pick<ParseResult, "counts" | "stats" | "deltaFile" | "neverStarted">): string[] {
  const c = r.counts;
  const f = r.stats.files;
  return [
    `delta ${r.deltaFile}: ${c.items} items`,
    `nodes: ${fmt(c.nodes)}`,
    `links: ${fmt(c.links)}`,
    `link gaps: ${fmt(c.linkGaps)}`,
    `links by expected level: ${fmt(c.levels)}`,
    `start points by framework: ${fmt(r.stats.starts)}`,
    `channels by broker: ${fmt(r.stats.channels)}`,
    `gaps by kind: ${fmt(r.stats.gaps)}`,
    `files: walked ${f.walked}, Java ${f.java}, XML read ${f.xml_read}, configuration ${f.settings}, CronJob manifests ${f.yaml_cronjob}, crontabs ${f.crontab}, scripts starting a class ${f.scripts}`,
    `ignored: ${fmt(r.stats.ignored)}`,
    ...(Object.keys(r.stats.jobQueue).length > 0 ? [`job queue: ${fmt(r.stats.jobQueue)}`] : []),
    ...(r.neverStarted.length > 0 ? [`programs nothing read starts: ${r.neverStarted.join(", ")}`] : []),
  ];
}

// parse: read the service files, resolve the classes through the hub, write the delta as NDJSON (first line
// {"header": ...}, then one item per line), like the field producers.
import { closeSync, mkdirSync, openSync, renameSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import type { TechnicalIndex } from "@kanopai/producer-data-access/hub";
import { openDelta, revisionOf } from "@kanopai/producer-web-ui";
import type { SubmissionHeader } from "@kanopai/server/contract";
import type { ServicesConfig } from "./config.ts";
import { buildHeader, buildItems, type DeltaCounts, runIdOf } from "./delta.ts";
import { type ScanStats, scanServices } from "./scan.ts";

export { openDelta };

export type ParseInput = Pick<
  ServicesConfig,
  "app" | "repo" | "codebase" | "components" | "onBehalfOf" | "deltaFile"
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
  const scan = await scanServices({
    codebase: p.codebase,
    app: p.app,
    components: p.components,
    technical: p.technical,
    log,
  });
  log(
    `read ${scan.stats.files.model} service files and ${scan.stats.files.eca} ECA files of ${scan.stats.components.join(", ")} in ${((Date.now() - started) / 1000).toFixed(1)} s`,
  );
  const runId = runIdOf(scan.snapshot, p.now ?? new Date());
  const uri = `kanopai-tx:${runId}?rev=${revisionOf(p.codebase, scan.snapshot)}`;
  const { items, counts } = buildItems(scan, p.technical.graph, uri);
  const header = buildHeader({
    app: p.app,
    repo: p.repo,
    technicalGraph: p.technical.graph,
    runId,
    stats: scan.stats,
    nodes: counts.nodes,
    unresolved: counts.nodes.unresolved_reference ?? 0,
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

export function countLines(r: Pick<ParseResult, "counts" | "stats" | "deltaFile">): string[] {
  const c = r.counts;
  const s = r.stats;
  return [
    `delta ${r.deltaFile}: ${c.items} items`,
    `nodes: ${fmt(c.nodes)}`,
    `links: ${fmt(c.links)}`,
    `link gaps: ${fmt(c.linkGaps)}`,
    `files: ${s.files.model} service definition files, ${s.files.eca} ECA files, ${s.files.missing} declared but missing`,
    `services: ${s.services.read} read (${s.services.duplicates} duplicate names dropped); by engine: ${fmt(s.services.byEngine)}`,
    `checks: ${fmt(s.checks)}`,
    `ECA: ${s.eca.rules} rules in the repository, ${s.eca.held} on these services, ${s.eca.otherGraph} on services of another component, ${s.eca.triggerUnknown} on no known service; ${s.eca.actions} actions (${s.eca.actionsInGraph} to a service of this graph, ${s.eca.actionsElsewhere} named only), ${s.nextSteps} next_step links`,
    `code: ${fmt(s.code)}`,
    `attributes: ${s.entities} services with entities, ${s.groupInvokes} group services with their invoked services`,
  ];
}

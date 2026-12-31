// parse: read the controllers and widgets, resolve the code they name through the hub, write the delta as NDJSON
// (first line {"header": ...}, then one item per line). The file is the record of what is submitted, and the input of
// submit (read back by the database producer's openDelta, which this package reuses).
import { closeSync, mkdirSync, openSync, renameSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import type { TechnicalIndex } from "@kanopai/producer-data-access/hub";
import { revisionOf } from "@kanopai/producer-web-ui";
import type { GraphDiff, SubmissionHeader, SubmissionSummary } from "@kanopai/server/contract";
import { buildHeader, buildItems, type DeltaCounts, runIdOf } from "./delta.ts";
import type { HubDirectory } from "./hub.ts";
import { type ScanResult, type ScanStats, scanCodebase } from "./scan.ts";

export interface ParseInput {
  app: string;
  repo: string;
  codebase: string;
  exclude?: string[];
  components?: string[];
  webapps?: string[];
  onBehalfOf: string | null;
  deltaFile: string;
  technical: TechnicalIndex;
  hub?: HubDirectory;
  now?: Date;
}

export interface ParseResult {
  header: SubmissionHeader;
  counts: DeltaCounts;
  stats: ScanStats;
  scan: ScanResult;
  deltaFile: string;
}

export async function parseToDelta(p: ParseInput, log: (m: string) => void = () => {}): Promise<ParseResult> {
  const started = Date.now();
  const scan = await scanCodebase({
    codebase: p.codebase,
    app: p.app,
    technical: p.technical,
    log,
    ...(p.hub ? { hub: p.hub } : {}),
    ...(p.exclude ? { exclude: p.exclude } : {}),
    ...(p.components ? { components: p.components } : {}),
    ...(p.webapps ? { webapps: p.webapps } : {}),
  });
  log(`read ${scan.stats.files.walked} files in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  const header = buildHeader({
    app: p.app,
    repo: p.repo,
    technicalGraph: p.technical.graph,
    components: scan.components.map((c) => c.name),
    webapps: scan.stats.webapps,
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
  return { header, counts, stats: scan.stats, scan, deltaFile: p.deltaFile };
}

const fmt = (m: Record<string, number>) =>
  Object.entries(m)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k} ${v}`)
    .join(", ") || "none";

/** The counts printed by parse (the dry-run summary). */
export function countLines(r: Pick<ParseResult, "counts" | "stats" | "deltaFile">): string[] {
  const c = r.counts;
  const s = r.stats;
  const share = (ok: number, gaps: number) => (ok + gaps === 0 ? "-" : `${Math.round((100 * ok) / (ok + gaps))} %`);
  return [
    `delta ${r.deltaFile}: ${c.items} items`,
    `nodes: ${fmt(c.nodes)}; node gaps: ${fmt(c.nodeGaps)}`,
    `links: ${fmt(c.links)}`,
    `link gaps: ${fmt(c.linkGaps)}`,
    `links by target: ${fmt(c.byTarget)}`,
    `links by expected level: ${fmt(c.levels)}`,
    `components: ${s.components.join(", ")}; web applications: ${s.webapps.join(", ") || "none"}; controllers included ${s.controllers.included} (${s.controllers.includesMissing} missing, ${s.controllers.includesCyclic} cyclic)`,
    `files: walked ${s.files.walked}, widget files ${s.files.widgetFiles}, widgets ${fmt(s.files.widgets)}, FreeMarker ${s.files.freemarker}, controllers ${s.files.controllers}`,
    `requests: ${s.entries}; events: ${fmt(s.events)}; code_implements ${s.codeImplements.linked} linked, not linked: ${fmt(s.codeImplements.notLinked)}`,
    `views: ${s.views.resolved} resolved, ${s.views.gaps} gaps; responses: ${s.responses.resolved} resolved, ${s.responses.gaps} gaps, ignored: ${fmt(s.responses.ignored)}`,
    `includes: ${s.includes.resolved} resolved (${s.includes.viaParameter} through a context parameter), ${s.includes.gaps} gaps; outside the selected components: ${s.external} external_dependency`,
    `other applications' graphs: ${s.siblings.resolved} links to a template of another web_ui graph; fell back to a gap: ${fmt(s.siblings.graphMissing)} (graph not on the hub), ${s.siblings.nodeMissing} (node not in the graph)`,
    `code calls: ${s.code.resolved} resolved, ${s.code.gaps} gaps (${s.code.services} service actions, ${s.code.scripts} scripts); resolved ${share(s.code.resolved, s.code.gaps)}`,
    `targets: ${s.targets.resolved} resolved (${s.targets.guessed} by a guess), ${s.targets.gaps} gaps, ignored: ${fmt(s.targets.ignored)}; resolved ${share(s.targets.resolved, s.targets.gaps)}`,
    `ignored: ${fmt(s.ignored)}`,
  ];
}

function counts(c: Partial<GraphDiff["totals"]["nodes"]>): string {
  const order = ["created", "updated", "unchanged", "reaffirmed", "revived", "retired"] as const;
  return order.map((k) => `${k} ${c[k] ?? 0}`).join(", ");
}

/** The diff summary printed at the end of a run (as producers/database prints it). */
export function diffSummary(s: SubmissionSummary & { diff: GraphDiff | null }): string[] {
  const lines = [
    `submission ${s.id} ${s.status} (graph ${s.graph_id}${s.graph_version_after === null ? "" : ` version ${s.graph_version_after}`})`,
  ];
  if (s.review.required !== null) {
    lines.push(
      `review: ${s.review.required ? `required (${s.review.reasons.join(", ")})` : "not required"}${s.review.mode ? `, mode ${s.review.mode}` : ""}`,
    );
  }
  if (s.failure) lines.push(`failure: ${s.failure}`);
  const d = s.diff;
  if (d === null) {
    lines.push(`items ${s.item_count}, errors ${s.error_count}, warnings ${s.warning_count}`);
    return lines;
  }
  lines.push(`items ${d.totals.items}; nodes: ${counts(d.totals.nodes)}`);
  lines.push(`links: ${counts(d.totals.links)}`);
  const gaps = Object.entries(d.gaps_by_reason).map(([k, v]) => `${k} ${v}`);
  lines.push(`gaps by reason: ${gaps.length > 0 ? gaps.join(", ") : "none"}`);
  lines.push(`validation: ${d.validation.errors} errors, ${d.validation.warnings} warnings`);
  for (const e of d.validation.sample.slice(0, 20))
    lines.push(`  seq ${e.seq ?? "-"} item ${e.index ?? "-"} ${e.key ?? ""}: ${e.code} at ${e.path}: ${e.message}`);
  for (const c of d.completeness) lines.push(`completeness ${c.constraint}: ${c.violations} violations`);
  if (d.atypical_endpoints.count > 0) lines.push(`atypical endpoints: ${d.atypical_endpoints.count}`);
  return lines;
}

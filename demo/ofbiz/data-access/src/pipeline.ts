// scan -> delta file: the NDJSON that submit reads back ({"header": ...} then one item per line), written atomically.
import { spawnSync } from "node:child_process";
import { closeSync, mkdirSync, openSync, realpathSync, renameSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import type { DatabaseIndex, TechnicalIndex } from "@kanopai/producer-data-access/hub";
import type { SubmissionHeader } from "@kanopai/server/contract";
import { buildHeader, buildItems, type DeltaCounts, runIdOf } from "./delta.ts";
import { type ScanStats, scanCodebase } from "./scan.ts";

export interface ScanPipelineInput {
  app: string;
  repo: string;
  codebase: string;
  exclude: string[];
  technical: TechnicalIndex;
  database: DatabaseIndex;
  deltaFile: string;
  onBehalfOf: string | null;
  now?: Date;
}

export interface ScanPipelineResult {
  header: SubmissionHeader;
  counts: DeltaCounts;
  stats: ScanStats;
  deltaFile: string;
}

/** The commit when CODEBASE is the root of a git work tree, otherwise the content snapshot. */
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
  const started = Date.now();
  const scan = await scanCodebase({
    codebase: p.codebase,
    exclude: p.exclude,
    technical: p.technical,
    database: p.database,
    log,
  });
  const accesses = scan.findings.length;
  log(
    `scanned ${scan.stats.files.walked} files in ${((Date.now() - started) / 1000).toFixed(1)} s: ${accesses} accesses written`,
  );
  const header = buildHeader({
    app: p.app,
    repo: p.repo,
    technicalGraph: p.technical.graph,
    databaseGraph: p.database.graphs[0] as string,
    runId: runIdOf(scan.snapshot, p.now ?? new Date()),
    rev: revisionOf(p.codebase, scan.snapshot),
    stats: scan.stats,
    onBehalfOf: p.onBehalfOf,
  });
  const { items, counts } = buildItems(
    scan.findings,
    scan.unindexed,
    p.technical.graph,
    p.database.graphs[0] as string,
  );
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
  return { header, counts, stats: scan.stats, deltaFile: p.deltaFile };
}

const fmt = (m: Record<string, number>) =>
  Object.entries(m)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k} ${v}`)
    .join(", ") || "none";

/** The counts printed by scan: accesses by form and usage, sources, targets, what was not written. */
export function countLines(r: Pick<ScanPipelineResult, "counts" | "stats" | "deltaFile">): string[] {
  const c = r.counts;
  const s = r.stats;
  const nodes = Object.values(c.nodes).reduce((a, b) => a + b, 0);
  return [
    `delta ${r.deltaFile}: ${c.items} items (${nodes} nodes, ${c.links} links)`,
    `files: walked ${s.files.walked}, Java ${s.files.java}, Groovy ${s.files.groovy}, widget ${s.files.widget}, service definition ${s.files.service}; with entity accesses ${s.files.with_accesses}`,
    `accesses read by form and usage: ${fmt(s.forms)}`,
    `accesses written by form and usage: ${fmt(c.accessesByForm)}`,
    `links by usage: ${fmt(c.byUsage)}`,
    `links by source: ${fmt(c.bySourceType)}`,
    `links by target: ${fmt(c.byTargetType)}`,
    `links resolved ${c.resolved}; link gaps: ${fmt(c.linkGaps)}; nodes: ${fmt(c.nodes)}`,
    `sources: ${s.sources.method} accesses held by a method, ${s.sources.file} by a file node, ${s.sources.unindexed} by an unindexed file`,
    `targets: ${s.targets.resolved} accesses to a table or view of the entity model, ${s.targets.unresolved} to an unknown entity`,
    `not written (no technical node for the XML file): ${fmt(s.not_written)}`,
    `entity not named by a literal, by form: ${fmt(s.without_literal)}; literals that are not entity names ${s.not_entity_names}; unreadable XML elements ${s.unreadable_xml}`,
  ];
}

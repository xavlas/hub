// scan: read the elevated graph (functional or process, GRAPH) and what it cites, traverse from each subject's
// executable, look for each cited table and column in the code reached, and write the evidence-only delta and its
// report. Reads only; nothing is submitted.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { DeltaItem, ElementView, SubmissionHeader } from "@kanopai/server/contract";
import { type AccessIndex, loadAccessIndex, usesOf } from "./access.ts";
import { type ElevationConfig, type LinkProfile, PROFILES, profileFor } from "./config.ts";
import {
  type Candidate,
  type Executable,
  elevate,
  executableDir,
  executableStarts,
  fileOfKey,
  type Judgment,
  mainFiles,
  qualified,
  type Row,
} from "./elevate.ts";
import type { Hub } from "./hub.ts";
import { MemberResolver } from "./members.ts";
import { type Reach, type Reached, reachFrom } from "./reach.ts";
import { type Schema, SourceFiles } from "./search.ts";

export const TOOL = { name: "kanopai-elevation", version: "0.1.0" } as const;

export class MissingGraphError extends Error {
  override name = "MissingGraphError";
}

export interface ExecutableReport {
  subject: string;
  /** How the start was found: the implemented-by link, or the realized-by link and the realizing node. */
  basis: string;
  dir: string;
  main: string;
  start_files: number;
  nodes: number;
  by_type: Record<string, number>;
  depth_reached: number;
  exhausted: boolean;
  skipped_hypothesis_links: number;
  truncated: string[];
  database_targets: number;
  calls: number;
  ms: number;
}

export interface Summary {
  examined: number;
  by_outcome: Record<string, number>;
  by_link_type: Record<string, Record<string, number>>;
  raised_by_how: Record<string, number>;
  raised_by_depth: Record<string, number>;
  absent_by_treatment: Record<string, number>;
  raised_by_treatment: Record<string, number>;
  no_executable_by_reason: Record<string, number>;
  gap_by_reason: Record<string, number>;
}

export interface Report {
  run_id: string;
  started_at: string;
  ms: number;
  mcp_calls: number;
  config: { profile: LinkProfile; databaseGraphs: string[] } & Pick<
    ElevationConfig,
    "graph" | "functionalGraph" | "technicalGraph" | "dataAccessGraph" | "maxDepth" | "maxNodes" | "assertedOnly"
  >;
  access_index: Record<string, number>;
  executables: ExecutableReport[];
  text_search: { files: number; bytes: number; lines: number; missing: string[] };
  /** Calls through a member object looked at, and those bridged by reading the member's declaration. */
  member_calls: { attempts: number; bridged: number };
  summary: Summary;
  candidates: Candidate[];
  unused_judgments: string[];
  rows: Row[];
}

function inc(m: Record<string, number>, k: string, by = 1): void {
  m[k] = (m[k] ?? 0) + by;
}

export function summarize(rows: readonly Row[]): Summary {
  const s: Summary = {
    examined: rows.length,
    by_outcome: {},
    by_link_type: {},
    raised_by_how: {},
    raised_by_depth: {},
    absent_by_treatment: {},
    raised_by_treatment: {},
    no_executable_by_reason: {},
    gap_by_reason: {},
  };
  for (const r of rows) {
    inc(s.by_outcome, r.outcome);
    const t = s.by_link_type[`${r.link_type}->${r.target_type}`] ?? {};
    inc(t, r.outcome);
    s.by_link_type[`${r.link_type}->${r.target_type}`] = t;
    if (r.outcome === "raised") {
      inc(s.raised_by_how, r.reason);
      inc(s.raised_by_depth, String(r.depth ?? "?"));
      for (const tr of r.treatments) inc(s.raised_by_treatment, tr);
    }
    if (r.outcome === "absent") for (const tr of r.treatments) inc(s.absent_by_treatment, tr);
    if (r.outcome === "no_executable") inc(s.no_executable_by_reason, r.reason);
    if (r.outcome === "gap") inc(s.gap_by_reason, r.reason);
  }
  return s;
}

export function readJudgments(path: string | null): Judgment[] {
  if (path === null) return [];
  const parsed = JSON.parse(readFileSync(path, "utf8")) as { contradictions?: unknown };
  const list = Array.isArray(parsed.contradictions) ? parsed.contradictions : [];
  return list.map((j, i) => {
    const o = j as Record<string, unknown>;
    if (typeof o.link !== "string" || typeof o.note !== "string" || o.note.trim() === "")
      throw new Error(`${path}: contradictions[${i}] needs a link key and a note`);
    return { link: o.link, note: o.note.trim(), ...(typeof o.holder === "string" ? { holder: o.holder } : {}) };
  });
}

/** Relation and column names of the database graph, and view columns' origins, to read qualified names in code. */
export async function loadSchema(hub: Hub, databaseGraphs: readonly string[], index: AccessIndex): Promise<Schema> {
  const relations = new Set<string>();
  const columns = new Set<string>();
  for (const graph of databaseGraphs) {
    for (const t of ["table", "view", "materialized_view", "synonym"])
      for (const n of await hub.list(graph, "node", t)) relations.add(n.natural_key.slice(t.length + 1).toUpperCase());
    for (const n of await hub.list(graph, "node", "column"))
      columns.add(n.natural_key.slice("column:".length).toUpperCase());
  }
  const derived = new Map<string, string[]>();
  for (const [source, list] of index.carried) {
    for (const a of list) {
      if (a.type !== "derived_column" || !source.startsWith("column:") || !a.target.natural_key.startsWith("column:"))
        continue;
      const k = source.slice("column:".length);
      derived.set(k, [...(derived.get(k) ?? []), a.target.natural_key.slice("column:".length)]);
    }
  }
  return { relations, columns, derived };
}

/**
 * The database graphs the elevation reads: DATABASE_GRAPH when set; otherwise those of the application on the hub
 * (ontology database scoped on application:<APP>), else database/<APP>, which scan then reports as missing.
 */
export async function databaseGraphsOf(hub: Hub, c: ElevationConfig, log: (m: string) => void): Promise<string[]> {
  if (c.databaseGraphs !== null) return c.databaseGraphs;
  const found = await hub.databaseGraphs(c.app);
  if (found.length === 0) return [`database/${c.app}`];
  log(`database graphs of application:${c.app}: ${found.join(", ")}`);
  return found;
}

/**
 * For a profile with realized-by links: realizing node ("graph::key") -> main file, read from the implemented-by
 * links of the realizing node's graph with the profile of that graph's ontology (a functional treatment and its
 * code_implements). A realizing graph that does not exist is logged and skipped.
 */
async function realizedMains(
  hub: Hub,
  c: ElevationConfig,
  profile: LinkProfile,
  links: readonly ElementView[],
  log: (m: string) => void,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const graphs = new Set<string>();
  // A realized-by link from the graph itself comes from an unresolved_reference gap: no code to read.
  for (const l of links)
    if (profile.realizedBy.includes(l.type) && l.source && l.source.graph_id !== c.graph) graphs.add(l.source.graph_id);
  for (const g of [...graphs].sort()) {
    const info = await hub.graph(g);
    const other = info ? PROFILES[info.ontology.split("@")[0] as string] : undefined;
    if (!info || !other) {
      log(`realizing graph ${g}: ${info ? `no link profile for ${info.ontology}` : "does not exist"}, skipped`);
      continue;
    }
    const code: ElementView[] = [];
    for (const t of other.implementedBy) code.push(...(await hub.list(g, "link", t)));
    const mains = mainFiles(code, c.technicalGraph, other.implementedBy, other.subject);
    for (const [k, main] of mains) out.set(qualified(g, k), main);
    log(`realizing graph ${g}: ${mains.size} ${other.subject}s with a main file`);
  }
  return out;
}

export interface ScanResult {
  header: SubmissionHeader;
  items: DeltaItem[];
  report: Report;
}

export async function scan(
  hub: Hub,
  c: ElevationConfig,
  judgments: readonly Judgment[],
  log: (m: string) => void,
  now: () => Date = () => new Date(),
): Promise<ScanResult> {
  const started = now();
  const t0 = Date.now();
  const runId = `elevation-${started.toISOString().replace(/[-:.]/g, "").slice(0, 15)}Z`;
  const fg = await hub.graph(c.graph);
  const databaseGraphs = await databaseGraphsOf(hub, c, log);
  for (const g of [c.graph, c.technicalGraph, c.dataAccessGraph, ...databaseGraphs]) {
    if ((g === c.graph ? fg : await hub.graph(g)) === null) throw new MissingGraphError(`graph ${g} does not exist`);
  }
  const ontology = (fg as { ontology: string }).ontology;
  const profile = profileFor(ontology, c.profileOverride);
  const linkTypes = [...new Set([...profile.usesData, ...profile.implementedBy, ...profile.realizedBy])];
  const links: ElementView[] = [];
  for (const t of linkTypes) links.push(...(await hub.list(c.graph, "link", t)));
  const nodes: ElementView[] = [];
  for (const t of [profile.subject, "unresolved_reference"]) nodes.push(...(await hub.list(c.graph, "node", t)));
  // Database code an implemented-by link names (a trigger), for the DDL file that defines it.
  const programTypes = new Set(
    links.flatMap((l) =>
      l.source && profile.implementedBy.includes(l.type) && databaseGraphs.includes(l.source.graph_id)
        ? [l.source.type]
        : [],
    ),
  );
  programTypes.add("trigger");
  for (const g of databaseGraphs)
    for (const t of [...programTypes].sort()) nodes.push(...(await hub.list(g, "node", t)));
  log(`${ontology} ${c.graph}: ${links.length} ${linkTypes.join(", ")} links; subject ${profile.subject}`);
  const realized = await realizedMains(hub, c, profile, links, log);
  const index: AccessIndex = await loadAccessIndex(
    hub,
    { dataAccess: c.dataAccessGraph, database: databaseGraphs },
    log,
  );

  const sources = new SourceFiles(c.codebase);
  const members = new MemberResolver(hub, sources, c.technicalGraph);
  const resolveMember = (caller: Reached, name: string) => members.resolve(caller, name);
  const executables = new Map<string, Executable>();
  const reports: ExecutableReport[] = [];
  const reached = new Map<string, { dir: string; starts: number; reach: Reach; uses: Executable["uses"] }>();
  for (const [subject, start] of [...executableStarts(links, c.technicalGraph, profile, realized)].sort()) {
    const main = start.key;
    let r = reached.get(main);
    if (r === undefined) {
      const dir = executableDir(fileOfKey(main));
      const starts =
        start.type === "file"
          ? (await hub.labelled(c.technicalGraph, "file", dir)).filter((f) => f.natural_key.startsWith(`file:${dir}`))
          : (await hub.labelled(c.technicalGraph, start.type, start.label)).filter((n) => n.natural_key === main);
      if (starts.length === 0) {
        log(`${subject}: start ${main} not found in ${c.technicalGraph}`);
        continue;
      }
      const reach = await reachFrom(hub, dir, starts, { ...c, resolveMember });
      r = { dir, starts: starts.length, reach, uses: usesOf(reach, index, c.dataAccessGraph) };
      reached.set(main, r);
    }
    const { dir, reach, uses } = r;
    executables.set(subject, { subject, dir, main, reach, uses });
    const byType: Record<string, number> = {};
    for (const n of reach.nodes.values()) inc(byType, n.type);
    reports.push({
      subject,
      basis: start.basis,
      dir,
      main,
      start_files: r.starts,
      nodes: reach.nodes.size,
      by_type: byType,
      depth_reached: reach.depthReached,
      exhausted: reach.exhausted,
      skipped_hypothesis_links: reach.skippedHypothesis,
      truncated: reach.truncated,
      database_targets: uses.size,
      calls: reach.calls,
      ms: reach.ms,
    });
    log(
      `${subject} ${dir} (${start.basis}): ${r.starts} start nodes, ${reach.nodes.size} nodes to depth ${reach.depthReached}` +
        `${reach.exhausted ? " (node budget exhausted)" : ""}, ${reach.skippedHypothesis} hypothesis links not followed, ` +
        `${uses.size} database targets, ${reach.calls} calls, ${reach.ms} ms`,
    );
  }

  const schema = await loadSchema(hub, databaseGraphs, index);
  const result = elevate({
    graph: c.graph,
    profile,
    technicalGraph: c.technicalGraph,
    databaseGraphs,
    nodes,
    links,
    executables,
    sources,
    schema,
    judgments,
  });
  const header: SubmissionHeader = {
    graph: c.graph,
    ontology,
    title: `Elevation of ${c.graph}: code evidence from the code reachable from each executable`,
    tool: { ...TOOL, run_id: runId },
    ...(c.onBehalfOf === null ? {} : { on_behalf_of: { person: c.onBehalfOf } }),
  };
  const report: Report = {
    run_id: runId,
    started_at: started.toISOString(),
    ms: Date.now() - t0,
    mcp_calls: hub.calls,
    config: {
      graph: c.graph,
      profile,
      functionalGraph: c.functionalGraph,
      technicalGraph: c.technicalGraph,
      dataAccessGraph: c.dataAccessGraph,
      databaseGraphs,
      maxDepth: c.maxDepth,
      maxNodes: c.maxNodes,
      assertedOnly: c.assertedOnly,
    },
    access_index: index.counts,
    executables: reports,
    text_search: { files: sources.files, bytes: sources.bytes, lines: sources.lines, missing: sources.missing },
    member_calls: { attempts: members.attempts, bridged: members.bridged },
    summary: summarize(result.rows),
    candidates: result.candidates,
    unused_judgments: result.unusedJudgments,
    rows: result.rows,
  };
  return { header, items: result.items, report };
}

export function writeOutputs(path: string, r: ScanResult): string {
  mkdirSync(dirname(path), { recursive: true });
  const lines = [JSON.stringify({ header: r.header }), ...r.items.map((it) => JSON.stringify(it))];
  writeFileSync(path, `${lines.join("\n")}\n`);
  const reportPath = `${path.replace(/\.ndjson$/, "")}.report.json`;
  writeFileSync(reportPath, `${JSON.stringify(r.report, null, 2)}\n`);
  return reportPath;
}

export function summaryLines(r: Report): string[] {
  const fmt = (m: Record<string, number>) =>
    Object.entries(m)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => `${k} ${v}`)
      .join(", ") || "none";
  return [
    `examined ${r.summary.examined} links: ${fmt(r.summary.by_outcome)}`,
    `raised by kind of use: ${fmt(r.summary.raised_by_how)}`,
    `raised by depth: ${fmt(r.summary.raised_by_depth)}`,
    `absent by treatment: ${fmt(r.summary.absent_by_treatment)}`,
    `not examined (no executable): ${fmt(r.summary.no_executable_by_reason)}`,
    `gaps: ${fmt(r.summary.gap_by_reason)}`,
    `contradiction candidates ${r.candidates.length}; judgments not matched ${r.unused_judgments.length}`,
    `text search: ${r.text_search.files} files, ${r.text_search.lines} lines read, ${r.text_search.missing.length} missing`,
    `member calls: ${r.member_calls.attempts} looked at, ${r.member_calls.bridged} bridged to a method of the member's type`,
    `run ${r.run_id}: ${r.mcp_calls} MCP calls, ${(r.ms / 1000).toFixed(1)} s`,
  ];
}

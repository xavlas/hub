// scan: read the codebase, resolve both ends through the hub, write the delta as NDJSON (first line {"header": ...},
// then one item per line). The file is the record of what is submitted, and the input of submit.
import { spawnSync } from "node:child_process";
import { closeSync, createReadStream, mkdirSync, openSync, realpathSync, renameSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import type { ApplicationPaths, DeltaItem, SubmissionHeader } from "@kanopai/server/contract";
import type { CppAccessSettings } from "./cpp-access.ts";
import { buildHeader, buildItems, type DeltaCounts, runIdOf } from "./delta.ts";
import type { DatabaseIndex, TechnicalIndex } from "./hub.ts";
import { Resolver } from "./resolve.ts";
import { type ScanStats, scanCodebase } from "./scan.ts";

export interface ScanPipelineInput {
  app: string;
  repo: string;
  codebase: string;
  exclude: string[];
  owner: string;
  technical: TechnicalIndex;
  database: DatabaseIndex;
  deltaFile: string;
  onBehalfOf: string | null;
  profile?: "pilot" | "java";
  /** False (PROC_BRIDGE=0): Pro*C files are not read. */
  proc?: boolean;
  /** Pilot profile: the conventions of the C++ access classes. */
  cppAccess?: CppAccessSettings;
  procedureBaseClasses?: readonly string[];
  procedureNameMethods?: readonly string[];
  hibernateConfigs?: readonly { path: string; graph: string }[];
  jpaGraph?: string | null;
  jpaUnits?: readonly { unit: string; graph: string }[];
  /** Java profile: the parts of a shared repository (APPLICATION_PATHS); each element carries its application. */
  applications?: ApplicationPaths;
  now?: Date;
}

export interface ScanPipelineResult {
  header: SubmissionHeader;
  counts: DeltaCounts;
  stats: ScanStats;
  deltaFile: string;
}

export class DeltaFileError extends Error {
  override name = "DeltaFileError";
}

/** The commit when CODEBASE is the root of a git work tree, otherwise the content snapshot (as producers/database). */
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
    resolver: new Resolver(p.database, p.owner),
    ...(p.profile ? { profile: p.profile } : {}),
    ...(p.proc === undefined ? {} : { proc: p.proc }),
    ...(p.cppAccess ? { cppAccess: p.cppAccess } : {}),
    ...(p.procedureBaseClasses ? { procedureBaseClasses: p.procedureBaseClasses } : {}),
    ...(p.procedureNameMethods ? { procedureNameMethods: p.procedureNameMethods } : {}),
    ...(p.hibernateConfigs ? { hibernateConfigs: p.hibernateConfigs } : {}),
    ...(p.jpaGraph ? { jpaGraph: p.jpaGraph } : {}),
    ...(p.jpaUnits ? { jpaUnits: p.jpaUnits } : {}),
    log,
  });
  for (const w of scan.stats.warnings) log(`warning: ${w}`);
  log(
    `scanned ${scan.stats.files.walked} files in ${((Date.now() - started) / 1000).toFixed(1)} s: ${scan.findings.length} findings`,
  );
  // The pilot profile writes 1.2.0, which has no application attribute: the map is for the Java profile.
  const applications = p.profile === "java" ? (p.applications ?? { parts: [] }) : { parts: [] };
  if (p.profile !== "java" && (p.applications?.parts.length ?? 0) > 0)
    log("warning: APPLICATION_PATHS is read by the Java profile only; the pilot profile writes data_access@1.2.0");
  const header = buildHeader({
    app: p.app,
    repo: p.repo,
    technicalGraph: p.technical.graph,
    databaseGraphs: p.database.graphs,
    runId: runIdOf(scan.snapshot, p.now ?? new Date()),
    rev: revisionOf(p.codebase, scan.snapshot),
    stats: scan.stats,
    onBehalfOf: p.onBehalfOf,
    ...(p.profile ? { profile: p.profile } : {}),
    applications: applications.parts.length > 0,
  });
  const { items, counts } = buildItems(
    scan.findings,
    scan.unindexed,
    p.technical.graph,
    p.database.graphs,
    scan.declarations,
    scan.descriptors,
    scan.repositories,
    applications,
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
export function countLines(r: Pick<ScanPipelineResult, "counts" | "stats" | "deltaFile">): string[] {
  const c = r.counts;
  const s = r.stats;
  const sum = (m: Record<string, number>) => Object.values(m).reduce((a, b) => a + b, 0);
  return [
    `delta ${r.deltaFile}: ${c.items} items (${sum(c.nodes)} nodes, ${sum(c.links)} links)`,
    `nodes by type: ${fmt(c.nodes)}; node gaps: ${fmt(c.nodeGaps)}`,
    `links by type: ${fmt(c.links)}`,
    `links by source: ${fmt(c.bySourceType)}`,
    `links by target: ${fmt(c.byTargetType)}`,
    `links resolved ${c.resolved}; link gaps: ${fmt(c.linkGaps)}`,
    `links by expected level: ${fmt(c.levels)}`,
    `links by type and level: ${fmt(c.byTypeAndLevel)}`,
    `evidence: ${fmt(c.evidence)}`,
    `files: walked ${s.files.walked}, Pro*C ${s.files.proc} (${s.files.proc_unindexed} without a technical node), code with SQL strings ${s.files.code_with_sql}, CONST headers ${s.files.const_headers}, DB headers ${s.files.db_headers}, host structure headers ${s.files.host_struct_headers}, JPA ${s.files.jpa}`,
    ...(s.proc_skipped === null ? [] : [`Pro*C left out (PROC_BRIDGE=0): ${s.proc_skipped} .pc files not read`]),
    ...((s.cpp_access?.access_classes ?? 0) > 0 && s.cpp_access
      ? [
          `C++ access classes: ${s.cpp_access.access_classes} (${s.cpp_access.access_classes_with_table} name their table) among ${s.cpp_access.classes} classes; ${s.cpp_access.calls} calls and searches read in ${s.cpp_access.functions} functions: ${s.cpp_access.accesses} accesses, ${s.cpp_access.guesses} of them guesses; not read: ${fmt(s.cpp_access.unread)}`,
        ]
      : []),
    ...(Object.keys(c.byOperation).length > 0
      ? [`embedded_sql links by operation (a link may have several): ${fmt(c.byOperation)}`]
      : []),
    `EXEC SQL: ${s.exec_sql.statements} statements (${s.exec_sql.with_names} naming objects, ${s.exec_sql.in_unindexed_files} in files without a technical node); by verb: ${fmt(s.exec_sql.by_verb)}`,
    `SQL string groups: ${s.literals.sql_groups} (${s.literals.statements} statements, ${s.literals.fragments} fragments)`,
    `names: ${s.names.resolved} resolved, ${s.names.gaps} gaps, ${s.names.ignored} ignored (${fmt(s.ignored)})`,
    `technical: ${s.technical.files_found} files found, ${s.technical.files_missing} without a node; occurrences held by a method or function ${s.technical.method_sources}, by a file ${s.technical.file_sources}`,
    ...(s.spring_data.repositories > 0 || s.spring_data.mongo_repositories > 0
      ? [
          `Spring Data: ${s.spring_data.repositories} repositories (${s.spring_data.base_interfaces} base interfaces, ${s.spring_data.mongo_repositories} MongoDB not read), ${s.spring_data.declared_methods} declared methods (${s.spring_data.derived_queries} derived queries, ${s.spring_data.queries} @Query of which ${s.spring_data.native_queries} native), ${s.spring_data.inherited_calls} calls to inherited methods (${s.spring_data.guessed_calls} on a guessed receiver), ${s.spring_data.declared_calls} calls to declared methods left to the technical graph`,
        ]
      : []),
    ...(s.files.hbm > 0 ||
    s.literals.procedure_calls > 0 ||
    s.files.procedure_classes > 0 ||
    s.entity_accesses.calls > 0
      ? [
          `Java profile: ${s.files.hbm} Hibernate mappings, ${s.literals.procedure_calls} stored-procedure calls, ${s.files.procedure_classes} procedure classes, ${s.entity_accesses.calls} entity accesses (${s.entity_accesses.hql} HQL, ${s.entity_accesses.unmapped} without a mapping)`,
        ]
      : []),
    ...s.warnings.map((w) => `warning: ${w}`),
  ];
}

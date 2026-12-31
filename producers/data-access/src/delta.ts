// The delta of data_access@1.2.0 (catalog/data_access/1.2.0.yaml; the scanner writes only types of 1.1.0): findings merged into one link per (type, source,
// target) under the default link key, the unindexed_file nodes that hold links, the headers that declare their
// functions, and the unresolved_object gaps.
// Evidence: a link from a technical node cites code on that node (or inference when the match was a guess); a link
// from an unindexed_file cites the scan's shared tool evidence (or its inference evidence for a guess). A Pro*C file
// that the technical graph holds (CodeGraph read it through the Pro*C bridge) is a technical source like any other:
// its function nodes, else its file node, and no unindexed_file is emitted for it.
import {
  type ApplicationPaths,
  type AttrValue,
  applicationOf,
  type DeltaItem,
  type EvidenceInput,
  type GapReason,
  type SubmissionHeader,
  type UpsertLinkItem,
  type UpsertNodeItem,
} from "@kanopai/server/contract";
import type { ExpectedKind, Target } from "./resolve.ts";
import type {
  Declaration,
  Finding,
  HbmDescriptor,
  Host,
  LinkType,
  RepositoryLink,
  ScanStats,
  Source,
  UnindexedFile,
} from "./scan.ts";

// 1.2.0 adds the descriptor types that producers/descriptors writes as a delta into the same graph; the scanner's first
// run at 1.2.0 migrates the graph (a replace, reviewed as ontology_version_change).
export const ONTOLOGY_REF = "data_access@1.2.0";
// The Java profile writes the types of 1.3.0 (Hibernate mappings, the hibernate host). The pilot profile stays on
// 1.2.0: producers/descriptors writes 1.2.0 deltas into the same graph, and both move to 1.3.0 together.
export const JAVA_ONTOLOGY_REF = "data_access@1.3.0";
export const TOOL_NAME = "kanopai-scan";
export const TOOL_VERSION = "0.3.0";
export const JAVA_TOOL_VERSION = "0.4.0";
// 1.4.0 (Spring Data, and the application of each element of a shared repository) only when the run writes one of
// them: a Java code base without Spring Data, read without an application map, keeps exactly the delta of 1.3.0.
export const SPRING_ONTOLOGY_REF = "data_access@1.4.0";
export const SPRING_TOOL_VERSION = "0.5.0";
const MAX_SITES = 8;

export interface HeaderInput {
  app: string;
  repo: string;
  technicalGraph: string;
  /** Every database graph searched, in order (one per schema). */
  databaseGraphs: readonly string[];
  runId: string;
  rev: string;
  stats: ScanStats;
  onBehalfOf: string | null;
  profile?: "pilot" | "java";
  /** Java profile: an application map was given (APPLICATION_PATHS), so elements carry their application. */
  applications?: boolean;
}

/** Whether a Java run writes the types of 1.4.0. */
export function writesSpring(stats: ScanStats, applications: boolean): boolean {
  return stats.spring_data.repositories > 0 || applications;
}

export function runIdOf(snapshot: string, at: Date): string {
  return `${snapshot.slice(0, 16)}-${at.toISOString().replace(/[-:]|\.\d+/g, "")}`;
}

function javaHeader(h: HeaderInput): SubmissionHeader {
  const uri = `kanopai-scan:${h.runId}?rev=${h.rev}`;
  const f = h.stats.files;
  const spring = writesSpring(h.stats, h.applications === true);
  const sd = h.stats.spring_data;
  const version = spring ? SPRING_TOOL_VERSION : JAVA_TOOL_VERSION;
  const header: SubmissionHeader = {
    graph: `data_access/${h.app}`,
    ontology: spring ? SPRING_ONTOLOGY_REF : JAVA_ONTOLOGY_REF,
    title: `Database access of ${h.app} found in its Java code (${f.code_with_sql} files with SQL strings, ${h.stats.literals.procedure_calls} stored-procedure calls, ${f.procedure_classes} procedure classes, ${h.stats.entity_accesses.calls} entity accesses, ${f.jpa} JPA files, ${f.hbm} Hibernate mappings${spring ? `, ${sd.repositories} Spring Data repositories` : ""})`,
    scope: [`application:${h.app}`, `repository:${h.repo}`],
    perimeter: {
      covers:
        `Every Java file and Hibernate mapping file of repository:${h.repo}: SQL in string literals (JDBC, JPA and ` +
        "Hibernate native queries), stored-procedure calls ({call ...} and classes that extend the procedure base " +
        "classes, directly or through classes of the code), entity accesses (Criteria, get, load, save, update, " +
        "delete, merge, persist on an entity class or a new instance, typed queries, HQL and JPQL strings) resolved " +
        "to tables through the mappings, JPA entities, the classes, ids, properties and " +
        `sequence generators of the .hbm.xml mappings; sources resolved in ${h.technicalGraph}, targets in ${h.databaseGraphs.join(", ") || "no database graph (tables kept as gaps)"}`,
      excludes: [
        "HQL and JPQL held in named queries, in constants of other classes or built at run time; calls on an " +
          "entity held in a variable (its type is not inferred); <sql-query> elements of the mappings",
        "SQL assembled from variables (only the literal fragments are read, as dynamic and inference)",
        "MyBatis or iBATIS mappers, Spring JdbcTemplate SQL built from constants of other classes",
        "unqualified columns of statements that name several relations (only the relations are linked)",
      ],
      depth: "relations, columns, sequences and routines named by each statement, mapping and entity",
      coverage: "complete",
    },
    replace_scope: "graph",
    keep_contributions: true,
    tool: { name: TOOL_NAME, version, run_id: h.runId },
    evidence_catalog: {
      scan: {
        family: "tool",
        target: { uri },
        note:
          `Code scanner ${version}, Java profile: a deterministic read of ${f.hbm} Hibernate mapping files ` +
          `(configuration the technical indexer does not read) and of the SQL strings of ${f.code_with_sql} Java files, ` +
          "cited as code on the technical node that holds them.",
      },
      scan_guess: {
        family: "inference",
        target: { uri: `${uri}#guess` },
        note: "A match that needed a guess: a column a Hibernate mapping leaves to its default name (the property's).",
      },
    },
    ...(h.onBehalfOf === null ? {} : { on_behalf_of: { person: h.onBehalfOf } }),
  };
  if (spring && header.perimeter) {
    header.perimeter.covers +=
      `; Spring Data repositories (${sd.repositories}): the entity each one manages (its generic argument, through ` +
      "base interfaces of the code), its derived queries, CRUD methods and @Query (JPQL and native), and the calls " +
      `to the methods it inherits (${sd.inherited_calls}, ${sd.guessed_calls} on a receiver whose type is guessed from its name)`;
    header.perimeter.excludes?.push(
      "Spring Data: Specifications, Querydsl, Query by Example, custom fragment implementations, repositories built " +
        "at run time, MongoDB repositories (a document collection is not a table); the columns of a derived query " +
        "only when the database graph holds them",
    );
  }
  return header;
}

export function buildHeader(h: HeaderInput): SubmissionHeader {
  if (h.profile === "java") return javaHeader(h);
  const uri = `kanopai-scan:${h.runId}?rev=${h.rev}`;
  const f = h.stats.files;
  const cpp = h.stats.cpp_access;
  const noProc = h.stats.proc_skipped !== null;
  return {
    graph: `data_access/${h.app}`,
    ontology: ONTOLOGY_REF,
    title: `Database access of ${h.app} found in its code (${f.proc} Pro*C files, ${f.code_with_sql} files with SQL strings, ${f.const_headers + f.db_headers + f.host_struct_headers} headers, ${f.jpa} JPA files)`,
    scope: [`application:${h.app}`, `repository:${h.repo}`],
    perimeter: {
      covers:
        `Every file of repository:${h.repo} outside the DDL root: ${noProc ? "" : "EXEC SQL of Pro*C files, "}SQL in C, C++ and Java ` +
        "string literals, Tab/Tab/CONST_*.h length constants, SI_/SAI_ host structures, DB*.h table, key and NTUPLE row " +
        "constants, JPA entities; " +
        (cpp && cpp.access_classes > 0
          ? `the ${cpp.access_classes} C++ access classes (${cpp.access_classes_with_table} name their table) and the methods that call them; `
          : "") +
        `sources resolved in ${h.technicalGraph}, targets in ${h.databaseGraphs.join(", ") || "no database graph (tables kept as gaps)"}`,
      excludes: [
        ...(noProc ? [`Pro*C files (${h.stats.proc_skipped} .pc files left out, PROC_BRIDGE=0)`] : []),
        ...(cpp && cpp.access_classes > 0
          ? [
              "C++ accesses whose object or table is not read: " +
                (Object.entries(cpp.unread)
                  .sort(([x], [y]) => (x < y ? -1 : 1))
                  .map(([k, v]) => `${k} ${v}`)
                  .join(", ") || "none"),
            ]
          : []),
        "SQL assembled from variables (only the literal fragments are read, as dynamic and inference)",
        "the fields of SI_<table> host structures (the technical graph has no field nodes for them) and the " +
          "DBxxx::GetSelClause column literals of the in-house data layer",
        "unqualified columns of statements that name several relations (only the relations are linked)",
        "JPQL (@NamedQuery) and SQL in files the technical indexer reads as other languages (XML, reports)",
      ],
      depth: "relations, columns, sequences and routines named by each statement, constant and mapping",
      coverage: "complete",
    },
    replace_scope: "graph",
    keep_contributions: true,
    tool: { name: TOOL_NAME, version: TOOL_VERSION, run_id: h.runId },
    evidence_catalog: {
      scan: {
        family: "tool",
        target: { uri },
        note:
          `Code scanner ${TOOL_VERSION}: a deterministic read of ${h.stats.exec_sql.statements} EXEC SQL statements in ` +
          `${f.proc} Pro*C files, of which ${h.stats.exec_sql.in_unindexed_files} statements in ` +
          `${f.proc_unindexed} files that ${h.technicalGraph} does not index (the others are cited as code on the ` +
          "technical node that holds them). Names read by the DDL producer's own SQL scanner.",
      },
      scan_guess: {
        family: "inference",
        target: { uri: `${uri}#guess` },
        note: "A match that needed a guess: a SQL fragment assembled at run time in a Pro*C file.",
      },
    },
    ...(h.onBehalfOf === null ? {} : { on_behalf_of: { person: h.onBehalfOf } }),
  };
}

interface Agg {
  key: string;
  type: LinkType;
  source: Source;
  target: Target;
  occurrences: number;
  firstLine: number;
  sites: string[];
  operations: Set<string>;
  functions: Set<string>;
  hosts: Set<Host>;
  dynamicOnly: boolean;
  explicit: Finding | null;
  guessed: Finding | null;
  constants: Finding[];
  mapping: Finding | null;
}

export interface DeltaCounts {
  items: number;
  nodes: Record<string, number>;
  links: Record<string, number>;
  bySourceType: Record<string, number>;
  byTargetType: Record<string, number>;
  /** embedded_sql links by operation; a link of several operations counts in each. */
  byOperation: Record<string, number>;
  resolved: number;
  nodeGaps: Record<string, number>;
  linkGaps: Record<string, number>;
  evidence: Record<string, number>;
  /** Expected level: asserted (code or tool evidence) or hypothesis (inference only). */
  levels: Record<string, number>;
  byTypeAndLevel: Record<string, number>;
}

export function emptyCounts(): DeltaCounts {
  return {
    items: 0,
    nodes: {},
    links: {},
    bySourceType: {},
    byTargetType: {},
    byOperation: {},
    resolved: 0,
    nodeGaps: {},
    linkGaps: {},
    evidence: {},
    levels: {},
    byTypeAndLevel: {},
  };
}

function bump(m: Record<string, number>, k: string, n = 1): void {
  m[k] = (m[k] ?? 0) + n;
}

function targetKey(t: Target): string {
  return t.kind === "db" ? t.key : `unresolved:${t.name}`;
}

function aggKey(f: Finding): string {
  return `${f.type}|${f.source.kind}|${f.source.key}|${targetKey(f.target)}`;
}

/** Merges findings into links: one per (type, source, target), as the default link key does. */
export function aggregate(findings: readonly Finding[]): Agg[] {
  const byKey = new Map<string, Agg>();
  for (const f of findings) {
    const k = aggKey(f);
    let a = byKey.get(k);
    if (a === undefined) {
      a = {
        key: k,
        type: f.type,
        source: f.source,
        target: f.target,
        occurrences: 0,
        firstLine: f.line,
        sites: [],
        operations: new Set(),
        functions: new Set(),
        hosts: new Set(),
        dynamicOnly: true,
        explicit: null,
        guessed: null,
        constants: [],
        mapping: null,
      };
      byKey.set(k, a);
    }
    a.occurrences++;
    a.firstLine = Math.min(a.firstLine, f.line);
    const site = `${f.path}:${f.line}`;
    if (a.sites.length < MAX_SITES && !a.sites.includes(site)) a.sites.push(site);
    if (f.operation) a.operations.add(f.operation);
    if (f.fn) a.functions.add(f.fn);
    if (f.host) a.hosts.add(f.host);
    if (!f.dynamic) a.dynamicOnly = false;
    if (f.guess) a.guessed ??= f;
    else a.explicit ??= f;
    if (f.constant && !a.constants.some((c) => c.constant?.name === f.constant?.name)) a.constants.push(f);
    a.mapping ??= f.mapping ? f : null;
  }
  return [...byKey.values()].sort((x, y) => (x.key < y.key ? -1 : 1));
}

function sourceRef(s: Source, technicalGraph: string): UpsertLinkItem["source"] {
  return s.kind === "technical" ? { key: s.key, graph: technicalGraph } : { key: s.key };
}

function targetRef(t: Target): UpsertLinkItem["target"] {
  return t.kind === "db" ? { key: t.key, graph: t.graph } : { key: `unresolved:${t.name}` };
}

function evidenceOf(a: Agg, technicalGraph: string): { evidence: EvidenceInput[]; family: string } {
  const f = a.explicit ?? (a.guessed as Finding);
  const citation = `${f.path}:${f.line}`;
  // A Hibernate mapping is configuration the technical indexer does not read: the scanner's tool evidence.
  if (a.source.kind === "unindexed" || f.viaConfig) {
    return a.explicit
      ? { evidence: [{ ref: "scan" }], family: "tool" }
      : { evidence: [{ ref: "scan_guess" }], family: "inference" };
  }
  const target = { element: { key: a.source.key, graph: technicalGraph } };
  // The call or the HQL an entity access was read from: the link has no attribute for it, the evidence says it.
  if (a.explicit) {
    const statement = a.explicit.statement;
    return {
      evidence: [{ family: "code", target, citation, ...(statement ? { note: `statement: ${statement}` } : {}) }],
      family: "code",
    };
  }
  const note = [f.why, f.statement ? `statement: ${f.statement}` : undefined].filter(Boolean).join("; ");
  return {
    evidence: [{ family: "inference", target, citation, ...(note ? { note } : {}) }],
    family: "inference",
  };
}

const HOST_ORDER: Host[] = ["proc", "occi", "odbc", "jdbc", "jpa_native", "hibernate", "jpql", "spring_data", "other"];

function linkItem(
  a: Agg,
  technicalGraph: string,
  databaseGraphs: readonly string[],
): { item: UpsertLinkItem; family: string } {
  const attributes: Record<string, AttrValue> = {};
  if (a.type === "embedded_sql" || a.type === "header_constant") {
    attributes.occurrences = a.occurrences;
    attributes.first_line = a.firstLine;
    attributes.sites = a.sites;
  }
  if (a.type === "embedded_sql") {
    attributes.operations = [...a.operations].sort();
    attributes.host = HOST_ORDER.find((h) => a.hosts.has(h)) ?? "other";
    if (a.source.kind === "unindexed" && a.functions.size > 0) attributes.functions = [...a.functions].sort();
    attributes.dynamic = a.dynamicOnly;
  } else if (a.type === "header_constant") {
    const first = a.constants[0]?.constant as NonNullable<Finding["constant"]>;
    attributes.constant_name = first.name;
    if (first.value !== "") attributes.constant_value = first.value;
    attributes.constant_role = first.role;
    if (a.constants.length > 1) {
      attributes.other_constants = a.constants.slice(1).map((c) => `${c.constant?.name}=${c.constant?.value}`);
    }
  } else {
    const m = (a.mapping as Finding).mapping as NonNullable<Finding["mapping"]>;
    attributes.mechanism = m.mechanism;
    attributes.mapped_name = m.mappedName;
    if (m.defaulted) attributes.defaulted = true;
    attributes.first_line = a.firstLine;
  }
  const { evidence, family } = evidenceOf(a, technicalGraph);
  const item: UpsertLinkItem = {
    op: "upsert_link",
    type: a.type,
    source: sourceRef(a.source, technicalGraph),
    target: targetRef(a.target),
    attributes,
    evidence,
  };
  if (a.target.kind === "unresolved") {
    item.gap = {
      reason: a.target.reason,
      detail:
        (a.target.reason === "ambiguity" || a.target.entity === true) && a.target.detail
          ? a.target.detail
          : `${a.target.name} (${a.target.expected}) is not in ${databaseGraphs.join(", ")}${a.target.candidates?.length ? `; relations with that column: ${a.target.candidates.join(", ")}` : ""}`,
    };
  }
  return { item, family };
}

interface Unresolved {
  name: string;
  expected: ExpectedKind;
  reason: GapReason;
  candidates: Set<string>;
  occurrences: number;
  sources: Set<string>;
  detail: string | null;
}

function unresolvedDetail(u: Unresolved): string {
  if (u.reason === "external_dependency")
    return `${u.name} is owned by another schema or reached through a database link`;
  if (u.reason === "ambiguity")
    return `${u.name}: the column is not in this relation, and several other relations have it`;
  return `${u.name} (${u.expected}) is used by the code but defined in no file read by the DDL producer`;
}

function unresolvedNodes(aggs: readonly Agg[], databaseGraphs: readonly string[]): UpsertNodeItem[] {
  const byName = new Map<string, Unresolved>();
  for (const a of aggs) {
    if (a.target.kind !== "unresolved") continue;
    let u = byName.get(a.target.name);
    if (u === undefined) {
      u = {
        name: a.target.name,
        expected: a.target.expected,
        reason: a.target.reason,
        candidates: new Set(),
        occurrences: 0,
        sources: new Set(),
        detail: a.target.detail ?? null,
      };
      byName.set(a.target.name, u);
    }
    for (const c of a.target.candidates ?? []) u.candidates.add(c);
    u.occurrences += a.occurrences;
    u.sources.add(`${a.source.kind}:${a.source.key}`);
  }
  return [...byName.values()]
    .sort((x, y) => (x.name < y.name ? -1 : 1))
    .map((u) => ({
      op: "upsert_node",
      key: `unresolved:${u.name}`,
      type: "unresolved_object",
      attributes: {
        name: u.name,
        expected_kind: u.expected,
        searched_graph: databaseGraphs.join(", "),
        occurrences: u.occurrences,
        referencing_code: u.sources.size,
        ...(u.candidates.size > 0 ? { candidates: [...u.candidates].sort().slice(0, 10) } : {}),
      },
      gap: { reason: u.reason, detail: u.detail ?? unresolvedDetail(u) },
      evidence: [{ ref: "scan" }],
    }));
}

function unindexedNode(f: UnindexedFile, technicalGraph: string): UpsertNodeItem {
  return {
    op: "upsert_node",
    key: `file:${f.path}`,
    type: "unindexed_file",
    attributes: {
      path: f.path,
      language: f.language,
      encoding: f.encoding,
      content_hash: f.contentHash,
      ...(f.functions.length > 0 ? { functions: f.functions } : {}),
      statements: f.statements,
    },
    gap: {
      reason: "unsupported_format",
      detail: `${technicalGraph} has no node for this file: the technical indexer does not read ${f.language} files`,
    },
    evidence: [{ ref: "scan" }],
  };
}

export interface Delta {
  items: DeltaItem[];
  counts: DeltaCounts;
}

/** The header's prototypes are read in its technical file node: code evidence on that node. */
function declaresItem(d: Declaration, technicalGraph: string): UpsertLinkItem {
  return {
    op: "upsert_link",
    type: "declares",
    source: { key: d.header.key, graph: technicalGraph },
    target: { key: `file:${d.file}` },
    attributes: { functions: d.functions, first_line: d.line },
    evidence: [
      {
        family: "code",
        target: { element: { key: d.header.key, graph: technicalGraph } },
        citation: `${d.header.path}:${d.line}`,
      },
    ],
  };
}

/** One link per (type, source, target) of the Spring Data links, both ends technical nodes. */
function repositoryItems(links: readonly RepositoryLink[], technicalGraph: string, counts: DeltaCounts): DeltaItem[] {
  const byKey = new Map<string, RepositoryLink[]>();
  for (const l of links) {
    const k = `${l.type}|${l.source.key}|${l.target.key}`;
    const list = byKey.get(k) ?? [];
    list.push(l);
    byKey.set(k, list);
  }
  const items: DeltaItem[] = [];
  for (const k of [...byKey.keys()].sort()) {
    const list = byKey.get(k) as RepositoryLink[];
    const first = list[0] as RepositoryLink;
    const explicit = list.find((l) => !l.guess);
    const cited = explicit ?? first;
    const sites: string[] = [];
    for (const l of list) {
      const site = `${l.path}:${l.line}`;
      if (sites.length < MAX_SITES && !sites.includes(site)) sites.push(site);
    }
    const attributes: Record<string, AttrValue> = { first_line: Math.min(...list.map((l) => l.line)) };
    if (first.type === "manages_entity") {
      attributes.entity = first.entity as string;
      attributes.base = first.base as string;
    } else {
      attributes.occurrences = list.length;
      attributes.sites = sites;
      attributes.methods = [...new Set(list.map((l) => l.method as string))].sort();
      attributes.operations = [...new Set(list.flatMap((l) => l.operations ?? []))].sort();
    }
    const target = { element: { key: first.source.key, graph: technicalGraph } };
    const citation = `${cited.path}:${cited.line}`;
    const family = explicit ? "code" : "inference";
    items.push({
      op: "upsert_link",
      type: first.type,
      source: { key: first.source.key, graph: technicalGraph },
      target: { key: first.target.key, graph: technicalGraph },
      attributes,
      evidence: [{ family, target, citation, ...(explicit || !first.why ? {} : { note: first.why }) }],
    } as UpsertLinkItem);
    bump(counts.links, first.type);
    bump(counts.bySourceType, `technical/${first.source.type}`);
    bump(counts.byTargetType, `technical/${first.target.type}`);
    counts.resolved++;
    bump(counts.evidence, family);
    const level = explicit ? "asserted" : "hypothesis";
    bump(counts.levels, level);
    bump(counts.byTypeAndLevel, `${first.type} ${level}`);
  }
  return items;
}

/** The file a technical key or a file key names: "<kind>:<path>#<qualified name>" or "file:<path>". */
function pathOfKey(key: string): string {
  const hash = key.indexOf("#");
  return key.slice(key.indexOf(":") + 1, hash < 0 ? undefined : hash);
}

/** The application (or library) of each element that has a file: links by their source, files by their path. */
function attribute(items: readonly DeltaItem[], map: ApplicationPaths): void {
  if (map.parts.length === 0) return;
  for (const it of items) {
    let path: string | null = null;
    if (it.op === "upsert_link") path = pathOfKey((it.source as { key: string }).key);
    else if (it.op === "upsert_node" && typeof it.attributes?.path === "string") path = it.attributes.path;
    if (path === null) continue;
    const a = applicationOf(path, map);
    if (a.application === undefined && a.library === undefined) continue;
    (it as UpsertLinkItem | UpsertNodeItem).attributes = { ...(it as UpsertLinkItem).attributes, ...a };
  }
}

export function buildItems(
  findings: readonly Finding[],
  unindexed: ReadonlyMap<string, UnindexedFile>,
  technicalGraph: string,
  databaseGraphs: readonly string[],
  declarations: readonly Declaration[] = [],
  descriptors: readonly HbmDescriptor[] = [],
  repositories: readonly RepositoryLink[] = [],
  applications: ApplicationPaths = { parts: [] },
): Delta {
  const counts = emptyCounts();
  const aggs = aggregate(findings);
  const used = new Set(
    aggs.filter((a) => a.source.kind === "unindexed").map((a) => (a.source as { path: string }).path),
  );
  const items: DeltaItem[] = [];
  for (const path of [...used].sort()) {
    const f = unindexed.get(path);
    if (f) items.push(unindexedNode(f, technicalGraph));
  }
  items.push(...unresolvedNodes(aggs, databaseGraphs));
  for (const n of items) {
    bump(counts.nodes, (n as UpsertNodeItem).type);
    bump(counts.nodeGaps, (n as UpsertNodeItem).gap?.reason ?? "none");
    bump(counts.evidence, "scan");
  }
  for (const a of aggs) {
    const { item, family } = linkItem(a, technicalGraph, databaseGraphs);
    items.push(item);
    bump(counts.links, a.type);
    if (a.type === "embedded_sql") for (const op of a.operations) bump(counts.byOperation, op);
    bump(counts.bySourceType, a.source.kind === "technical" ? `technical/${a.source.type}` : "unindexed_file");
    bump(counts.byTargetType, a.target.kind === "db" ? `database/${a.target.type}` : "unresolved_object");
    if (item.gap) bump(counts.linkGaps, item.gap.reason);
    else counts.resolved++;
    bump(counts.evidence, family);
    const level = family === "inference" ? "hypothesis" : "asserted";
    bump(counts.levels, level);
    bump(
      counts.byTypeAndLevel,
      `${a.type} ${level}${item.gap ? " gap" : a.target.kind === "db" && a.target.gap ? " to-db-gap" : ""}`,
    );
  }
  // Only to an unindexed_file of this delta (one that holds access links).
  for (const d of declarations) {
    if (!used.has(d.file)) continue;
    items.push(declaresItem(d, technicalGraph));
    bump(counts.links, "declares");
    bump(counts.bySourceType, "technical/file");
    bump(counts.byTargetType, "unindexed_file");
    counts.resolved++;
    bump(counts.evidence, "code");
    bump(counts.levels, "asserted");
    bump(counts.byTypeAndLevel, "declares asserted");
  }
  // Hibernate mapping files (Java profile): a descriptor node, declaring the classes it maps.
  for (const d of descriptors) {
    const first = d.classes[0];
    items.push({
      op: "upsert_node",
      key: `file:${d.path}`,
      type: "descriptor",
      label: d.path.slice(d.path.lastIndexOf("/") + 1),
      attributes: {
        path: d.path,
        format: "hibernate_mapping",
        objet: first ? first.fqn.slice(first.fqn.lastIndexOf(".") + 1) : d.path,
        ...(first?.table ? { table: first.table } : {}),
        classes: d.classes.map((c) => c.fqn),
        mappings: d.mappings,
        content_hash: d.contentHash,
        encoding: d.encoding,
      },
      evidence: [{ ref: "scan" }],
    });
    bump(counts.nodes, "descriptor");
    bump(counts.nodeGaps, "none");
    bump(counts.evidence, "scan");
    for (const c of d.classes) {
      if (c.techKey === null) continue;
      items.push({
        op: "upsert_link",
        type: "descriptor_declares",
        source: { key: `file:${d.path}` },
        target: { key: c.techKey, graph: technicalGraph },
        attributes: { operations: c.properties },
        evidence: [{ ref: "scan" }],
      });
      bump(counts.links, "descriptor_declares");
      bump(counts.bySourceType, "descriptor");
      bump(counts.byTargetType, `technical/${c.techType}`);
      counts.resolved++;
      bump(counts.evidence, "tool");
      bump(counts.levels, "asserted");
      bump(counts.byTypeAndLevel, "descriptor_declares asserted");
    }
  }
  items.push(...repositoryItems(repositories, technicalGraph, counts));
  attribute(items, applications);
  counts.items = items.length;
  return { items, counts };
}

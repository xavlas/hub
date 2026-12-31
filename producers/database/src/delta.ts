// The delta of database@1.1.0 (DESIGN.md 5.1): the submission header and the items streamed from the store, nodes
// first, then links. Structure read from top-level DDL cites the run's tool evidence; names found in code and the
// naming-convention foreign keys cite its inference evidence (one shared evidence each, docs/proposals/database.yaml).
import type {
  AttrValue,
  DeltaItem,
  GapDeclaration,
  GapReason,
  SubmissionHeader,
  UpsertLinkItem,
  UpsertNodeItem,
} from "@kanopai/server/contract";
import type { ReadStats } from "./reader.ts";
import type { Store } from "./store.ts";

/** Every run writes 1.1.0; a graph written in 1.0.0 migrates by its next run (a replace, reviewed once). */
export const ONTOLOGY_REF = "database@1.1.0";
export const TOOL_NAME = "kanopai-ddl";
export const TOOL_VERSION = "0.1.0";

const MAX_SITES = 8;
/** Link types that may declare a gap; a link to a gap node takes the target's reason (database ontology header). */
const GAP_LINKS = new Set([
  "implements_package",
  "indexes",
  "indexes_column",
  "trigger_on",
  "column_references",
  "synonym_for",
  "references",
  "touches",
  "includes",
  "derived_column",
]);

export interface HeaderInput {
  app: string;
  /** database/<app>, or database/<app>-<schema> for an application with several schemas. */
  graph: string;
  repo: string;
  owner: string;
  schemaDir: string;
  stats: ReadStats;
  dialect: "oracle" | "tsql";
  runId: string;
  /** Commit of the repository when it is a git work tree, otherwise "sha256:<snapshot>". */
  rev: string;
  onBehalfOf: string | null;
}

export function runIdOf(snapshot: string, at: Date): string {
  return `${snapshot.slice(0, 16)}-${at.toISOString().replace(/[-:]|\.\d+/g, "")}`;
}

export function buildHeader(h: HeaderInput): SubmissionHeader {
  const uri = `kanopai-ddl:${h.runId}?rev=${h.rev}`;
  const s = h.stats;
  const tsql = h.dialect === "tsql";
  // never « every file » when a setting left some out
  const read = s.chosen
    ? `The files under ${h.schemaDir} of repository:${h.repo} that SCHEMA_PATTERN keeps`
    : `Every file under ${h.schemaDir} of repository:${h.repo}`;
  const header: SubmissionHeader = {
    graph: h.graph,
    ontology: ONTOLOGY_REF,
    title: `${tsql ? "T-SQL" : "Oracle"} schema ${h.owner} of ${h.app} read from ${h.schemaDir} (snapshot ${s.snapshot.slice(0, 12)})`,
    scope: [`application:${h.app}`, `repository:${h.repo}`],
    perimeter: {
      covers: tsql
        ? `${read} (${s.files} files, ${s.sqlFiles} read as T-SQL deliveries in release order), schema owner ${h.owner}`
        : `${read} (${s.files} files, ${s.sqlFiles} read as SQL*Plus scripts), schema owner ${h.owner}`,
      excludes: tsql
        ? [
            `files outside ${h.schemaDir} (client variants are separate graphs)`,
            `the data of the deliveries (${s.inserts} INSERT statements, counted and not read), triggers, and SQL built at run time (EXEC of a string, sp_executesql)`,
          ]
        : [
            `files outside ${h.schemaDir} (client variants are separate graphs)`,
            "SQL built at run time (EXECUTE IMMEDIATE, DBMS_SQL) and what Oracle resolves beyond names",
          ],
      depth: tsql
        ? "tables with the columns the last release leaves them, views, indexes, synonyms, procedures and functions; names and EXECUTE calls found inside bodies"
        : "objects, columns, constraints, package members; names found inside PL/SQL bodies and queries",
      coverage: "complete",
    },
    replace_scope: "graph",
    keep_contributions: true,
    tool: { name: TOOL_NAME, version: TOOL_VERSION, run_id: h.runId },
    evidence_catalog: {
      ddl: {
        family: "tool",
        target: { uri },
        note:
          `Tolerant DDL reader ${TOOL_VERSION}${tsql ? " (dialect tsql)" : ""} over ${s.files} files of ${h.schemaDir}: ${s.statements} statements, ` +
          `${s.unparsed} not understood (parse_failure gaps on their files), ${s.skipped} outside the subset. ` +
          "A deterministic read of top-level DDL statements.",
      },
      names: {
        family: "inference",
        target: { uri: `${uri}#name-resolution` },
        note: tsql
          ? "Names found inside procedure and function bodies and view queries, EXECUTE calls, and foreign keys " +
            "inferred from the naming convention: a tolerant parser reads names, not what the server resolves " +
            "(synonyms, local variables, aliases, procedures named by a variable and dynamic SQL can differ)."
          : "Names found inside PL/SQL bodies, view queries, trigger bodies and anonymous blocks, and foreign keys " +
            "inferred from the naming convention: a tolerant parser reads names, not what Oracle resolves (synonyms, " +
            "local variables, aliases and dynamic SQL can differ).",
      },
    },
  };
  if (h.onBehalfOf !== null) header.on_behalf_of = { person: h.onBehalfOf };
  return header;
}

interface NodeRow {
  key: string;
  type: string;
  attrs: string;
  gap_reason: string | null;
  gap_detail: string | null;
}

interface LinkRow {
  type: string;
  source: string;
  target: string;
  attrs: string;
  evidence: string;
  target_gap: string | null;
}

interface OccRow {
  type: string;
  source: string;
  target: string;
  words: string;
  n: number;
  first_line: number;
  sites: string;
  evidence: string;
  target_gap: string | null;
  gap_reason: string | null;
  gap_detail: string | null;
}

const NODES_SQL = "SELECT key, type, attrs, gap_reason, gap_detail FROM nodes ORDER BY ord, type, key";
const LINKS_SQL = `
SELECT l.type, l.source, l.target, l.attrs, l.evidence, n.gap_reason AS target_gap
FROM links l LEFT JOIN nodes n ON n.key = l.target
ORDER BY l.type, l.source, l.target`;
const OCC_SQL = `
SELECT o.type, o.source, o.target, group_concat(o.word, ',') AS words, SUM(o.n) AS n, MIN(o.first_line) AS first_line,
       group_concat(o.sites, ',') AS sites, MAX(o.evidence) AS evidence, MAX(n.gap_reason) AS target_gap,
       MAX(g.reason) AS gap_reason, MAX(g.detail) AS gap_detail
FROM occ o LEFT JOIN nodes n ON n.key = o.target
LEFT JOIN link_gaps g ON g.type = o.type AND g.source = o.source AND g.target = o.target
GROUP BY o.type, o.source, o.target
ORDER BY o.type, o.source, o.target`;

function gapOf(type: string, targetGap: string | null, target: string): GapDeclaration | undefined {
  if (targetGap === null || !GAP_LINKS.has(type)) return undefined;
  return { reason: targetGap as GapReason, detail: `the target ${target} is a declared gap (${targetGap})` };
}

function sortedSites(csv: string): string[] {
  const all = [...new Set(csv.split(",").filter((s) => s !== ""))];
  all.sort((a, b) => {
    const i = a.lastIndexOf(":");
    const j = b.lastIndexOf(":");
    const pa = a.slice(0, i);
    const pb = b.slice(0, j);
    if (pa !== pb) return pa < pb ? -1 : 1;
    return Number(a.slice(i + 1)) - Number(b.slice(j + 1));
  });
  return all.slice(0, MAX_SITES);
}

/** Every item of the delta, streamed from the store: nodes, structural links, then references and touches. */
export function* items(store: Store): Generator<DeltaItem> {
  const db = store.db;
  for (const r of db.prepare(NODES_SQL).iterate() as Iterable<NodeRow>) {
    const item: UpsertNodeItem = {
      op: "upsert_node",
      key: r.key,
      type: r.type,
      attributes: JSON.parse(r.attrs) as Record<string, AttrValue>,
      evidence: [{ ref: "ddl" }],
    };
    if (r.gap_reason !== null) item.gap = { reason: r.gap_reason as GapReason, detail: r.gap_detail ?? "" };
    yield item;
  }
  for (const r of db.prepare(LINKS_SQL).iterate() as Iterable<LinkRow>) {
    const item: UpsertLinkItem = {
      op: "upsert_link",
      type: r.type,
      source: { key: r.source },
      target: { key: r.target },
      evidence: [{ ref: r.evidence }],
    };
    const attrs = JSON.parse(r.attrs) as Record<string, AttrValue>;
    if (Object.keys(attrs).length > 0) item.attributes = attrs;
    const gap = gapOf(r.type, r.target_gap, r.target);
    if (gap) item.gap = gap;
    yield item;
  }
  for (const r of db.prepare(OCC_SQL).iterate() as Iterable<OccRow>) {
    const words = [...new Set(r.words.split(","))].sort();
    const attrs: Record<string, AttrValue> = {
      occurrences: r.n,
      first_line: r.first_line,
      sites: sortedSites(r.sites),
      [r.type === "touches" ? "operations" : "usages"]: words,
    };
    const item: UpsertLinkItem = {
      op: "upsert_link",
      type: r.type,
      source: { key: r.source },
      target: { key: r.target },
      attributes: attrs,
      evidence: [{ ref: r.evidence }],
    };
    const gap =
      gapOf(r.type, r.target_gap, r.target) ??
      (r.gap_reason === null ? undefined : { reason: r.gap_reason as GapReason, detail: r.gap_detail ?? "" });
    if (gap) item.gap = gap;
    yield item;
  }
}

export interface DeltaCounts {
  items: number;
  nodes: Record<string, number>;
  links: Record<string, number>;
  gaps: Record<string, number>;
  /** Gap reasons of nodes and of links, apart. */
  nodeGaps: Record<string, number>;
  linkGaps: Record<string, number>;
  evidence: Record<string, number>;
}

export function emptyCounts(): DeltaCounts {
  return { items: 0, nodes: {}, links: {}, gaps: {}, nodeGaps: {}, linkGaps: {}, evidence: {} };
}

export function countItem(c: DeltaCounts, item: DeltaItem): void {
  const inc = (m: Record<string, number>, k: string) => {
    m[k] = (m[k] ?? 0) + 1;
  };
  c.items++;
  if (item.op === "upsert_node") {
    inc(c.nodes, item.type);
    if (item.gap) {
      inc(c.gaps, item.gap.reason);
      inc(c.nodeGaps, item.gap.reason);
    }
  } else if (item.op === "upsert_link") {
    inc(c.links, item.type);
    if (item.gap) {
      inc(c.gaps, item.gap.reason);
      inc(c.linkGaps, item.gap.reason);
    }
  }
  if (item.op === "upsert_node" || item.op === "upsert_link") {
    for (const e of item.evidence) if ("ref" in e) inc(c.evidence, e.ref);
  }
}

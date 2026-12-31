// The delta of data_access@1.3.0 for the OFBiz demonstrator: one embedded_sql link per (code element, entity), the
// unindexed_file nodes of the Groovy and Java files the technical graph does not hold, and the unresolved_object gaps of
// the entities the entity model does not know. The link cites the first call as code on the technical node that holds
// it (asserted while the node exists); a link from an unindexed_file cites the scan's tool evidence.
import type {
  AttrValue,
  DeltaItem,
  EvidenceInput,
  SubmissionHeader,
  UpsertLinkItem,
  UpsertNodeItem,
} from "@kanopai/server/contract";
import type { Finding, ScanStats, UnindexedFile } from "./scan.ts";

export const ONTOLOGY_REF = "data_access@1.3.0";
export const TOOL_NAME = "kanopai-demo-ofbiz-data-access";
export const TOOL_VERSION = "0.1.0";
const MAX_SITES = 8;

export interface HeaderInput {
  app: string;
  repo: string;
  technicalGraph: string;
  databaseGraph: string;
  runId: string;
  rev: string;
  stats: ScanStats;
  onBehalfOf: string | null;
}

export function runIdOf(snapshot: string, at: Date): string {
  return `${snapshot.slice(0, 16)}-${at.toISOString().replace(/[-:]|\.\d+/g, "")}`;
}

export function buildHeader(h: HeaderInput): SubmissionHeader {
  const uri = `kanopai-scan:${h.runId}?rev=${h.rev}`;
  const f = h.stats.files;
  return {
    graph: `data_access/${h.app}`,
    ontology: ONTOLOGY_REF,
    title: `Entity accesses of ${h.app} found in its Java and Groovy code and its XML definitions (${f.java} Java, ${f.groovy} Groovy, ${f.widget} widget and ${f.service} service definition files read, ${f.with_accesses} with accesses)`,
    scope: [`application:${h.app}`, `repository:${h.repo}`],
    perimeter: {
      covers:
        `The Java and Groovy files of repository:${h.repo} outside src/test: the entity accesses that name an entity by a ` +
        "string literal (EntityQuery.use(delegator).from, the script's from and select().from, delegator.find*, " +
        "makeValue, makeValidValue, create, storeByCondition, remove*), each one link from the technical method (Java) " +
        "or file (Groovy) that holds it to the table or view of the entity in " +
        `${h.databaseGraph}, with the usage read or write; the <entity-one> and <entity-condition> actions of the widget ` +
        "files and the entity-auto services and auto-attributes of the service definitions, where " +
        `${h.technicalGraph} holds a node for the XML file; sources resolved in ${h.technicalGraph}`,
      excludes: [
        "accesses whose entity is not a string literal (a variable, a concatenation) and calls that take a value " +
          "(store, storeAll, createOrStore, removeValue, getRelated, getRelatedOne): the entity is not named; counted by form in the log",
        "widget actions and service definitions when the technical graph has no node for the XML file: counted as not written",
        "the SQL of the entity engine and relations followed from a value (getRelated); entities of other repositories (plugins)",
        "src/test sources",
      ],
      depth:
        "one link per code element and entity, with the usage read, write or read_write, the operations and the call forms",
      coverage: "partial",
    },
    replace_scope: "graph",
    tool: { name: TOOL_NAME, version: TOOL_VERSION, run_id: h.runId },
    evidence_catalog: {
      scan: {
        family: "tool",
        target: { uri },
        note:
          `Demo reader ${TOOL_VERSION}: a deterministic read of the entity-access call forms of OFBiz in the Java ` +
          `and Groovy files that ${h.technicalGraph} does not hold (the accesses of the others are cited as code on ` +
          "the technical node that holds the call).",
      },
    },
    ...(h.onBehalfOf === null ? {} : { on_behalf_of: { person: h.onBehalfOf } }),
  };
}

export interface DeltaCounts {
  items: number;
  nodes: Record<string, number>;
  links: number;
  resolved: number;
  linkGaps: Record<string, number>;
  bySourceType: Record<string, number>;
  byTargetType: Record<string, number>;
  /** Links by usage (read, write, read_write, shape). */
  byUsage: Record<string, number>;
  /** Accesses (calls) behind the links, by "<form> <usage>". */
  accessesByForm: Record<string, number>;
  /** The accesses written, before they are merged into links. */
  accesses: number;
}

function bump(m: Record<string, number>, k: string, n = 1): void {
  m[k] = (m[k] ?? 0) + n;
}

interface Agg {
  source: Finding["source"];
  target: Finding["target"];
  findings: Finding[];
}

const targetKey = (t: Finding["target"]) => (t.kind === "db" ? `${t.graph}::${t.key}` : `unresolved:${t.name}`);

/** One link per (source, target), as the default link key does; findings in file then line order. */
function aggregate(findings: readonly Finding[]): Agg[] {
  const byKey = new Map<string, Agg>();
  for (const f of findings) {
    const k = `${f.source.kind}|${f.source.key}|${targetKey(f.target)}`;
    const a = byKey.get(k);
    if (a) a.findings.push(f);
    else byKey.set(k, { source: f.source, target: f.target, findings: [f] });
  }
  return [...byKey.entries()].sort(([x], [y]) => (x < y ? -1 : 1)).map(([, a]) => a);
}

function usageOf(findings: readonly Finding[]): string {
  const u = new Set(findings.map((f) => f.call.usage));
  if (u.has("write") && u.has("read")) return "read_write";
  if (u.has("write")) return "write";
  if (u.has("read")) return "read";
  return "shape";
}

function linkItem(a: Agg, technicalGraph: string, databaseGraph: string): UpsertLinkItem {
  const first = a.findings[0] as Finding;
  const sites: string[] = [];
  for (const f of a.findings) {
    const s = `${f.path}:${f.call.line}`;
    if (sites.length < MAX_SITES && !sites.includes(s)) sites.push(s);
  }
  const attributes: Record<string, AttrValue> = {
    occurrences: a.findings.length,
    first_line: Math.min(...a.findings.map((f) => f.call.line)),
    sites,
    operations: [...new Set(a.findings.flatMap((f) => f.call.operations))].sort(),
    host: "other",
    dynamic: false,
    usage: usageOf(a.findings),
    forms: [...new Set(a.findings.map((f) => f.call.form))].sort(),
    statement: first.call.statement,
  };
  const evidence: EvidenceInput[] =
    a.source.kind === "unindexed"
      ? [{ ref: "scan" }]
      : [
          {
            family: "code",
            target: { element: { key: a.source.key, graph: technicalGraph } },
            citation: `${first.path}:${first.call.line}`,
            note: `statement: ${first.call.statement}`,
          },
        ];
  const item: UpsertLinkItem = {
    op: "upsert_link",
    type: "embedded_sql",
    source: a.source.kind === "technical" ? { key: a.source.key, graph: technicalGraph } : { key: a.source.key },
    target:
      a.target.kind === "db" ? { key: a.target.key, graph: a.target.graph } : { key: `unresolved:${a.target.name}` },
    attributes,
    evidence,
  };
  if (a.target.kind === "unresolved") {
    item.gap = {
      reason: "unresolved_target",
      detail: `${a.target.name} is named by the code as an entity and is not in ${databaseGraph}`,
    };
  }
  return item;
}

function unindexedNode(f: UnindexedFile, technicalGraph: string): UpsertNodeItem {
  return {
    op: "upsert_node",
    key: `file:${f.path}`,
    type: "unindexed_file",
    attributes: {
      path: f.path,
      language: f.language,
      encoding: "utf-8",
      content_hash: f.contentHash,
      statements: f.statements,
    },
    gap: {
      reason: "unsupported_format",
      detail: `${technicalGraph} has no node for this file: the technical indexer did not read this ${f.language} file`,
    },
    evidence: [{ ref: "scan" }],
  };
}

export interface Delta {
  items: DeltaItem[];
  counts: DeltaCounts;
}

export function buildItems(
  findings: readonly Finding[],
  unindexed: ReadonlyMap<string, UnindexedFile>,
  technicalGraph: string,
  databaseGraph: string,
): Delta {
  const counts: DeltaCounts = {
    items: 0,
    nodes: {},
    links: 0,
    resolved: 0,
    linkGaps: {},
    bySourceType: {},
    byTargetType: {},
    byUsage: {},
    accessesByForm: {},
    accesses: findings.length,
  };
  const aggs = aggregate(findings);
  const items: DeltaItem[] = [];
  const used = new Set(
    aggs.filter((a) => a.source.kind === "unindexed").map((a) => (a.source as { path: string }).path),
  );
  for (const path of [...used].sort()) {
    const f = unindexed.get(path);
    if (f) {
      items.push(unindexedNode(f, technicalGraph));
      bump(counts.nodes, "unindexed_file");
    }
  }
  const unresolved = new Map<string, { occurrences: number; sources: Set<string> }>();
  for (const a of aggs) {
    if (a.target.kind !== "unresolved") continue;
    const u = unresolved.get(a.target.name) ?? { occurrences: 0, sources: new Set<string>() };
    u.occurrences += a.findings.length;
    u.sources.add(a.source.key);
    unresolved.set(a.target.name, u);
  }
  for (const [name, u] of [...unresolved].sort(([x], [y]) => (x < y ? -1 : 1))) {
    items.push({
      op: "upsert_node",
      key: `unresolved:${name}`,
      type: "unresolved_object",
      attributes: {
        name,
        expected_kind: "relation",
        searched_graph: databaseGraph,
        occurrences: u.occurrences,
        referencing_code: u.sources.size,
      },
      gap: {
        reason: "unresolved_target",
        detail: `${name} is used as an entity by the code and is not in ${databaseGraph}`,
      },
      evidence: [{ ref: "scan" }],
    });
    bump(counts.nodes, "unresolved_object");
  }
  for (const a of aggs) {
    const item = linkItem(a, technicalGraph, databaseGraph);
    items.push(item);
    counts.links++;
    if (item.gap) bump(counts.linkGaps, item.gap.reason);
    else counts.resolved++;
    bump(counts.bySourceType, a.source.kind === "technical" ? `technical/${a.source.type}` : "unindexed_file");
    bump(counts.byTargetType, a.target.kind === "db" ? `database/${a.target.type}` : "unresolved_object");
    bump(counts.byUsage, String(item.attributes?.usage));
    for (const f of a.findings) bump(counts.accessesByForm, `${f.call.form} ${f.call.usage}`);
  }
  counts.items = items.length;
  return { items, counts };
}

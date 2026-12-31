// In-memory fake of the M3 store functions used by the submission module (MODULES.json, M4 tests). It follows the
// semantics of DESIGN.md 2 and 5.8: deterministic ids, SET n = props, SET n += set (null removes), MERGE ... ON CREATE,
// tombstones, and one transaction per applyBatch (writes are buffered and committed together).
import type { Driver, ManagedTransaction } from "neo4j-driver";
import type {
  EvidenceFamily,
  GraphCounts,
  LinkState,
  ProbableDuplicate,
  RelationClass,
  Status,
  SubmissionStatus,
  SubmissionSummary,
} from "../../src/contract/index.ts";
import { RELATION_CLASSES } from "../../src/contract/index.ts";
import type {
  ApplyProgress,
  EventRow,
  EvidenceRow,
  EvidenceUpdateRow,
  ForeignLink,
  GraphRecord,
  LinkRow,
  NodeBrief,
  NodeRow,
  SchemaReport,
  SetRow,
  Store,
  StoreConfig,
  StoredElement,
  SubmissionRecord,
} from "../../src/store/index.ts";
import {
  Q_CONTRADICTS_EXCLUDING,
  Q_ENDPOINT_FACTS,
  Q_EVIDENCE_DETAILS,
  Q_GAP_REASONS,
  Q_OWN_LINKS_TOUCHING,
  Q_PRIOR_SHARED_EVIDENCE,
  Q_PROBE_LINK,
  Q_PROBE_LINK_COUNT,
  Q_REALIZED_TARGETS,
  Q_REALIZER_LINKS,
  Q_RELEASE_GRAPH,
} from "../../src/submission/cypher.ts";
import { FAKE_COMPLETENESS_COUNT } from "./constants.ts";

type Props = Record<string, unknown>;
interface LinkRec {
  cls: RelationClass;
  source_id: string;
  target_id: string;
  props: Props;
}
export interface FakeDb {
  graphs: Map<string, GraphRecord>;
  nodes: Map<string, Props>;
  anchors: Set<string>;
  links: Map<string, LinkRec>;
  evidence: Map<string, Props>;
  events: Map<string, Props>;
  submissions: Map<string, SubmissionRecord>;
  seq: number;
  /** Queries run through runRead, for assertions. */
  queries: string[];
}

function empty(): FakeDb {
  return {
    graphs: new Map(),
    nodes: new Map(),
    anchors: new Set(),
    links: new Map(),
    evidence: new Map(),
    events: new Map(),
    submissions: new Map(),
    seq: 0,
    queries: [],
  };
}

let db: FakeDb = empty();
export function resetFakeDb(): FakeDb {
  db = empty();
  return db;
}
export function fakeDb(): FakeDb {
  return db;
}

const clone = <T>(v: T): T => structuredClone(v);

class FakeTx {
  readonly ops: (() => void)[] = [];
  /** The kernel writes of src/submission/cypher.ts run through writeTx. */
  async run(query: string, params: Record<string, unknown> = {}): Promise<{ records: [] }> {
    if (query !== Q_RELEASE_GRAPH) throw new Error(`fake store: unexpected write query ${query.slice(0, 60)}`);
    this.ops.push(() => {
      const g = db.graphs.get(String(params.graphId));
      if (g?.state === "applying" && g.applying_submission === params.sid) {
        g.state = "active";
        g.applying_submission = null;
      }
    });
    return { records: [] };
  }
}
const ops = (tx: ManagedTransaction): (() => void)[] => (tx as unknown as FakeTx).ops;

export function fakeStore(): Store {
  return { writer: {} as Driver, reader: {} as Driver, database: "neo4j", close: async () => {} };
}

export async function connect(_c: StoreConfig): Promise<Store> {
  return fakeStore();
}
export async function ensureSchema(_s: Store): Promise<SchemaReport> {
  return { constraints: [], indexes: [] };
}
export async function ensureReaderUser(): Promise<"created" | "exists"> {
  return "exists";
}
export async function ensureHub(): Promise<void> {}
export async function hubSeq(_s: Store): Promise<number> {
  return db.seq;
}
export async function readKernel<T>(_s: Store, work: (tx: ManagedTransaction) => Promise<T>): Promise<T> {
  return work(new FakeTx() as unknown as ManagedTransaction);
}
export const readLayer = readKernel;
export async function writeTx<T>(_s: Store, work: (tx: ManagedTransaction) => Promise<T>): Promise<T> {
  const tx = new FakeTx();
  const r = await work(tx as unknown as ManagedTransaction);
  for (const op of tx.ops) op();
  return r;
}
export function toPlain(value: unknown): unknown {
  return value;
}

// ---------------------------------------------------------------------------------------------------------------
// runRead: the queries of src/submission/queries.ts and the fake completeness count

function touching(nodeId: string): [string, LinkRec][] {
  return [...db.links].filter(([, l]) => l.source_id === nodeId || l.target_id === nodeId);
}

export async function runRead(
  _s: Store,
  _mode: "kernel" | "layer",
  query: string,
  params: Record<string, unknown> = {},
): Promise<Record<string, unknown>[]> {
  db.queries.push(query);
  const ids = (params.ids as string[] | undefined) ?? [];
  if (query === FAKE_COMPLETENESS_COUNT) return [{ n: 0 }];
  if (query === Q_ENDPOINT_FACTS) {
    const attrs = (params.attrs as string[]) ?? [];
    return ids
      .filter((id) => db.nodes.has(id))
      .map((id) => {
        const n = db.nodes.get(id) as Props;
        return { id, natural_key: n.natural_key, type: n.type, vals: attrs.map((a) => n[a] ?? null) };
      });
  }
  if (query === Q_PRIOR_SHARED_EVIDENCE) {
    const out = new Set<string>();
    for (const r of db.submissions.values())
      if (r.graph_id === params.graphId && r.status === "applied" && r.principal === params.principal)
        for (const e of r.shared_evidence_ids) out.add(e);
    return [...out].map((id) => ({ id }));
  }
  if (query === Q_EVIDENCE_DETAILS) {
    return ids
      .filter((id) => db.evidence.has(id))
      .map((id) => {
        const e = db.evidence.get(id) as Props;
        return {
          id,
          graph_id: e.graph_id,
          family: e.family,
          declared_family: e.declared_family,
          polarity: e.polarity,
          resolution: e.resolution,
          principal: e.principal ?? null,
          holder_id: e.holder_id ?? null,
          overruled_by: e.overruled_by ?? null,
          overrules: e.overrules ?? [],
          created_at: e.created_at ?? null,
        };
      });
  }
  if (query === Q_REALIZER_LINKS) {
    const rows: Record<string, unknown>[] = [];
    for (const id of ids)
      for (const [lid, l] of db.links)
        if (l.cls === "implements" && l.target_id === id && l.props.retired === false && db.nodes.has(l.source_id))
          rows.push({
            id,
            link_id: lid,
            link_status: l.props.status ?? null,
            link_confidence: l.props.confidence ?? null,
            source_id: l.source_id,
          });
    return rows;
  }
  if (query === Q_REALIZED_TARGETS) {
    const out = new Set<string>();
    for (const id of ids)
      for (const l of db.links.values())
        if (l.cls === "implements" && l.source_id === id && l.props.retired === false)
          if (db.nodes.get(l.target_id)?.retired === false) out.add(l.target_id);
    return [...out].map((id) => ({ id }));
  }
  if (query === Q_GAP_REASONS) {
    return ids.filter((id) => db.nodes.has(id)).map((id) => ({ id, gap_reason: db.nodes.get(id)?.gap_reason ?? null }));
  }
  if (query === Q_CONTRADICTS_EXCLUDING) {
    const exclude = new Set((params.exclude as string[]) ?? []);
    return ids.map((id) => ({
      id,
      n: touching(id).filter(
        ([lid, l]) =>
          l.cls === "contradicts" && l.props.retired === false && l.props.overruled !== true && !exclude.has(lid),
      ).length,
    }));
  }
  for (const cls of RELATION_CLASSES) {
    if (query === Q_OWN_LINKS_TOUCHING(cls)) {
      const out = new Set<string>();
      for (const id of ids)
        for (const [lid, l] of touching(id))
          if (l.cls === cls && l.props.graph_id === params.graphId && l.props.retired === false) out.add(lid);
      return [...out].map((id) => ({ id }));
    }
    for (const direction of ["out", "in", "any"] as const) {
      for (const inRetired of [true, false]) {
        if (query !== Q_PROBE_LINK_COUNT(cls, direction, inRetired)) continue;
        const retired = new Set((params.retired as string[]) ?? []);
        return ids.map((id) => {
          let n = 0;
          for (const [lid, l] of db.links) {
            if (l.cls !== cls || l.props.retired !== false || l.props.graph_id !== params.graphId) continue;
            const hit =
              direction === "out"
                ? l.source_id === id
                : direction === "in"
                  ? l.target_id === id
                  : l.source_id === id || l.target_id === id;
            if (hit && (!inRetired || retired.has(lid))) n++;
          }
          return { id, n };
        });
      }
      for (const foreignOnly of [true, false]) {
        if (query !== Q_PROBE_LINK(cls, direction, foreignOnly)) continue;
        const exclude = new Set((params.exclude as string[]) ?? []);
        const out = new Set<string>();
        for (const id of ids) {
          for (const [lid, l] of db.links) {
            if (l.cls !== cls || l.props.retired !== false) continue;
            const hit =
              direction === "out"
                ? l.source_id === id
                : direction === "in"
                  ? l.target_id === id
                  : l.source_id === id || l.target_id === id;
            if (!hit) continue;
            if (
              foreignOnly
                ? l.props.graph_id === params.graphId
                : exclude.has(lid) || l.props.graph_id !== params.graphId
            )
              continue;
            out.add(id);
          }
        }
        return [...out].map((id) => ({ id }));
      }
    }
  }
  return [];
}

// ---------------------------------------------------------------------------------------------------------------
// Instruction lookups

function stored(id: string): StoredElement | null {
  const n = db.nodes.get(id);
  if (n) return { id, kind: "node", class: null, source_id: null, target_id: null, props: clone(n) };
  const l = db.links.get(id);
  if (l)
    return { id, kind: "link", class: l.cls, source_id: l.source_id, target_id: l.target_id, props: clone(l.props) };
  return null;
}

export async function lookupElements(_s: Store, ids: readonly string[]): Promise<Map<string, StoredElement>> {
  const out = new Map<string, StoredElement>();
  for (const id of ids) {
    const e = stored(id);
    if (e) out.set(id, e);
  }
  return out;
}

export async function lookupNodeBriefs(_s: Store, ids: readonly string[]): Promise<Map<string, NodeBrief>> {
  const out = new Map<string, NodeBrief>();
  for (const id of ids) {
    const n = db.nodes.get(id);
    if (!n) continue;
    out.set(id, {
      id,
      graph_id: String(n.graph_id),
      ontology: String(n.ontology),
      type: String(n.type),
      natural_key: String(n.natural_key),
      retired: n.retired === true,
      status: n.status as Status,
      anchor_type: (n.anchor_type as string | undefined) ?? null,
      origin_principal: (n.origin_principal as string | undefined) ?? null,
    });
  }
  return out;
}

function underScope(scope: "graph" | readonly string[], graphScope: readonly string[], anchorRef: unknown): boolean {
  if (scope === "graph") return true;
  if (typeof anchorRef === "string") return scope.includes(anchorRef);
  return graphScope.some((a) => scope.includes(a));
}

export async function* streamScopeIds(
  _s: Store,
  graphId: string,
  scope: "graph" | readonly string[],
  graphScope: readonly string[],
): AsyncIterable<{ id: string; kind: "node" | "link"; natural_key: string; type: string; origin_principal: string }> {
  const rows: { id: string; kind: "node" | "link"; natural_key: string; type: string; origin_principal: string }[] = [];
  for (const [id, n] of db.nodes) {
    if (n.graph_id !== graphId || n.retired !== false) continue;
    if (!underScope(scope, graphScope, n.anchor_ref)) continue;
    rows.push({
      id,
      kind: "node",
      natural_key: String(n.natural_key),
      type: String(n.type),
      origin_principal: String(n.origin_principal),
    });
  }
  for (const [id, l] of db.links) {
    if (l.props.graph_id !== graphId || l.props.retired !== false) continue;
    const src = db.nodes.get(l.source_id);
    if (scope !== "graph" && (!src || src.graph_id !== graphId || !underScope(scope, graphScope, src.anchor_ref)))
      continue;
    rows.push({
      id,
      kind: "link",
      natural_key: String(l.props.natural_key),
      type: String(l.props.link_type),
      origin_principal: String(l.props.origin_principal),
    });
  }
  for (const r of rows) yield r;
}

function foreign(graphId: string): ForeignLink[] {
  const out: ForeignLink[] = [];
  for (const [id, l] of db.links) {
    if (l.props.retired !== false || l.props.graph_id === graphId) continue;
    const s = l.props.cross_graph_source === graphId;
    const t = l.props.cross_graph_target === graphId;
    if (!s && !t) continue;
    out.push({
      id,
      class: l.cls,
      graph_id: String(l.props.graph_id),
      link_type: String(l.props.link_type),
      source_id: l.source_id,
      target_id: l.target_id,
      end_in_graph: s && t ? "both" : s ? "source" : "target",
      props: clone(l.props),
    });
  }
  return out;
}

export async function countForeignLinks(_s: Store, graphId: string): Promise<number> {
  return foreign(graphId).length;
}

export async function* streamForeignLinks(_s: Store, graphId: string): AsyncIterable<ForeignLink> {
  for (const l of foreign(graphId)) yield l;
}

export async function findEvidenceTargeting(_s: Store, elementIds: readonly string[]) {
  const wanted = new Set(elementIds);
  const out: {
    evidence_id: string;
    target_element_id: string;
    holder_id: string;
    holder_graph_id: string;
    declared_family: EvidenceFamily;
    family: EvidenceFamily;
    resolution: "resolved" | "unresolved" | "not_applicable";
  }[] = [];
  for (const [id, e] of db.evidence) {
    const target = e.target_element_id as string | undefined;
    const holder = e.holder_id as string | undefined;
    if (!target || !holder || !wanted.has(target)) continue;
    const h = stored(holder);
    out.push({
      evidence_id: id,
      target_element_id: target,
      holder_id: holder,
      holder_graph_id: String(h?.props.graph_id ?? e.graph_id),
      declared_family: e.declared_family as EvidenceFamily,
      family: e.family as EvidenceFamily,
      resolution: e.resolution as "resolved" | "unresolved" | "not_applicable",
    });
  }
  return out;
}

export async function loadEvidenceFacts(_s: Store, evidenceIds: readonly string[]) {
  const out = new Map<string, { family: EvidenceFamily; polarity: "supports" | "contradicts"; overruled: boolean }>();
  for (const id of evidenceIds) {
    const e = db.evidence.get(id);
    if (e)
      out.set(id, {
        family: e.family as EvidenceFamily,
        polarity: e.polarity as "supports" | "contradicts",
        overruled: typeof e.overruled_by === "string",
      });
  }
  return out;
}

export async function findProbableDuplicates(
  _s: Store,
  rows: readonly {
    id: string;
    key: string;
    type: string;
    ontology: string;
    label: string;
    label_keys: string[];
    anchor_ref: string | null;
    scope_graphs: string[];
  }[],
): Promise<ProbableDuplicate[]> {
  const out: ProbableDuplicate[] = [];
  for (const r of rows) {
    for (const [id, n] of db.nodes) {
      if (id === r.id || n.retired !== false || n.type !== r.type || !r.scope_graphs.includes(String(n.graph_id)))
        continue;
      if (typeof n.label_key === "string" && r.label_keys.includes(n.label_key)) {
        out.push({
          key: r.key,
          type: r.type,
          label: r.label,
          existing_id: id,
          existing_graph_id: String(n.graph_id),
          existing_key: String(n.natural_key),
          existing_label: String(n.label),
        });
      }
    }
  }
  return out;
}

export async function fragileFacts(_s: Store, nodeIds: readonly string[]) {
  const out = new Map<string, { id: string; link_state: LinkState; partial_floor: boolean }[]>();
  for (const nid of nodeIds) {
    const n = db.nodes.get(nid);
    if (!n) continue;
    const facts = touching(nid)
      .filter(
        ([, l]) =>
          l.props.retired === false &&
          l.props.graph_id === n.graph_id &&
          (l.props.link_state !== "intact" || l.props.partial_floor === true),
      )
      .map(([id, l]) => ({
        id,
        link_state: l.props.link_state as LinkState,
        partial_floor: l.props.partial_floor === true,
      }));
    if (facts.length > 0) out.set(nid, facts);
  }
  return out;
}

export async function contradictsFacts(_s: Store, nodeIds: readonly string[]): Promise<Map<string, boolean>> {
  const out = new Map<string, boolean>();
  for (const nid of nodeIds)
    out.set(
      nid,
      touching(nid).some(([, l]) => l.cls === "contradicts" && l.props.retired === false && l.props.overruled !== true),
    );
  return out;
}

export async function graphsScopedOn(_s: Store, anchorId: string): Promise<string[]> {
  return [...db.graphs.values()]
    .filter((g) => g.scope.includes(anchorId))
    .map((g) => g.id)
    .sort();
}

export async function graphsWithScope(_s: Store, ontology: string, scope: readonly string[]): Promise<string[]> {
  const key = [...scope].sort().join("\u0000");
  return [...db.graphs.values()]
    .filter((g) => g.ontology === ontology && [...g.scope].sort().join("\u0000") === key)
    .map((g) => g.id);
}

export async function getGraph(_s: Store, id: string): Promise<GraphRecord | null> {
  const g = db.graphs.get(id);
  return g ? clone(g) : null;
}

export async function getGraphs(_s: Store, ids: readonly string[]): Promise<Map<string, GraphRecord>> {
  const out = new Map<string, GraphRecord>();
  for (const id of ids) {
    const g = db.graphs.get(id);
    if (g) out.set(id, clone(g));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Apply

export async function applyBatch(
  _s: Store,
  progress: ApplyProgress,
  write: (tx: ManagedTransaction) => Promise<void>,
): Promise<void> {
  const tx = new FakeTx();
  await write(tx as unknown as ManagedTransaction);
  tx.ops.push(() => {
    const r = db.submissions.get(progress.submissionId);
    if (r) {
      r.apply_step = progress.step;
      r.apply_offset = progress.offset;
    }
  });
  for (const op of tx.ops) op();
}

export async function startApply(tx: ManagedTransaction, graph: GraphRecord, submissionId: string): Promise<void> {
  const current = db.graphs.get(graph.id);
  const holder = current?.applying_submission;
  if (
    current?.state === "applying" &&
    holder &&
    holder !== submissionId &&
    db.submissions.get(holder)?.status === "applying"
  )
    throw new Error(`startApply: graph ${graph.id} is being applied by submission ${holder}`);
  ops(tx).push(() => {
    if (!db.graphs.has(graph.id)) db.graphs.set(graph.id, clone(graph));
    const g = db.graphs.get(graph.id) as GraphRecord;
    g.state = "applying";
    g.applying_submission = submissionId;
    const r = db.submissions.get(submissionId);
    if (r) r.status = "applying";
  });
}

export async function writeEvidence(tx: ManagedTransaction, rows: readonly EvidenceRow[]): Promise<void> {
  ops(tx).push(() => {
    for (const r of rows) if (!db.evidence.has(r.id)) db.evidence.set(r.id, clone(r.props));
  });
}

export async function writeNodes(tx: ManagedTransaction, rows: readonly NodeRow[]): Promise<void> {
  ops(tx).push(() => {
    for (const r of rows) {
      db.nodes.set(r.id, clone(r.props));
      if (r.anchor) db.anchors.add(r.id);
    }
  });
}

export async function writeLinks(tx: ManagedTransaction, cls: RelationClass, rows: readonly LinkRow[]): Promise<void> {
  ops(tx).push(() => {
    for (const r of rows) {
      if (!db.nodes.has(r.source_id) || !db.nodes.has(r.target_id)) continue;
      const ex = db.links.get(r.id);
      if (ex && (ex.source_id !== r.source_id || ex.target_id !== r.target_id))
        throw new Error(`fake store: link ${r.id} uniqueness violation`);
      db.links.set(r.id, { cls, source_id: r.source_id, target_id: r.target_id, props: clone(r.props) });
    }
  });
}

export async function retireNodes(
  tx: ManagedTransaction,
  ids: readonly string[],
  submissionId: string,
  at: string,
  causes: readonly (string | null)[] = [],
): Promise<void> {
  ops(tx).push(() => {
    ids.forEach((id, i) => {
      const n = db.nodes.get(id);
      if (n) Object.assign(n, tombstone(submissionId, at, causes[i] ?? null));
    });
  });
}

function tombstone(submissionId: string, at: string, cause: string | null): Props {
  const t: Props = { retired: true, retired_in_submission: submissionId, retired_at: at };
  if (cause !== null) t.retired_cause = cause;
  return t;
}

export async function retireLinks(
  tx: ManagedTransaction,
  _cls: RelationClass,
  ids: readonly string[],
  submissionId: string,
  at: string,
  causes: readonly (string | null)[] = [],
): Promise<void> {
  ops(tx).push(() => {
    ids.forEach((id, i) => {
      const l = db.links.get(id);
      if (l) Object.assign(l.props, tombstone(submissionId, at, causes[i] ?? null));
    });
  });
}

function setProps(target: Props, set: Props): void {
  for (const [k, v] of Object.entries(set)) {
    if (v === null || v === undefined) delete target[k];
    else target[k] = clone(v);
  }
}

export async function setNodeProps(tx: ManagedTransaction, rows: readonly SetRow[]): Promise<void> {
  ops(tx).push(() => {
    for (const r of rows) {
      const n = db.nodes.get(r.id);
      if (n) setProps(n, r.set);
    }
  });
}

export async function setLinkProps(
  tx: ManagedTransaction,
  _cls: RelationClass,
  rows: readonly SetRow[],
): Promise<void> {
  ops(tx).push(() => {
    for (const r of rows) {
      const l = db.links.get(r.id);
      if (l) setProps(l.props, r.set);
    }
  });
}

export async function updateEvidence(tx: ManagedTransaction, rows: readonly EvidenceUpdateRow[]): Promise<void> {
  ops(tx).push(() => {
    for (const r of rows) {
      const e = db.evidence.get(r.id);
      if (!e) continue;
      e.family = r.family;
      e.resolution = r.resolution;
      if (r.overruled_by) e.overruled_by = r.overruled_by;
    }
  });
}

export async function writeEvents(tx: ManagedTransaction, rows: readonly EventRow[]): Promise<void> {
  ops(tx).push(() => {
    for (const r of rows) if (!db.events.has(r.id)) db.events.set(r.id, clone(r.props));
  });
}

export async function recountGraph(_s: Store, graphId: string): Promise<GraphCounts> {
  const c: GraphCounts = { nodes: 0, links: 0, by_status: {}, by_type: {}, by_class: {}, by_gap_reason: {} };
  const count = (p: Props, type: string) => {
    const st = p.status as Status;
    c.by_status[st] = (c.by_status[st] ?? 0) + 1;
    c.by_type[type] = (c.by_type[type] ?? 0) + 1;
    const gr = p.gap_reason as keyof GraphCounts["by_gap_reason"] | undefined;
    if (gr) c.by_gap_reason[gr] = (c.by_gap_reason[gr] ?? 0) + 1;
    if (p.agent_verdict === "unresolvable" || p.agent_verdict === "resolved") {
      const u = c[p.agent_verdict] ?? { total: 0, by_status: {}, by_gap_reason: {} };
      u.total++;
      u.by_status[st] = (u.by_status[st] ?? 0) + 1;
      if (gr) u.by_gap_reason[gr] = (u.by_gap_reason[gr] ?? 0) + 1;
      c[p.agent_verdict] = u;
    }
  };
  for (const n of db.nodes.values()) {
    if (n.graph_id !== graphId || n.retired !== false) continue;
    c.nodes++;
    count(n, String(n.type));
  }
  for (const l of db.links.values()) {
    if (l.props.graph_id !== graphId || l.props.retired !== false) continue;
    c.links++;
    c.by_class[l.cls] = (c.by_class[l.cls] ?? 0) + 1;
    count(l.props, String(l.props.link_type));
  }
  return c;
}

export async function finishApply(
  tx: ManagedTransaction,
  f: { graphId: string; graphSet: Record<string, unknown>; counts: GraphCounts; submissionId: string; at: string },
): Promise<{ version: number; seq: number }> {
  const g = db.graphs.get(f.graphId);
  const version = (g?.version ?? 0) + 1;
  const seq = db.seq + 1;
  ops(tx).push(() => {
    const graph = db.graphs.get(f.graphId) as GraphRecord;
    const set = f.graphSet;
    if (Array.isArray(set.contributors)) graph.contributors = set.contributors as string[];
    if (typeof set.ontology_version === "string") graph.ontology_version = set.ontology_version;
    if (set.coverage === "complete" || set.coverage === "partial") graph.coverage = set.coverage;
    if (typeof set.perimeter_covers === "string")
      graph.perimeter = {
        covers: set.perimeter_covers,
        excludes: set.perimeter_excludes as string[] | undefined,
        depth: set.perimeter_depth as string | undefined,
        coverage: graph.coverage,
      };
    if (typeof set.perimeter_by === "string") graph.perimeter_by = set.perimeter_by;
    if (typeof set.last_replace_submission === "string") {
      graph.last_replace_submission = set.last_replace_submission;
      graph.last_replace_at = String(set.last_replace_at);
    }
    graph.version = version;
    graph.version_at = f.at;
    graph.state = "active";
    graph.applying_submission = null;
    graph.counts = f.counts;
    db.seq = seq;
    const r = db.submissions.get(f.submissionId);
    if (r) Object.assign(r, { status: "applied", applied_at: f.at, graph_version_after: version });
  });
  return { version, seq };
}

// ---------------------------------------------------------------------------------------------------------------
// Submission records

export async function saveSubmission(_s: Store, r: SubmissionRecord): Promise<void> {
  if (db.submissions.has(r.id)) throw new Error(`submission ${r.id} already exists`);
  db.submissions.set(r.id, clone(r));
}

export async function patchSubmission(_s: Store, id: string, set: Partial<SubmissionRecord>): Promise<void> {
  const r = db.submissions.get(id);
  if (r) Object.assign(r, clone(set));
}

export async function getSubmission(_s: Store, id: string): Promise<SubmissionRecord | null> {
  const r = db.submissions.get(id);
  return r ? clone(r) : null;
}

export async function listSubmissionRecords(
  _s: Store,
  f: {
    graph_id?: string;
    impacting_graph?: string;
    status?: string;
    principal?: string;
    since?: string;
    after?: string;
    limit: number;
  },
): Promise<SubmissionRecord[]> {
  return [...db.submissions.values()]
    .filter(
      (r) =>
        (!f.graph_id || r.graph_id === f.graph_id) &&
        (!f.impacting_graph || r.impacted_graphs.includes(f.impacting_graph)) &&
        (!f.status || r.status === f.status) &&
        (!f.principal || r.principal === f.principal) &&
        (!f.since || r.created_at >= f.since) &&
        (!f.after || r.id > f.after),
    )
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .slice(0, f.limit)
    .map(clone);
}

export async function submissionsByStatus(
  _s: Store,
  statuses: readonly SubmissionStatus[],
): Promise<SubmissionRecord[]> {
  return [...db.submissions.values()].filter((r) => statuses.includes(r.status)).map(clone);
}

export async function lastReplaceSubmission(
  _s: Store,
  graphId: string,
  anchors: readonly string[],
): Promise<SubmissionRecord | null> {
  const rs = [...db.submissions.values()]
    .filter(
      (r) =>
        r.graph_id === graphId &&
        r.status === "applied" &&
        (r.replace_mode === "graph" || r.replace_scope.some((a) => anchors.includes(a))),
    )
    .sort((a, b) => (a.id < b.id ? 1 : -1));
  return rs[0] ? clone(rs[0]) : null;
}

export function toSubmissionSummary(r: SubmissionRecord, queuePosition: number | null): SubmissionSummary {
  return {
    id: r.id,
    graph_id: r.graph_id,
    status: r.status,
    title: r.title,
    principal: r.principal,
    team: r.team,
    on_behalf_of:
      r.on_behalf_of_person || r.on_behalf_of_team
        ? { person: r.on_behalf_of_person ?? undefined, team: r.on_behalf_of_team ?? undefined }
        : null,
    tool: r.tool ? { name: r.tool, version: r.tool_version ?? "", run_id: r.tool_run_id ?? undefined } : null,
    created_at: r.created_at,
    closed_at: r.closed_at,
    instructed_at: r.instructed_at,
    applied_at: r.applied_at,
    item_count: r.item_count,
    error_count: r.error_count,
    warning_count: r.warning_count,
    review: {
      required: r.review_required,
      reasons: r.review_reasons,
      mode: r.review_mode,
      decided_by: r.decided_by,
      decided_at: r.decided_at,
      comment: r.decision_comment,
    },
    diff_hash: r.diff_hash,
    graph_version_after: r.graph_version_after,
    reinstructed_count: r.reinstructed_count,
    queue_position: queuePosition,
    failure: r.failure,
  };
}

// Apply writes (DESIGN.md 5.8): MERGE on deterministic ids with full property maps, so a replayed batch changes
// nothing; at most LIMITS.writeBatch rows per call, because a large transaction exhausts Neo4j's transaction memory.
import type { ManagedTransaction } from "neo4j-driver";
import { type GapReason, type GraphCounts, LIMITS, RELATION_CLASSES, type RelationClass } from "../contract/index.ts";
import { forClass, perClass } from "./cypher.ts";
import { readKernel, run, writeTx } from "./driver.ts";
import { toNeo4jProps, toPlain } from "./plain.ts";
import { graphProps, graphSetProps } from "./records.ts";
import type {
  ApplyProgress,
  EventRow,
  EvidenceRow,
  EvidenceUpdateRow,
  GraphRecord,
  LinkRow,
  NodeRow,
  SetRow,
  Store,
} from "./types.ts";

function checkBatch(fn: string, n: number): void {
  if (n > LIMITS.writeBatch) {
    throw new Error(`${fn}: ${n} rows in one transaction; at most LIMITS.writeBatch (${LIMITS.writeBatch})`);
  }
}

async function count(tx: ManagedTransaction, query: string, params: Record<string, unknown>): Promise<number> {
  const records = await run(tx, query, params);
  return (toPlain(records[0]?.get(0)) as number | undefined) ?? 0;
}

const RECORD_PROGRESS =
  "MATCH (x:Submission) USING INDEX SEEK x:Submission(id) WHERE x.id = $sid SET x.apply_step = $step, x.apply_offset = $offset RETURN count(x) AS c";

/** Runs write() and records progress on the Submission node in the same transaction. */
export async function applyBatch(
  s: Store,
  progress: ApplyProgress,
  write: (tx: ManagedTransaction) => Promise<void>,
): Promise<void> {
  await writeTx(s, async (tx) => {
    await write(tx);
    const c = await count(tx, RECORD_PROGRESS, {
      sid: progress.submissionId,
      step: progress.step,
      offset: progress.offset,
    });
    if (c === 0) throw new Error(`applyBatch: submission ${progress.submissionId} does not exist`);
  });
}

const START_APPLY =
  "MERGE (g:Graph {id: $g}) ON CREATE SET g = $create, g.id = $g " +
  "SET g.state = 'applying', g.applying_submission = $sid " +
  "WITH g MATCH (x:Submission) USING INDEX SEEK x:Submission(id) WHERE x.id = $sid " +
  "SET x.status = 'applying' RETURN count(x) AS c";

// Another submission still applying the graph: its half-written state must not be written over (5.9).
const APPLYING_ELSEWHERE =
  "MATCH (g:Graph) USING INDEX SEEK g:Graph(id) WHERE g.id = $g AND g.state = 'applying' " +
  "AND g.applying_submission IS NOT NULL AND g.applying_submission <> $sid " +
  "MATCH (h:Submission) USING INDEX SEEK h:Submission(id) WHERE h.id = g.applying_submission AND h.status = 'applying' " +
  "RETURN h.id AS holder";

/** Creates the graph on its first apply (from the record), marks it applying and the submission applying. */
export async function startApply(tx: ManagedTransaction, graph: GraphRecord, submissionId: string): Promise<void> {
  const busy = await run(tx, APPLYING_ELSEWHERE, { g: graph.id, sid: submissionId });
  if (busy.length > 0)
    throw new Error(`startApply: graph ${graph.id} is being applied by submission ${String(busy[0]?.get("holder"))}`);
  const create = toNeo4jProps({ ...graphProps(graph), state: "applying", applying_submission: submissionId }, "graph");
  const c = await count(tx, START_APPLY, { g: graph.id, create, sid: submissionId });
  if (c === 0) throw new Error(`startApply: submission ${submissionId} does not exist`);
}

const WRITE_EVIDENCE = "UNWIND $rows AS row MERGE (e:Evidence {id: row.id}) ON CREATE SET e = row.props, e.id = row.id";

/** Evidence is immutable once written (only family, resolution and overruled_by change, via updateEvidence). */
export async function writeEvidence(tx: ManagedTransaction, rows: readonly EvidenceRow[]): Promise<void> {
  checkBatch("writeEvidence", rows.length);
  if (rows.length === 0) return;
  await run(tx, WRITE_EVIDENCE, { rows: rows.map((r) => ({ id: r.id, props: toNeo4jProps(r.props, r.id) })) });
}

// SET n = row.props replaces the whole map, so attributes dropped by a re-submission disappear (5.1).
const WRITE_NODES =
  "UNWIND $rows AS row MERGE (n:Node {id: row.id}) " +
  "SET n = row.props, n.id = row.id, n.retired = coalesce(row.props.retired, false) " +
  "WITH n, row WHERE row.anchor SET n:Anchor";

export async function writeNodes(tx: ManagedTransaction, rows: readonly NodeRow[]): Promise<void> {
  checkBatch("writeNodes", rows.length);
  if (rows.length === 0) return;
  await run(tx, WRITE_NODES, {
    rows: rows.map((r) => ({ id: r.id, anchor: r.anchor === true, props: toNeo4jProps(r.props, r.id) })),
  });
}

const WRITE_LINKS = perClass(
  (R) =>
    "UNWIND $rows AS row MATCH (s:Node) USING INDEX SEEK s:Node(id) WHERE s.id = row.source_id " +
    "MATCH (t:Node) USING INDEX SEEK t:Node(id) WHERE t.id = row.target_id " +
    `MERGE (s)-[r:${R} {id: row.id}]->(t) ` +
    "SET r = row.props, r.id = row.id, r.retired = coalesce(row.props.retired, false) RETURN count(r) AS c",
);

const MISSING_NODES =
  "UNWIND $ids AS id OPTIONAL MATCH (n:Node) USING INDEX SEEK n:Node(id) WHERE n.id = id " +
  "WITH id, n WHERE n IS NULL RETURN id LIMIT 10";

/** One static query per class; a row whose endpoint does not exist fails the whole batch instead of vanishing. */
export async function writeLinks(tx: ManagedTransaction, cls: RelationClass, rows: readonly LinkRow[]): Promise<void> {
  checkBatch("writeLinks", rows.length);
  if (rows.length === 0) return;
  const query = forClass(WRITE_LINKS, cls);
  const written = await count(tx, query, {
    rows: rows.map((r) => ({
      id: r.id,
      source_id: r.source_id,
      target_id: r.target_id,
      props: toNeo4jProps(r.props, r.id),
    })),
  });
  if (written !== rows.length) {
    const endpoints = [...new Set(rows.flatMap((r) => [r.source_id, r.target_id]))];
    const missing = (await run(tx, MISSING_NODES, { ids: endpoints })).map((r) => r.get("id") as string);
    throw new Error(
      `writeLinks(${cls}): ${rows.length - written} of ${rows.length} rows have a missing endpoint ` +
        `(first missing node ids: ${missing.join(", ")})`,
    );
  }
}

const RETIRE_NODES =
  "UNWIND $rows AS row MATCH (n:Node) USING INDEX SEEK n:Node(id) WHERE n.id = row.id " +
  "SET n.retired = true, n.retired_in_submission = $sid, n.retired_at = $at, n.retired_cause = row.cause";

/** One row per id, its cause at the same index (null: no cause written). */
function retireRows(
  ids: readonly string[],
  causes: readonly (string | null)[],
): { id: string; cause: string | null }[] {
  return ids.map((id, i) => ({ id, cause: causes[i] ?? null }));
}

/** Tombstones: the node stays, with its relationships, so links of other graphs survive as orphaned. */
export async function retireNodes(
  tx: ManagedTransaction,
  ids: readonly string[],
  submissionId: string,
  at: string,
  causes: readonly (string | null)[] = [],
): Promise<void> {
  checkBatch("retireNodes", ids.length);
  if (ids.length === 0) return;
  await run(tx, RETIRE_NODES, { rows: retireRows(ids, causes), sid: submissionId, at });
}

const RETIRE_LINKS = perClass(
  (R) =>
    `UNWIND $rows AS row MATCH ()-[r:${R}]->() USING INDEX SEEK r:${R}(id) WHERE r.id = row.id ` +
    "SET r.retired = true, r.retired_in_submission = $sid, r.retired_at = $at, r.retired_cause = row.cause",
);

export async function retireLinks(
  tx: ManagedTransaction,
  cls: RelationClass,
  ids: readonly string[],
  submissionId: string,
  at: string,
  causes: readonly (string | null)[] = [],
): Promise<void> {
  checkBatch("retireLinks", ids.length);
  if (ids.length === 0) return;
  await run(tx, forClass(RETIRE_LINKS, cls), { rows: retireRows(ids, causes), sid: submissionId, at });
}

function setRows(fn: string, rows: readonly SetRow[]): { id: string; set: Record<string, unknown> }[] {
  checkBatch(fn, rows.length);
  return rows.map((r) => {
    const { id: _ignored, ...set } = r.set;
    return { id: r.id, set: toNeo4jProps(set, r.id) };
  });
}

const SET_NODE_PROPS =
  "UNWIND $rows AS row MATCH (n:Node) USING INDEX SEEK n:Node(id) WHERE n.id = row.id SET n += row.set";

/** Merges properties (a null value removes the property); the id itself never changes. */
export async function setNodeProps(tx: ManagedTransaction, rows: readonly SetRow[]): Promise<void> {
  const params = setRows("setNodeProps", rows);
  if (params.length === 0) return;
  await run(tx, SET_NODE_PROPS, { rows: params });
}

const SET_LINK_PROPS = perClass(
  (R) => `UNWIND $rows AS row MATCH ()-[r:${R}]->() USING INDEX SEEK r:${R}(id) WHERE r.id = row.id SET r += row.set`,
);

export async function setLinkProps(tx: ManagedTransaction, cls: RelationClass, rows: readonly SetRow[]): Promise<void> {
  const params = setRows("setLinkProps", rows);
  if (params.length === 0) return;
  await run(tx, forClass(SET_LINK_PROPS, cls), { rows: params });
}

const UPDATE_EVIDENCE =
  "UNWIND $rows AS row MATCH (e:Evidence) USING INDEX SEEK e:Evidence(id) WHERE e.id = row.id " +
  "SET e.family = row.family, e.resolution = row.resolution, " +
  "e.overruled_by = CASE WHEN row.set_overruled THEN row.overruled_by ELSE e.overruled_by END";

/** Re-resolution and arbitration; overruled_by is left as is when the row does not carry it. */
export async function updateEvidence(tx: ManagedTransaction, rows: readonly EvidenceUpdateRow[]): Promise<void> {
  checkBatch("updateEvidence", rows.length);
  if (rows.length === 0) return;
  await run(tx, UPDATE_EVIDENCE, {
    rows: rows.map((r) => ({
      id: r.id,
      family: r.family,
      resolution: r.resolution,
      set_overruled: r.overruled_by !== undefined,
      overruled_by: r.overruled_by ?? null,
    })),
  });
}

const WRITE_EVENTS = "UNWIND $rows AS row MERGE (e:Event {id: row.id}) ON CREATE SET e = row.props, e.id = row.id";

/** Event ids are deterministic, so a resumed apply never duplicates an event. */
export async function writeEvents(tx: ManagedTransaction, rows: readonly EventRow[]): Promise<void> {
  checkBatch("writeEvents", rows.length);
  if (rows.length === 0) return;
  await run(tx, WRITE_EVENTS, { rows: rows.map((r) => ({ id: r.id, props: toNeo4jProps(r.props, r.id) })) });
}

const COUNT_NODES =
  "MATCH (n:Node) USING INDEX SEEK n:Node(graph_id, retired) WHERE n.graph_id = $g AND n.retired = false " +
  "RETURN n.type AS type, n.status AS status, n.gap_reason AS gap_reason, " +
  "coalesce(n.agent_verdict, '') AS verdict, count(*) AS c";

const COUNT_LINKS = perClass(
  (R) =>
    `MATCH ()-[r:${R}]->() USING INDEX SEEK r:${R}(graph_id, retired) WHERE r.graph_id = $g AND r.retired = false ` +
    "RETURN r.link_type AS type, r.status AS status, r.gap_reason AS gap_reason, " +
    "coalesce(r.agent_verdict, '') AS verdict, count(*) AS c",
);

function add(map: Record<string, number>, key: unknown, n: number): void {
  if (typeof key !== "string") return;
  map[key] = (map[key] ?? 0) + n;
}

/**
 * The elements whose verdict of a second agentic pass is unresolvable or resolved, by status and gap reason
 * (GraphCounts.unresolvable and .resolved), so that the queue's lots leave both out without counting at read time and
 * say how many they left out (FRONTEND-ROUND4-BRIEF decision 3c, R2).
 */
function addJudged(counts: GraphCounts, verdict: unknown, status: unknown, gapReason: unknown, n: number): void {
  if (verdict !== "unresolvable" && verdict !== "resolved") return;
  const u = counts[verdict] ?? { total: 0, by_status: {}, by_gap_reason: {} };
  u.total += n;
  add(u.by_status as Record<string, number>, status, n);
  add(u.by_gap_reason as Record<string, number>, gapReason, n);
  counts[verdict] = u;
}

/** Index-backed recount of nodes, links, statuses, types, classes and gap reasons of a graph. */
export async function recountGraph(s: Store, graphId: string): Promise<GraphCounts> {
  return readKernel(s, async (tx) => {
    const counts: GraphCounts = { nodes: 0, links: 0, by_status: {}, by_type: {}, by_class: {}, by_gap_reason: {} };
    const byStatus = counts.by_status as Record<string, number>;
    const byReason = counts.by_gap_reason as Record<GapReason, number>;
    for (const r of await run(tx, COUNT_NODES, { g: graphId })) {
      const n = toPlain(r.get("c")) as number;
      counts.nodes += n;
      add(byStatus, r.get("status"), n);
      add(counts.by_type, r.get("type"), n);
      add(byReason, r.get("gap_reason"), n);
      addJudged(counts, r.get("verdict"), r.get("status"), r.get("gap_reason"), n);
    }
    for (const cls of RELATION_CLASSES) {
      for (const r of await run(tx, forClass(COUNT_LINKS, cls), { g: graphId })) {
        const n = toPlain(r.get("c")) as number;
        counts.links += n;
        counts.by_class[cls] = (counts.by_class[cls] ?? 0) + n;
        add(byStatus, r.get("status"), n);
        add(counts.by_type, r.get("type"), n);
        add(byReason, r.get("gap_reason"), n);
        addJudged(counts, r.get("verdict"), r.get("status"), r.get("gap_reason"), n);
      }
    }
    return counts;
  });
}

const FINISH_STATE =
  "MATCH (x:Submission) USING INDEX SEEK x:Submission(id) WHERE x.id = $sid " +
  "OPTIONAL MATCH (g:Graph) USING INDEX SEEK g:Graph(id) WHERE g.id = $g " +
  "OPTIONAL MATCH (h:_Hub) USING INDEX SEEK h:_Hub(id) WHERE h.id = 'hub' " +
  "RETURN x.status AS status, x.graph_version_after AS version_after, g.version AS version, h.seq AS seq, " +
  "g IS NOT NULL AS has_graph, h IS NOT NULL AS has_hub";

// DESIGN.md 5.3 creates a graph with version 1 and 5.8 gives "version + 1, 1 for a new graph": a graph is new when
// this submission created it, or when no apply has finished on it yet (version_at null), whatever version the
// creating record carried.
const FINISH_APPLY =
  "MATCH (g:Graph) USING INDEX SEEK g:Graph(id) WHERE g.id = $g " +
  "MATCH (h:_Hub) USING INDEX SEEK h:_Hub(id) WHERE h.id = 'hub' " +
  "MATCH (x:Submission) USING INDEX SEEK x:Submission(id) WHERE x.id = $sid " +
  "SET g += $graphSet " +
  "SET g.version = CASE WHEN g.created_in_submission = $sid OR g.version_at IS NULL THEN 1 " +
  "ELSE coalesce(g.version, 0) + 1 END, " +
  "g.version_at = $at, g.state = 'active', g.applying_submission = null, " +
  "g.counts_json = $countsJson, g.node_count = $nodes, g.link_count = $links, " +
  "h.seq = coalesce(h.seq, 0) + 1, x.status = 'applied', x.applied_at = $at " +
  "SET x.graph_version_after = g.version " +
  "RETURN g.version AS version, h.seq AS seq";

/**
 * Graph version + 1, state active, counts, hub seq + 1, submission applied; one transaction. Idempotent: on a
 * submission already applied it changes nothing and returns the recorded version and the current seq.
 */
export async function finishApply(
  tx: ManagedTransaction,
  f: { graphId: string; graphSet: Record<string, unknown>; counts: GraphCounts; submissionId: string; at: string },
): Promise<{ version: number; seq: number }> {
  const state = (await run(tx, FINISH_STATE, { sid: f.submissionId, g: f.graphId }))[0];
  if (state === undefined) throw new Error(`finishApply: submission ${f.submissionId} does not exist`);
  const o = toPlain(state.toObject()) as Record<string, unknown>;
  if (o.has_graph !== true) throw new Error(`finishApply: graph ${f.graphId} does not exist (startApply first)`);
  if (o.has_hub !== true) throw new Error("finishApply: hub not initialized (ensureHub first)");
  if (o.status === "applied") {
    return { version: (o.version_after as number | null) ?? (o.version as number), seq: o.seq as number };
  }
  const records = await run(tx, FINISH_APPLY, {
    g: f.graphId,
    sid: f.submissionId,
    at: f.at,
    graphSet: toNeo4jProps(graphSetProps(f.graphSet), "graphSet"),
    countsJson: JSON.stringify(f.counts),
    nodes: f.counts.nodes,
    links: f.counts.links,
  });
  const r = toPlain(records[0]?.toObject()) as { version: number; seq: number };
  return { version: r.version, seq: r.seq };
}

// Instruction lookups (DESIGN.md 5.4, 4.7): batched, index-backed, on the writer driver in READ mode.
import type { ManagedTransaction } from "neo4j-driver";
import {
  type EvidenceFamily,
  LIMITS,
  type ProbableDuplicate,
  RELATION_CLASSES,
  type Status,
} from "../contract/index.ts";
import { ALL_REL_TYPES, chunks, forClass, groupIds, perClass } from "./cypher.ts";
import { readKernel, run, streamRecords } from "./driver.ts";
import { plainProps, toPlain } from "./plain.ts";
import { toGraphRecord } from "./records.ts";
import type {
  DuplicateProbe,
  EvidenceTargeting,
  ForeignLink,
  FragileFact,
  GraphRecord,
  NodeBrief,
  ScopeEntry,
  Store,
  StoredElement,
} from "./types.ts";

const BATCH = LIMITS.lookupBatch;

function unique(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}

const NODES_BY_ID =
  "MATCH (n:Node) USING INDEX SEEK n:Node(id) WHERE n.id IN $ids RETURN n.id AS id, properties(n) AS props";

const LINKS_BY_ID = perClass(
  (R) =>
    `MATCH (a)-[r:${R}]->(b) USING INDEX SEEK r:${R}(id) WHERE r.id IN $ids ` +
    "RETURN r.id AS id, a.id AS source_id, b.id AS target_id, properties(r) AS props",
);

async function lookupIn(tx: ManagedTransaction, ids: readonly string[], into: Map<string, StoredElement>) {
  const { nodes, links } = groupIds(ids);
  if (nodes.length > 0) {
    for (const r of await run(tx, NODES_BY_ID, { ids: nodes })) {
      const id = r.get("id") as string;
      into.set(id, {
        id,
        kind: "node",
        class: null,
        source_id: null,
        target_id: null,
        props: plainProps(r.get("props")),
      });
    }
  }
  for (const [cls, linkIds] of links) {
    for (const r of await run(tx, forClass(LINKS_BY_ID, cls), { ids: linkIds })) {
      const id = r.get("id") as string;
      into.set(id, {
        id,
        kind: "link",
        class: cls,
        source_id: r.get("source_id") as string,
        target_id: r.get("target_id") as string,
        props: plainProps(r.get("props")),
      });
    }
  }
}

/** Nodes and links (retired included) by kernel id; ids of unknown form or absent are not in the map. */
export async function lookupElements(s: Store, ids: readonly string[]): Promise<Map<string, StoredElement>> {
  const out = new Map<string, StoredElement>();
  const all = unique(ids);
  if (all.length === 0) return out;
  await readKernel(s, async (tx) => {
    for (const batch of chunks(all, BATCH)) await lookupIn(tx, batch, out);
  });
  return out;
}

const NODE_BRIEFS =
  "MATCH (n:Node) USING INDEX SEEK n:Node(id) WHERE n.id IN $ids RETURN n.id AS id, n.graph_id AS graph_id, n.ontology AS ontology, " +
  "n.type AS type, n.natural_key AS natural_key, n.retired AS retired, n.status AS status, n.anchor_type AS anchor_type, " +
  "n.origin_principal AS origin_principal";

export async function lookupNodeBriefs(s: Store, ids: readonly string[]): Promise<Map<string, NodeBrief>> {
  const out = new Map<string, NodeBrief>();
  const nodes = unique(ids).filter((id) => id.startsWith("n-"));
  if (nodes.length === 0) return out;
  await readKernel(s, async (tx) => {
    for (const batch of chunks(nodes, BATCH)) {
      for (const r of await run(tx, NODE_BRIEFS, { ids: batch })) {
        const o = r.toObject();
        out.set(o.id as string, {
          id: o.id as string,
          graph_id: o.graph_id as string,
          ontology: o.ontology as string,
          type: o.type as string,
          natural_key: o.natural_key as string,
          retired: o.retired === true,
          status: o.status as Status,
          anchor_type: (o.anchor_type as string | null) ?? null,
          origin_principal: (o.origin_principal as string | null) ?? null,
        });
      }
    }
  });
  return out;
}

const SCOPE_NODES_GRAPH =
  "MATCH (n:Node) USING INDEX SEEK n:Node(graph_id, retired) WHERE n.graph_id = $g AND n.retired = false " +
  "RETURN n.id AS id, n.natural_key AS natural_key, n.type AS type, n.origin_principal AS origin_principal";

const SCOPE_NODES_ANCHORS =
  "MATCH (n:Node) USING INDEX SEEK n:Node(graph_id, retired) WHERE n.graph_id = $g AND n.retired = false " +
  "AND (n.anchor_ref IN $scope OR (n.anchor_ref IS NULL AND $inherits)) " +
  "RETURN n.id AS id, n.natural_key AS natural_key, n.type AS type, n.origin_principal AS origin_principal";

const SCOPE_LINKS_GRAPH = perClass(
  (R) =>
    `MATCH ()-[r:${R}]->() USING INDEX SEEK r:${R}(graph_id, retired) WHERE r.graph_id = $g AND r.retired = false ` +
    "RETURN r.id AS id, r.natural_key AS natural_key, r.link_type AS type, r.origin_principal AS origin_principal",
);

// A link is under the scope when its source node in this graph is; a link whose source lies in another graph is
// decided by its target in this graph, and a link with no endpoint in this graph by the graph scope (as a node
// without anchor_ref would be).
const SCOPE_LINKS_ANCHORS = perClass(
  (R) =>
    `MATCH (a)-[r:${R}]->(b) USING INDEX SEEK r:${R}(graph_id, retired) WHERE r.graph_id = $g AND r.retired = false ` +
    "WITH r, CASE WHEN a.graph_id = $g THEN a WHEN b.graph_id = $g THEN b ELSE null END AS e " +
    "WHERE CASE WHEN e IS NULL THEN $inherits " +
    "ELSE (e.anchor_ref IN $scope OR (e.anchor_ref IS NULL AND $inherits)) END " +
    "RETURN r.id AS id, r.natural_key AS natural_key, r.link_type AS type, r.origin_principal AS origin_principal",
);

/** Active elements of the graph under the replace scope (section 5.1), streamed in constant memory. */
export function streamScopeIds(
  s: Store,
  graphId: string,
  scope: "graph" | readonly string[],
  graphScope: readonly string[],
): AsyncIterable<ScopeEntry> {
  return scopeEntries(s, graphId, scope, graphScope);
}

async function* scopeEntries(
  s: Store,
  graphId: string,
  scope: "graph" | readonly string[],
  graphScope: readonly string[],
): AsyncGenerator<ScopeEntry> {
  const whole = scope === "graph";
  const params: Record<string, unknown> = { g: graphId };
  if (!whole) {
    params.scope = [...scope];
    params.inherits = graphScope.some((a) => scope.includes(a));
  }
  const entry = (r: { get(key: string): unknown }, kind: "node" | "link"): ScopeEntry => ({
    id: r.get("id") as string,
    kind,
    natural_key: r.get("natural_key") as string,
    type: r.get("type") as string,
    origin_principal: (r.get("origin_principal") as string | null) ?? "",
  });
  for await (const r of streamRecords(s, whole ? SCOPE_NODES_GRAPH : SCOPE_NODES_ANCHORS, params)) {
    yield entry(r, "node");
  }
  for (const cls of RELATION_CLASSES) {
    const q = forClass(whole ? SCOPE_LINKS_GRAPH : SCOPE_LINKS_ANCHORS, cls);
    for await (const r of streamRecords(s, q, params)) yield entry(r, "link");
  }
}

// Links of other graphs that touch graph $g carry cross_graph_source or cross_graph_target = $g; only cross-graph
// links have these properties, so the indexes link_xsrc_<c> / link_xtgt_<c> hold nothing else. A link with both
// ends in $g is counted once, on the source side.
const FOREIGN_COUNT = perClass(
  (R) =>
    `CALL { MATCH ()-[r:${R}]->() USING INDEX SEEK r:${R}(cross_graph_source) ` +
    "WHERE r.cross_graph_source = $g AND r.retired = false RETURN count(r) AS src } " +
    `CALL { MATCH ()-[r:${R}]->() USING INDEX SEEK r:${R}(cross_graph_target) ` +
    "WHERE r.cross_graph_target = $g AND r.retired = false AND coalesce(r.cross_graph_source, '') <> $g " +
    "RETURN count(r) AS tgt } " +
    "RETURN src + tgt AS c",
);

/** Number of active links of other graphs that touch this graph (cross_graph indexes). */
export async function countForeignLinks(s: Store, graphId: string): Promise<number> {
  return readKernel(s, async (tx) => {
    let total = 0;
    for (const cls of RELATION_CLASSES) {
      const records = await run(tx, forClass(FOREIGN_COUNT, cls), { g: graphId });
      total += (toPlain(records[0]?.get("c")) as number | undefined) ?? 0;
    }
    return total;
  });
}

const FOREIGN_RETURN =
  "RETURN r.id AS id, r.graph_id AS graph_id, r.link_type AS link_type, a.id AS source_id, b.id AS target_id, " +
  "properties(r) AS props";

const FOREIGN_BY_SOURCE = perClass(
  (R) =>
    `MATCH (a)-[r:${R}]->(b) USING INDEX SEEK r:${R}(cross_graph_source) ` +
    "WHERE r.cross_graph_source = $g AND r.retired = false " +
    `${FOREIGN_RETURN}, CASE WHEN r.cross_graph_target = $g THEN 'both' ELSE 'source' END AS end_in_graph`,
);

const FOREIGN_BY_TARGET = perClass(
  (R) =>
    `MATCH (a)-[r:${R}]->(b) USING INDEX SEEK r:${R}(cross_graph_target) ` +
    "WHERE r.cross_graph_target = $g AND r.retired = false AND coalesce(r.cross_graph_source, '') <> $g " +
    `${FOREIGN_RETURN}, 'target' AS end_in_graph`,
);

export function streamForeignLinks(s: Store, graphId: string): AsyncIterable<ForeignLink> {
  return foreignLinks(s, graphId);
}

async function* foreignLinks(s: Store, graphId: string): AsyncGenerator<ForeignLink> {
  for (const cls of RELATION_CLASSES) {
    for (const q of [forClass(FOREIGN_BY_SOURCE, cls), forClass(FOREIGN_BY_TARGET, cls)]) {
      for await (const r of streamRecords(s, q, { g: graphId })) {
        yield {
          id: r.get("id") as string,
          class: cls,
          graph_id: r.get("graph_id") as string,
          link_type: r.get("link_type") as string,
          source_id: r.get("source_id") as string,
          target_id: r.get("target_id") as string,
          end_in_graph: r.get("end_in_graph") as ForeignLink["end_in_graph"],
          props: plainProps(r.get("props")),
        };
      }
    }
  }
}

const EVIDENCE_TARGETING =
  "UNWIND $ids AS tid MATCH (e:Evidence) USING INDEX SEEK e:Evidence(target_element_id) " +
  "WHERE e.target_element_id = tid AND e.holder_id IS NOT NULL " +
  "OPTIONAL MATCH (h:Node) USING INDEX SEEK h:Node(id) WHERE h.id = e.holder_id " +
  "RETURN e.id AS evidence_id, e.target_element_id AS target_element_id, e.holder_id AS holder_id, " +
  "coalesce(h.graph_id, e.graph_id) AS holder_graph_id, e.declared_family AS declared_family, e.family AS family, " +
  "e.resolution AS resolution";

const LINK_GRAPHS = perClass(
  (R) =>
    `MATCH ()-[l:${R}]->() USING INDEX SEEK l:${R}(id) WHERE l.id IN $ids RETURN l.id AS id, l.graph_id AS graph_id`,
);

/** Element-targeted evidence (one holder each) whose target is one of these elements (evidence_target index). */
export async function findEvidenceTargeting(s: Store, elementIds: readonly string[]): Promise<EvidenceTargeting[]> {
  const ids = unique(elementIds);
  if (ids.length === 0) return [];
  return readKernel(s, async (tx) => {
    const out: EvidenceTargeting[] = [];
    for (const batch of chunks(ids, BATCH)) {
      for (const r of await run(tx, EVIDENCE_TARGETING, { ids: batch })) {
        const o = r.toObject();
        out.push({
          evidence_id: o.evidence_id as string,
          target_element_id: o.target_element_id as string,
          holder_id: o.holder_id as string,
          holder_graph_id: o.holder_graph_id as string,
          declared_family: (o.declared_family ?? o.family) as EvidenceFamily,
          family: o.family as EvidenceFamily,
          resolution: o.resolution as EvidenceTargeting["resolution"],
        });
      }
    }
    // A link holder is not a node: its graph comes from the relationship, found through its class's id index.
    const { links } = groupIds(out.map((e) => e.holder_id));
    const linkGraph = new Map<string, string>();
    for (const [cls, linkIds] of links) {
      for (const batch of chunks(unique(linkIds), BATCH)) {
        for (const r of await run(tx, forClass(LINK_GRAPHS, cls), { ids: batch })) {
          linkGraph.set(r.get("id") as string, r.get("graph_id") as string);
        }
      }
    }
    for (const e of out) e.holder_graph_id = linkGraph.get(e.holder_id) ?? e.holder_graph_id;
    out.sort((a, b) => (a.evidence_id < b.evidence_id ? -1 : a.evidence_id > b.evidence_id ? 1 : 0));
    return out;
  });
}

const EVIDENCE_FACTS =
  "MATCH (e:Evidence) USING INDEX SEEK e:Evidence(id) WHERE e.id IN $ids " +
  "RETURN e.id AS id, e.family AS family, coalesce(e.polarity, 'supports') AS polarity, " +
  "e.overruled_by IS NOT NULL AS overruled";

export async function loadEvidenceFacts(
  s: Store,
  evidenceIds: readonly string[],
): Promise<Map<string, { family: EvidenceFamily; polarity: "supports" | "contradicts"; overruled: boolean }>> {
  const out = new Map<string, { family: EvidenceFamily; polarity: "supports" | "contradicts"; overruled: boolean }>();
  const ids = unique(evidenceIds);
  if (ids.length === 0) return out;
  await readKernel(s, async (tx) => {
    for (const batch of chunks(ids, BATCH)) {
      for (const r of await run(tx, EVIDENCE_FACTS, { ids: batch })) {
        out.set(r.get("id") as string, {
          family: r.get("family") as EvidenceFamily,
          polarity: r.get("polarity") as "supports" | "contradicts",
          overruled: r.get("overruled") === true,
        });
      }
    }
  });
  return out;
}

// Same normalized label (node_label_key index), same type and ontology, active, another id; restricted to
// scope_graphs when given; two nodes anchored on different anchors are not duplicates of each other.
const PROBABLE_DUPLICATES =
  "UNWIND $rows AS row UNWIND row.label_keys AS lk " +
  "MATCH (n:Node) USING INDEX SEEK n:Node(label_key) " +
  "WHERE n.label_key = lk AND n.retired = false AND n.id <> row.id AND n.type = row.type AND n.ontology = row.ontology " +
  "AND (size(row.scope_graphs) = 0 OR n.graph_id IN row.scope_graphs) " +
  "AND (row.anchor_ref IS NULL OR n.anchor_ref IS NULL OR n.anchor_ref = row.anchor_ref) " +
  "RETURN DISTINCT row.key AS key, row.type AS type, row.label AS label, n.id AS existing_id, " +
  "n.graph_id AS existing_graph_id, n.natural_key AS existing_key, n.label AS existing_label";

export async function findProbableDuplicates(s: Store, rows: readonly DuplicateProbe[]): Promise<ProbableDuplicate[]> {
  const probes = rows.filter((r) => r.label_keys.length > 0);
  if (probes.length === 0) return [];
  const out = await readKernel(s, async (tx) => {
    const found: ProbableDuplicate[] = [];
    for (const batch of chunks(probes, BATCH)) {
      const params = batch.map((r) => ({ ...r, label_keys: [...new Set(r.label_keys)] }));
      for (const r of await run(tx, PROBABLE_DUPLICATES, { rows: params })) {
        found.push(toPlain(r.toObject()) as ProbableDuplicate);
      }
    }
    return found;
  });
  const seen = new Set<string>();
  return out
    .filter((d) => {
      const k = `${d.key}\u0000${d.existing_id}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => cmp(a.key, b.key) || cmp(a.existing_id, b.existing_id));
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

const FRAGILE_FACTS =
  "UNWIND $ids AS nid MATCH (n:Node) USING INDEX SEEK n:Node(id) WHERE n.id = nid " +
  `MATCH (n)-[r:${ALL_REL_TYPES}]-() ` +
  "WHERE r.retired = false AND r.graph_id = n.graph_id " +
  "AND (coalesce(r.link_state, 'intact') <> 'intact' OR r.partial_floor = true) " +
  "RETURN nid AS node_id, r.id AS id, coalesce(r.link_state, 'intact') AS link_state, " +
  "coalesce(r.partial_floor, false) AS partial_floor";

/** For each node, the active links of its own graph that touch it and are not intact or carry partial_floor. */
export async function fragileFacts(s: Store, nodeIds: readonly string[]): Promise<Map<string, FragileFact[]>> {
  const ids = unique(nodeIds);
  const out = new Map<string, FragileFact[]>(ids.map((id) => [id, []]));
  if (ids.length === 0) return out;
  await readKernel(s, async (tx) => {
    for (const batch of chunks(ids, BATCH)) {
      for (const r of await run(tx, FRAGILE_FACTS, { ids: batch })) {
        const list = out.get(r.get("node_id") as string);
        const id = r.get("id") as string;
        // A self-loop matches an undirected pattern twice.
        if (list === undefined || list.some((f) => f.id === id)) continue;
        list.push({
          id,
          link_state: r.get("link_state") as FragileFact["link_state"],
          partial_floor: r.get("partial_floor") === true,
        });
      }
    }
  });
  for (const list of out.values()) list.sort((a, b) => cmp(a.id, b.id));
  return out;
}

const CONTRADICTS_FACTS =
  "UNWIND $ids AS nid MATCH (n:Node) USING INDEX SEEK n:Node(id) WHERE n.id = nid " +
  "RETURN nid AS node_id, EXISTS { MATCH (n)-[r:CONTRADICTS]-() " +
  "WHERE r.retired = false AND coalesce(r.overruled, false) = false } AS contradicted";

/** For each node: is it an endpoint of an active, non-overruled CONTRADICTS link? */
export async function contradictsFacts(s: Store, nodeIds: readonly string[]): Promise<Map<string, boolean>> {
  const ids = unique(nodeIds);
  const out = new Map<string, boolean>(ids.map((id) => [id, false]));
  if (ids.length === 0) return out;
  await readKernel(s, async (tx) => {
    for (const batch of chunks(ids, BATCH)) {
      for (const r of await run(tx, CONTRADICTS_FACTS, { ids: batch })) {
        out.set(r.get("node_id") as string, r.get("contradicted") === true);
      }
    }
  });
  return out;
}

// Graph nodes are few (one per graph), and list membership cannot be indexed: these two queries scan the Graph
// label on purpose (exempted from the index-seek test, see the module's decisions).
const GRAPHS_SCOPED_ON = "MATCH (g:Graph) WHERE $anchor IN g.scope RETURN g.id AS id ORDER BY id";
const GRAPHS_WITH_SCOPE =
  "MATCH (g:Graph) WHERE g.ontology = $ontology AND size(g.scope) = size($scope) " +
  "AND all(a IN $scope WHERE a IN g.scope) RETURN g.id AS id ORDER BY id";

export async function graphsScopedOn(s: Store, anchorId: string): Promise<string[]> {
  const records = await readKernel(s, (tx) => run(tx, GRAPHS_SCOPED_ON, { anchor: anchorId }));
  return records.map((r) => r.get("id") as string);
}

/** Graphs of this ontology whose scope is exactly this set of anchors (order does not matter). */
export async function graphsWithScope(s: Store, ontology: string, scope: readonly string[]): Promise<string[]> {
  const records = await readKernel(s, (tx) => run(tx, GRAPHS_WITH_SCOPE, { ontology, scope: unique(scope) }));
  return records.map((r) => r.get("id") as string);
}

const GRAPHS_BY_ID = "MATCH (g:Graph) USING INDEX SEEK g:Graph(id) WHERE g.id IN $ids RETURN properties(g) AS props";

export async function getGraphs(s: Store, ids: readonly string[]): Promise<Map<string, GraphRecord>> {
  const out = new Map<string, GraphRecord>();
  const all = unique(ids);
  if (all.length === 0) return out;
  await readKernel(s, async (tx) => {
    for (const batch of chunks(all, BATCH)) {
      for (const r of await run(tx, GRAPHS_BY_ID, { ids: batch })) {
        const g = toGraphRecord(plainProps(r.get("props")));
        out.set(g.id, g);
      }
    }
  });
  return out;
}

export async function getGraph(s: Store, id: string): Promise<GraphRecord | null> {
  return (await getGraphs(s, [id])).get(id) ?? null;
}

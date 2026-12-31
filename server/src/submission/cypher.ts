// Cypher text of the kernel reads in queries.ts. Relationship types come from REL_TYPE, never from input.
// Every query names its index: plans flip to scans while statistics are stale (DESIGN 2.3).
import type { RelationClass } from "../contract/index.ts";
import { REL_TYPE } from "../contract/index.ts";

export const Q_EVIDENCE_DETAILS = `UNWIND $ids AS eid
MATCH (e:Evidence {id: eid}) USING INDEX SEEK e:Evidence(id)
RETURN e.id AS id, e.graph_id AS graph_id, e.family AS family, e.declared_family AS declared_family,
       e.polarity AS polarity, e.resolution AS resolution, e.principal AS principal, e.holder_id AS holder_id,
       e.overruled_by AS overruled_by, coalesce(e.overrules, []) AS overrules, e.created_at AS created_at`;

/** Declared gap reason of nodes (evidence targets whose status is gap). */
export const Q_GAP_REASONS = `UNWIND $ids AS nid
MATCH (n:Node {id: nid}) USING INDEX SEEK n:Node(id)
RETURN n.id AS id, n.gap_reason AS gap_reason`;

export const Q_CONTRADICTS_EXCLUDING = `UNWIND $ids AS nid
MATCH (n:Node {id: nid})-[r:CONTRADICTS]-(:Node) USING INDEX SEEK n:Node(id)
WHERE r.retired = false AND coalesce(r.overruled, false) = false AND NOT r.id IN $exclude
RETURN nid AS id, count(r) AS n`;

export const Q_OWN_LINKS_TOUCHING = (cls: RelationClass): string => `UNWIND $ids AS nid
MATCH (n:Node {id: nid})-[r:${REL_TYPE[cls]}]-(:Node) USING INDEX SEEK n:Node(id)
WHERE r.graph_id = $graphId AND r.retired = false
RETURN DISTINCT r.id AS id`;

function probePattern(cls: RelationClass, direction: "out" | "in" | "any"): string {
  return direction === "out"
    ? `(n:Node {id: nid})-[r:${REL_TYPE[cls]}]->(:Node)`
    : direction === "in"
      ? `(n:Node {id: nid})<-[r:${REL_TYPE[cls]}]-(:Node)`
      : `(n:Node {id: nid})-[r:${REL_TYPE[cls]}]-(:Node)`;
}

/**
 * Form 1 with more retired links than one $exclude list holds: the active links of the graph per node, all of them
 * (inRetired false) or only those of one chunk of the retired links (inRetired true). A node is satisfied when it has
 * more links than retired ones.
 */
export const Q_PROBE_LINK_COUNT = (cls: RelationClass, direction: "out" | "in" | "any", inRetired: boolean): string =>
  `UNWIND $ids AS nid
MATCH ${probePattern(cls, direction)} USING INDEX SEEK n:Node(id)
WHERE r.retired = false AND r.graph_id = $graphId${inRetired ? " AND r.id IN $retired" : ""}
RETURN nid AS id, count(DISTINCT r) AS n`;

/** Form 1 of completeness: only active links of the submitting graph count, as in completenessCypher (M2). */
export const Q_PROBE_LINK = (cls: RelationClass, direction: "out" | "in" | "any", foreignOnly: boolean): string => {
  const pattern = probePattern(cls, direction);
  return `UNWIND $ids AS nid
MATCH ${pattern} USING INDEX SEEK n:Node(id)
WHERE r.retired = false ${foreignOnly ? "AND r.graph_id <> $graphId" : "AND r.graph_id = $graphId AND NOT r.id IN $exclude"}
RETURN DISTINCT nid AS id`;
};

/** A failed apply hands its graph back: readers stop listing it in applying_graphs (5.8). */
export const Q_RELEASE_GRAPH = `MATCH (g:Graph) USING INDEX SEEK g:Graph(id)
WHERE g.id = $graphId AND g.state = 'applying' AND g.applying_submission = $sid
SET g.state = 'active'
REMOVE g.applying_submission`;

/** Shared evidence of the earlier applied submissions of one principal to one graph (superseded by a replace). */
export const Q_PRIOR_SHARED_EVIDENCE = `MATCH (x:Submission) USING INDEX SEEK x:Submission(graph_id, status)
WHERE x.graph_id = $graphId AND x.status = 'applied' AND x.principal = $principal
UNWIND x.shared_evidence_ids AS eid
RETURN DISTINCT eid AS id`;

/**
 * Realisation (TRIAGE-MAPS-BRIEF decision 1): the active implements links that go to these nodes, with their status,
 * their level (FRONTEND-ROUND4-BRIEF decision 1b) and their source. "A realises B": the source realises the target.
 */
export const Q_REALIZER_LINKS = `UNWIND $ids AS nid
MATCH (n:Node {id: nid})<-[r:${REL_TYPE.implements}]-(m:Node) USING INDEX SEEK n:Node(id)
WHERE r.retired = false
RETURN nid AS id, r.id AS link_id, r.status AS link_status, r.confidence AS link_confidence, m.id AS source_id`;

/** The active nodes that active implements links of these nodes go to: what they may realise. */
export const Q_REALIZED_TARGETS = `UNWIND $ids AS nid
MATCH (n:Node {id: nid})-[r:${REL_TYPE.implements}]->(m:Node) USING INDEX SEEK n:Node(id)
WHERE r.retired = false AND m.retired = false
RETURN DISTINCT m.id AS id`;

/** Key, type and the named attributes of nodes (endpoints of foreign links, fallback keys of 4.7), not properties(). */
export const Q_ENDPOINT_FACTS = `UNWIND $ids AS nid
MATCH (n:Node {id: nid}) USING INDEX SEEK n:Node(id)
RETURN n.id AS id, n.natural_key AS natural_key, n.type AS type, [k IN $attrs | n[k]] AS vals`;

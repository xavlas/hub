// Completeness constraints (VISION 7.1, docs/DESIGN.md section 5.4): evaluation during instruction and the Cypher
// of each constraint on the live graph. A constraint is about the graph's own content: node_has_link_of_class
// counts the active links of the same graph only, so a graph's completeness never depends on another team's graph.
import {
  type AttrValue,
  type CompletenessResult,
  LIMITS,
  REL_TYPE,
  RELATION_CLASSES,
  type UpsertLinkItem,
  type UpsertNodeItem,
} from "../contract/index.ts";
import { defaultLinkKey, parseAnchorId } from "../core/index.ts";
import type { ConstraintDef, Ontology } from "./types.ts";

/** Ids among nodeIds that satisfy the constraint through existing active links. */
export type CompletenessProbe = (constraint: ConstraintDef, nodeIds: readonly string[]) => Promise<Set<string>>;

function isSet(v: AttrValue | undefined | null): boolean {
  return v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && v.length === 0);
}

interface ConstraintState {
  c: ConstraintDef;
  nodeTypes: ReadonlySet<string>;
  linkTypes: ReadonlySet<string>;
  /** Violating elements, id -> natural key (node_has_attribute, node_has_anchor_ref, link_target_resolved_or_gap). */
  violators: Map<string, string>;
  /** node_has_link_of_class: observed nodes of the constrained types, id -> natural key, and the ids linked. */
  candidates: Map<string, string>;
  linked: Set<string>;
}

/**
 * Evaluates the constraints of an ontology on the elements a submission writes.
 * With fullReplace (replace_scope "graph"), the submission is the whole graph after apply, so the result is the
 * graph's completeness and no probe is made. Otherwise the result covers the nodes and links the submission writes:
 * a node_has_link_of_class constraint that no staged link satisfies is probed against the existing active links of
 * the graph; the live count of the whole graph is completenessCypher's job (get_completeness).
 * violations_before is left null: the caller fills it from completenessCypher on the current graph if it wants it.
 */
export class CompletenessEvaluator {
  readonly #o: Ontology;
  readonly #graphId: string;
  readonly #fullReplace: boolean;
  readonly #states: ConstraintState[];
  readonly #retired = new Set<string>();

  constructor(o: Ontology, graphId: string, fullReplace: boolean) {
    this.#o = o;
    this.#graphId = graphId;
    this.#fullReplace = fullReplace;
    this.#states = o.constraints.map((c) => ({
      c,
      nodeTypes: new Set(c.node_types),
      linkTypes: new Set(c.link_types),
      violators: new Map(),
      candidates: new Map(),
      linked: new Set(),
    }));
  }

  observeNode(id: string, item: UpsertNodeItem): void {
    for (const s of this.#states) {
      if (!s.nodeTypes.has(item.type)) continue;
      let ok: boolean;
      switch (s.c.kind) {
        case "node_has_link_of_class":
          s.candidates.set(id, item.key);
          continue;
        case "node_has_attribute":
          ok = s.c.attribute !== undefined && isSet(item.attributes?.[s.c.attribute]);
          break;
        case "node_has_anchor_ref":
          ok = item.anchor_ref !== undefined && parseAnchorId(item.anchor_ref)?.type === s.c.anchor_type;
          break;
        default:
          continue;
      }
      if (ok) s.violators.delete(id);
      else s.violators.set(id, item.key);
    }
  }

  observeLink(
    id: string,
    item: UpsertLinkItem,
    endpoints: { source_id: string; target_id: string; target_status: string | null },
  ): void {
    const cls = this.#o.link_types[item.type]?.class;
    for (const s of this.#states) {
      if (s.c.kind === "link_target_resolved_or_gap" && s.linkTypes.has(item.type)) {
        const ok = item.gap !== undefined || (endpoints.target_status !== null && endpoints.target_status !== "gap");
        if (ok) s.violators.delete(id);
        else s.violators.set(id, item.key ?? defaultLinkKey(item.type, item.source, item.target, this.#graphId));
      } else if (s.c.kind === "node_has_link_of_class" && cls !== undefined && cls === s.c.class) {
        if (s.c.direction !== "in") s.linked.add(endpoints.source_id);
        if (s.c.direction !== "out") s.linked.add(endpoints.target_id);
      }
    }
  }

  observeRetired(id: string): void {
    this.#retired.add(id);
  }

  async finish(probe: CompletenessProbe, sampleLimit: number): Promise<CompletenessResult[]> {
    const results: CompletenessResult[] = [];
    for (const s of this.#states) {
      let violators: [string, string][];
      if (s.c.kind === "node_has_link_of_class") {
        violators = [...s.candidates].filter(([id]) => !s.linked.has(id) && !this.#retired.has(id));
        if (!this.#fullReplace && violators.length > 0) {
          const satisfied = new Set<string>();
          for (let i = 0; i < violators.length; i += LIMITS.lookupBatch) {
            const ids = violators.slice(i, i + LIMITS.lookupBatch).map(([id]) => id);
            for (const id of await probe(s.c, ids)) satisfied.add(id);
          }
          violators = violators.filter(([id]) => !satisfied.has(id));
        }
      } else {
        violators = [...s.violators].filter(([id]) => !this.#retired.has(id));
      }
      const keys = violators.map(([, key]) => key).sort();
      results.push({
        constraint: s.c.id,
        kind: s.c.kind,
        description: s.c.description,
        violations: violators.length,
        violations_before: null,
        sample: keys.slice(0, Math.max(0, sampleLimit)),
      });
    }
    return results;
  }
}

function relType(c: ConstraintDef): string {
  if (!c.class || !(RELATION_CLASSES as readonly string[]).includes(c.class)) {
    throw new Error(`constraint ${c.id} has no valid relation class`);
  }
  return REL_TYPE[c.class];
}

/**
 * Cypher (parameter $graphId, $sampleLimit) counting and sampling the violations of a constraint on the live graph.
 * Every node pattern seeks index node_graph_type (graph_id, type, retired), every link pattern index
 * link_graph_type_<class> (graph_id, link_type, retired), both named in a USING INDEX SEEK hint, and link endpoints
 * are unlabelled: the count runs right after a bulk apply, when stale statistics would flip an unhinted plan to a
 * label or relationship type scan (section 2.3). The sample is natural keys in key order.
 */
export function completenessCypher(
  c: ConstraintDef,
  graphId: string,
  sampleLimit: number,
): { count: string; sample: string; params: Record<string, unknown> } {
  const params: Record<string, unknown> = { graphId, sampleLimit: Math.max(0, Math.trunc(sampleLimit)) };
  const nodes = [
    "UNWIND $types AS t",
    "MATCH (n:Node) USING INDEX SEEK n:Node(graph_id, type, retired)",
    "  WHERE n.graph_id = $graphId AND n.type = t AND n.retired = false",
  ];
  let body: string;
  let key = "n.natural_key";
  switch (c.kind) {
    case "node_has_link_of_class": {
      const rel = relType(c);
      const pattern =
        c.direction === "out"
          ? `(n)-[x:${rel}]->()`
          : c.direction === "in"
            ? `(n)<-[x:${rel}]-()`
            : `(n)-[x:${rel}]-()`;
      params.types = c.node_types;
      // A pattern comprehension without predicates can only expand from n. An EXISTS subquery with the same
      // predicates was planned, on stale statistics, as a relationship index seek per node: about 2000 times the db
      // hits of the expansion on 20k nodes and 15k links (measured on 5.26.30).
      body = [...nodes, `  AND none(r IN [${pattern} | x] WHERE r.graph_id = $graphId AND r.retired = false)`].join(
        "\n",
      );
      break;
    }
    case "node_has_anchor_ref":
      params.types = c.node_types;
      params.anchorPrefix = `${c.anchor_type}:`;
      body = [
        ...nodes,
        "  AND (n.anchor_ref IS NULL OR NOT n.anchor_ref STARTS WITH $anchorPrefix",
        "       OR NOT EXISTS { MATCH (a:Node) WHERE a.graph_id = 'anchors' AND a.natural_key = n.anchor_ref AND a.retired = false })",
      ].join("\n");
      break;
    case "node_has_attribute":
      params.types = c.node_types;
      params.attribute = c.attribute;
      body = [...nodes, "  AND (n[$attribute] IS NULL OR n[$attribute] IN ['', []])"].join("\n");
      break;
    case "link_target_resolved_or_gap": {
      // The class of a link type is not in the constraint: one branch per relation class, each an index seek.
      params.linkTypes = c.link_types;
      const branches = RELATION_CLASSES.map((cls) =>
        [
          "  UNWIND $linkTypes AS lt",
          `  MATCH ()-[r:${REL_TYPE[cls]}]->(t) USING INDEX SEEK r:${REL_TYPE[cls]}(graph_id, link_type, retired)`,
          "    WHERE r.graph_id = $graphId AND r.link_type = lt AND r.retired = false",
          "    AND NOT (coalesce(r.declared_gap, false) OR (t.retired = false AND coalesce(t.status, 'gap') <> 'gap'))",
          "  RETURN r.natural_key AS key",
        ].join("\n"),
      );
      body = `CALL {\n${branches.join("\n  UNION ALL\n")}\n}`;
      key = "key";
      break;
    }
  }
  return {
    count: `${body}\nRETURN count(*) AS violations`,
    sample: `${body}\nWITH ${key} AS key\nRETURN key ORDER BY key LIMIT toInteger($sampleLimit)`,
    params,
  };
}

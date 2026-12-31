// The plans of the two chain views of compose/config/seed-views.ndjson (docs/SOLO-BRIEF.md, lot L5), from the indexes
// of docs/READ-LAYER.md, to be confirmed by EXPLAIN on a hub (producers/elevation/test/chain-views.itest.ts runs both
// views on the test Neo4j):
// - entry_point_chain: the application and the applications it contains (anchors graph, unique key), the web_ui
//   graphs by the Graph(id) range filtered on the scope, then under Apply a seek of Node(graph_id, type, retired) with
//   graph_id IN gids, the requests of a screen, the implementations counted and the reaches_data links expanded;
// - table_writers: the same first part on the database graphs, a seek of Node(graph_id, natural_key) with graph_id IN
//   gids, then the reaches_data links and the screens expanded from the relation.
import type { PlanOperator } from "../../src/store/index.ts";

function op(operatorType: string, details = "", ...children: PlanOperator[]): PlanOperator {
  return { operatorType: `${operatorType}@neo4j`, details, children };
}

function graphsOf(filter: string): PlanOperator {
  const anchors = op(
    "EagerAggregation",
    "collect(b.natural_key) + [$application] AS anchors",
    op(
      "Top",
      "b.natural_key ASC LIMIT 200",
      op(
        "Filter",
        "c.link_type = $autostring_1 AND NOT c.retired AND b.retired = false",
        op(
          "OptionalExpand(All)",
          "(a)-[c:CONTAINS]->(b)",
          op(
            "NodeUniqueIndexSeek",
            "UNIQUE a:Node(graph_id, natural_key) WHERE graph_id = $autostring_0 AND natural_key = $application",
          ),
        ),
      ),
    ),
  );
  return op(
    "EagerAggregation",
    "collect(g.id) AS gids",
    op(
      "Filter",
      filter,
      op("Apply", "", anchors, op("NodeUniqueIndexSeekByRange", "UNIQUE g:Graph(id) WHERE id >= $autostring_2")),
    ),
  );
}

export function CHAIN_PLANS(): Record<string, PlanOperator> {
  return {
    "view:entry_point_chain": op(
      "ProduceResults",
      "",
      op(
        "Top",
        "entry_point.natural_key ASC, hops ASC, data.natural_key ASC LIMIT 1000",
        op(
          "Projection",
          "r.hops AS hops, r.operations AS operations, r.path AS path",
          op(
            "OptionalExpand(All)",
            "(e)-[r:DEPENDS_ON]->(d) WHERE r.link_type = $autostring_6 AND r.retired = false AND d.retired = false",
            op(
              "EagerAggregation",
              "screen, request, e, count(i) AS implementations",
              op(
                "OptionalExpand(All)",
                "(e)<-[i:IMPLEMENTS]-(anon_0) WHERE i.link_type = $autostring_5 AND i.retired = false",
                op(
                  "Top",
                  "e.natural_key ASC LIMIT 500",
                  op(
                    "Filter",
                    "e IS NOT NULL",
                    op(
                      "Projection",
                      "CASE WHEN n.type = $autostring_4 THEN n END AS screen, q AS request",
                      op(
                        "OptionalExpand(All)",
                        "(n)-[q:DEPENDS_ON]->(t) WHERE q.retired = false AND t.retired = false",
                        op(
                          "Top",
                          "n.natural_key ASC LIMIT 500",
                          op(
                            "Apply",
                            "",
                            graphsOf("any(s IN anchors WHERE s IN g.scope) AND g.ontology = $autostring_3"),
                            op(
                              "Filter",
                              "($element IS NULL AND n.type = $autostring_4) OR n.natural_key = $element",
                              op(
                                "NodeIndexSeek",
                                "RANGE INDEX n:Node(graph_id, type, retired) WHERE graph_id IN gids AND type IN $autolist_0 AND retired = $autobool_1",
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    "view:table_writers": op(
      "ProduceResults",
      "",
      op(
        "Limit",
        "5000",
        op(
          "PartialSort",
          "writes DESC, e.natural_key ASC",
          op(
            "OrderedAggregation",
            "writes, e, r, d, total_writers, total, collect(DISTINCT s) AS screens",
            op(
              "OptionalExpand(All)",
              "(e)<-[q:DEPENDS_ON]-(s) WHERE q.link_type IN $autolist_12 AND NOT q.retired AND s.retired = false AND s.type = $autostring_13",
              op(
                "Top",
                "writes DESC, e.natural_key ASC LIMIT 5000",
                op(
                  "Unwind",
                  "found AS x",
                  op(
                    "EagerAggregation",
                    "collect({d: d, e: e, r: r, writes: writes}) AS found, count(*) AS total, sum(CASE WHEN writes THEN $autoint_10 ELSE $autoint_11 END) AS total_writers",
                    op(
                      "Projection",
                      "any(o IN coalesce(r.operations, $autolist_9) WHERE NOT o IN $autolist_8) AS writes",
                      op(
                        "Filter",
                        "r.link_type = $autostring_7 AND NOT r.retired AND e.retired = false",
                        op(
                          "Expand(All)",
                          "(d)<-[r:DEPENDS_ON]-(e)",
                          op(
                            "Filter",
                            "d.retired = false",
                            op(
                              "Apply",
                              "",
                              graphsOf("any(s IN anchors WHERE s IN g.scope) AND g.ontology = $autostring_3"),
                              op(
                                "NodeUniqueIndexSeek",
                                "UNIQUE d:Node(graph_id, natural_key) WHERE graph_id IN gids AND natural_key IN $autolist_2",
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  };
}

// The plans of the views of the showcase screens (docs/VIEWS-BRIEF.md 8.2 and 8.10), as EXPLAIN gave them on the
// two rehearsal hubs (Train Ticket and OFBiz, Neo4j 5.26, the reader account): both hubs give the same operators. Each
// starts with the anchors read of the platform block (a unique seek of Node(graph_id, natural_key) in the anchors
// graph, one expansion, 200 at most), then the Graph(id) range filtered on the scope, then seeks of Node with
// graph_id IN gids or = $graph; the call paths and the reaching links are expanded from bound nodes (Argument leaves).
import type { PlanOperator } from "../../src/store/index.ts";

function op(operatorType: string, details = "", ...children: PlanOperator[]): PlanOperator {
  return { operatorType: `${operatorType}@neo4j`, details, children };
}

export function SHOWCASE_PLANS(): Record<string, PlanOperator> {
  return {
    "view:remote_sequence": op(
      "ProduceResults",
      "order_key, depth, caller, callee, link, caller_part, callee_part, caller_file, callee_file, callee_handler, line, sites, services, level",
      op(
        "Projection",
        "hop.services AS services, row.key AS order_key, row.depth AS depth, hop.sites AS sites, coalesce(caller.application, caller.part) AS caller_part, coalesce(hop.confidence, $autostring_22) AS level, hop.first_line AS line, coalesce(callee.declared_in, callee.file_path) AS callee_file, coalesce(caller.file_path, caller.declared_in) AS caller_file, callee.handler AS callee_handler, coalesce(callee.application, callee.part) AS callee_part, hop.link_type AS link",
        op(
          "Limit",
          "500",
          op(
            "Projection",
            "row.from AS caller, row.to AS callee, row.hop AS hop",
            op(
              "Sort",
              "`row.key` ASC",
              op(
                "Projection",
                "row.key AS `row.key`",
                op(
                  "Unwind",
                  "((l0 + l1) + l2) + l3 AS row",
                  op(
                    "Apply",
                    "",
                    op(
                      "Apply",
                      "",
                      op(
                        "Apply",
                        "",
                        op(
                          "Projection",
                          "CASE\n  WHEN rt IS NULL THEN $autolist_5\n  ELSE [{key: $autolist_6, depth: $autoint_7, from: gw, to: e0, hop: rt}]\nEND AS l0",
                          op(
                            "Apply",
                            "",
                            op(
                              "Filter",
                              "e0.retired = false",
                              op(
                                "Apply",
                                "",
                                op(
                                  "EagerAggregation",
                                  "collect(cache[g.id]) AS gids",
                                  op(
                                    "Filter",
                                    "g.ontology = $autostring_3 AND any(s IN anchors WHERE s IN g.scope)",
                                    op(
                                      "Apply",
                                      "",
                                      op(
                                        "Projection",
                                        "anon_46 + [$application] AS anchors",
                                        op(
                                          "EagerAggregation",
                                          "collect(cache[b.natural_key]) AS anon_46",
                                          op(
                                            "Limit",
                                            "200",
                                            op(
                                              "Optional",
                                              "",
                                              op(
                                                "Sort",
                                                "`b.natural_key` ASC",
                                                op(
                                                  "Projection",
                                                  "cache[b.natural_key] AS `b.natural_key`",
                                                  op(
                                                    "Filter",
                                                    "(c.link_type = $autostring_1 AND b.retired = false) AND NOT c.retired AND b:Node",
                                                    op(
                                                      "Expand(All)",
                                                      "(a)-[c:CONTAINS]->(b)",
                                                      op(
                                                        "NodeUniqueIndexSeek",
                                                        "UNIQUE a:Node(graph_id, natural_key) WHERE graph_id = $autostring_0 AND natural_key = $application",
                                                      ),
                                                    ),
                                                  ),
                                                ),
                                              ),
                                            ),
                                          ),
                                        ),
                                      ),
                                      op(
                                        "NodeUniqueIndexSeekByRange",
                                        "UNIQUE g:Graph(id) WHERE id >= $autostring_2, cache[g.id]",
                                      ),
                                    ),
                                  ),
                                ),
                                op(
                                  "NodeUniqueIndexSeek",
                                  "UNIQUE e0:Node(graph_id, natural_key) WHERE graph_id IN gids AND natural_key = $entry",
                                ),
                              ),
                            ),
                            op(
                              "Limit",
                              "1",
                              op(
                                "OptionalExpand(All)",
                                "(e0)<-[rt:DEPENDS_ON]-(gw) WHERE gw:Node AND rt.link_type = $autostring_4 AND NOT rt.retired AND NOT gw.retired",
                                op("Argument", "e0"),
                              ),
                            ),
                          ),
                        ),
                        op(
                          "EagerAggregation",
                          "collect({key: k, depth: $autoint_11, from: m, to: e1, hop: cr}) AS l1",
                          op(
                            "EagerAggregation",
                            "cr, e1, m, min([z IN r | z.first_line] + [cr.first_line]) AS k",
                            op(
                              "Filter",
                              "cr.link_type = $autostring_10 AND NOT cr.retired AND e1:Node",
                              op(
                                "Expand(All)",
                                "(m)-[cr:DEPENDS_ON]->(e1)",
                                op(
                                  "Filter",
                                  "m:Node",
                                  op(
                                    "Repeat(Trail)",
                                    "(m0) (...){0, 4} (m)",
                                    op(
                                      "Filter",
                                      "i.link_type = $autostring_8 AND NOT i.retired AND m0:Node",
                                      op("Expand(All)", "(e0)<-[i:IMPLEMENTS]-(m0)", op("Argument", "e0")),
                                    ),
                                    op(
                                      "Filter",
                                      "r.link_type = $autostring_9 AND NOT r.retired AND isRepeatTrailUnique(r) AND y:Node",
                                      op(
                                        "Expand(All)",
                                        "(x)-[r:DEPENDS_ON]->(y)",
                                        op("Filter", "x:Node", op("Argument", "x")),
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                      op(
                        "EagerAggregation",
                        "collect({key: k, depth: $autoint_16, from: m, to: e1, hop: cr}) AS l2",
                        op(
                          "EagerAggregation",
                          "key, cr, e1, m, min((key + [z IN r | z.first_line]) + [cr.first_line]) AS k",
                          op(
                            "Filter",
                            "cr.link_type = $autostring_15 AND NOT cr.retired AND e1:Node",
                            op(
                              "Expand(All)",
                              "(m)-[cr:DEPENDS_ON]->(e1)",
                              op(
                                "Filter",
                                "m:Node",
                                op(
                                  "Repeat(Trail)",
                                  "(m0) (...){0, 4} (m)",
                                  op(
                                    "Filter",
                                    "i.link_type = $autostring_13 AND NOT i.retired AND m0:Node",
                                    op(
                                      "Expand(All)",
                                      "(e)<-[i:IMPLEMENTS]-(m0)",
                                      op(
                                        "Filter",
                                        "e.type = $autostring_12",
                                        op(
                                          "Projection",
                                          "s.to AS e, s.key AS key",
                                          op("Unwind", "l1 AS s", op("Argument", "l1")),
                                        ),
                                      ),
                                    ),
                                  ),
                                  op(
                                    "Filter",
                                    "r.link_type = $autostring_14 AND NOT r.retired AND isRepeatTrailUnique(r) AND y:Node",
                                    op(
                                      "Expand(All)",
                                      "(x)-[r:DEPENDS_ON]->(y)",
                                      op("Filter", "x:Node", op("Argument", "x")),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                    op(
                      "EagerAggregation",
                      "collect({key: k, depth: $autoint_21, from: m, to: e1, hop: cr}) AS l3",
                      op(
                        "EagerAggregation",
                        "key, cr, e1, m, min((key + [z IN r | z.first_line]) + [cr.first_line]) AS k",
                        op(
                          "Filter",
                          "cr.link_type = $autostring_20 AND NOT cr.retired AND e1:Node",
                          op(
                            "Expand(All)",
                            "(m)-[cr:DEPENDS_ON]->(e1)",
                            op(
                              "Filter",
                              "m:Node",
                              op(
                                "Repeat(Trail)",
                                "(m0) (...){0, 4} (m)",
                                op(
                                  "Filter",
                                  "i.link_type = $autostring_18 AND NOT i.retired AND m0:Node",
                                  op(
                                    "Expand(All)",
                                    "(e)<-[i:IMPLEMENTS]-(m0)",
                                    op(
                                      "Filter",
                                      "e.type = $autostring_17",
                                      op(
                                        "Projection",
                                        "s.to AS e, s.key AS key",
                                        op("Unwind", "l2 AS s", op("Argument", "l2")),
                                      ),
                                    ),
                                  ),
                                ),
                                op(
                                  "Filter",
                                  "r.link_type = $autostring_19 AND NOT r.retired AND isRepeatTrailUnique(r) AND y:Node",
                                  op(
                                    "Expand(All)",
                                    "(x)-[r:DEPENDS_ON]->(y)",
                                    op("Filter", "x:Node", op("Argument", "x")),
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
      ),
    ),
    "view:code_sequence": op(
      "ProduceResults",
      "order_key, depth, caller, callee, link, caller_part, callee_part, caller_file, callee_file, callee_handler, line, sites, services, level",
      op(
        "Projection",
        "cache[caller.application] AS caller_part, cache[callee.application] AS callee_part, cache[callee.file_path] AS callee_file, coalesce(cache[caller.file_path], cache[caller.declared_in]) AS caller_file, NULL AS callee_handler",
        op(
          "CacheProperties",
          "cache[caller.application], cache[caller.declared_in], cache[callee.file_path], cache[callee.application], cache[caller.file_path]",
          op(
            "Top",
            "order_key ASC LIMIT 1000",
            op(
              "Apply",
              "",
              op(
                "Limit",
                "5",
                op(
                  "Filter",
                  "(i.link_type = $autostring_4 AND m0.retired = false) AND NOT i.retired AND m0:Node",
                  op(
                    "Expand(All)",
                    "(e0)<-[i:IMPLEMENTS]-(m0)",
                    op(
                      "Filter",
                      "e0.retired = false",
                      op(
                        "Apply",
                        "",
                        op(
                          "EagerAggregation",
                          "collect(cache[g.id]) AS gids",
                          op(
                            "Filter",
                            "g.ontology = $autostring_3 AND any(s IN anchors WHERE s IN g.scope)",
                            op(
                              "Apply",
                              "",
                              op(
                                "Projection",
                                "anon_33 + [$application] AS anchors",
                                op(
                                  "EagerAggregation",
                                  "collect(cache[b.natural_key]) AS anon_33",
                                  op(
                                    "Limit",
                                    "200",
                                    op(
                                      "Optional",
                                      "",
                                      op(
                                        "Sort",
                                        "`b.natural_key` ASC",
                                        op(
                                          "Projection",
                                          "cache[b.natural_key] AS `b.natural_key`",
                                          op(
                                            "Filter",
                                            "(c.link_type = $autostring_1 AND b.retired = false) AND NOT c.retired AND b:Node",
                                            op(
                                              "Expand(All)",
                                              "(a)-[c:CONTAINS]->(b)",
                                              op(
                                                "NodeUniqueIndexSeek",
                                                "UNIQUE a:Node(graph_id, natural_key) WHERE graph_id = $autostring_0 AND natural_key = $application",
                                              ),
                                            ),
                                          ),
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                              op(
                                "NodeUniqueIndexSeekByRange",
                                "UNIQUE g:Graph(id) WHERE id >= $autostring_2, cache[g.id]",
                              ),
                            ),
                          ),
                        ),
                        op(
                          "NodeUniqueIndexSeek",
                          "UNIQUE e0:Node(graph_id, natural_key) WHERE graph_id IN gids AND natural_key = $entry, cache[e0.graph_id], cache[e0.natural_key]",
                        ),
                      ),
                    ),
                  ),
                ),
              ),
              op(
                "Union",
                "",
                op(
                  "Projection",
                  "link, sites, services, order_key, line, caller, level, depth, callee",
                  op(
                    "Projection",
                    "e0 AS caller, $autoint_6 AS depth, $autolist_5 AS order_key, NULL AS line, NULL AS sites, $autostring_7 AS link, m0 AS callee, NULL AS services, $autostring_8 AS level",
                    op("Argument", "e0, m0"),
                  ),
                ),
                op(
                  "Projection",
                  "link, sites, services, order_key, line, caller, level, depth, callee",
                  op(
                    "Projection",
                    "size(order_key) AS depth, hop.first_line AS line, $autostring_11 AS link, hop.services AS services, hop.sites AS sites, coalesce(hop.confidence, $autostring_12) AS level",
                    op(
                      "Projection",
                      "last(x) AS caller, last(r) AS hop, m AS callee, [z IN r | z.first_line] AS order_key",
                      op(
                        "Filter",
                        "m:Node",
                        op(
                          "Repeat(Trail)",
                          "(m0) (...){1, 3} (m)",
                          op("Filter", "m0:Node", op("Argument", "m0, e0")),
                          op(
                            "Filter",
                            "r.link_type = $autostring_9 AND NOT r.retired AND NOT r.status = $autostring_10 AND isRepeatTrailUnique(r) AND y:Node",
                            op("Expand(All)", "(x)-[r:DEPENDS_ON]->(y)", op("Filter", "x:Node", op("Argument", "x"))),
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
    "view:sequence_entries": op(
      "ProduceResults",
      "entry, part, remote, methods, areas, screen",
      op(
        "Projection",
        "reduce(acc = $autolist_15, l IN lists | acc + [z IN l WHERE NOT z IN acc]) AS areas, e AS entry, e.application AS part",
        op(
          "PartialTop",
          "remote DESC, methods DESC, `e.natural_key` ASC LIMIT 500",
          op(
            "Projection",
            "cache[e.natural_key] AS `e.natural_key`",
            op(
              "OrderedAggregation",
              "remote, methods, e, lists, min(s.label) AS screen",
              op(
                "OptionalExpand(All)",
                "(e)<-[q:DEPENDS_ON]-(s) WHERE s.type = $autostring_14 AND NOT s.retired AND q.link_type IN $autolist_13 AND s:Node AND NOT q.retired",
                op(
                  "Top",
                  "remote DESC, methods DESC, `e.natural_key` ASC LIMIT 500",
                  op(
                    "Projection",
                    "cache[e.natural_key] AS `e.natural_key`",
                    op(
                      "EagerAggregation",
                      "e, sum(methods) AS methods, sum(remote) AS remote, collect(areas) AS lists",
                      op(
                        "Apply",
                        "",
                        op(
                          "Filter",
                          "i.link_type = $autostring_5 AND NOT i.retired AND m0:Node",
                          op(
                            "Expand(All)",
                            "(e)<-[i:IMPLEMENTS]-(m0)",
                            op(
                              "Apply",
                              "",
                              op(
                                "EagerAggregation",
                                "collect(cache[g.id]) AS gids",
                                op(
                                  "Filter",
                                  "g.ontology = $autostring_3 AND any(s IN anchors WHERE s IN g.scope)",
                                  op(
                                    "Apply",
                                    "",
                                    op(
                                      "Projection",
                                      "anon_17 + [$application] AS anchors",
                                      op(
                                        "EagerAggregation",
                                        "collect(cache[b.natural_key]) AS anon_17",
                                        op(
                                          "Limit",
                                          "200",
                                          op(
                                            "Optional",
                                            "",
                                            op(
                                              "Sort",
                                              "`b.natural_key` ASC",
                                              op(
                                                "Projection",
                                                "cache[b.natural_key] AS `b.natural_key`",
                                                op(
                                                  "Filter",
                                                  "(c.link_type = $autostring_1 AND b.retired = false) AND NOT c.retired AND b:Node",
                                                  op(
                                                    "Expand(All)",
                                                    "(a)-[c:CONTAINS]->(b)",
                                                    op(
                                                      "NodeUniqueIndexSeek",
                                                      "UNIQUE a:Node(graph_id, natural_key) WHERE graph_id = $autostring_0 AND natural_key = $application",
                                                    ),
                                                  ),
                                                ),
                                              ),
                                            ),
                                          ),
                                        ),
                                      ),
                                    ),
                                    op(
                                      "NodeUniqueIndexSeekByRange",
                                      "UNIQUE g:Graph(id) WHERE id >= $autostring_2, cache[g.id]",
                                    ),
                                  ),
                                ),
                              ),
                              op(
                                "NodeIndexSeek",
                                "RANGE INDEX e:Node(graph_id, type, retired) WHERE graph_id IN gids AND type = $autostring_4 AND retired = false, cache[e.graph_id], cache[e.type], cache[e.retired]",
                              ),
                            ),
                          ),
                        ),
                        op(
                          "EagerAggregation",
                          "count(DISTINCT m) AS methods, count(DISTINCT t) AS remote, collect(DISTINCT reduce(s = $autostring_9, z IN split(m.file_path, $autostring_10)[$autoint_11..$autoint_12] | (s + z) + $autostring_8)) AS areas",
                          op(
                            "OptionalExpand(All)",
                            "(m)-[cr:DEPENDS_ON]->(t) WHERE NOT cr.retired AND cr.link_type = $autostring_7 AND t:Node",
                            op(
                              "Projection",
                              "m",
                              op(
                                "Filter",
                                "m:Node",
                                op(
                                  "VarLengthExpand(Pruning,BFS,All)",
                                  "p = (m0)-[:DEPENDS_ON*0..3]->(m) WHERE all(anon_44 IN relationships(p) WHERE endNode(anon_44):Node) AND all(anon_44 IN relationships(p) WHERE anon_44.link_type = $autostring_6) AND all(anon_44 IN relationships(p) WHERE NOT anon_44.retired) AND all(anon_44 IN relationships(p) WHERE startNode(anon_44):Node) ",
                                  op("Argument", "m0"),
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
    ),
    "view:process_flow": op(
      "ProduceResults",
      "process, element, kind, sub, lane, lane_order, methods, others, flows, realized_by, level",
      op(
        "Projection",
        "coalesce(cache[n.task_kind], cache[n.kind], cache[n.lane_kind]) AS sub, l.natural_key AS lane, p AS process, cache[n.realized_by] AS realized_by, cache[n.order] AS lane_order, cache[n.type] AS kind, cache[n.confidence] AS level, n AS element",
        op(
          "CacheProperties",
          "cache[n.lane_kind], cache[n.kind], cache[n.realized_by], cache[n.task_kind], cache[n.confidence]",
          op(
            "Top",
            "`n.type` ASC, `n.order` ASC, `n.natural_key` ASC LIMIT 1000",
            op(
              "Projection",
              "cache[n.type] AS `n.type`, cache[n.order] AS `n.order`, cache[n.natural_key] AS `n.natural_key`",
              op(
                "CacheProperties",
                "cache[n.type], cache[n.order], cache[n.natural_key]",
                op(
                  "EagerAggregation",
                  "others, p, methods, n, l, collect(CASE\n  WHEN f IS NULL THEN NULL\n  ELSE {target: t.natural_key, condition: f.condition, level: f.confidence}\nEND) AS flows",
                  op(
                    "OptionalExpand(All)",
                    "(n)-[f:PRECEDES]->(t) WHERE t:Node AND f.link_type = $autostring_8 AND NOT f.retired AND t.retired = false",
                    op(
                      "EagerAggregation",
                      "p, n, l, count(CASE\n  WHEN cache[c.type] = $autostring_4 THEN $autoint_5\nEND) AS methods, count(CASE\n  WHEN NOT cache[c.type] = $autostring_6 THEN $autoint_7\nEND) AS others",
                      op(
                        "Apply",
                        "",
                        op(
                          "CacheProperties",
                          "cache[p.process]",
                          op(
                            "Top",
                            "`p.natural_key` ASC LIMIT 1",
                            op(
                              "Projection",
                              "cache[p.natural_key] AS `p.natural_key`",
                              op(
                                "Filter",
                                "($process IS NULL OR cache[p.natural_key] = $process)",
                                op(
                                  "NodeIndexSeek",
                                  "RANGE INDEX p:Node(graph_id, type, retired) WHERE graph_id = $graph AND type = $autostring_0 AND retired = false, cache[p.graph_id], cache[p.type], cache[p.retired]",
                                ),
                              ),
                            ),
                          ),
                        ),
                        op(
                          "OptionalExpand(All)",
                          "(n)<-[m:CONTAINS]-(l) WHERE l:Node AND m.link_type = $autostring_2 AND NOT m.retired",
                          op(
                            "OptionalExpand(All)",
                            "(n)<-[i:IMPLEMENTS]-(c) WHERE c:Node AND i.graph_id = $graph AND i.link_type IN $autolist_3 AND NOT i.retired",
                            op(
                              "Filter",
                              "n.process = cache[p.process]",
                              op(
                                "NodeIndexSeek",
                                "RANGE INDEX n:Node(graph_id, type, retired) WHERE graph_id = $graph AND type IN $autolist_1 AND retired = false, cache[n.graph_id], cache[n.type], cache[n.retired]",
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
    "view:tables_reached": op(
      "ProduceResults",
      "data, name, entries, code",
      op(
        "Projection",
        "d AS data",
        op(
          "Top",
          "code DESC, entries DESC, name ASC LIMIT 500",
          op(
            "Projection",
            "substring(cache[d.natural_key], size(cache[d.type]) + $autoint_13) AS name",
            op(
              "CacheProperties",
              "cache[d.natural_key], cache[d.type]",
              op(
                "Filter",
                "entries + code > $autoint_12",
                op(
                  "EagerAggregation",
                  "d, count(CASE\n  WHEN cache[r.link_type] = $autostring_8 THEN $autoint_9\nEND) AS entries, count(CASE\n  WHEN NOT cache[r.link_type] = $autostring_10 THEN $autoint_11\nEND) AS code",
                  op(
                    "Apply",
                    "",
                    op(
                      "EagerAggregation",
                      "collect(cache[g.id]) AS gids",
                      op(
                        "Filter",
                        "g.ontology = $autostring_3 AND any(s IN anchors WHERE s IN g.scope)",
                        op(
                          "Apply",
                          "",
                          op(
                            "Projection",
                            "anon_0 + [$application] AS anchors",
                            op(
                              "EagerAggregation",
                              "collect(cache[b.natural_key]) AS anon_0",
                              op(
                                "Limit",
                                "200",
                                op(
                                  "Optional",
                                  "",
                                  op(
                                    "Sort",
                                    "`b.natural_key` ASC",
                                    op(
                                      "Projection",
                                      "cache[b.natural_key] AS `b.natural_key`",
                                      op(
                                        "Filter",
                                        "(c.link_type = $autostring_1 AND b.retired = false) AND NOT c.retired AND b:Node",
                                        op(
                                          "Expand(All)",
                                          "(a)-[c:CONTAINS]->(b)",
                                          op(
                                            "NodeUniqueIndexSeek",
                                            "UNIQUE a:Node(graph_id, natural_key) WHERE graph_id = $autostring_0 AND natural_key = $application",
                                          ),
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                          op("NodeUniqueIndexSeekByRange", "UNIQUE g:Graph(id) WHERE id >= $autostring_2, cache[g.id]"),
                        ),
                      ),
                    ),
                    op(
                      "OptionalExpand(All)",
                      "(d)<-[r:DEPENDS_ON]-(u) WHERE u:Node AND NOT r.retired AND (cache[r.link_type] = $autostring_5 OR left(r.graph_id, $autoint_6) = $autostring_7)",
                      op(
                        "NodeIndexSeek",
                        "RANGE INDEX d:Node(graph_id, type, retired) WHERE graph_id IN gids AND type IN $autolist_4 AND retired = false, cache[d.graph_id], cache[d.type], cache[d.retired]",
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
    "view:table_reach": op(
      "ProduceResults",
      "layer, element, file, part, below, hops, operations, writes, level, total, kind",
      op(
        "Projection",
        "coalesce(element.file_path, element.declared_in) AS file, CASE layer\n  WHEN $autostring_39 THEN element.kind\nEND AS kind, any(o IN coalesce(operations, $autolist_38) WHERE NOT o IN $autolist_37) AS writes, element.application AS part",
        op(
          "Top",
          "`layer = $autostring_40` ASC, layer ASC, hops ASC, `element.natural_key` ASC, `element.id` ASC LIMIT 10000",
          op(
            "Projection",
            "layer = $autostring_40 AS `layer = $autostring_40`, element.natural_key AS `element.natural_key`, element.id AS `element.id`",
            op(
              "Apply",
              "",
              op(
                "Limit",
                "1",
                op(
                  "Filter",
                  "d.retired = false",
                  op(
                    "Apply",
                    "",
                    op(
                      "EagerAggregation",
                      "collect(cache[g.id]) AS gids",
                      op(
                        "Filter",
                        "g.ontology = $autostring_3 AND any(s IN anchors WHERE s IN g.scope)",
                        op(
                          "Apply",
                          "",
                          op(
                            "Projection",
                            "anon_108 + [$application] AS anchors",
                            op(
                              "EagerAggregation",
                              "collect(cache[b.natural_key]) AS anon_108",
                              op(
                                "Limit",
                                "200",
                                op(
                                  "Optional",
                                  "",
                                  op(
                                    "Sort",
                                    "`b.natural_key` ASC",
                                    op(
                                      "Projection",
                                      "cache[b.natural_key] AS `b.natural_key`",
                                      op(
                                        "Filter",
                                        "(c.link_type = $autostring_1 AND b.retired = false) AND NOT c.retired AND b:Node",
                                        op(
                                          "Expand(All)",
                                          "(a)-[c:CONTAINS]->(b)",
                                          op(
                                            "NodeUniqueIndexSeek",
                                            "UNIQUE a:Node(graph_id, natural_key) WHERE graph_id = $autostring_0 AND natural_key = $application",
                                          ),
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                          op("NodeUniqueIndexSeekByRange", "UNIQUE g:Graph(id) WHERE id >= $autostring_2, cache[g.id]"),
                        ),
                      ),
                    ),
                    op(
                      "NodeUniqueIndexSeek",
                      "UNIQUE d:Node(graph_id, natural_key) WHERE graph_id IN gids AND natural_key IN [$autostring_4 + $table, $autostring_5 + $table, $autostring_6 + $table]",
                    ),
                  ),
                ),
              ),
              op(
                "Union",
                "",
                op(
                  "Projection",
                  "total, layer, element, level, hops, below, operations",
                  op(
                    "Union",
                    "",
                    op(
                      "Projection",
                      "element, total, operations, hops, below, level, layer",
                      op(
                        "Union",
                        "",
                        op(
                          "Projection",
                          "below, element, operations, level, layer, total, hops",
                          op(
                            "Union",
                            "",
                            op(
                              "Projection",
                              "element, hops, operations, layer, total, below, level",
                              op(
                                "Projection",
                                "size(found) AS total, $autostring_9 AS layer, coalesce((x.r).confidence, $autostring_10) AS level, x.e AS element, (x.r).hops AS hops, x.code AS below, (x.r).operations AS operations",
                                op(
                                  "Unwind",
                                  "found AS x",
                                  op(
                                    "EagerAggregation",
                                    "collect({e: e, r: r, code: code}) AS found",
                                    op(
                                      "EagerAggregation",
                                      "e, r, min(c.natural_key) AS code",
                                      op(
                                        "OptionalExpand(All)",
                                        "(e)<-[i:IMPLEMENTS]-(c) WHERE c:Node AND i.link_type = $autostring_8 AND NOT i.retired",
                                        op(
                                          "Filter",
                                          "(r.link_type = $autostring_7 AND e.retired = false) AND NOT r.retired AND e:Node",
                                          op("Expand(All)", "(d)<-[r:DEPENDS_ON]-(e)", op("Argument", "d")),
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                            op(
                              "Projection",
                              "element, hops, operations, layer, total, below, level",
                              op(
                                "Projection",
                                "x.leads AS below, x.level AS level, $autostring_14 AS layer, NULL AS operations, size(found) AS total, x.s AS element, $autoint_15 AS hops",
                                op(
                                  "Unwind",
                                  "found AS x",
                                  op(
                                    "EagerAggregation",
                                    "collect({s: s, leads: leads, level: level}) AS found",
                                    op(
                                      "EagerAggregation",
                                      "s, collect(e) AS leads, max(level) AS level",
                                      op(
                                        "Sort",
                                        "e ASC",
                                        op(
                                          "EagerAggregation",
                                          "s, e.natural_key AS e, min(q.confidence) AS level",
                                          op(
                                            "Filter",
                                            "s.type = $autostring_13 AND (NOT s.retired AND NOT q.retired) AND q.link_type IN $autolist_12 AND s:Node",
                                            op(
                                              "Expand(All)",
                                              "(e)<-[q:DEPENDS_ON]-(s)",
                                              op(
                                                "Filter",
                                                "(r.link_type = $autostring_11 AND e.retired = false) AND NOT r.retired AND e:Node",
                                                op("Expand(All)", "(d)<-[r:DEPENDS_ON]-(e)", op("Argument", "d")),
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
                        op(
                          "Projection",
                          "below, element, operations, level, layer, total, hops",
                          op(
                            "Projection",
                            "NULL AS below, coalesce((x.r).confidence, $autostring_20) AS level, size(access) AS total, $autoint_19 AS hops, (x.r).operations AS operations, $autostring_18 AS layer, x.m AS element",
                            op(
                              "Unwind",
                              "access AS x",
                              op(
                                "EagerAggregation",
                                "collect({m: m, r: r}) AS access",
                                op(
                                  "Filter",
                                  "m.retired = false AND left(r.graph_id, $autoint_16) = $autostring_17 AND NOT r.retired AND m:Node",
                                  op("Expand(All)", "(d)<-[r:DEPENDS_ON]-(m)", op("Argument", "d")),
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                    op(
                      "Projection",
                      "element, total, operations, hops, below, level, layer",
                      op(
                        "Projection",
                        "(x.best).t AS below, NULL AS level, CASE\n  WHEN methods > $autoint_28 THEN NULL\n  ELSE size(found)\nEND AS total, (x.best).h + $autoint_27 AS hops, NULL AS operations, x.k AS element, $autostring_26 AS layer",
                        op(
                          "Unwind",
                          "found AS x",
                          op(
                            "EagerAggregation",
                            "methods, collect({k: k, best: best}) AS found",
                            op(
                              "Sort",
                              "`best.h` ASC, `k.natural_key` ASC",
                              op(
                                "Projection",
                                "best.h AS `best.h`, cache[k.natural_key] AS `k.natural_key`",
                                op(
                                  "Projection",
                                  "head(anon_106) AS best",
                                  op(
                                    "EagerAggregation",
                                    "k, methods, collect({h: h, t: t.natural_key}) AS anon_106",
                                    op(
                                      "Sort",
                                      "h ASC, `k.natural_key` ASC",
                                      op(
                                        "Projection",
                                        "cache[k.natural_key] AS `k.natural_key`",
                                        op(
                                          "Projection",
                                          "length((k)-[r*]->(t)) AS h",
                                          op(
                                            "StatefulShortestPath(All)",
                                            "SHORTEST 1 (k) ((`anon_62`)-[`r`]->(`anon_64`)){1, 6} (`t`)\n        expanding from: t\n    inlined predicates: NOT cache[r.retired]\n                        NOT k.retired\n                        cache[r.link_type] = $autostring_25\n                        k:Node\n                        r:DEPENDS_ON",
                                            op(
                                              "Unwind",
                                              "targets AS t",
                                              op(
                                                "Projection",
                                                "access[$autoint_23..$autoint_24] AS targets, size(access) AS methods",
                                                op(
                                                  "EagerAggregation",
                                                  "collect(m) AS access",
                                                  op(
                                                    "Sort",
                                                    "`m.natural_key` ASC",
                                                    op(
                                                      "Projection",
                                                      "m.natural_key AS `m.natural_key`",
                                                      op(
                                                        "Filter",
                                                        "m.retired = false AND left(r.graph_id, $autoint_21) = $autostring_22 AND NOT r.retired AND m:Node",
                                                        op(
                                                          "Expand(All)",
                                                          "(d)<-[r:DEPENDS_ON]-(m)",
                                                          op("Argument", "d"),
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
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
                op(
                  "Projection",
                  "total, layer, element, level, hops, below, operations",
                  op(
                    "Projection",
                    "$autostring_35 AS layer, x.dir AS below, x.level AS level, x.t AS element, size(found) AS total, $autoint_36 AS hops, NULL AS operations",
                    op(
                      "Unwind",
                      "found AS x",
                      op(
                        "EagerAggregation",
                        "collect({t: t, dir: dir, level: level}) AS found",
                        op(
                          "Projection",
                          "anon_107[$autoint_34] AS dir",
                          op(
                            "EagerAggregation",
                            "t, collect(DISTINCT CASE\n  WHEN startNode(r) = c THEN $autostring_32\n  ELSE $autostring_33\nEND) AS anon_107, min(r.confidence) AS level",
                            op(
                              "Filter",
                              "NOT anon_3 = anon_2 AND NOT t = d AND t.retired = false AND t.type IN $autolist_31 AND t:Node",
                              op(
                                "Expand(All)",
                                "(o)<-[anon_3:CONTAINS]-(t)",
                                op(
                                  "Filter",
                                  "r.link_type = $autostring_30 AND NOT r.retired AND o:Node",
                                  op(
                                    "Expand(All)",
                                    "(c)-[r:DEPENDS_ON]-(o)",
                                    op(
                                      "Filter",
                                      "c.type = $autostring_29 AND c:Node",
                                      op("Expand(All)", "(d)-[anon_2:CONTAINS]->(c)", op("Argument", "d")),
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
        ),
      ),
    ),
    "view:table_use": op(
      "ProduceResults",
      "layer, element, kind, button, screen, screen_title, screen_class, screen_kind, screen_file, file, part, program, place, code, confirmed, operations, writes, may_write, level, total",
      op(
        "Projection",
        "head(cache[screen.classes]) AS screen_class, cache[screen.widget_kind] AS screen_kind, coalesce(cache[element.declared_in], cache[element.path]) AS file, head(cache[element.control_labels]) AS button, cache[screen.path] AS screen_file, coalesce(cache[screen.title], head(cache[screen.code_titles])) AS screen_title, any(o IN coalesce(operations, $autolist_44) WHERE NOT o IN $autolist_43) AS writes, coalesce(cache[screen.application], cache[element.application]) AS part, any(o IN coalesce(possible, $autolist_46) WHERE NOT o IN $autolist_45) AS may_write, cache[element.kind] AS kind",
        op(
          "CacheProperties",
          "cache[screen.application], cache[element.control_labels], cache[screen.code_titles], cache[screen.path], cache[element.kind], cache[screen.classes], cache[element.declared_in], cache[screen.title], cache[element.application], cache[screen.widget_kind], cache[element.path]",
          op(
            "Top",
            "layer DESC, `element.natural_key` ASC, `element.id` ASC, `screen.natural_key` ASC LIMIT 10000",
            op(
              "Projection",
              "cache[element.natural_key] AS `element.natural_key`, cache[element.id] AS `element.id`, screen.natural_key AS `screen.natural_key`",
              op(
                "CacheProperties",
                "cache[element.natural_key], cache[element.id]",
                op(
                  "Projection",
                  "CASE element.type\n  WHEN $autostring_40 THEN $autostring_41\n  ELSE $autostring_42\nEND AS layer",
                  op(
                    "Projection",
                    "s AS screen, r.operations AS possible, CASE\n  WHEN $autostring_37 IN [r.confidence, held] THEN $autostring_38\n  ELSE coalesce(r.confidence, $autostring_39)\nEND AS level, e AS element",
                    op(
                      "Apply",
                      "",
                      op(
                        "Apply",
                        "",
                        op(
                          "Apply",
                          "",
                          op(
                            "Apply",
                            "",
                            op(
                              "Limit",
                              "1",
                              op(
                                "Filter",
                                "d.retired = false",
                                op(
                                  "Apply",
                                  "",
                                  op(
                                    "EagerAggregation",
                                    "collect(cache[g.id]) AS gids",
                                    op(
                                      "Filter",
                                      "g.ontology = $autostring_3 AND any(s IN anchors WHERE s IN g.scope)",
                                      op(
                                        "Apply",
                                        "",
                                        op(
                                          "Projection",
                                          "anon_67 + [$application] AS anchors",
                                          op(
                                            "EagerAggregation",
                                            "collect(cache[b.natural_key]) AS anon_67",
                                            op(
                                              "Limit",
                                              "200",
                                              op(
                                                "Optional",
                                                "",
                                                op(
                                                  "Sort",
                                                  "`b.natural_key` ASC",
                                                  op(
                                                    "Projection",
                                                    "cache[b.natural_key] AS `b.natural_key`",
                                                    op(
                                                      "Filter",
                                                      "(c.link_type = $autostring_1 AND b.retired = false) AND NOT c.retired AND b:Node",
                                                      op(
                                                        "Expand(All)",
                                                        "(a)-[c:CONTAINS]->(b)",
                                                        op(
                                                          "NodeUniqueIndexSeek",
                                                          "UNIQUE a:Node(graph_id, natural_key) WHERE graph_id = $autostring_0 AND natural_key = $application",
                                                        ),
                                                      ),
                                                    ),
                                                  ),
                                                ),
                                              ),
                                            ),
                                          ),
                                        ),
                                        op(
                                          "NodeUniqueIndexSeekByRange",
                                          "UNIQUE g:Graph(id) WHERE id >= $autostring_2, cache[g.id]",
                                        ),
                                      ),
                                    ),
                                  ),
                                  op(
                                    "NodeUniqueIndexSeek",
                                    "UNIQUE d:Node(graph_id, natural_key) WHERE graph_id IN gids AND natural_key IN [$autostring_4 + $table, $autostring_5 + $table, $autostring_6 + $table]",
                                  ),
                                ),
                              ),
                            ),
                            op(
                              "EagerAggregation",
                              "collect(DISTINCT program) AS shared",
                              op(
                                "Filter",
                                "launched >= $autoint_14 AND launched * $autoint_15 >= jobs",
                                op(
                                  "EagerAggregation",
                                  "g, size(jobs) AS jobs, c.natural_key AS program, count(DISTINCT j) AS launched",
                                  op(
                                    "Filter",
                                    "(c:Node AND i.link_type = $autostring_13 AND NOT i.retired)",
                                    op(
                                      "Expand(All)",
                                      "(j)<-[i:IMPLEMENTS]-(c)",
                                      op(
                                        "Unwind",
                                        "jobs AS j",
                                        op(
                                          "Filter",
                                          "any(j IN jobs WHERE j.natural_key IN keys)",
                                          op(
                                            "EagerAggregation",
                                            "g, keys, collect(j) AS jobs",
                                            op(
                                              "Filter",
                                              "j.retired = false",
                                              op(
                                                "Apply",
                                                "",
                                                op(
                                                  "EagerAggregation",
                                                  "collect(DISTINCT k) AS keys",
                                                  op(
                                                    "Unwind",
                                                    "[k IN r.path WHERE k STARTS WITH $autostring_8] AS k",
                                                    op(
                                                      "Filter",
                                                      "(r.link_type = $autostring_7 AND e.retired = false) AND NOT r.retired AND e:Node",
                                                      op("Expand(All)", "(d)<-[r:DEPENDS_ON]-(e)", op("Argument", "d")),
                                                    ),
                                                  ),
                                                ),
                                                op(
                                                  "Apply",
                                                  "",
                                                  op(
                                                    "Filter",
                                                    "size(keys) > $autoint_11 AND g.ontology = $autostring_10",
                                                    op(
                                                      "NodeUniqueIndexSeekByRange",
                                                      "UNIQUE g:Graph(id) WHERE id >= $autostring_9, cache[g.id]",
                                                    ),
                                                  ),
                                                  op(
                                                    "NodeUniqueIndexSeek",
                                                    "UNIQUE j:Node(graph_id, natural_key) WHERE graph_id = cache[g.id] AND natural_key STARTS WITH $autostring_12",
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
                          op(
                            "EagerAggregation",
                            "collect({program: program, operations: operations}) AS reached",
                            op(
                              "EagerAggregation",
                              "cache[c.natural_key] AS program, collect(DISTINCT o) AS operations",
                              op(
                                "Unwind",
                                "u.operations AS o",
                                op(
                                  "Unwind",
                                  "[u IN uses WHERE u.m = m] AS u",
                                  op(
                                    "CacheProperties",
                                    "cache[c.natural_key]",
                                    op(
                                      "StatefulShortestPath(All)",
                                      "SHORTEST 1 (`c`) ((`anon_32`)-[`x`]->(`anon_34`)){0, 8} (`m`)\n        expanding from: c\n    inlined predicates: NOT cache[x.retired]\n                        cache[x.link_type] = $autostring_22\n                        m IN access\n                        m:Node\n                        x:DEPENDS_ON",
                                      op(
                                        "Unwind",
                                        "own AS c",
                                        op(
                                          "EagerAggregation",
                                          "own, collect(DISTINCT m) AS access, collect({m: m, operations: coalesce(a.operations, $autolist_21)}) AS uses",
                                          op(
                                            "Filter",
                                            "m.retired = false AND left(a.graph_id, $autoint_19) = $autostring_20 AND NOT a.retired AND m:Node",
                                            op(
                                              "Expand(All)",
                                              "(d)<-[a:DEPENDS_ON]-(m)",
                                              op(
                                                "EagerAggregation",
                                                "d, collect(DISTINCT c) AS own",
                                                op(
                                                  "Unwind",
                                                  "[c IN codes WHERE NOT c.natural_key IN shared] AS c",
                                                  op(
                                                    "Filter",
                                                    "(any(k IN r.path WHERE k IN shared) OR any(c IN codes WHERE c.natural_key IN shared))",
                                                    op(
                                                      "EagerAggregation",
                                                      "d, shared, r, collect(DISTINCT c) AS codes",
                                                      op(
                                                        "Filter",
                                                        "i.link_type = $autostring_18 AND NOT i.retired AND c:Node",
                                                        op(
                                                          "Expand(All)",
                                                          "(e)<-[i:IMPLEMENTS]-(c)",
                                                          op(
                                                            "Filter",
                                                            "(r.link_type = $autostring_17 AND e.retired = false) AND NOT r.retired AND e:Node",
                                                            op(
                                                              "Expand(All)",
                                                              "(d)<-[r:DEPENDS_ON]-(e)",
                                                              op(
                                                                "Filter",
                                                                "size(shared) > $autoint_16",
                                                                op("Argument", "d, shared"),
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
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                        op(
                          "EagerAggregation",
                          "count(*) AS total",
                          op(
                            "Distinct",
                            "e, s",
                            op(
                              "OptionalExpand(All)",
                              "(e)<-[q:DEPENDS_ON]-(s) WHERE NOT s.retired AND s.type = $autostring_25 AND q.link_type IN $autolist_24 AND NOT q.retired AND s:Node",
                              op(
                                "Filter",
                                "(r.link_type = $autostring_23 AND e.retired = false) AND NOT r.retired AND e:Node",
                                op("Expand(All)", "(d)<-[r:DEPENDS_ON]-(e)", op("Argument", "d")),
                              ),
                            ),
                          ),
                        ),
                      ),
                      op(
                        "EagerAggregation",
                        "CASE\n  WHEN program IS NULL OR program CONTAINS $autostring_35 THEN program\n  ELSE coalesce((r.path)[$autoint_36], program)\nEND AS place, code, confirmed, s, operations, e, r, program, min(q.confidence) AS held",
                        op(
                          "OptionalExpand(All)",
                          "(e)<-[q:DEPENDS_ON]-(s) WHERE s.type = $autostring_34 AND q.link_type IN $autolist_33 AND NOT q.retired AND s:Node AND NOT s.retired",
                          op(
                            "Projection",
                            "coalesce(head(mine).program, cache[r.path][$autoint_30]) AS code, size(mine) > $autoint_29 OR NOT lent AS confirmed, CASE\n  WHEN size(mine) = $autoint_32 THEN r.operations\n  ELSE [o IN r.operations WHERE any(x IN mine WHERE o IN x.operations)]\nEND AS operations, CASE e.type\n  WHEN $autostring_31 THEN coalesce(head(mine).program, head(own))\nEND AS program",
                            op(
                              "Projection",
                              "CASE\n  WHEN mixed OR lent THEN [x IN reached WHERE x.program IN own]\n  ELSE $autolist_28\nEND AS mine",
                              op(
                                "Projection",
                                "any(k IN cache[r.path] WHERE k IN shared) AS lent, [c IN codes WHERE NOT c IN shared] AS own, any(c IN codes WHERE c IN shared) AS mixed",
                                op(
                                  "EagerAggregation",
                                  "e, r, shared, reached, collect(DISTINCT c) ASC AS codes",
                                  op(
                                    "Sort",
                                    "c ASC",
                                    op(
                                      "Projection",
                                      "c.natural_key AS c",
                                      op(
                                        "OptionalExpand(All)",
                                        "(e)<-[i:IMPLEMENTS]-(c) WHERE c:Node AND i.link_type = $autostring_27 AND NOT i.retired",
                                        op(
                                          "Filter",
                                          "(r.link_type = $autostring_26 AND e.retired = false) AND NOT r.retired AND e:Node",
                                          op(
                                            "Expand(All)",
                                            "(d)<-[r:DEPENDS_ON]-(e)",
                                            op("Argument", "d, shared, reached"),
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
              ),
            ),
          ),
        ),
      ),
    ),
    "view:screen_reach": op(
      "ProduceResults",
      "layer, element, kind, button, title, class, widget, file, part, count, data, confirmed, operations, writes, may_write, launchers, program, through, code, path, place, level",
      op(
        "Projection",
        "tables AS count, element.widget_kind AS widget, head(element.control_labels) AS button, coalesce(element.title, head(element.code_titles)) AS title, any(o IN coalesce(operations, $autolist_62) WHERE NOT o IN $autolist_61) AS writes, element.application AS part, coalesce(element.declared_in, element.path) AS file, head(element.classes) AS class, any(o IN coalesce(possible, $autolist_64) WHERE NOT o IN $autolist_63) AS may_write, element.kind AS kind",
        op(
          "Top",
          "layer ASC, `element.natural_key` ASC, `element.id` ASC, `data.natural_key` ASC, `data.id` ASC LIMIT 10001",
          op(
            "Projection",
            "element.natural_key AS `element.natural_key`, element.id AS `element.id`, data.natural_key AS `data.natural_key`, data.id AS `data.id`",
            op(
              "Apply",
              "",
              op(
                "Apply",
                "",
                op(
                  "EagerAggregation",
                  "collect(CASE g.ontology\n  WHEN $autostring_4 THEN g.id\nEND) AS bases, collect(CASE\n  WHEN NOT cache[g.ontology] = $autostring_5 THEN g.id\nEND) AS gids",
                  op(
                    "Filter",
                    "cache[g.ontology] IN $autolist_3 AND any(s IN anchors WHERE s IN g.scope)",
                    op(
                      "Apply",
                      "",
                      op(
                        "Projection",
                        "anon_137 + [$application] AS anchors",
                        op(
                          "EagerAggregation",
                          "collect(cache[b.natural_key]) AS anon_137",
                          op(
                            "Limit",
                            "200",
                            op(
                              "Optional",
                              "",
                              op(
                                "Sort",
                                "`b.natural_key` ASC",
                                op(
                                  "Projection",
                                  "cache[b.natural_key] AS `b.natural_key`",
                                  op(
                                    "Filter",
                                    "(c.link_type = $autostring_1 AND b.retired = false) AND NOT c.retired AND b:Node",
                                    op(
                                      "Expand(All)",
                                      "(a)-[c:CONTAINS]->(b)",
                                      op(
                                        "NodeUniqueIndexSeek",
                                        "UNIQUE a:Node(graph_id, natural_key) WHERE graph_id = $autostring_0 AND natural_key = $application",
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                      op("NodeUniqueIndexSeekByRange", "UNIQUE g:Graph(id) WHERE id >= $autostring_2"),
                    ),
                  ),
                ),
                op(
                  "Union",
                  "",
                  op(
                    "Projection",
                    "level, confirmed, tables, operations, layer, program, element, data, code, possible, through, path, launchers",
                    op(
                      "Projection",
                      "NULL AS operations, $autostring_16 AS layer, NULL AS launchers, NULL AS code, NULL AS confirmed, NULL AS data, NULL AS path, NULL AS program, NULL AS through, NULL AS possible, s AS element, NULL AS level",
                      op(
                        "Apply",
                        "",
                        op(
                          "Filter",
                          "screens = $autoint_10",
                          op(
                            "Apply",
                            "",
                            op(
                              "Filter",
                              "$subject IS NULL",
                              op(
                                "NodeIndexSeek",
                                "RANGE INDEX s:Node(graph_id, type, retired) WHERE graph_id IN gids AND type IN $autolist_6 AND retired = false, cache[s.graph_id], cache[s.type], cache[s.retired]",
                              ),
                            ),
                            op(
                              "EagerAggregation",
                              "count(*) AS screens",
                              op(
                                "Filter",
                                "t.type = $autostring_9 AND (NOT t.retired AND NOT l.retired) AND l.link_type IN $autolist_8 AND t:Node",
                                op(
                                  "Expand(All)",
                                  "(s)<-[l:DEPENDS_ON]-(t)",
                                  op("Filter", "cache[s.type] = $autostring_7", op("Argument", "s")),
                                ),
                              ),
                            ),
                          ),
                        ),
                        op(
                          "EagerAggregation",
                          "count(DISTINCT d) AS tables",
                          op(
                            "Filter",
                            "r.link_type = $autostring_14 AND (NOT d.retired AND NOT r.retired) AND (d.graph_id IN bases AND d.type IN $autolist_15) AND d:Node",
                            op(
                              "Expand(All)",
                              "(e)-[r:DEPENDS_ON]->(d)",
                              op(
                                "Apply",
                                "",
                                op("Argument", "s, bases"),
                                op(
                                  "Union",
                                  "",
                                  op(
                                    "Projection",
                                    "e",
                                    op(
                                      "Distinct",
                                      "e",
                                      op(
                                        "Filter",
                                        "(NOT q.retired AND NOT e.retired) AND q.link_type IN $autolist_12 AND e:Node",
                                        op(
                                          "Expand(All)",
                                          "(s)-[q:DEPENDS_ON]->(e)",
                                          op("Filter", "cache[s.type] = $autostring_11", op("Argument", "s")),
                                        ),
                                      ),
                                    ),
                                  ),
                                  op(
                                    "Projection",
                                    "e",
                                    op(
                                      "Projection",
                                      "s AS e",
                                      op("Filter", "NOT cache[s.type] = $autostring_13", op("Argument", "s")),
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
                  op(
                    "Projection",
                    "level, confirmed, tables, operations, layer, program, element, data, code, possible, through, path, launchers",
                    op(
                      "Projection",
                      "CASE\n  WHEN size(mine) = $autoint_54 THEN r.path\n  ELSE ([e.natural_key] + head(mine).way) + [d.natural_key]\nEND AS path, NULL AS tables, CASE e.type\n  WHEN $autostring_49 THEN $autostring_50\n  ELSE $autostring_51\nEND AS layer, e AS element, r.operations AS possible, CASE\n  WHEN $autostring_55 IN [r.confidence, held] THEN $autostring_56\n  ELSE coalesce(r.confidence, $autostring_57)\nEND AS level, CASE\n  WHEN confirmed AND NOT any(x IN direct WHERE NOT any(y IN common WHERE y.program = x.program) AND (any(o IN x.operations WHERE NOT o IN $autolist_52) OR NOT any(o IN operations WHERE NOT o IN $autolist_53))) THEN reduce(n = NULL, x IN doubt | CASE\n  WHEN n IS NULL OR x.launched > n THEN x.launched\n  ELSE n\nEND)\nEND AS launchers, d AS data",
                      op(
                        "Projection",
                        "CASE\n  WHEN e.type = $autostring_44 AND size(mine) = $autoint_45 THEN head([k IN (r.path)[$autoint_47..] WHERE k STARTS WITH $autostring_46 AND NOT e.natural_key = k])\nEND AS through, size(mine) > $autoint_41 OR NOT lent AS confirmed, CASE e.type\n  WHEN $autostring_43 THEN coalesce(head(mine).program, head(own))\nEND AS program, coalesce(head(mine).program, (r.path)[$autoint_42]) AS code, [x IN common WHERE x.program IN CASE\n  WHEN size(mine) = $autoint_40 THEN r.path\n  ELSE [y IN mine | y.program]\nEND OR any(y IN direct WHERE y.program = x.program)] AS doubt, CASE\n  WHEN size(mine) = $autoint_48 THEN r.operations\n  ELSE [o IN r.operations WHERE any(x IN mine WHERE o IN x.operations)]\nEND AS operations",
                        op(
                          "Projection",
                          "CASE\n  WHEN mixed OR lent THEN direct\n  ELSE $autolist_39\nEND AS mine",
                          op(
                            "Projection",
                            "[x IN reached WHERE x.target = d.id AND x.program IN own] AS direct",
                            op(
                              "Projection",
                              "[c IN codes WHERE NOT c IN shared] AS own, any(k IN r.path WHERE k IN shared) AS lent, any(c IN codes WHERE c IN shared) AS mixed",
                              op(
                                "Projection",
                                "[c IN head([x IN carried WHERE x.id = (l.e).id]).codes | c.natural_key] AS codes, l.r AS r, l.d AS d, l.held AS held, l.e AS e",
                                op(
                                  "Unwind",
                                  "links AS l",
                                  op(
                                    "Apply",
                                    "",
                                    op(
                                      "Projection",
                                      "shared + [x IN common | x.program] AS several",
                                      op(
                                        "Apply",
                                        "",
                                        op(
                                          "Projection",
                                          "[x IN found WHERE NOT x.program IN shared] AS common",
                                          op(
                                            "Projection",
                                            "[x IN found WHERE x.many | x.program] AS shared",
                                            op(
                                              "Apply",
                                              "",
                                              op(
                                                "EagerAggregation",
                                                "collect({e: e, r: r, d: d, held: held}) AS links",
                                                op(
                                                  "Filter",
                                                  "r.link_type = $autostring_20 AND (NOT r.retired AND NOT d.retired) AND (d.graph_id IN bases AND d:Node AND d.type IN $autolist_21)",
                                                  op(
                                                    "Expand(All)",
                                                    "(e)-[r:DEPENDS_ON]->(d)",
                                                    op(
                                                      "Apply",
                                                      "",
                                                      op(
                                                        "Filter",
                                                        "$subject IS NOT NULL AND s.retired = false AND s.graph_id IN gids",
                                                        op(
                                                          "CacheProperties",
                                                          "cache[s.type]",
                                                          op(
                                                            "NodeUniqueIndexSeek",
                                                            "UNIQUE s:Node(id) WHERE id = $subject",
                                                          ),
                                                        ),
                                                      ),
                                                      op(
                                                        "Union",
                                                        "",
                                                        op(
                                                          "Projection",
                                                          "e, held",
                                                          op(
                                                            "EagerAggregation",
                                                            "e, min(q.confidence) AS held",
                                                            op(
                                                              "Filter",
                                                              "(NOT q.retired AND NOT e.retired) AND q.link_type IN $autolist_18 AND e:Node",
                                                              op(
                                                                "Expand(All)",
                                                                "(s)-[q:DEPENDS_ON]->(e)",
                                                                op(
                                                                  "Filter",
                                                                  "cache[s.type] = $autostring_17",
                                                                  op("Argument", "s"),
                                                                ),
                                                              ),
                                                            ),
                                                          ),
                                                        ),
                                                        op(
                                                          "Projection",
                                                          "e, held",
                                                          op(
                                                            "Projection",
                                                            "s AS e, NULL AS held",
                                                            op(
                                                              "Filter",
                                                              "NOT cache[s.type] = $autostring_19",
                                                              op("Argument", "s"),
                                                            ),
                                                          ),
                                                        ),
                                                      ),
                                                    ),
                                                  ),
                                                ),
                                              ),
                                              op(
                                                "EagerAggregation",
                                                "collect({program: program, launched: launched, many: launched >= $autoint_29 AND launched * $autoint_30 >= jobs}) AS found",
                                                op(
                                                  "Filter",
                                                  "launched >= $autoint_28",
                                                  op(
                                                    "EagerAggregation",
                                                    "g, size(jobs) AS jobs, c.natural_key AS program, count(DISTINCT j) AS launched",
                                                    op(
                                                      "Filter",
                                                      "(c:Node AND i.link_type = $autostring_27 AND NOT i.retired)",
                                                      op(
                                                        "Expand(All)",
                                                        "(j)<-[i:IMPLEMENTS]-(c)",
                                                        op(
                                                          "Unwind",
                                                          "jobs AS j",
                                                          op(
                                                            "Filter",
                                                            "any(j IN jobs WHERE j.natural_key IN keys)",
                                                            op(
                                                              "EagerAggregation",
                                                              "g, keys, collect(j) AS jobs",
                                                              op(
                                                                "Filter",
                                                                "j.retired = false",
                                                                op(
                                                                  "Apply",
                                                                  "",
                                                                  op(
                                                                    "EagerAggregation",
                                                                    "collect(DISTINCT k) AS keys",
                                                                    op(
                                                                      "Unwind",
                                                                      "[k IN (l.r).path WHERE k STARTS WITH $autostring_22] AS k",
                                                                      op(
                                                                        "Unwind",
                                                                        "links AS l",
                                                                        op("Argument", "links"),
                                                                      ),
                                                                    ),
                                                                  ),
                                                                  op(
                                                                    "Apply",
                                                                    "",
                                                                    op(
                                                                      "Filter",
                                                                      "size(keys) > $autoint_25 AND g.ontology = $autostring_24",
                                                                      op(
                                                                        "NodeUniqueIndexSeekByRange",
                                                                        "UNIQUE g:Graph(id) WHERE id >= $autostring_23, cache[g.id]",
                                                                      ),
                                                                    ),
                                                                    op(
                                                                      "NodeUniqueIndexSeek",
                                                                      "UNIQUE j:Node(graph_id, natural_key) WHERE graph_id = cache[g.id] AND natural_key STARTS WITH $autostring_26",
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
                                        ),
                                        op(
                                          "EagerAggregation",
                                          "collect({id: e.id, codes: codes}) AS carried",
                                          op(
                                            "EagerAggregation",
                                            "e, collect(DISTINCT c) AS codes",
                                            op(
                                              "Sort",
                                              "`c.natural_key` ASC",
                                              op(
                                                "Projection",
                                                "c.natural_key AS `c.natural_key`",
                                                op(
                                                  "OptionalExpand(All)",
                                                  "(e)<-[i:IMPLEMENTS]-(c) WHERE c:Node AND i.link_type = $autostring_31 AND NOT i.retired",
                                                  op(
                                                    "Distinct",
                                                    "l.e AS e",
                                                    op("Unwind", "links AS l", op("Argument", "links")),
                                                  ),
                                                ),
                                              ),
                                            ),
                                          ),
                                        ),
                                      ),
                                    ),
                                    op(
                                      "EagerAggregation",
                                      "collect({program: program, target: target, operations: operations, way: way}) AS reached",
                                      op(
                                        "Projection",
                                        "(ways[$autoint_37]).way AS way, reduce(all = $autolist_38, w IN ways | all + [o IN w.done WHERE NOT o IN all]) AS operations",
                                        op(
                                          "Sort",
                                          "program ASC",
                                          op(
                                            "EagerAggregation",
                                            "program, target, collect({way: way, done: done}) AS ways",
                                            op(
                                              "Projection",
                                              "cache[c.natural_key] AS program, d.id AS target, coalesce(u.operations, $autolist_36) AS done",
                                              op(
                                                "Sort",
                                                "`size(way)` ASC, way ASC",
                                                op(
                                                  "Projection",
                                                  "size(way) AS `size(way)`",
                                                  op(
                                                    "Projection",
                                                    "[n IN nodes(p) | n.natural_key] AS way",
                                                    op(
                                                      "Projection",
                                                      "(c)-[x*]->(m) AS p, use.u AS u, use.d AS d",
                                                      op(
                                                        "Unwind",
                                                        "anon_138 AS use",
                                                        op(
                                                          "CacheProperties",
                                                          "cache[c.natural_key]",
                                                          op(
                                                            "RollUpApply",
                                                            "anon_138, anon_0",
                                                            op(
                                                              "StatefulShortestPath(All)",
                                                              "SHORTEST 1 (`c`) ((`anon_65`)-[`x`]->(`anon_67`)){0, 8} (`m`)\n        expanding from: c\n    inlined predicates: NOT cache[x.retired]\n                        NOT m.retired\n                        cache[x.link_type] = $autostring_33\n                        x:DEPENDS_ON",
                                                              op(
                                                                "EagerAggregation",
                                                                "c, collect(DISTINCT l.d) AS wanted",
                                                                op(
                                                                  "Unwind",
                                                                  "[c IN codes WHERE NOT c.natural_key IN shared] AS c",
                                                                  op(
                                                                    "Filter",
                                                                    "size(several) > $autoint_32 AND (any(k IN (l.r).path WHERE k IN several) OR any(c IN codes WHERE c.natural_key IN several))",
                                                                    op(
                                                                      "Projection",
                                                                      "head([x IN carried WHERE x.id = (l.e).id]).codes AS codes",
                                                                      op(
                                                                        "Unwind",
                                                                        "links AS l",
                                                                        op(
                                                                          "Argument",
                                                                          "links, shared, carried, several",
                                                                        ),
                                                                      ),
                                                                    ),
                                                                  ),
                                                                ),
                                                              ),
                                                            ),
                                                            op(
                                                              "Projection",
                                                              "{u: u, d: d} AS anon_0",
                                                              op(
                                                                "Filter",
                                                                "d IN wanted AND left(u.graph_id, $autoint_34) = $autostring_35 AND NOT u.retired",
                                                                op(
                                                                  "Expand(All)",
                                                                  "(m)-[u:DEPENDS_ON]->(d)",
                                                                  op("Argument", "m, wanted"),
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
              op(
                "EagerAggregation",
                "min(m.application) AS place",
                op(
                  "Filter",
                  "m.natural_key = path[(size(path) - $autoint_60)]",
                  op(
                    "Unwind",
                    "anon_139 AS m",
                    op(
                      "RollUpApply",
                      "anon_139, anon_1",
                      op("Filter", "data IS NOT NULL", op("Argument", "data, path")),
                      op(
                        "Projection",
                        "m AS anon_1",
                        op(
                          "Filter",
                          "left(u.graph_id, $autoint_58) = $autostring_59 AND NOT u.retired",
                          op("Expand(All)", "(data)<-[u:DEPENDS_ON]-(m)", op("Argument", "data")),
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
    "view:map_elements": op(
      "ProduceResults",
      "graph, ontology, row, part, folder, items",
      op(
        "PartialTop",
        "graph ASC, row ASC, part ASC, folder ASC LIMIT 10000",
        op(
          "Projection",
          "gid AS graph",
          op(
            "Apply",
            "",
            op(
              "Projection",
              "cache[g.id] AS gid, cache[g.ontology] AS ontology, $autolist_6 AS kinds, $autolist_7 AS holders",
              op(
                "Filter",
                "NOT cache[g.ontology] IN $autolist_5 AND any(s IN scopes WHERE s IN g.scope)",
                op(
                  "Apply",
                  "",
                  op(
                    "Projection",
                    "(anon_56 + anon_57) + [$application] AS scopes",
                    op(
                      "EagerAggregation",
                      "collect(DISTINCT $autostring_3 + cache[p.repository]) AS anon_56, collect(DISTINCT cache[p.anchor_ref]) AS anon_57",
                      op(
                        "CacheProperties",
                        "cache[p.repository], cache[p.anchor_ref]",
                        op(
                          "Optional",
                          "",
                          op(
                            "NodeIndexSeek",
                            "RANGE INDEX p:Node(graph_id, type, retired) WHERE graph_id = $autostring_0 + substring($application, $autoint_1) AND type = $autostring_2 AND retired = false",
                          ),
                        ),
                      ),
                    ),
                  ),
                  op("NodeUniqueIndexSeekByRange", "UNIQUE g:Graph(id) WHERE id >= $autostring_4, cache[g.id]"),
                ),
              ),
            ),
            op(
              "Union",
              "",
              op(
                "Projection",
                "row, part, folder, items",
                op(
                  "Union",
                  "",
                  op(
                    "Projection",
                    "row, part, folder, items",
                    op(
                      "Union",
                      "",
                      op(
                        "Projection",
                        "row, part, folder, items",
                        op(
                          "Projection",
                          "$autostring_8 AS row, NULL AS part, NULL AS folder, $autolist_9 AS items",
                          op("Argument", "gid, ontology, kinds, holders"),
                        ),
                      ),
                      op(
                        "Projection",
                        "row, part, folder, items",
                        op(
                          "EagerAggregation",
                          "$autostring_13 AS row, coalesce(cache[n.application], cache[n.library]) AS part, left(cache[n.file_path], size(cache[n.file_path]) - size(name)) AS folder, collect([name, cache[n.qualified_name], cache[n.type], cache[n.start_line]]) AS items",
                          op(
                            "CacheProperties",
                            "cache[n.qualified_name], cache[n.library], cache[n.start_line], cache[n.application]",
                            op(
                              "Projection",
                              "split(cache[n.file_path], $autostring_11)[$autoint_12] AS name",
                              op(
                                "Filter",
                                "ontology = $autostring_10",
                                op(
                                  "NodeIndexSeek",
                                  "RANGE INDEX n:Node(graph_id, type, retired) WHERE graph_id = gid AND type IN kinds AND retired = false, cache[n.type]",
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                  op(
                    "Projection",
                    "row, part, folder, items",
                    op(
                      "EagerAggregation",
                      "$autostring_21 AS row, part, left(file, size(file) - size(name)) AS folder, collect([name, owner, method, n]) AS items",
                      op(
                        "Projection",
                        "split(file, $autostring_19)[$autoint_20] AS name",
                        op(
                          "EagerAggregation",
                          "coalesce(cache[n.application], cache[n.library]) AS part, cache[n.file_path] AS file, cache[n.type] = $autostring_16 AS method, CASE\n  WHEN size(n.qualified_name) > size(n.name) + $autoint_17 THEN left(n.qualified_name, (size(n.qualified_name) - size(n.name)) - $autoint_18)\nEND AS owner, count(*) AS n",
                          op(
                            "CacheProperties",
                            "cache[n.application], cache[n.library], cache[n.file_path]",
                            op(
                              "Filter",
                              "ontology = $autostring_14",
                              op(
                                "NodeIndexSeek",
                                "RANGE INDEX n:Node(graph_id, type, retired) WHERE graph_id = gid AND type IN $autolist_15 AND retired = false, cache[n.type]",
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
              op(
                "Projection",
                "row, part, folder, items",
                op(
                  "EagerAggregation",
                  "CASE\n  WHEN home IS NULL THEN $autostring_40\n  ELSE $autostring_41\nEND AS row, part, type AS folder, collect(CASE\n  WHEN home IS NULL THEN item\n  ELSE [home, k]\nEND) AS items",
                  op(
                    "EagerAggregation",
                    "part, type, home, item, count(*) AS k",
                    op(
                      "Projection",
                      "coalesce(cache[n.application], cache[n.library]) AS part, cache[n.type] AS type, home.natural_key AS home, CASE\n  WHEN home IS NULL THEN [n.natural_key, n.label, coalesce(n.path, n.declared_in), n.line, n.status = $autostring_39, getDegree((n)--()) > 0]\nEND AS item",
                      op(
                        "CacheProperties",
                        "cache[n.application], cache[n.library]",
                        op(
                          "Projection",
                          "CASE\n  WHEN n.ontology = $autostring_26 THEN NULL\n  ELSE CASE n.type\n  WHEN $autostring_27 THEN head(COLLECT { MATCH (`n`)-[`x`:DEPENDS_ON]->(`m`)   WHERE `m`:Node AND `x`.link_type IN [$`autostring_28`] AND `x`.retired IN [false] RETURN `m` AS `anon_0` })\n  WHEN $autostring_29 THEN head(COLLECT { MATCH (`n`)-[`x`:DENOTES]->(`m`)   WHERE `m`:Node AND `x`.retired IN [false] AND (NOT `m`.status IN [$`autostring_30`] OR NOT `m`.type STARTS WITH $`autostring_31`) RETURN `m` AS `anon_1` })\n  WHEN $autostring_32 THEN head(COLLECT { MATCH (`n`)-[`x`:IMPLEMENTS]->(`m`)   WHERE `m`:Node AND `x`.link_type IN [$`autostring_33`] AND `x`.retired IN [false] RETURN `m` AS `anon_2` })\n  WHEN $autostring_34 THEN CASE\n  WHEN n.control IS NOT NULL THEN head(COLLECT { MATCH (`m`)-[`x`:DEPENDS_ON]->(`n`)   WHERE `m`:Node AND `x`.link_type IN [$`autostring_35`] AND `x`.retired IN [false] AND `m`.type IN [$`autostring_36`] RETURN `m` AS `anon_3` })\nEND\n  ELSE head(COLLECT { MATCH (`m`)-[`x`:CONTAINS]->(`n`)   WHERE `m`:Node AND `x`.retired IN [false] AND `m`.graph_id = `n`.graph_id AND NOT `m`.type = `n`.type AND NOT `m`.type IN holders RETURN coalesce(CASE `m`.type   WHEN IN [$`autostring_37`] THEN head(COLLECT { MATCH (`m`)-[y:IMPLEMENTS]->(`p`)   WHERE `p`:Node AND y.link_type IN [$`autostring_38`] AND y.retired IN [false] RETURN `p` AS `anon_5` }) END, `m`) AS `anon_4` })\nEND\nEND AS home",
                          op(
                            "Filter",
                            "NOT ontology = $autostring_22 AND NOT cache[n.type] IN $autolist_23 AND (NOT n.status = $autostring_24 OR NOT cache[n.type] STARTS WITH $autostring_25)",
                            op(
                              "NodeIndexSeek",
                              "RANGE INDEX n:Node(graph_id, retired) WHERE graph_id = gid AND retired = false",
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
    "view:map_links": op(
      "ProduceResults",
      "source, target, link, level, items",
      op(
        "Top",
        "source ASC, target ASC, link ASC, level ASC LIMIT 1000",
        op(
          "EagerAggregation",
          "ga AS source, gb AS target, link, level, collect([ka, targets]) AS items",
          op(
            "EagerAggregation",
            "gb, link, level, ka, ga, collect([kb, n]) AS targets",
            op(
              "Filter",
              "(NOT ka = kb OR NOT ga = gb)",
              op(
                "EagerAggregation",
                "kb, gb, s[$autoint_113] AS link, s[$autoint_114] AS level, s[$autoint_112] AS ka, s[$autoint_111] AS ga, sum(s[$autoint_115]) AS n",
                op(
                  "Unwind",
                  "sources AS s",
                  op(
                    "Projection",
                    "b.graph_id AS gb, CASE\n  WHEN b.ontology = $autostring_90 THEN b.file_path + CASE\n  WHEN b.type IN kinds THEN $autostring_91 + b.qualified_name\n  WHEN size(b.qualified_name) > size(b.name) + $autoint_92 THEN ($autostring_93 + left(b.qualified_name, (size(b.qualified_name) - size(b.name)) - $autoint_94)) + CASE b.type\n  WHEN $autostring_95 THEN $autostring_96\n  ELSE $autostring_97\nEND\n  ELSE $autostring_98\nEND\n  ELSE coalesce(CASE b.type\n  WHEN $autostring_99 THEN head(COLLECT { MATCH (`b`)-[`x`:DEPENDS_ON]->(`m`)   WHERE `m`:Node AND `x`.link_type IN [$`autostring_100`] AND `x`.retired IN [false] RETURN `m` AS `anon_6` })\n  WHEN $autostring_101 THEN head(COLLECT { MATCH (`b`)-[`x`:DENOTES]->(`m`)   WHERE `m`:Node AND `x`.retired IN [false] AND (NOT `m`.status IN [$`autostring_102`] OR NOT `m`.type STARTS WITH $`autostring_103`) RETURN `m` AS `anon_7` })\n  WHEN $autostring_104 THEN head(COLLECT { MATCH (`b`)-[`x`:IMPLEMENTS]->(`m`)   WHERE `m`:Node AND `x`.link_type IN [$`autostring_105`] AND `x`.retired IN [false] RETURN `m` AS `anon_8` })\n  WHEN $autostring_106 THEN CASE\n  WHEN b.control IS NOT NULL THEN head(COLLECT { MATCH (`m`)-[`x`:DEPENDS_ON]->(`b`)   WHERE `m`:Node AND `x`.link_type IN [$`autostring_107`] AND `x`.retired IN [false] AND `m`.type IN [$`autostring_108`] RETURN `m` AS `anon_9` })\nEND\n  ELSE head(COLLECT { MATCH (`m`)-[`x`:CONTAINS]->(`b`)   WHERE `m`:Node AND `x`.retired IN [false] AND `m`.graph_id = `b`.graph_id AND NOT `m`.type = `b`.type AND NOT `m`.type IN holders RETURN coalesce(CASE `m`.type   WHEN IN [$`autostring_109`] THEN head(COLLECT { MATCH (`m`)-[`y`:IMPLEMENTS]->(`p`)   WHERE `p`:Node AND `y`.link_type IN [$`autostring_110`] AND `y`.retired IN [false] RETURN `p` AS `anon_11` }) END, `m`) AS `anon_10` })\nEND, b).natural_key\nEND AS kb",
                    op(
                      "EagerAggregation",
                      "kinds, holders, b, collect([ga, ka, CASE\n  WHEN guess THEN $autostring_87\n  ELSE link\nEND, CASE\n  WHEN guess THEN $autostring_88\n  ELSE coalesce(level, $autostring_89)\nEND, n]) AS sources",
                      op(
                        "EagerAggregation",
                        "ga, t[$autoint_79] AS b, t[$autoint_85] AS link, ka, c AND t[$autoint_80] = $autostring_81 AND NOT coalesce(t[$autoint_82], $autostring_83) = $autostring_84 AS guess, t[$autoint_86] AS level, kinds, holders, count(*) AS n",
                        op(
                          "Unwind",
                          "targets AS t",
                          op(
                            "Projection",
                            "cache[a.graph_id] AS ga, cache[a.language] IN $autolist_57 AS c, CASE\n  WHEN a.ontology = $autostring_58 THEN a.file_path + CASE\n  WHEN a.type IN kinds THEN $autostring_59 + a.qualified_name\n  WHEN size(a.qualified_name) > size(a.name) + $autoint_60 THEN ($autostring_61 + left(a.qualified_name, (size(a.qualified_name) - size(a.name)) - $autoint_62)) + CASE a.type\n  WHEN $autostring_63 THEN $autostring_64\n  ELSE $autostring_65\nEND\n  ELSE $autostring_66\nEND\n  ELSE coalesce(CASE a.type\n  WHEN $autostring_67 THEN head(COLLECT { MATCH (`a`)-[`x`:DEPENDS_ON]->(`m`)   WHERE `m`:Node AND `x`.link_type IN [$`autostring_68`] AND `x`.retired IN [false] RETURN `m` AS `anon_0` })\n  WHEN $autostring_69 THEN head(COLLECT { MATCH (`a`)-[`x`:DENOTES]->(`m`)   WHERE `m`:Node AND `x`.retired IN [false] AND (NOT `m`.status IN [$`autostring_70`] OR NOT `m`.type STARTS WITH $`autostring_71`) RETURN `m` AS `anon_1` })\n  WHEN $autostring_72 THEN head(COLLECT { MATCH (`a`)-[`x`:IMPLEMENTS]->(`m`)   WHERE `m`:Node AND `x`.link_type IN [$`autostring_73`] AND `x`.retired IN [false] RETURN `m` AS `anon_2` })\n  WHEN $autostring_74 THEN CASE\n  WHEN a.control IS NOT NULL THEN head(COLLECT { MATCH (`m`)-[`x`:DEPENDS_ON]->(`a`)   WHERE `m`:Node AND `x`.link_type IN [$`autostring_75`] AND `x`.retired IN [false] AND `m`.type IN [$`autostring_76`] RETURN `m` AS `anon_3` })\nEND\n  ELSE head(COLLECT { MATCH (`m`)-[`x`:CONTAINS]->(`a`)   WHERE `m`:Node AND `x`.retired IN [false] AND `m`.graph_id = `a`.graph_id AND NOT `m`.type = `a`.type AND NOT `m`.type IN holders RETURN coalesce(CASE `m`.type   WHEN IN [$`autostring_77`] THEN head(COLLECT { MATCH (`m`)-[`y`:IMPLEMENTS]->(`p`)   WHERE `p`:Node AND `y`.link_type IN [$`autostring_78`] AND `y`.retired IN [false] RETURN `p` AS `anon_5` }) END, `m`) AS `anon_4` })\nEND, a).natural_key\nEND AS ka",
                            op(
                              "CacheProperties",
                              "cache[a.graph_id], cache[a.language]",
                              op(
                                "Apply",
                                "",
                                op(
                                  "Apply",
                                  "",
                                  op(
                                    "CartesianProduct",
                                    "",
                                    op(
                                      "Projection",
                                      "cache[g.id] AS gid, $autolist_0 AS kinds, $autolist_1 AS holders",
                                      op("NodeUniqueIndexSeek", "UNIQUE g:Graph(id) WHERE id = $graph, cache[g.id]"),
                                    ),
                                    op(
                                      "EagerAggregation",
                                      "collect(DISTINCT program) AS shared",
                                      op(
                                        "Filter",
                                        "launched >= $autoint_6 AND launched * $autoint_7 >= jobs",
                                        op(
                                          "EagerAggregation",
                                          "size(jobs) AS jobs, c.natural_key AS program, count(DISTINCT j) AS launched",
                                          op(
                                            "Filter",
                                            "(c:Node AND i.link_type = $autostring_5 AND NOT i.retired)",
                                            op(
                                              "Expand(All)",
                                              "(j)<-[i:IMPLEMENTS]-(c)",
                                              op(
                                                "Unwind",
                                                "jobs AS j",
                                                op(
                                                  "EagerAggregation",
                                                  "g, collect(j) AS jobs",
                                                  op(
                                                    "Filter",
                                                    "j.retired = false",
                                                    op(
                                                      "Apply",
                                                      "",
                                                      op(
                                                        "Filter",
                                                        "g.ontology = $autostring_3",
                                                        op(
                                                          "NodeUniqueIndexSeekByRange",
                                                          "UNIQUE g:Graph(id) WHERE id >= $autostring_2, cache[g.id]",
                                                        ),
                                                      ),
                                                      op(
                                                        "NodeUniqueIndexSeek",
                                                        "UNIQUE j:Node(graph_id, natural_key) WHERE graph_id = cache[g.id] AND natural_key STARTS WITH $autostring_4",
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
                                  op(
                                    "EagerAggregation",
                                    "collect(x.r) AS lent",
                                    op(
                                      "Filter",
                                      "NOT any(c IN x.own WHERE c IN proven)",
                                      op(
                                        "Unwind",
                                        "paths AS x",
                                        op(
                                          "Apply",
                                          "",
                                          op(
                                            "EagerAggregation",
                                            "d, collect({r: r, own: own}) AS paths",
                                            op(
                                              "EagerAggregation",
                                              "d, r, collect(DISTINCT c) AS own",
                                              op(
                                                "OptionalExpand(All)",
                                                "(e)<-[i:IMPLEMENTS]-(c) WHERE NOT i.retired AND c:Node AND NOT c.natural_key IN shared AND i.link_type = $autostring_13",
                                                op(
                                                  "Filter",
                                                  "(any(k IN r.path WHERE k IN shared) AND d:Node AND e:Node)",
                                                  op(
                                                    "Apply",
                                                    "",
                                                    op(
                                                      "Filter",
                                                      "cache[g.id] >= $autostring_8 AND size(shared) > $autoint_9 AND NOT coalesce($links, $autostring_10) = $autostring_11",
                                                      op(
                                                        "NodeUniqueIndexSeek",
                                                        "UNIQUE g:Graph(id) WHERE id = $graph, cache[g.id]",
                                                      ),
                                                    ),
                                                    op(
                                                      "DirectedRelationshipIndexSeek",
                                                      "RANGE INDEX (e)-[r:DEPENDS_ON(graph_id, link_type, retired)]->(d) WHERE graph_id = cache[g.id] AND link_type = $autostring_12 AND retired = false",
                                                    ),
                                                  ),
                                                ),
                                              ),
                                            ),
                                          ),
                                          op(
                                            "EagerAggregation",
                                            "collect(DISTINCT c) AS proven",
                                            op(
                                              "StatefulShortestPath(All)",
                                              "SHORTEST 1 (`m`) ((`anon_34`)<-[`x`]-(`anon_36`)){0, 8} (`c`)\n        expanding from: m\n    inlined predicates: NOT cache[x.retired]\n                        c IN own\n                        c:Node\n                        cache[x.link_type] = $autostring_16\n                        x:DEPENDS_ON",
                                              op(
                                                "Unwind",
                                                "access AS m",
                                                op(
                                                  "EagerAggregation",
                                                  "own, collect(DISTINCT m) AS access",
                                                  op(
                                                    "Filter",
                                                    "m.retired = false AND left(a.graph_id, $autoint_14) = $autostring_15 AND NOT a.retired AND m:Node",
                                                    op(
                                                      "Expand(All)",
                                                      "(d)<-[a:DEPENDS_ON]-(m)",
                                                      op(
                                                        "EagerAggregation",
                                                        "d, collect(DISTINCT c) AS own",
                                                        op(
                                                          "Unwind",
                                                          "x.own AS c",
                                                          op("Unwind", "paths AS x", op("Argument", "d, paths")),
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
                                op(
                                  "Union",
                                  "",
                                  op(
                                    "Projection",
                                    "a, targets",
                                    op(
                                      "Union",
                                      "",
                                      op(
                                        "Projection",
                                        "a, targets",
                                        op(
                                          "Union",
                                          "",
                                          op(
                                            "Projection",
                                            "a, targets",
                                            op(
                                              "Union",
                                              "",
                                              op(
                                                "Projection",
                                                "a, targets",
                                                op(
                                                  "Union",
                                                  "",
                                                  op(
                                                    "Projection",
                                                    "a, targets",
                                                    op(
                                                      "Union",
                                                      "",
                                                      op(
                                                        "Projection",
                                                        "a, targets",
                                                        op(
                                                          "EagerAggregation",
                                                          "a, collect([b, $autostring_21, r.confidence]) AS targets",
                                                          op(
                                                            "Filter",
                                                            "coalesce($links, $autostring_17) = $autostring_18 AND NOT r.status = $autostring_20 AND (a:Node AND b:Node)",
                                                            op(
                                                              "DirectedRelationshipIndexSeek",
                                                              "RANGE INDEX (a)-[r:DEPENDS_ON(graph_id, link_type, retired)]->(b) WHERE graph_id = gid AND link_type = $autostring_19 AND retired = false",
                                                            ),
                                                          ),
                                                        ),
                                                      ),
                                                      op(
                                                        "Projection",
                                                        "a, targets",
                                                        op(
                                                          "EagerAggregation",
                                                          "a, collect([b, CASE\n  WHEN NOT cache[r.link_type] = $autostring_27 OR cache[r.operations] IS NULL THEN r.link_type\n  WHEN any(o IN cache[r.operations] WHERE NOT o IN $autolist_28) THEN $autostring_29\n  ELSE $autostring_30\nEND, CASE\n  WHEN cache[r.link_type] = $autostring_31 AND r IN lent THEN $autostring_32\n  ELSE r.confidence\nEND]) AS targets",
                                                          op(
                                                            "Filter",
                                                            "cache[r.retired] = false AND NOT cache[r.link_type] IN $autolist_26 AND NOT coalesce($links, $autostring_22) = $autostring_23 AND NOT r.status = $autostring_25 AND (b:Node AND a:Node)",
                                                            op(
                                                              "DirectedRelationshipIndexSeek",
                                                              "RANGE INDEX (a)-[r:DEPENDS_ON(graph_id, link_type, retired)]->(b) WHERE graph_id = gid AND link_type >= $autostring_24 AND retired IS NOT NULL, cache[r.link_type], cache[r.retired]",
                                                            ),
                                                          ),
                                                        ),
                                                      ),
                                                    ),
                                                  ),
                                                  op(
                                                    "Projection",
                                                    "a, targets",
                                                    op(
                                                      "EagerAggregation",
                                                      "a, collect([b, cache[r.link_type], CASE\n  WHEN cache[r.link_type] = $autostring_37 AND a.natural_key IN shared AND b.natural_key STARTS WITH $autostring_38 THEN coalesce(r.confidence, $autostring_39) + $autostring_40\n  ELSE r.confidence\nEND]) AS targets",
                                                      op(
                                                        "Filter",
                                                        "cache[r.retired] = false AND NOT coalesce($links, $autostring_33) = $autostring_34 AND NOT r.status = $autostring_36 AND (b:Node AND a:Node)",
                                                        op(
                                                          "DirectedRelationshipIndexSeek",
                                                          "RANGE INDEX (a)-[r:IMPLEMENTS(graph_id, link_type, retired)]->(b) WHERE graph_id = gid AND link_type >= $autostring_35 AND retired IS NOT NULL, cache[r.link_type], cache[r.retired]",
                                                        ),
                                                      ),
                                                    ),
                                                  ),
                                                ),
                                              ),
                                              op(
                                                "Projection",
                                                "a, targets",
                                                op(
                                                  "EagerAggregation",
                                                  "a, collect([b, cache[r.link_type], r.confidence]) AS targets",
                                                  op(
                                                    "Filter",
                                                    "cache[r.retired] = false AND NOT coalesce($links, $autostring_41) = $autostring_42 AND (a:Node AND b:Node AND NOT r.status = $autostring_44)",
                                                    op(
                                                      "DirectedRelationshipIndexSeek",
                                                      "RANGE INDEX (a)-[r:PRECEDES(graph_id, link_type, retired)]->(b) WHERE graph_id = gid AND link_type >= $autostring_43 AND retired IS NOT NULL, cache[r.link_type], cache[r.retired]",
                                                    ),
                                                  ),
                                                ),
                                              ),
                                            ),
                                          ),
                                          op(
                                            "Projection",
                                            "a, targets",
                                            op(
                                              "EagerAggregation",
                                              "a, collect([b, cache[r.link_type], r.confidence]) AS targets",
                                              op(
                                                "Filter",
                                                "cache[r.retired] = false AND NOT coalesce($links, $autostring_45) = $autostring_46 AND (b:Node AND NOT r.status = $autostring_48 AND a:Node)",
                                                op(
                                                  "DirectedRelationshipIndexSeek",
                                                  "RANGE INDEX (a)-[r:CONCERNS(graph_id, link_type, retired)]->(b) WHERE graph_id = gid AND link_type >= $autostring_47 AND retired IS NOT NULL, cache[r.link_type], cache[r.retired]",
                                                ),
                                              ),
                                            ),
                                          ),
                                        ),
                                      ),
                                      op(
                                        "Projection",
                                        "a, targets",
                                        op(
                                          "EagerAggregation",
                                          "a, collect([b, cache[r.link_type], r.confidence]) AS targets",
                                          op(
                                            "Filter",
                                            "cache[r.retired] = false AND NOT coalesce($links, $autostring_49) = $autostring_50 AND NOT r.status = $autostring_52 AND (a:Node AND b:Node)",
                                            op(
                                              "DirectedRelationshipIndexSeek",
                                              "RANGE INDEX (a)-[r:DERIVES_FROM(graph_id, link_type, retired)]->(b) WHERE graph_id = gid AND link_type >= $autostring_51 AND retired IS NOT NULL, cache[r.link_type], cache[r.retired]",
                                            ),
                                          ),
                                        ),
                                      ),
                                    ),
                                  ),
                                  op(
                                    "Projection",
                                    "a, targets",
                                    op(
                                      "EagerAggregation",
                                      "a, collect([b, cache[r.link_type], r.confidence]) AS targets",
                                      op(
                                        "Filter",
                                        "cache[r.retired] = false AND NOT coalesce($links, $autostring_53) = $autostring_54 AND (NOT r.status = $autostring_56 AND a:Node AND b:Node)",
                                        op(
                                          "DirectedRelationshipIndexSeek",
                                          "RANGE INDEX (a)-[r:CONTRADICTS(graph_id, link_type, retired)]->(b) WHERE graph_id = gid AND link_type >= $autostring_55 AND retired IS NOT NULL, cache[r.link_type], cache[r.retired]",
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
            ),
          ),
        ),
      ),
    ),
    "view:map_members": op(
      "ProduceResults",
      "element, total, unresolved, items",
      op(
        "Projection",
        "size(every) AS total, reduce(s = $autoint_59, x IN every | s + x[$autoint_58]) AS unresolved, every[$autoint_60..$autoint_61] AS items",
        op(
          "Limit",
          "100",
          op(
            "OrderedAggregation",
            "element, collect([cache[n.natural_key], coalesce(n.name, n.label), n.type, coalesce(n.file_path, n.path, n.declared_in), coalesce(n.start_line, n.line), uses, used_by, size(missing), missing[$autoint_56..$autoint_57]]) AS every",
            op(
              "RollUpApply",
              "missing, anon_0",
              op(
                "Sort",
                "element ASC, `uses + used_by` DESC, `n.natural_key` ASC",
                op(
                  "Projection",
                  "uses + used_by AS `uses + used_by`, cache[n.natural_key] AS `n.natural_key`",
                  op(
                    "Apply",
                    "",
                    op(
                      "Apply",
                      "",
                      op(
                        "Projection",
                        "h.element AS element, h.n AS n",
                        op(
                          "Unwind",
                          "held AS h",
                          op(
                            "Apply",
                            "",
                            op(
                              "CartesianProduct",
                              "",
                              op(
                                "Projection",
                                "anon_64 > $autoint_36 AS reaches",
                                op(
                                  "Apply",
                                  "",
                                  op(
                                    "EagerAggregation",
                                    "collect({element: element, n: n}) AS held",
                                    op(
                                      "Apply",
                                      "",
                                      op(
                                        "Unwind",
                                        "split($elements, $autostring_2) AS element",
                                        op(
                                          "Projection",
                                          "cache[g.id] AS gid, g.ontology AS ontology, $autolist_0 AS kinds, $autolist_1 AS holders",
                                          op(
                                            "NodeUniqueIndexSeek",
                                            "UNIQUE g:Graph(id) WHERE id = $graph, cache[g.id]",
                                          ),
                                        ),
                                      ),
                                      op(
                                        "Union",
                                        "",
                                        op(
                                          "Projection",
                                          "n",
                                          op(
                                            "Union",
                                            "",
                                            op(
                                              "Projection",
                                              "n",
                                              op(
                                                "Union",
                                                "",
                                                op(
                                                  "Projection",
                                                  "n",
                                                  op(
                                                    "Filter",
                                                    "(NOT substring(n.file_path, size(folder)) CONTAINS $autostring_17 AND NOT substring(cache[n.qualified_name], size(owner)) CONTAINS $autostring_18) AND cache[n.qualified_name] STARTS WITH owner AND n.retired = false",
                                                    op(
                                                      "Apply",
                                                      "",
                                                      op(
                                                        "Unwind",
                                                        "$autolist_15 AS type",
                                                        op(
                                                          "Projection",
                                                          "e[$autoint_8] + $autostring_9 AS owner, left(e[$autoint_10], size(e[$autoint_11]) - size(split(e[$autoint_12], $autostring_13)[$autoint_14])) AS folder",
                                                          op(
                                                            "Filter",
                                                            "ontology = $autostring_4 AND size(e) > $autoint_5 AND NOT e[$autoint_6] = $autostring_7",
                                                            op(
                                                              "Projection",
                                                              "split(element, $autostring_3) AS e",
                                                              op("Argument", "holders, kinds, ontology, element, gid"),
                                                            ),
                                                          ),
                                                        ),
                                                      ),
                                                      op(
                                                        "NodeUniqueIndexSeek",
                                                        "UNIQUE n:Node(graph_id, natural_key) WHERE graph_id = gid AND natural_key STARTS WITH (type + $autostring_16) + folder",
                                                      ),
                                                    ),
                                                  ),
                                                ),
                                                op(
                                                  "Projection",
                                                  "n",
                                                  op(
                                                    "Apply",
                                                    "",
                                                    op(
                                                      "Unwind",
                                                      "$autolist_24 AS type",
                                                      op(
                                                        "Filter",
                                                        "ontology = $autostring_20 AND (e[$autoint_22] = $autostring_23 OR size(e) = $autoint_21)",
                                                        op(
                                                          "Projection",
                                                          "split(element, $autostring_19) AS e",
                                                          op("Argument", "holders, kinds, ontology, element, gid"),
                                                        ),
                                                      ),
                                                    ),
                                                    op(
                                                      "AntiSemiApply",
                                                      "",
                                                      op(
                                                        "Filter",
                                                        "n.retired = false",
                                                        op(
                                                          "NodeUniqueIndexSeek",
                                                          "UNIQUE n:Node(graph_id, natural_key) WHERE graph_id = gid AND natural_key STARTS WITH ((type + $autostring_25) + e[$autoint_26]) + $autostring_27",
                                                        ),
                                                      ),
                                                      op(
                                                        "Filter",
                                                        "x.retired = false AND c.type IN kinds AND c:Node",
                                                        op(
                                                          "Expand(All)",
                                                          "(n)<-[x:CONTAINS]-(c)",
                                                          op("Argument", "n, kinds"),
                                                        ),
                                                      ),
                                                    ),
                                                  ),
                                                ),
                                              ),
                                            ),
                                            op(
                                              "Projection",
                                              "n",
                                              op(
                                                "Distinct",
                                                "n",
                                                op(
                                                  "Filter",
                                                  "(startNode(r) = h OR endNode(r) = h) AND (type(r) = $autostring_29 OR startNode(r) = h OR endNode(r) = h) AND r.retired = false AND ((type(r) = $autostring_29 OR endNode(r) = h OR cache[r.link_type] = $autostring_30) AND (startNode(r) = h OR endNode(r) = h OR cache[r.link_type] = $autostring_30)) AND (cache[r.link_type] IN $autolist_31 OR startNode(r) = h) AND (cache[r.link_type] IN $autolist_31 OR type(r) = $autostring_29 OR startNode(r) = h) AND ((cache[r.link_type] IN $autolist_31 OR type(r) = $autostring_29 OR cache[r.link_type] = $autostring_30) AND (cache[r.link_type] IN $autolist_31 OR startNode(r) = h OR cache[r.link_type] = $autostring_30)) AND ((cache[n.control] IS NOT NULL OR type(r) = $autostring_29 OR endNode(r) = h) AND (cache[n.control] IS NOT NULL OR startNode(r) = h OR endNode(r) = h)) AND ((cache[n.control] IS NOT NULL OR cache[r.link_type] IN $autolist_31 OR startNode(r) = h) AND (cache[n.control] IS NOT NULL OR cache[r.link_type] IN $autolist_31 OR type(r) = $autostring_29))",
                                                  op(
                                                    "NodeHashJoin",
                                                    "n",
                                                    op(
                                                      "Expand(All)",
                                                      "(h)-[r:CONTAINS|DEPENDS_ON|IMPLEMENTS|DENOTES]-(n)",
                                                      op(
                                                        "Filter",
                                                        "NOT ontology = $autostring_28 AND h.retired = false",
                                                        op(
                                                          "NodeUniqueIndexSeek",
                                                          "UNIQUE h:Node(graph_id, natural_key) WHERE graph_id = gid AND natural_key = element",
                                                        ),
                                                      ),
                                                    ),
                                                    op(
                                                      "Filter",
                                                      "NOT ontology = $autostring_28",
                                                      op(
                                                        "NodeIndexSeek",
                                                        "RANGE INDEX n:Node(graph_id, retired) WHERE graph_id = gid AND retired = false",
                                                      ),
                                                    ),
                                                  ),
                                                ),
                                              ),
                                            ),
                                          ),
                                        ),
                                        op(
                                          "Projection",
                                          "n",
                                          op(
                                            "Distinct",
                                            "n",
                                            op(
                                              "Filter",
                                              "(x.retired = false AND n.graph_id = gid AND n.retired = false) AND n:Node",
                                              op(
                                                "Expand(All)",
                                                "(m)-[x:CONTAINS]->(n)",
                                                op(
                                                  "Filter",
                                                  "(y.link_type = $autostring_33 AND y.retired = false AND m.type = $autostring_34) AND m:Node",
                                                  op(
                                                    "Expand(All)",
                                                    "(h)<-[y:IMPLEMENTS]-(m)",
                                                    op(
                                                      "Filter",
                                                      "NOT ontology = $autostring_32 AND h.retired = false",
                                                      op(
                                                        "NodeUniqueIndexSeek",
                                                        "UNIQUE h:Node(graph_id, natural_key) WHERE graph_id = gid AND natural_key = element",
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
                                  op(
                                    "EagerAggregation",
                                    "count(*) AS anon_64",
                                    op(
                                      "Filter",
                                      "(r.link_type = $autostring_35 AND r.retired = false)",
                                      op(
                                        "Expand(All)",
                                        "(n)-[r:DEPENDS_ON]->(anon_1)",
                                        op("Projection", "h.n AS n", op("Unwind", "held AS h", op("Argument", "held"))),
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                              op(
                                "EagerAggregation",
                                "collect(DISTINCT program) AS shared",
                                op(
                                  "Filter",
                                  "launched >= $autoint_41 AND launched * $autoint_42 >= jobs",
                                  op(
                                    "EagerAggregation",
                                    "size(jobs) AS jobs, c.natural_key AS program, count(DISTINCT j) AS launched",
                                    op(
                                      "Filter",
                                      "(c:Node AND i.link_type = $autostring_40 AND NOT i.retired)",
                                      op(
                                        "Expand(All)",
                                        "(j)<-[i:IMPLEMENTS]-(c)",
                                        op(
                                          "Unwind",
                                          "jobs AS j",
                                          op(
                                            "EagerAggregation",
                                            "g, collect(j) AS jobs",
                                            op(
                                              "Filter",
                                              "j.retired = false",
                                              op(
                                                "Apply",
                                                "",
                                                op(
                                                  "Filter",
                                                  "g.ontology = $autostring_38",
                                                  op(
                                                    "NodeUniqueIndexSeekByRange",
                                                    "UNIQUE g:Graph(id) WHERE id >= $autostring_37, cache[g.id]",
                                                  ),
                                                ),
                                                op(
                                                  "NodeUniqueIndexSeek",
                                                  "UNIQUE j:Node(graph_id, natural_key) WHERE graph_id = cache[g.id] AND natural_key STARTS WITH $autostring_39",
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
                            op(
                              "EagerAggregation",
                              "collect(x.r) AS lent",
                              op(
                                "Filter",
                                "NOT any(c IN x.own WHERE c IN proven)",
                                op(
                                  "Unwind",
                                  "paths AS x",
                                  op(
                                    "Apply",
                                    "",
                                    op(
                                      "EagerAggregation",
                                      "d, collect({r: r, own: own}) AS paths",
                                      op(
                                        "EagerAggregation",
                                        "d, r, collect(DISTINCT c) AS own",
                                        op(
                                          "OptionalExpand(All)",
                                          "(e)<-[i:IMPLEMENTS]-(c) WHERE i.link_type = $autostring_46 AND NOT i.retired AND c:Node AND NOT c.natural_key IN shared",
                                          op(
                                            "Filter",
                                            "(d:Node AND any(k IN r.path WHERE k IN shared) AND e:Node)",
                                            op(
                                              "Apply",
                                              "",
                                              op(
                                                "Filter",
                                                "size(shared) > $autoint_44 AND CoerceToPredicate(reaches)",
                                                op(
                                                  "NodeUniqueIndexSeekByRange",
                                                  "UNIQUE g:Graph(id) WHERE id >= $autostring_43, cache[g.id]",
                                                ),
                                              ),
                                              op(
                                                "DirectedRelationshipIndexSeek",
                                                "RANGE INDEX (e)-[r:DEPENDS_ON(graph_id, link_type, retired)]->(d) WHERE graph_id = cache[g.id] AND link_type = $autostring_45 AND retired = false",
                                              ),
                                            ),
                                          ),
                                        ),
                                      ),
                                    ),
                                    op(
                                      "EagerAggregation",
                                      "collect(DISTINCT c) AS proven",
                                      op(
                                        "StatefulShortestPath(All)",
                                        "SHORTEST 1 (`m`) ((`anon_47`)<-[`x`]-(`anon_49`)){0, 8} (`c`)\n        expanding from: m\n    inlined predicates: NOT cache[x.retired]\n                        c IN own\n                        c:Node\n                        cache[x.link_type] = $autostring_49\n                        x:DEPENDS_ON",
                                        op(
                                          "Unwind",
                                          "access AS m",
                                          op(
                                            "EagerAggregation",
                                            "own, collect(DISTINCT m) AS access",
                                            op(
                                              "Filter",
                                              "m.retired = false AND left(a.graph_id, $autoint_47) = $autostring_48 AND NOT a.retired AND m:Node",
                                              op(
                                                "Expand(All)",
                                                "(d)<-[a:DEPENDS_ON]-(m)",
                                                op(
                                                  "EagerAggregation",
                                                  "d, collect(DISTINCT c) AS own",
                                                  op(
                                                    "Unwind",
                                                    "x.own AS c",
                                                    op("Unwind", "paths AS x", op("Argument", "d, paths")),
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
                      ),
                      op(
                        "EagerAggregation",
                        "count(*) AS uses",
                        op(
                          "Filter",
                          "r.retired = false AND NOT r.status = $autostring_50 AND (NOT r.link_type = $autostring_51 OR NOT r IN lent)",
                          op("Expand(All)", "(n)-[r:DEPENDS_ON|IMPLEMENTS]->(anon_4)", op("Argument", "n, lent")),
                        ),
                      ),
                    ),
                    op(
                      "EagerAggregation",
                      "count(*) AS used_by",
                      op(
                        "Filter",
                        "r.retired = false AND NOT r.status = $autostring_52",
                        op("Expand(All)", "(n)<-[r:DEPENDS_ON|IMPLEMENTS]-(anon_5)", op("Argument", "n")),
                      ),
                    ),
                  ),
                ),
              ),
              op(
                "Projection",
                "coalesce(cache[m.name], cache[m.label]) AS anon_0",
                op(
                  "CacheProperties",
                  "cache[m.name], cache[m.label]",
                  op(
                    "Filter",
                    "(r.retired = false AND r.status = $autostring_53) AND NOT coalesce(r.gap_reason, $autostring_54) = $autostring_55 AND m:Node",
                    op("Expand(All)", "(n)-[r:DEPENDS_ON|IMPLEMENTS]->(m)", op("Argument", "n")),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    "view:map_search": op(
      "ProduceResults",
      "graph, total, best, items",
      op(
        "Projection",
        "gid AS graph",
        op(
          "Limit",
          "1000",
          op(
            "Filter",
            "total > $autoint_65",
            op(
              "Projection",
              "size(found) AS total, found[coalesce($from, $autoint_62)..(coalesce($from, $autoint_63) + $autoint_64)] AS best",
              op(
                "Apply",
                "",
                op(
                  "Projection",
                  "reduce(s = head(asked), w IN tail(asked) | (s + $autostring_28) + w) AS words",
                  op(
                    "Projection",
                    "[w IN split($words, $autostring_27) WHERE NOT w = $autostring_24 | reduce(s = toLower(w), x IN plain | replace(s, x[$autoint_25], x[$autoint_26]))] AS asked",
                    op(
                      "Projection",
                      "cache[g.id] AS gid, $autolist_6 AS kinds, $autolist_7 AS holders, [$autolist_8, $autolist_9, $autolist_10, $autolist_11, $autolist_12, $autolist_13, $autolist_14, $autolist_15, $autolist_16, $autolist_17, $autolist_18, $autolist_19, $autolist_20, $autolist_21, $autolist_22, $autolist_23] AS plain",
                      op(
                        "Filter",
                        "($graph IS NULL OR cache[g.id] = $graph) AND NOT g.ontology IN $autolist_5 AND any(s IN scopes WHERE s IN g.scope)",
                        op(
                          "Apply",
                          "",
                          op(
                            "Projection",
                            "(anon_34 + anon_35) + [$application] AS scopes",
                            op(
                              "EagerAggregation",
                              "collect(DISTINCT $autostring_3 + cache[p.repository]) AS anon_34, collect(DISTINCT cache[p.anchor_ref]) AS anon_35",
                              op(
                                "CacheProperties",
                                "cache[p.repository], cache[p.anchor_ref]",
                                op(
                                  "Optional",
                                  "",
                                  op(
                                    "NodeIndexSeek",
                                    "RANGE INDEX p:Node(graph_id, type, retired) WHERE graph_id = $autostring_0 + substring($application, $autoint_1) AND type = $autostring_2 AND retired = false",
                                  ),
                                ),
                              ),
                            ),
                          ),
                          op("NodeUniqueIndexSeekByRange", "UNIQUE g:Graph(id) WHERE id >= $autostring_4, cache[g.id]"),
                        ),
                      ),
                    ),
                  ),
                ),
                op(
                  "Apply",
                  "",
                  op(
                    "EagerAggregation",
                    "collect([cache[n.natural_key], cache[n.label], cache[n.type], home, own, coalesce(cache[n.file_path], cache[n.path], cache[n.declared_in]), coalesce(cache[n.start_line], cache[n.line])]) AS found",
                    op(
                      "CacheProperties",
                      "cache[n.file_path], cache[n.declared_in], cache[n.line], cache[n.start_line], cache[n.path]",
                      op(
                        "Sort",
                        "`NOT name = words` ASC, `NOT own` ASC, `NOT near` ASC, coded ASC, `NOT name STARTS WITH words` ASC, `NOT name CONTAINS words` ASC, `size(name)` ASC, name ASC, `n.natural_key` ASC",
                        op(
                          "Projection",
                          "NOT name CONTAINS words AS `NOT name CONTAINS words`, cache[n.natural_key] AS `n.natural_key`, NOT name = words AS `NOT name = words`, size(name) AS `size(name)`, NOT name STARTS WITH words AS `NOT name STARTS WITH words`, NOT own AS `NOT own`, NOT near AS `NOT near`",
                          op(
                            "Projection",
                            "cache[n.ontology] = $autostring_59 AND cache[n.label] =~ $autostring_60 AS coded, CASE\n  WHEN near THEN short\n  ELSE name\nEND AS name",
                            op(
                              "Projection",
                              "all(w IN asked WHERE short CONTAINS w) AS near",
                              op(
                                "Projection",
                                "declared OR cache[n.natural_key] = home AS own, reduce(s = toLower(coalesce(cache[n.name], cache[n.label])), x IN plain | replace(s, x[$autoint_57], x[$autoint_58])) AS short",
                                op(
                                  "CacheProperties",
                                  "cache[n.natural_key], cache[n.name]",
                                  op(
                                    "Projection",
                                    "cache[n.ontology] = $autostring_56 AND cache[n.type] IN kinds AS declared, CASE\n  WHEN cache[n.ontology] = $autostring_35 THEN n.file_path + CASE\n  WHEN n.type IN kinds THEN $autostring_36 + n.qualified_name\n  WHEN size(n.qualified_name) > size(n.name) + $autoint_37 THEN ($autostring_38 + left(n.qualified_name, (size(n.qualified_name) - size(n.name)) - $autoint_39)) + CASE n.type\n  WHEN $autostring_40 THEN $autostring_41\n  ELSE $autostring_42\nEND\n  ELSE $autostring_43\nEND\n  ELSE coalesce(CASE n.type\n  WHEN $autostring_44 THEN head(COLLECT { MATCH (n)-[`x`:DEPENDS_ON]->(`m`)   WHERE `m`:Node AND `x`.link_type IN [$`autostring_45`] AND `x`.retired IN [false] RETURN `m` AS `anon_0` })\n  WHEN $autostring_46 THEN head(COLLECT { MATCH (n)-[`x`:DENOTES]->(`m`)   WHERE `m`:Node AND `x`.retired IN [false] AND (NOT `m`.status IN [$`autostring_47`] OR NOT `m`.type STARTS WITH $`autostring_48`) RETURN `m` AS `anon_1` })\n  WHEN $autostring_49 THEN head(COLLECT { MATCH (n)-[`x`:IMPLEMENTS]->(`m`)   WHERE `m`:Node AND `x`.link_type IN [$`autostring_50`] AND `x`.retired IN [false] RETURN `m` AS `anon_2` })\n  WHEN $autostring_51 THEN CASE\n  WHEN n.control IS NOT NULL THEN head(COLLECT { MATCH (`m`)-[`x`:DEPENDS_ON]->(n)   WHERE `m`:Node AND `x`.link_type IN [$`autostring_52`] AND `x`.retired IN [false] AND `m`.type IN [$`autostring_53`] RETURN `m` AS `anon_3` })\nEND\n  ELSE head(COLLECT { MATCH (`m`)-[`x`:CONTAINS]->(n)   WHERE `m`:Node AND `x`.retired IN [false] AND `m`.graph_id = n.graph_id AND NOT `m`.type = n.type AND NOT `m`.type IN holders RETURN coalesce(CASE `m`.type   WHEN IN [$`autostring_54`] THEN head(COLLECT { MATCH (`m`)-[y:IMPLEMENTS]->(`p`)   WHERE `p`:Node AND y.link_type IN [$`autostring_55`] AND y.retired IN [false] RETURN `p` AS `anon_5` }) END, `m`) AS `anon_4` })\nEND, n).natural_key\nEND AS home",
                                    op(
                                      "Filter",
                                      "size(asked) > $autoint_34 AND all(w IN asked WHERE name CONTAINS w)",
                                      op(
                                        "Projection",
                                        "reduce(s = toLower(cache[n.label]), x IN plain | replace(s, x[$autoint_32], x[$autoint_33])) AS name",
                                        op(
                                          "Filter",
                                          "NOT cache[n.type] IN $autolist_29 AND (NOT n.status = $autostring_30 OR NOT cache[n.type] STARTS WITH $autostring_31)",
                                          op(
                                            "NodeIndexSeek",
                                            "RANGE INDEX n:Node(graph_id, retired) WHERE graph_id = gid AND retired = false",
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
                  op(
                    "EagerAggregation",
                    "collect([home, k]) AS items",
                    op(
                      "EagerAggregation",
                      "f[$autoint_61] AS home, count(*) AS k",
                      op("Unwind", "found AS f", op("Argument", "found")),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    "view:map_thread": op(
      "ProduceResults",
      "side, step, link, level, graph, type, total, items",
      op(
        "Top",
        "step ASC, side ASC, total DESC, link ASC, level ASC, graph ASC, type ASC LIMIT 1000",
        op(
          "Apply",
          "",
          op(
            "Apply",
            "",
            op(
              "CartesianProduct",
              "",
              op(
                "Projection",
                "$autolist_3 AS structure, $autolist_2 AS turned, split(coalesce($hidden, $autostring_4), $autostring_5) AS hidden, $autolist_0 AS kinds, $autolist_1 AS holders",
                op(
                  "Filter",
                  "n.retired = false",
                  op(
                    "NodeUniqueIndexSeek",
                    "UNIQUE n:Node(graph_id, natural_key) WHERE graph_id = $graph AND natural_key = $key, cache[n.graph_id], cache[n.natural_key]",
                  ),
                ),
              ),
              op(
                "EagerAggregation",
                "collect(DISTINCT program) AS shared",
                op(
                  "Filter",
                  "launched >= $autoint_10 AND launched * $autoint_11 >= jobs",
                  op(
                    "EagerAggregation",
                    "size(jobs) AS jobs, c.natural_key AS program, count(DISTINCT j) AS launched",
                    op(
                      "Filter",
                      "(c:Node AND i.link_type = $autostring_9 AND NOT i.retired)",
                      op(
                        "Expand(All)",
                        "(j)<-[i:IMPLEMENTS]-(c)",
                        op(
                          "Unwind",
                          "jobs AS j",
                          op(
                            "EagerAggregation",
                            "g, collect(j) AS jobs",
                            op(
                              "Filter",
                              "j.retired = false",
                              op(
                                "Apply",
                                "",
                                op(
                                  "Filter",
                                  "g.ontology = $autostring_7",
                                  op(
                                    "NodeUniqueIndexSeekByRange",
                                    "UNIQUE g:Graph(id) WHERE id >= $autostring_6, cache[g.id]",
                                  ),
                                ),
                                op(
                                  "NodeUniqueIndexSeek",
                                  "UNIQUE j:Node(graph_id, natural_key) WHERE graph_id = cache[g.id] AND natural_key STARTS WITH $autostring_8",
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
            op(
              "EagerAggregation",
              "collect(x.r) AS lent",
              op(
                "Filter",
                "NOT any(c IN x.own WHERE c IN proven)",
                op(
                  "Unwind",
                  "paths AS x",
                  op(
                    "Apply",
                    "",
                    op(
                      "EagerAggregation",
                      "d, collect({r: r, own: own}) AS paths",
                      op(
                        "EagerAggregation",
                        "d, r, collect(DISTINCT c) AS own",
                        op(
                          "OptionalExpand(All)",
                          "(e)<-[i:IMPLEMENTS]-(c) WHERE c:Node AND i.link_type = $autostring_15 AND NOT c.natural_key IN shared AND NOT i.retired",
                          op(
                            "Filter",
                            "(any(k IN r.path WHERE k IN shared) AND e:Node AND d:Node)",
                            op(
                              "Apply",
                              "",
                              op(
                                "Filter",
                                "size(shared) > $autoint_13",
                                op(
                                  "NodeUniqueIndexSeekByRange",
                                  "UNIQUE g:Graph(id) WHERE id >= $autostring_12, cache[g.id]",
                                ),
                              ),
                              op(
                                "DirectedRelationshipIndexSeek",
                                "RANGE INDEX (e)-[r:DEPENDS_ON(graph_id, link_type, retired)]->(d) WHERE graph_id = cache[g.id] AND link_type = $autostring_14 AND retired = false",
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                    op(
                      "EagerAggregation",
                      "collect(DISTINCT c) AS proven",
                      op(
                        "StatefulShortestPath(All)",
                        "SHORTEST 1 (`m`) ((`anon_36`)<-[`x`]-(`anon_38`)){0, 8} (`c`)\n        expanding from: m\n    inlined predicates: NOT cache[x.retired]\n                        c IN own\n                        c:Node\n                        cache[x.link_type] = $autostring_18\n                        x:DEPENDS_ON",
                        op(
                          "Unwind",
                          "access AS m",
                          op(
                            "EagerAggregation",
                            "own, collect(DISTINCT m) AS access",
                            op(
                              "Filter",
                              "m.retired = false AND left(a.graph_id, $autoint_16) = $autostring_17 AND NOT a.retired AND m:Node",
                              op(
                                "Expand(All)",
                                "(d)<-[a:DEPENDS_ON]-(m)",
                                op(
                                  "EagerAggregation",
                                  "d, collect(DISTINCT c) AS own",
                                  op("Unwind", "x.own AS c", op("Unwind", "paths AS x", op("Argument", "d, paths"))),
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
          op(
            "Union",
            "",
            op(
              "Projection",
              "step, level, side, total, graph, type, items, link",
              op(
                "Union",
                "",
                op(
                  "Projection",
                  "graph, step, link, side, type, items, total, level",
                  op(
                    "Projection",
                    "$autoint_20 AS step, NULL AS level, cache[n.graph_id] AS graph, $autostring_19 AS side, NULL AS link, [[cache[n.natural_key], coalesce(cache[n.name], cache[n.label]), CASE\n  WHEN n.ontology = $autostring_22 THEN n.file_path + CASE\n  WHEN n.type IN kinds THEN $autostring_23 + n.qualified_name\n  WHEN size(n.qualified_name) > size(n.name) + $autoint_24 THEN ($autostring_25 + left(n.qualified_name, (size(n.qualified_name) - size(n.name)) - $autoint_26)) + CASE n.type\n  WHEN $autostring_27 THEN $autostring_28\n  ELSE $autostring_29\nEND\n  ELSE $autostring_30\nEND\n  ELSE coalesce(CASE n.type\n  WHEN $autostring_31 THEN head(COLLECT { MATCH (n)-[`x`:DEPENDS_ON]->(`m`)   WHERE `m`:Node AND `x`.link_type IN [$`autostring_32`] AND `x`.retired IN [false] RETURN `m` AS `anon_0` })\n  WHEN $autostring_33 THEN head(COLLECT { MATCH (n)-[`x`:DENOTES]->(`m`)   WHERE `m`:Node AND `x`.retired IN [false] AND (NOT `m`.status IN [$`autostring_34`] OR NOT `m`.type STARTS WITH $`autostring_35`) RETURN `m` AS `anon_1` })\n  WHEN $autostring_36 THEN head(COLLECT { MATCH (n)-[`x`:IMPLEMENTS]->(`m`)   WHERE `m`:Node AND `x`.link_type IN [$`autostring_37`] AND `x`.retired IN [false] RETURN `m` AS `anon_2` })\n  WHEN $autostring_38 THEN CASE\n  WHEN n.control IS NOT NULL THEN head(COLLECT { MATCH (`m`)-[`x`:DEPENDS_ON]->(n)   WHERE `m`:Node AND `x`.link_type IN [$`autostring_39`] AND `x`.retired IN [false] AND `m`.type IN [$`autostring_40`] RETURN `m` AS `anon_3` })\nEND\n  ELSE head(COLLECT { MATCH (`m`)-[`x`:CONTAINS]->(n)   WHERE `m`:Node AND `x`.retired IN [false] AND `m`.graph_id = n.graph_id AND NOT `m`.type = n.type AND NOT `m`.type IN holders RETURN coalesce(CASE `m`.type   WHEN IN [$`autostring_41`] THEN head(COLLECT { MATCH (`m`)-[`y`:IMPLEMENTS]->(`p`)   WHERE `p`:Node AND `y`.link_type IN [$`autostring_42`] AND `y`.retired IN [false] RETURN `p` AS `anon_5` }) END, `m`) AS `anon_4` })\nEND, n).natural_key\nEND, false, $autoint_43, coalesce(cache[n.file_path], cache[n.path], cache[n.declared_in]), coalesce(cache[n.start_line], cache[n.line])]] AS items, $autoint_21 AS total, cache[n.type] AS type",
                    op(
                      "CacheProperties",
                      "cache[n.label], cache[n.file_path], cache[n.graph_id], cache[n.name], cache[n.declared_in], cache[n.line], cache[n.start_line], cache[n.type], cache[n.natural_key], cache[n.path]",
                      op("Argument", "holders, turned, n, structure, lent, hidden, shared, kinds"),
                    ),
                  ),
                ),
                op(
                  "Projection",
                  "graph, step, link, side, type, items, total, level",
                  op(
                    "Projection",
                    "every[$autoint_82..$autoint_83] AS items, size(every) AS total, $autoint_81 AS step, CASE\n  WHEN out THEN $autostring_79\n  ELSE $autostring_80\nEND AS side",
                    op(
                      "EagerAggregation",
                      "cache[nb.graph_id] AS graph, out, link, level, cache[nb.type] AS type, collect([cache[nb.natural_key], coalesce(cache[nb.name], cache[nb.label]), home, declared OR cache[nb.natural_key] = home, k, coalesce(cache[nb.file_path], cache[nb.path], cache[nb.declared_in]), coalesce(cache[nb.start_line], cache[nb.line])]) AS every",
                      op(
                        "CacheProperties",
                        "cache[nb.declared_in], cache[nb.file_path], cache[nb.name], cache[nb.start_line], cache[nb.line], cache[nb.path], cache[nb.graph_id]",
                        op(
                          "Projection",
                          "cache[nb.ontology] = $autostring_78 AND cache[nb.type] IN kinds AS declared, CASE\n  WHEN cache[nb.ontology] = $autostring_57 THEN nb.file_path + CASE\n  WHEN nb.type IN kinds THEN $autostring_58 + nb.qualified_name\n  WHEN size(nb.qualified_name) > size(nb.name) + $autoint_59 THEN ($autostring_60 + left(nb.qualified_name, (size(nb.qualified_name) - size(nb.name)) - $autoint_61)) + CASE nb.type\n  WHEN $autostring_62 THEN $autostring_63\n  ELSE $autostring_64\nEND\n  ELSE $autostring_65\nEND\n  ELSE coalesce(CASE nb.type\n  WHEN $autostring_66 THEN head(COLLECT { MATCH (`nb`)-[`x`:DEPENDS_ON]->(`m`)   WHERE `m`:Node AND `x`.link_type IN [$`autostring_67`] AND `x`.retired IN [false] RETURN `m` AS `anon_6` })\n  WHEN $autostring_68 THEN head(COLLECT { MATCH (`nb`)-[`x`:DENOTES]->(`m`)   WHERE `m`:Node AND `x`.retired IN [false] AND (NOT `m`.status IN [$`autostring_69`] OR NOT `m`.type STARTS WITH $`autostring_70`) RETURN `m` AS `anon_7` })\n  WHEN $autostring_71 THEN head(COLLECT { MATCH (`nb`)-[`x`:IMPLEMENTS]->(`m`)   WHERE `m`:Node AND `x`.link_type IN [$`autostring_72`] AND `x`.retired IN [false] RETURN `m` AS `anon_8` })\n  WHEN $autostring_73 THEN CASE\n  WHEN nb.control IS NOT NULL THEN head(COLLECT { MATCH (`m`)-[`x`:DEPENDS_ON]->(`nb`)   WHERE `m`:Node AND `x`.link_type IN [$`autostring_74`] AND `x`.retired IN [false] AND `m`.type IN [$`autostring_75`] RETURN `m` AS `anon_9` })\nEND\n  ELSE head(COLLECT { MATCH (`m`)-[`x`:CONTAINS]->(`nb`)   WHERE `m`:Node AND `x`.retired IN [false] AND `m`.graph_id = `nb`.graph_id AND NOT `m`.type = `nb`.type AND NOT `m`.type IN holders RETURN coalesce(CASE `m`.type   WHEN IN [$`autostring_76`] THEN head(COLLECT { MATCH (`m`)-[`y`:IMPLEMENTS]->(`p`)   WHERE `p`:Node AND `y`.link_type IN [$`autostring_77`] AND `y`.retired IN [false] RETURN `p` AS `anon_11` }) END, `m`) AS `anon_10` })\nEND, nb).natural_key\nEND AS home",
                          op(
                            "CacheProperties",
                            "cache[nb.ontology], cache[nb.type]",
                            op(
                              "Sort",
                              "k DESC, `nb.label` ASC, `nb.natural_key` ASC",
                              op(
                                "Projection",
                                "cache[nb.label] AS `nb.label`, cache[nb.natural_key] AS `nb.natural_key`",
                                op(
                                  "CacheProperties",
                                  "cache[nb.label], cache[nb.natural_key]",
                                  op(
                                    "EagerAggregation",
                                    "NOT (startNode(r) = n) = cache[r.link_type] IN turned AS out, nb, CASE\n  WHEN NOT cache[r.link_type] = $autostring_50 OR cache[r.operations] IS NULL THEN r.link_type\n  WHEN any(o IN cache[r.operations] WHERE NOT o IN $autolist_51) THEN $autostring_52\n  ELSE $autostring_53\nEND AS link, CASE\n  WHEN cache[r.link_type] = $autostring_54 AND r IN lent THEN $autostring_55\n  ELSE coalesce(r.confidence, $autostring_56)\nEND AS level, kinds, holders, count(*) AS k",
                                    op(
                                      "Filter",
                                      "NOT nb = n AND (nb.retired = false AND r.retired = false) AND NOT r.status = $autostring_44 AND (NOT cache[nb.graph_id] IN hidden AND NOT cache[r.link_type] IN structure AND NOT cache[nb.type] IN $autolist_45) AND ($certainty IS NULL OR ($certainty = $autostring_46) = ((cache[r.link_type] = $autostring_49 OR coalesce(cache[r.confidence], $autostring_47) = $autostring_48) AND (r IN lent OR coalesce(cache[r.confidence], $autostring_47) = $autostring_48)))",
                                      op(
                                        "Expand(All)",
                                        "(n)-[r:DEPENDS_ON|IMPLEMENTS|PRECEDES|CONCERNS|DERIVES_FROM|CONTRADICTS]-(nb)",
                                        op("Argument", "holders, turned, n, structure, lent, hidden, shared, kinds"),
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
            op(
              "Projection",
              "step, level, side, total, graph, type, items, link",
              op(
                "Projection",
                "CASE anon_138\n  WHEN anon_139 THEN anon_140\n  ELSE $autolist_132\nEND AS items",
                op(
                  "EagerAggregation",
                  "step, nb.graph_id AS graph, nb.type AS type, CASE\n  WHEN out THEN $autostring_129\n  ELSE $autostring_130\nEND AS side, level AS anon_138, level = $autostring_131 AS anon_139, level, NULL AS link, count(*) AS total, collect([nb.natural_key]) AS anon_140",
                  op(
                    "Projection",
                    "ring[$autoint_127] AS step, ring[$autoint_128] AS level",
                    op(
                      "Unwind",
                      "ring[$autoint_126] AS nb",
                      op(
                        "Unwind",
                        "[[$autoint_118, NULL, sure2], [$autoint_119, NULL, sure3], [$autoint_120, $autostring_121, [x IN lent2 WHERE NOT x IN sure3]], [$autoint_122, $autostring_123, lent3], [$autoint_124, $autostring_125, [x IN met1 WHERE x IN sure1 OR x IN sure2 OR x IN sure3]]] AS ring",
                        op(
                          "Projection",
                          "[x IN met WHERE NOT x IN sure3] AS lent3",
                          op(
                            "Apply",
                            "",
                            op(
                              "Projection",
                              "[x IN met WHERE NOT x IN sure2] AS lent2",
                              op(
                                "Apply",
                                "",
                                op(
                                  "Projection",
                                  "[x IN met1 WHERE NOT x IN sure1] AS lent1",
                                  op(
                                    "Apply",
                                    "",
                                    op(
                                      "Unwind",
                                      "$autolist_85 AS out",
                                      op(
                                        "Filter",
                                        "$steps >= $autoint_84",
                                        op("Argument", "holders, turned, n, structure, lent, hidden, shared, kinds"),
                                      ),
                                    ),
                                    op(
                                      "EagerAggregation",
                                      "collect(DISTINCT CASE\n  WHEN NOT far THEN nb\nEND) AS sure1, collect(DISTINCT CASE\n  WHEN far THEN nb\nEND) AS met1, collect(DISTINCT CASE\n  WHEN NOT far AND NOT launch THEN nb\nEND) AS open1",
                                      op(
                                        "Projection",
                                        "cache[r.link_type] = $autostring_92 AND r IN lent AS far, out AND cache[r.link_type] = $autostring_93 AND startNode(r).natural_key IN shared AND endNode(r).natural_key STARTS WITH $autostring_94 AS launch",
                                        op(
                                          "Filter",
                                          "NOT nb = n AND (r.retired = false AND nb.retired = false) AND (NOT (startNode(r) = n) = cache[r.link_type] IN turned) = out AND (NOT nb.graph_id IN hidden AND NOT nb.type IN $autolist_87) AND NOT r.status = $autostring_86 AND NOT cache[r.link_type] IN structure AND ($certainty IS NULL OR ($certainty = $autostring_88) = ((coalesce(cache[r.confidence], $autostring_89) = $autostring_90 OR cache[r.link_type] = $autostring_91) AND (r IN lent OR coalesce(cache[r.confidence], $autostring_89) = $autostring_90)))",
                                          op(
                                            "Projection",
                                            "CASE\n  WHEN startNode(r) = n THEN endNode(r)\n  ELSE startNode(r)\nEND AS nb",
                                            op(
                                              "Expand(All)",
                                              "(n)-[r:DEPENDS_ON|IMPLEMENTS|PRECEDES|CONCERNS|DERIVES_FROM|CONTRADICTS]-(anon_14)",
                                              op("Argument", "turned, shared, n, structure, out, lent, hidden"),
                                            ),
                                          ),
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                                op(
                                  "EagerAggregation",
                                  "collect(DISTINCT CASE\n  WHEN NOT far AND NOT nb IN sure1 THEN nb\nEND) AS sure2, collect(DISTINCT CASE\n  WHEN far AND NOT nb IN lent1 THEN nb\nEND) AS met, collect(DISTINCT CASE\n  WHEN NOT far AND NOT launch THEN nb\nEND) AS open2",
                                  op(
                                    "Filter",
                                    "(NOT nb IN sure1 OR NOT far) AND (NOT nb IN sure1 OR NOT launch) AND (NOT nb IN sure1 OR NOT nb IN open1)",
                                    op(
                                      "Distinct",
                                      "nb, (after OR NOT out OR cache[r.link_type] = $autostring_101) AND (after OR r IN lent OR NOT out) AND (after OR cache[r.link_type] IN [$autostring_101, $autostring_102]) AND (after OR r IN lent OR cache[r.link_type] = $autostring_102) AND (after OR startNode(r).natural_key IN shared OR cache[r.link_type] = $autostring_101) AND (after OR r IN lent OR startNode(r).natural_key IN shared) AND (after OR endNode(r).natural_key STARTS WITH $autostring_103 OR cache[r.link_type] = $autostring_101) AND (after OR r IN lent OR endNode(r).natural_key STARTS WITH $autostring_103) AS far, out AND cache[r.link_type] = $autostring_104 AND startNode(r).natural_key IN shared AND endNode(r).natural_key STARTS WITH $autostring_105 AS launch",
                                      op(
                                        "Filter",
                                        "NOT nb = n AND (r.retired = false AND nb.retired = false) AND (NOT (startNode(r) = f) = cache[r.link_type] IN turned) = out AND (NOT nb.graph_id IN hidden AND NOT nb.type IN $autolist_96) AND NOT r.status = $autostring_95 AND NOT cache[r.link_type] IN structure AND ($certainty IS NULL OR ($certainty = $autostring_97) = ((coalesce(cache[r.confidence], $autostring_98) = $autostring_99 OR cache[r.link_type] = $autostring_100) AND (r IN lent OR coalesce(cache[r.confidence], $autostring_98) = $autostring_99)))",
                                        op(
                                          "Projection",
                                          "CASE\n  WHEN startNode(r) = f THEN endNode(r)\n  ELSE startNode(r)\nEND AS nb",
                                          op(
                                            "Expand(All)",
                                            "(f)-[r:DEPENDS_ON|IMPLEMENTS|PRECEDES|CONCERNS|DERIVES_FROM|CONTRADICTS]-(anon_15)",
                                            op(
                                              "Projection",
                                              "NOT f IN open1 AS after",
                                              op(
                                                "Unwind",
                                                "sure1 + lent1 AS f",
                                                op(
                                                  "Argument",
                                                  "turned, shared, n, structure, open1, lent1, out, hidden, sure1, lent",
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
                            op(
                              "EagerAggregation",
                              "collect(DISTINCT CASE\n  WHEN NOT far THEN nb\nEND) AS sure3, collect(DISTINCT CASE\n  WHEN far AND NOT nb IN lent1 AND NOT nb IN lent2 THEN nb\nEND) AS met",
                              op(
                                "Filter",
                                "NOT nb IN sure1 AND NOT nb IN sure2",
                                op(
                                  "Distinct",
                                  "nb, (after OR NOT out OR cache[r.link_type] = $autostring_115) AND (after OR r IN lent OR NOT out) AND (after OR cache[r.link_type] IN [$autostring_115, $autostring_116]) AND (after OR r IN lent OR cache[r.link_type] = $autostring_116) AND (after OR startNode(r).natural_key IN shared OR cache[r.link_type] = $autostring_115) AND (after OR r IN lent OR startNode(r).natural_key IN shared) AND (after OR endNode(r).natural_key STARTS WITH $autostring_117 OR cache[r.link_type] = $autostring_115) AND (after OR r IN lent OR endNode(r).natural_key STARTS WITH $autostring_117) AS far",
                                  op(
                                    "Filter",
                                    "NOT nb = n AND (r.retired = false AND nb.retired = false) AND (NOT (startNode(r) = f) = cache[r.link_type] IN turned) = out AND (NOT nb.graph_id IN hidden AND NOT nb.type IN $autolist_110) AND NOT r.status = $autostring_109 AND NOT cache[r.link_type] IN structure AND ($certainty IS NULL OR ($certainty = $autostring_111) = ((coalesce(cache[r.confidence], $autostring_112) = $autostring_113 OR cache[r.link_type] = $autostring_114) AND (r IN lent OR coalesce(cache[r.confidence], $autostring_112) = $autostring_113)))",
                                    op(
                                      "Projection",
                                      "CASE\n  WHEN startNode(r) = f THEN endNode(r)\n  ELSE startNode(r)\nEND AS nb",
                                      op(
                                        "Expand(All)",
                                        "(f)-[r:DEPENDS_ON|IMPLEMENTS|PRECEDES|CONCERNS|DERIVES_FROM|CONTRADICTS]-(anon_16)",
                                        op(
                                          "Projection",
                                          "NOT f IN open2 AS after",
                                          op(
                                            "Unwind",
                                            "CASE\n  WHEN $steps >= $autoint_106 AND size(sure2) <= $autoint_107 THEN (sure2 + [x IN open2 WHERE x IN sure1]) + lent2\n  ELSE $autolist_108\nEND AS f",
                                            op(
                                              "Argument",
                                              "turned, shared, n, structure, open2, sure2, lent1, out, sure1, lent, hidden, lent2",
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
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    "view:map_points": op(
      "ProduceResults",
      "folder, items",
      op(
        "Top",
        "folder ASC LIMIT 10000",
        op(
          "Apply",
          "",
          op(
            "Projection",
            "cache[g.id] AS gid, g.ontology AS ontology, $autolist_0 AS holders",
            op("NodeUniqueIndexSeek", "UNIQUE g:Graph(id) WHERE id = $graph, cache[g.id]"),
          ),
          op(
            "Union",
            "",
            op(
              "Projection",
              "folder, items",
              op(
                "EagerAggregation",
                "left(file, size(file) - size(name)) AS folder, collect([name, owner, type, bare, names]) AS items",
                op(
                  "Projection",
                  "split(file, $autostring_7)[$autoint_8] AS name",
                  op(
                    "EagerAggregation",
                    "cache[n.file_path] AS file, owner, cache[n.type] AS type, owner IS NULL OR cache[n.label] = cache[n.name] AS bare, collect(CASE\n  WHEN cache[n.natural_key] = plain THEN n.name\n  ELSE [n.name, n.natural_key]\nEND) AS names",
                    op(
                      "CacheProperties",
                      "cache[n.label], cache[n.name]",
                      op(
                        "Projection",
                        "(((cache[n.type] + $autostring_3) + cache[n.file_path]) + $autostring_4) + cache[n.qualified_name] AS plain, CASE\n  WHEN size(cache[n.qualified_name]) > size(cache[n.name]) + $autoint_5 THEN left(n.qualified_name, (size(n.qualified_name) - size(n.name)) - $autoint_6)\nEND AS owner",
                        op(
                          "CacheProperties",
                          "cache[n.file_path], cache[n.qualified_name]",
                          op(
                            "Sort",
                            "`n.natural_key` ASC",
                            op(
                              "Projection",
                              "cache[n.natural_key] AS `n.natural_key`",
                              op(
                                "Filter",
                                "ontology = $autostring_1",
                                op(
                                  "NodeIndexSeek",
                                  "RANGE INDEX n:Node(graph_id, type, retired) WHERE graph_id = gid AND type IN $autolist_2 AND retired = false, cache[n.type]",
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
            op(
              "Projection",
              "folder, items",
              op(
                "EagerAggregation",
                "type AS folder, collect([home, names]) AS items",
                op(
                  "EagerAggregation",
                  "cache[n.type] AS type, home, collect(CASE\n  WHEN cache[n.natural_key] = (cache[n.type] + $autostring_26) + n.label THEN n.label\n  ELSE [n.label, n.natural_key]\nEND) AS names",
                  op(
                    "Projection",
                    "home.natural_key AS home",
                    op(
                      "Sort",
                      "`n.natural_key` ASC",
                      op(
                        "Projection",
                        "cache[n.natural_key] AS `n.natural_key`",
                        op(
                          "Filter",
                          "home IS NOT NULL",
                          op(
                            "Projection",
                            "CASE\n  WHEN n.ontology = $autostring_13 THEN NULL\n  ELSE CASE n.type\n  WHEN $autostring_14 THEN head(COLLECT { MATCH (`n`)-[`x`:DEPENDS_ON]->(`m`)   WHERE `m`:Node AND `x`.link_type IN [$`autostring_15`] AND `x`.retired IN [false] RETURN `m` AS `anon_0` })\n  WHEN $autostring_16 THEN head(COLLECT { MATCH (`n`)-[`x`:DENOTES]->(`m`)   WHERE `m`:Node AND `x`.retired IN [false] AND (NOT `m`.status IN [$`autostring_17`] OR NOT `m`.type STARTS WITH $`autostring_18`) RETURN `m` AS `anon_1` })\n  WHEN $autostring_19 THEN head(COLLECT { MATCH (`n`)-[`x`:IMPLEMENTS]->(`m`)   WHERE `m`:Node AND `x`.link_type IN [$`autostring_20`] AND `x`.retired IN [false] RETURN `m` AS `anon_2` })\n  WHEN $autostring_21 THEN CASE\n  WHEN n.control IS NOT NULL THEN head(COLLECT { MATCH (`m`)-[`x`:DEPENDS_ON]->(`n`)   WHERE `m`:Node AND `x`.link_type IN [$`autostring_22`] AND `x`.retired IN [false] AND `m`.type IN [$`autostring_23`] RETURN `m` AS `anon_3` })\nEND\n  ELSE head(COLLECT { MATCH (`m`)-[`x`:CONTAINS]->(`n`)   WHERE `m`:Node AND `x`.retired IN [false] AND `m`.graph_id = `n`.graph_id AND NOT `m`.type = `n`.type AND NOT `m`.type IN holders RETURN coalesce(CASE `m`.type   WHEN IN [$`autostring_24`] THEN head(COLLECT { MATCH (`m`)-[y:IMPLEMENTS]->(p)   WHERE p:Node AND y.link_type IN [$`autostring_25`] AND y.retired IN [false] RETURN p AS `anon_5` }) END, `m`) AS `anon_4` })\nEND\nEND AS home",
                            op(
                              "Filter",
                              "NOT ontology = $autostring_9 AND NOT cache[n.type] IN $autolist_10 AND (NOT n.status = $autostring_11 OR NOT cache[n.type] STARTS WITH $autostring_12)",
                              op(
                                "NodeIndexSeek",
                                "RANGE INDEX n:Node(graph_id, retired) WHERE graph_id = gid AND retired = false",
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

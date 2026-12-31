# Cypher of a view: the rules run_view enforces, and what each graph lets a view show

`docs/READ-LAYER.md` is the physical schema (labels, the ten relationship types, kernel properties, indexes);
`describe_contract` gives `read_layer.documentation`, `conventions.views` and the limits. This file is what a view
writer gets wrong.

## What run_view checks

In order, each refusal named in `details.refusal`: `view_not_found`, `view_retired`, `views_applying`,
`invalid_declaration`, `missing_parameter`, `undeclared_parameter`, `parameter_type`, `plan_unavailable`,
`writing_operator`, `load_csv`, `procedure_call`, `partition_scan`, `timeout`, `write_refused`, `memory`. A draft adds
`draft_right` (your key only reads) and `beyond_read_layer` (a start outside `Node`, `Graph`, `Evidence`, `Event`). The write and partition
checks read the **plan** (`EXPLAIN` on the read account), not the text.

- Clauses: `MATCH`, `OPTIONAL MATCH`, `WHERE`, `WITH`, `UNWIND`, `RETURN`, `ORDER BY`, `LIMIT`, aggregations, a
  `CALL { }` read subquery (since `view@1.1.0`). Never `CREATE`, `MERGE`, `DELETE`, `SET`, `REMOVE`, `FOREACH`,
  `LOAD CSV`, the call of a procedure, `CALL IN TRANSACTIONS`.
- Every leaf of the plan starts from the partition: an index seek with an equality on `graph_id` (with a predicate on
  **every** property of the composite index), on `anchor_ref`, on `id`, or the `Graph` label. Refused:
  `AllNodesScan`, a label scan of `Node` even filtered on `graph_id`, an index scan, a range or prefix seek.
- Graphs of an anchor: `MATCH (g:Graph) WHERE g.id >= '' AND $application IN g.scope`, then seek `n.graph_id = g.id`
  (or `n.graph_id IN gids` after a `collect`). A platform often holds its graphs through the applications it contains:
  the first lines of the query in `forms.md` read both.
- Parameters: `"name:type"`, type `string`, `integer`, `boolean`, `anchor`, `graph`; `"name:type?"` is optional and
  bound to `null` (write `($task IS NULL OR t.natural_key = $task)`). Every `$name` of the text is declared, nothing else.

## A plan that does not depend on the statistics

Neo4j chooses the plan from the statistics of the database it runs on: a free text can start from the partition on one
hub and from a scan on another, or on the same hub after a large load. Two rules make it the same everywhere.

1. **Name the index of every start point** with `USING INDEX SEEK`, even with literal values, and put a predicate on
   every property of that index or Neo4j refuses the hint.
   - nodes: `Node(graph_id, natural_key)`, `Node(graph_id, type, retired)`, `Node(graph_id, status, retired)`,
     `Node(graph_id, retired)`, `Node(anchor_ref, retired)`, the same with `id` last for a keyset;
   - links, on the relationship type of the class (`CONCERNS`, `CONTAINS`, `DEPENDS_ON`, `DERIVES_FROM`, `IMPLEMENTS`,
     `SAME_AS`): `(graph_id, retired)`, `(graph_id, link_type, retired)`, `(graph_id, status, retired)`,
     `(cross_graph_source)`, `(cross_graph_target)`.

   ```
   MATCH (m:Node) USING INDEX SEEK m:Node(graph_id, type, retired)
   WHERE m.graph_id = $graph AND m.type = 'method' AND m.retired = false
   ```

2. **Filter what you reach by expansion with `NOT x.retired`**, never `x.retired = false`: an index solves the
   equality, so the planner may start from a scan of it and join (refused); nothing solves `NOT x.retired`, so it
   expands from the node already found. Keep `retired = false` on the start node: its index needs the equality.

If the refused leaf is still a scan of the far end of an expansion (often an undirected pattern), expand inside a
pattern comprehension, which is always planned from the node already found. Its pattern starts from a **variable**:
`[(c)-[u]->(t) WHERE NOT u.retired AND NOT t.retired | [u, t]]` after `WITH ce[1] AS c`, never `[(ce[1])-[u]->(t) | t]`
(it passes validation and review, then `run_view` cannot plan it).

```
MATCH (e:Node) USING INDEX SEEK e:Node(graph_id, retired)
WHERE e.graph_id = $graph AND e.retired = false
UNWIND [(e)-[l]-(c) WHERE NOT l.retired AND NOT c.retired | [l, c]] AS lc
WITH e, lc[0] AS l, lc[1] AS c
```

A view may pass the day it is written and be refused later: apply both rules even when the first run passes.

## Bounds

- Bound every hop with `LIMIT`. Never an unbounded variable-length pattern (`[:DEPENDS_ON*]`): it lists every path.
- Climbing calls: a bounded shortest path, one per start, then `LIMIT` on what it keeps, as `view:code_reach_up` does:
  `MATCH p = ANY SHORTEST (k:Node)(()-[r:DEPENDS_ON WHERE r.link_type = 'calls' AND r.retired = false]->()){1,6}(t)`.
  Breadth-first, each node visited once; a method called from everywhere can still reach 10 s.
- A fixed short containment filtered on its link types (`[:CONTAINS*1..2]`) is accepted.

## What each presentation returns

`forms.md` says which one to use. `table`: named columns, or the columns of a form. `diagram` (`view@1.1.0`): rows `source`,
`target`, `label`, `count`, `kind`, one per link between applications and one per application shown alone (`target` null).
`paths`, `map`: nodes and relationships, 200 nodes at most. `bpmn`: a column `process_id`.

## What a view can show, by what is loaded

Read the graphs and versions of the hub (`list_graphs`, `get_graph`), then pick from the rows whose graphs are there.

| Loaded | A view can show |
|---|---|
| `technical` | files, classes, methods, calls (`DEPENDS_ON`, `link_type` `calls`); per part of a shared repository with `application` and `library` (`technical` 1.2.0); external dependencies as gaps |
| `web_ui` | screens (`template`), URLs (`entry_point`), what a screen submits or calls; gateway routes and `routes_to` (1.4.0); HTTP calls between applications (`calls_remote`, 1.3.0 and later) |
| `data_access`, `database` | which code reads or writes which table or column; tables reached without DDL as gaps; repositories of Spring Data (`data_access` 1.4.0) |
| `transaction_engine` | services, steps, checks, actions of a configured engine, and the code they run |
| `batch` | start points outside HTTP (schedules, message consumers, commands, mains) and the queues between applications |
| `landscape` | the parts of a platform, their paths and technologies, the libraries they use, `talks_to` written by an agent |
| `functional`, `process` | rules, requirements, steps of a journey, and what realises them in the code |
| `workshop` | sessions, questions, answers, open notes |
| `chain` | the chain from a screen or route through queues and jobs to the data |

A row whose graphs are absent is a source to load (`kanopai-install`, `kanopai-read`), not a view to write.

# KanopAI read layer

The read layer is the second, unbounded level of access to KanopAI (VISION 11.2): direct Cypher on the Neo4j database that holds the hub, for consumers whose needs the bounded MCP operations do not cover (a cartography project, a frontend, a specialised tool). It exposes the whole logical model: graphs, elements, links, anchors and the full meta-ontology. In the MVP **the physical schema is the logical model**, so this document is both.

The bounded MCP is built on the read layer, not next to it: every MCP read runs on the same `kanopai_reader` account, in READ access mode, against the schema described here.

## Read-only by convention

**The read layer is read-only by contract, not by enforcement. Any write through it is a breach: everything that enters KanopAI goes through a submission, and the next apply may overwrite what was written outside one.**

Neo4j Community has no role-based access control: every user, `kanopai_reader` included, can write, delete and drop constraints. Two mitigations exist: the MCP reads use the reader account in READ access mode, and `kanopai doctor` reports elements whose `updated_in_submission` (or `origin_submission`) is not an applied `Submission`, elements without `evidence_ids`, and any label or relationship type outside this schema. The exit criterion is a read-only Bolt proxy (or Enterprise RBAC) before a hub is shared beyond the delivery team.

## Connecting

| What | Value (dev compose) |
|---|---|
| Bolt | `bolt://localhost:7687` |
| Neo4j Browser | `http://localhost:7474` |
| User | `kanopai_reader` |
| Password | the value of `KANOPAI_READER_PASSWORD` (dev default `kanopai-dev-reader`) |
| Database | the default database (`neo4j`); Community has one user database |

Open sessions in READ access mode (`session({ defaultAccessMode: neo4j.session.READ })` in the JavaScript driver, `:use neo4j` then read queries in Neo4j Browser).

## Rules for queries

1. **Filter `retired = false` unless you want tombstones.** A removed element is never deleted: it is marked `retired = true` and kept, so that links of other graphs that pointed to it survive as `orphaned`. Every active element carries `retired = false` explicitly, which lets composite indexes serve the filter.
2. **Start from a graph id, an anchor or an element id.** The partition of VISION 4.5 is enforced by the MCP and only advisory here, but a query that does not start from `graph_id`, `anchor_ref`, an `id` or a cross-graph property scans the whole hub (millions of nodes for the technical graphs alone). Put a predicate on **every** property of a composite index you want to use (see Indexes): a predicate on `graph_id` alone falls back to a label scan.
3. **Never use unbounded variable-length patterns** (`[:DEPENDS_ON*]`) on technical graphs: hub symbols have tens of thousands of incoming links. Traverse hop by hop with a `LIMIT`, as the MCP `traverse` does.
4. **`_`-prefixed labels and properties are internal and unstable.** They may change without notice: do not depend on them.
5. **The stable public schema** is the labels `Graph`, `Node`, `Anchor`, `Evidence`, `Event`, `Submission`, the ten relationship types below, and the properties documented in this file. Ontology attributes (any other property of a `Node` or a relationship) are documented by their ontology in `catalog/<ontology>/<version>.yaml` and by the MCP operation `get_ontology`.
6. Derived fields (`status`, `confidence`, `link_state`, ...) are written by the kernel only. Read them; never recompute them differently in a consumer.

## Labels

| Label | What it is |
|---|---|
| `Graph` | A graph (VISION 4.1): the unit of production, submission and replacement. It holds no relationship; its elements carry its id in `graph_id`. |
| `Node` | A node (VISION 4.2) of some graph: a symbol, a rule, a decision, a term. `type` is the ontology node type. |
| `Anchor` | An extra label on the nodes of graph `anchors` (VISION 4.4): the pivot objects shared by every team. Their `natural_key` is the anchor id, for example `application:pilot`. |
| `Evidence` | One piece of evidence (VISION 6.2). Elements reference evidence through `evidence_ids`; evidence accumulates and is never overwritten. |
| `Event` | One dated, motivated change of an existing element (VISION 6.5), or a notification. Creation emits no event: the creation record is the element's origin. |
| `Submission` | A submission (VISION 5.2) and its structural graph diff. |
| `_Hub` | Internal: the hub sequence. |

## Relationship types: the ten relation classes

Every link of every ontology is a relationship whose type is its **relation class** (VISION 6.6); the ontology's own link type is the property `link_type`. Direction is source to target. A relationship always joins two `Node`; a link never targets a link. There is no other relationship type in the database.

| Relationship type | Class | Definition |
|---|---|---|
| `CONTAINS` | `contains` | A is composed of B |
| `PRECEDES` | `precedes` | A comes before B |
| `DEPENDS_ON` | `depends_on` | A does not work without B |
| `IMPLEMENTS` | `implements` | A realises B |
| `CONCERNS` | `concerns` | A talks about B without changing it |
| `DECIDES` | `decides` | A settles the fate of B |
| `CONTRADICTS` | `contradicts` | A and B cannot both be true |
| `SAME_AS` | `same_as` | A and B designate one object |
| `DERIVES_FROM` | `derives_from` | A is a version or a transformation of B |
| `DENOTES` | `denotes` | A is a name for B |

## Element properties (`Node` and relationships)

Identical on `Node` and on relationships unless marked. All are written by the kernel; producers set ontology attributes, which are stored as top-level properties next to these and never use these names.

| Property | Type | Meaning |
|---|---|---|
| `id` | string | Kernel id. Nodes `n-<24 hex>`; links `l-<class>-<24 hex>`. Deterministic: a hash of the graph id and the natural key (and the class for links). |
| `graph_id` | string | The graph the element belongs to (partition key). |
| `natural_key` | string | The producer's key, unique per graph and kind. |
| `type` | string | Nodes only: the ontology node type. |
| `link_type` | string | Links only: the ontology link type. |
| `ontology`, `ontology_version` | string | The ontology of the graph when the element was written. |
| `label` | string | Display label: the item's label, else its label attribute, else the natural key. |
| `label_key` | string or absent | Normalized label (NFKC, lower case, trimmed, single spaces), only on node types with duplicate checking. |
| `anchor_ref` | string or absent | Nodes only: the anchor id this node is attached to. Nodes without it inherit the anchors of the graph's `scope`. |
| `anchor_type` | string | Anchor nodes only: the anchor type (`application`, `repository`, `external_system`, `project`, `workshop`, `team`). |
| `confidence` | `hypothesis`, `asserted`, `confirmed` | Derived level (VISION 6.3). |
| `status` | `gap`, `refuted`, `contradiction`, `to_confirm`, `asserted`, `hypothesis` | Derived status (VISION 6.4). `refuted`: contradicted and settled by a human arbitration, the claim is false for this revision. |
| `support_family` | evidence family or absent | The strongest effective supporting evidence family: what explains the level. |
| `contradicted` | boolean | Non-overruled contrary evidence, or endpoint of an active non-overruled `CONTRADICTS` link. |
| `contrary_evidence` | boolean | At least one non-overruled evidence with polarity `contradicts`. |
| `fragile` | boolean | Nodes: endpoint of an active link of its own graph whose `link_state` is not `intact`. |
| `partial_floor` | boolean | Relies on a graph whose coverage is `partial`; caps the level at `asserted`. |
| `was_confirmed` | boolean | Has been `confirmed` at least once; never cleared. |
| `realized_by` | string or absent | Nodes only: `<graph>::<natural key>` of the element whose active `IMPLEMENTS` link lifts this node to `asserted` (DESIGN.md 4.3, realisation); absent when nothing realises it. |
| `realized_link_level` | `hypothesis`, `asserted`, `confirmed` or absent | Nodes only, with `realized_by`: the best level among the realising links. `hypothesis` means every realising link is an agent's guess: the explanation says `level_basis: realized_unverified` and `list_pending_decisions` lists the node as a realisation to verify (DESIGN.md 4.3). The MCP's `find_elements` takes `level_basis` (`realized` or `realized_unverified`) as this predicate: `realized_unverified` is `coalesce(n.realized_by, "") <> "" AND n.realized_link_level = "hypothesis"`, the class the queue unfolds (DECISIONS 25.7). |
| `agent_verdict`, `agent_verdict_note` | `unresolvable` or `resolved`, string; absent without a verdict | The newest verdict of a second agentic pass on the element and its reason; cleared when the element changes or a later supporting evidence arrives. Agent work with a verdict leaves `list_pending_decisions` (every `agent_resolvable` item is agent work, DECISIONS 25.10); a question, a governance decision or a human item stays, with its verdict; an element of a process, functional or initiative graph whose verdict is `unresolvable` comes back as a question for a person, its reason the note. `list_gaps` and `find_elements` take `verdict` (`none`, `unresolvable`, `resolved`, `any`) as an equality on this property: `none` is `coalesce(agent_verdict, "") = ""`, and each element view carries `verdict {verdict, note, at, by}`. |
| `agent_verdict_at`, `agent_verdict_by` | string or absent | When the verdict was applied, and the tool principal that deposited it. |
| `arbitrated` | `true` or absent | A human arbitration settles the element (DESIGN.md 4.6). |
| `arbitrated_by`, `arbitrated_at` | string or absent | The principal who deposited the arbitrating human evidence, and when. |
| `arbitration_evidence_id`, `arbitration_polarity` | string or absent | The arbitrating `Evidence` id and its polarity: `contradicts` (status `refuted`) or `supports` (the claim holds). |
| `declared_gap` | boolean | The producer declared this element a gap (VISION 3.2). |
| `gap_reason`, `gap_detail` | string or absent | Why it is a gap: `unresolved_target`, `external_dependency`, `missing_source`, `unsupported_format`, `parse_failure`, `ambiguity`, `unresolved_anchor`, `below_threshold`, `other`; and a free detail. |
| `link_state` | `intact`, `derived`, `orphaned` | Links only: the worst of `source_state` and `target_state`. |
| `source_state`, `target_state` | `intact`, `derived`, `orphaned` | Links only: the state of each endpoint after replacements of other graphs. |
| `source_state_cause`, `target_state_cause` | string | Why: `created`, `reaffirmed`, `removed`, `form_changed`, `derivation_declared`, `fallback_key_match`, `revived`, `code_changed` (the body of the code at that end changed under the same key: "to review", not a break). |
| `link_state_since`, `link_state_since_version` | string, integer, or absent | The submission, and the replaced graph's version after it, since which the link is not intact (written when its `link_state` changes; a link already derived by `code_changed` keeps its first one). Absent on an intact link and on links flagged before this property existed. The MCP element views (`get_element`, `find_elements`, `traverse`) show them as `state_since {submission_id, graph_version}`, and the causes of the ends that are not intact as `state_causes {source?, target?}`. |
| `source_derived_to`, `target_derived_to` | string or absent | Id of the likely successor of a retired endpoint. Information for the link's owner: the link is never re-pointed. |
| `cross_graph_source`, `cross_graph_target` | string or absent | Links only: the endpoint's graph id when it differs from the link's graph. Indexed: the way to find cross-graph links. |
| `overruled` | boolean | `CONTRADICTS` links only: an arbitration settled the contradiction. |
| `evidence_ids` | string list | Ids of the `Evidence` nodes of the element. Accumulated, never shrunk. |
| `previous_keys` | string list or absent | Nodes only: natural keys before a rename declared by the producer. |
| `origin_submission` | string | Submission that created the element. |
| `origin_principal`, `origin_team`, `origin_person`, `origin_tool`, `origin_tool_version` | string | Who created it (VISION 6.1): the authenticated principal, its team, the person it acted for, the tool (the principal itself when it is a tool, absent otherwise) and the version that tool declared. |
| `origin_graph_version` | integer | Graph version the element was created in. |
| `origin_imported_from`, `origin_imported_by` | string or absent | Set when the element entered through an import from another instance. |
| `created_at` | string | ISO 8601 creation time. |
| `updated_in_submission`, `updated_by`, `updated_at` | string | Last change: submission, principal, ISO 8601 time. |
| `retired`, `retired_in_submission`, `retired_at` | boolean, string, string | Tombstone: removed by that submission at that time. |
| `retired_cause` | string | Why a tombstone was retired: `replace_scope` (the replace did not re-submit it: the reader no longer reads it), `removed` (a principal's explicit remove), `endpoint_removed` (it followed an endpoint that was retired). Absent on older tombstones. |
| `_content_hash`, `_form_hash` | string | Internal: change and form detection. Any other `_`-prefixed property is internal too. |

## `Graph`

| Property | Meaning |
|---|---|
| `id` | Graph id, for example `technical/pilot`, `anchors`, `governance`. |
| `name` | Display name. |
| `ontology`, `ontology_version` | Declared ontology and version. |
| `owner` | Team id (or `role:steward`) that answers for the graph and reviews submissions to it. |
| `contributors` | Principals that wrote to it. |
| `scope` | Anchor ids the graph covers; `[]` is a global scope. |
| `perimeter_covers`, `perimeter_excludes`, `perimeter_depth` | Declared perimeter. |
| `perimeter_by` | Principal whose submission declared the perimeter; absent on a graph from before it was recorded. `get_graph` and `list_graphs` show it as `perimeter.declared_by`. |
| `coverage` | `complete` or `partial`. |
| `version`, `version_at` | Incremented at every applied submission, and its time. |
| `created_at`, `created_in_submission` | Creation. |
| `state`, `applying_submission` | `active`, or `applying` while a submission is applied (apply is not atomic for readers: a graph in `applying` may be half-written). |
| `last_replace_submission`, `last_replace_at` | Latest applied replace submission. |
| `node_count`, `link_count` | Active element counts. |
| `counts_json` | JSON of the counts by status, type, class and gap reason, recomputed at every apply; `unresolvable` and `resolved` count the elements whose verdict is that one, by status and gap reason (a lot of `list_pending_decisions` leaves both out and says how many in `lot.judged`; the verdict filter of `list_gaps` and `find_elements` lists them). The triage of `list_pending_decisions` is not stored: it is computed at read time from the graph's ontology, a lot's status and gap reason and an element's status (`counts.by_triage`, five classes since DECISIONS 25.7: the `unresolved_target` gaps of a `technical` or `data_access` graph and the hypotheses of a code graph are `reader_to_improve`, a reading rule to add, not agent work). |

## `Evidence`

| Property | Meaning |
|---|---|
| `id` | Evidence id `e-<24 hex>`. |
| `graph_id` | Graph of the submission that deposited it. |
| `family`, `declared_family` | Effective family after verification (VISION 6.2) and the family the producer declared. |
| `polarity` | `supports` or `contradicts`. |
| `target_kind`, `target_ref` | `element` or `uri`, and the canonical JSON of the declared target. |
| `target_element_id`, `target_uri`, `section` | The targeted element id (stored even when unresolved), or the URI and section. |
| `citation`, `note` | A citation (for example `src/X.cpp:120`: a citation, never identity) and a note. |
| `resolution` | `resolved`, `unresolved` or `not_applicable`. |
| `overrules`, `overruled_by` | Evidence ids this one overrules (honoured for effective `human` evidence), and the one that overruled it. |
| `verdict`, `verdict_note` | The verdict of a second agentic pass this evidence carried (`unresolvable` or `resolved`) and its reason; absent otherwise. |
| `shared`, `holder_id`, `holder_kind` | Shared run evidence cited by many elements, or inline evidence with exactly one holder. |
| `submission_id`, `principal`, `team`, `created_at` | Origin of the evidence. |

## `Event`

| Property | Meaning |
|---|---|
| `id` | Event id `v-<24 hex>`. |
| `element_id`, `element_kind`, `graph_id` | The element that changed. |
| `submission_id`, `principal`, `at` | The change's submission, principal and ISO 8601 time. |
| `kind`, `reason` | `updated`, `status_changed`, `level_changed`, `link_state_changed`, `retired`, `revived`, `evidence_added`, `evidence_reresolved`, `notification`; and a fixed reason code, or the message of a notification. |
| `from_status`, `to_status`, `from_confidence`, `to_confidence`, `from_link_state`, `to_link_state`, `derived_to` | Before and after values of the derived fields. |
| `before_json`, `after_json` | JSON of the changed non-volatile attributes, before and after. |
| `audience`, `topic` | Notifications only: the principal, team or `role:<role>` notified (graphs `anchors` and `governance` are owned by `role:steward`) and the topic (`auto_approved`, `review_requested`, `applied`, `rejected`, `impacted_by`, `reinstructed`). The message is in `reason`. |

## `Submission`

| Property | Meaning |
|---|---|
| `id`, `graph_id`, `status`, `title` | Submission id (sortable by time), target graph, lifecycle status, title. |
| `principal`, `principal_kind`, `team`, `on_behalf_of_person`, `on_behalf_of_team` | Who submitted, for whom. |
| `tool`, `tool_version`, `tool_run_id` | The producing tool. |
| `ontology`, `ontology_version` | Ontology declared by the submission. |
| `replace_mode`, `replace_scope` | `graph`, `anchors` or `none`, and the anchors replaced. |
| `creates_graph`, `expected_base_version`, `base_version`, `imported_from` | Graph creation, optimistic concurrency, import origin. |
| `keep_contributions` | The replace kept the active elements other principals posted in the graph (header field, with a replace only). |
| `created_at`, `closed_at`, `instructed_at`, `instructed_at_seq`, `applied_at` | Lifecycle times and the hub sequence the instruction saw. |
| `review_required`, `review_reasons`, `review_mode`, `decided_by`, `decided_at`, `decision_comment`, `approved_diff_hash` | Review. |
| `graph_version_after` | Graph version produced by the apply. |
| `item_count`, `error_count`, `warning_count` | Sizes of the staged delta and of its validation feedback. |
| `impacted_graphs`, `shared_evidence_ids` | Other graphs impacted, and the shared evidence of the submission. |
| `diff_json`, `diff_hash` | The structural graph diff (JSON) and its hash. |
| `reinstructed_count`, `apply_step`, `apply_offset`, `failure` | Re-instruction count, apply progress for resume, failure message. |

## `_Hub` (internal)

`id` (`hub`) and `seq`, the hub sequence incremented at every apply.

## Indexes

Queries that hit these indexes stay fast at hub scale. A composite index is used only with a predicate on every one of its properties.

- Unique: `Graph.id`, `Node.id`, `(Node.graph_id, Node.natural_key)`, `Evidence.id`, `Event.id`, `Submission.id`, and `id` of every relationship type.
- `Node`: `(graph_id, retired)`, `(graph_id, type, retired)`, `(graph_id, status, retired)`, `(anchor_ref, retired)`, the same four ending with `id` (for pages by id: `WHERE n.graph_id = $g AND n.retired = false AND n.id > $after ... ORDER BY n.graph_id, n.retired, n.id LIMIT 100` reads only the page), `label_key`, a text index on `label`, and the fulltext index `node_scoped_search` on `label`, `natural_key`, `graph_id` and `anchor_ref` (restrict a search to a partition in the Lucene query, for example `label:(pilot*) AND graph_id:"technical/pilot"`, rather than filtering the whole hub's hits). `Anchor`: the fulltext index `anchor_search` on `label` and `natural_key`.
- Every relationship type: `(graph_id, retired)`, `(graph_id, link_type, retired)`, `(graph_id, status, retired)`, the same three ending with `id`, `cross_graph_source`, `cross_graph_target`.
- `Evidence`: `target_element_id`, `holder_id`. `Event`: `(element_id, at)`, `(audience, at)`, `submission_id`. `Submission`: `(graph_id, status)`, `status`.

## Example queries

These queries are run by the read-layer integration tests; `$id` is an element id.

```cypher
// 1. What, in other graphs, depends on something of pilot's technical graph (index-bounded: cross-graph links only)
MATCH (s:Node)-[r:DEPENDS_ON]->(t:Node)
WHERE r.cross_graph_target = 'technical/pilot' AND r.retired = false
RETURN r.graph_id AS from_graph, r.link_type, r.status, r.link_state, s.label AS from, t.label AS to
LIMIT 100;

// 2. Gap work list of pilot by type and reason
MATCH (n:Node) WHERE n.graph_id = 'technical/pilot' AND n.status = 'gap' AND n.retired = false
RETURN n.type AS type, n.gap_reason AS reason, count(*) AS n ORDER BY n DESC;

// 3. The names pilot uses but does not declare, most referenced first
MATCH (n:Node) WHERE n.graph_id = 'technical/pilot' AND n.type = 'unresolved_reference' AND n.retired = false
RETURN n.reference_name, n.gap_reason, n.occurrences, n.referencing_symbols ORDER BY n.occurrences DESC LIMIT 20;

// 4. Evidence, origin and history of one element
MATCH (n:Node {id: $id})
OPTIONAL MATCH (e:Evidence) WHERE e.id IN n.evidence_ids
WITH n, collect(e {.family, .declared_family, .polarity, .target_ref, .resolution, .overruled_by}) AS evidence
OPTIONAL MATCH (ev:Event {element_id: n.id})
WITH n, evidence, ev ORDER BY ev.at
RETURN n {.id, .label, .status, .confidence, .origin_principal, .origin_tool, .origin_tool_version, .created_at}, evidence,
       collect(ev {.at, .kind, .from_status, .to_status, .reason}) AS history;

// 5. The catalog, as part of the governance graph
MATCH (o:Node) WHERE o.graph_id = 'governance' AND o.type = 'ontology_release' AND o.retired = false
RETURN o.ref, o.release_status, o.sha256 ORDER BY o.ref;
```

## Stored views

A **view** is a query of this layer kept in the hub: a node of the global graph `views` (ontology `view@1.1.0`; `view@1.0.0` for a graph written before it), with
a name, a description, its read-only Cypher, its parameters declared `"name:type"` (`string`, `integer`, `boolean`,
`anchor`, `graph`; `"name:type?"` optional), a presentation (`table`, `paths`, `map`, `diagram`, `bpmn`), a scope (`anchor`,
`graph`, `hub`) and a language. Every submission to `views` is reviewed by a person (`always_review`), so a view runs
only after a human read it; before that, `run_view {draft}` lets a key that may propose try it, storing nothing. The MCP operation `run_view` runs it on the `kanopai_reader` account in READ access mode,
in one read transaction with a 10 second timeout and at most 1,000 rows per page; node and relationship values come
back as element references.

A view follows the rules above, and `run_view` checks two of them on the **plan** Neo4j gives for `EXPLAIN`, not on
the text:

- **Read-only**: a plan with a writing operator (`Create`, `Merge`, `Delete`, `Set...`, `Remove...`, `Foreach`,
  `CALL { } IN TRANSACTIONS`, schema and administration commands), `LoadCSV` or a procedure call is refused.
- **Partition start** (rule 2): every leaf of the plan must be an id seek, the `Argument` of a subquery, an index
  seek with an equality (or `IN`) on `graph_id`, `anchor_ref`, `id` (or another `*_id` key, or a `cross_graph_*`
  property), or a seek or scan of the `Graph` label alone. `AllNodesScan`, a label scan of `Node` (even under a
  filter on `graph_id`), every index scan, a range or prefix seek (`graph_id STARTS WITH ''`, `id > ''`) and a nested
  plan are refused. Put a predicate on every property of the composite index you start from, so
  that the planner seeks it; `USING INDEX SEEK` names it when the values are parameters.

The plan comes from the statistics of the database, so a text that leaves the planner free passes on one hub and is
refused on another, or later on the same one. Two rules fix it: name the index of every start point
(`USING INDEX SEEK a:Node(graph_id, natural_key)`), and filter every link or node reached by expansion with
`NOT x.retired` instead of `x.retired = false` (an index can solve the second, so the planner may start from an index
scan and join; none solves the first). Apply them even when the first run passes. Examples and the indexes a view may
name are in the skill `kanopai-view`.

A `CALL { }` subquery (with `UNION ALL` inside it, each branch opening with the importing `WITH`) is a plain read and
passes; the call of a procedure does not. Relationship indexes are partition starts like node indexes: a
`USING INDEX SEEK r:DEPENDS_ON(cross_graph_source)` with `IN` on the graph ids of an application is how the platform
views find the links between applications without reading a graph.

The presentation `diagram` (`view@1.1.0`) is a `table` that the frontend draws as a graph: the columns are `source`,
`target`, `label`, `count`, `kind`. An edge row names its two ends in `source` and `target`, what the edge is in `label`,
how many links it sums up in `count` and their relation class in `kind`; a node row has a null `target`, its display name
in `label`, the elements it holds in `count` and what it is in `kind` (`application`, or the ontology of a layer). Node
rows come first. `run_view` returns no `elements` for it: the things drawn are computed by the query, not elements of the
hub.

Parameters are bound as `$name`: never build the text from values. The seed views, in English, are in
`compose/config/seed-views.ndjson`:

| Key | Presentation | Parameters | What it reads |
|---|---|---|---|
| `view:process_bpmn` | `bpmn` | `graph:graph` | the `process` nodes of a process graph (seek `Node(graph_id, type, retired)`), their process ids |
| `view:task_code_paths` | `paths` | `graph:graph`, `task:string?` | what realises each task: tasks (same seek, 100 at most), their incoming `IMPLEMENTS` links of the process graph of type `ui_realizes` (screens and URLs), `engine_realizes` (services) and `implemented_by` (code), 500 at most, and from each realiser the `DEPENDS_ON` links of a `data_access` graph to tables, views and materialized views; columns `task`, `realised_by` (the link), `realiser`, `access` (the link), `data`; a task, or a realiser, without a next step still shows with null columns |
| `view:tables_without_ddl` | `table` | `application:anchor` | the `data_access` and `database` graphs scoped on the application (`Graph.id` range), their gap nodes (seek `Node(graph_id, status, retired)`) that stand for a table: `unresolved_object` (relation or unknown), `undefined_object`, or a table declared gap; with the number of code elements that access each one |
| `view:initiative_impact_perimeter` | `map` | `graph:graph`, `impact:string` | one impact of an initiative graph (seek of the unique `Node(graph_id, natural_key)`), its `CONCERNS` links of type `impact_on` and their targets (50 at most), and one hop of `CONTAINS`, `DEPENDS_ON` and `IMPLEMENTS` around each target, both ways (200 rows) |
| `view:initiative_impacts` | `table` | `graph:graph` | the impacts of an initiative graph (seek `Node(graph_id, type, retired)`) with their derived status and confidence, the needs they serve (`IMPLEMENTS`, `serves`), the number of elements they change, five of them, and how many of those links are gaps |
| `view:initiative_anchoring` | `table` | `graph:graph` | the anchoring points of an initiative graph (seek `Node(graph_id, type, retired)`) with the target step (`CONCERNS`, `concerns_step`), the legacy elements (`anchors_on`, five at most, and how many links are gaps), the equivalents of the target side (`equivalent_to`, same), coverage, scenario, derived status and confidence |
| `view:initiative_epics` | `table` | `graph:graph` | the epics of an initiative graph (same seek) with their target steps (`CONTAINS`, `groups`) and one row per user story (`CONTAINS`, `breaks_down`): kind, change kind, complexity, derived status |
| `view:datum_whereabouts` | `table` | `application:anchor`, `datum:string` | the database graphs scoped on the application (`Graph.id` range), the node `table:`, `view:`, `materialized_view:` or `column:` + datum (unique `Node(graph_id, natural_key)` with `IN`), every `DEPENDS_ON` link that reaches it from any graph (500 users), and what each user implements or runs (`IMPLEMENTS`, `runs_transaction`) |
| `view:process_target_coverage` | `table` | `graph:graph`, `process:string` | the tasks, gateways and events of a target process (seek `Node(graph_id, type, retired)` with `type IN`), the as-is node each derives from (`DERIVES_FROM`, `derives_from`), the elements that realize both (incoming `IMPLEMENTS`), and a coverage: new, unrealized, kept, changed |
| `view:perimeter_resources` | `table` | `application:anchor`, `prefixes:string` | the technical, web_ui, transaction_engine and data_access graphs scoped on the application, their files, templates, beans, descriptors and unindexed files (seek `Node(graph_id, type, retired)` with `graph_id IN` and `type IN`) whose `path` (or `declared_in`) starts with one of the comma-separated prefixes |
| `view:rule_perimeter` | `table` | `application:anchor`, `rule:string` | the rule (a `functional/business_rule`, a `transaction_engine/check` or a `process/task`, by its natural key, looked up with the unique `Node(graph_id, natural_key)` index and `graph_id IN gids` among the functional, process, web_ui, transaction_engine, data_access, technical and database graphs scoped on the application), then two hops in both directions (`IMPLEMENTS`, `DEPENDS_ON`, `CONTAINS`, `CONCERNS`, filtered on `link_type`: `realizes_rule`, `code_implements`, `uses_data`, `concerns`, `implemented_by`, `ui_realizes`, `engine_realizes`, `contains`, `has_step`, `has_check`, `depends_on`, `embedded_sql`, `row_mapping`, `calls_code`, `renders`, `navigates`, `submits_to`; method calls are not followed): one row per reached element with `hops`, `via`, `graph`, `type`, `key`, `label`, `status`, `confidence`, ordered by hops then graph (500 rows at most). **On a component of a platform** (DECISIONS 25.10), the hops also read the platform's `technical`, `data_access` and `database` graphs (the parent anchor by the unique key of the component's anchor and one incoming `application_contains`, 5 at most, then the `Graph.id` range filtered on its scope and the three ontologies): a task of the component reaches the platform's methods and the tables they access, as the layers of a component do (25.4); the rule is still looked up in the component's own graphs, the bounds are the same |
| `view:rule_map` | `map` | `application:anchor`, `rule:string` | the same neighbourhood as a bounded map: the rule, 60 elements at one hop and the elements at the second hop of those (200 rows), as the columns `rule`, `link`, `element`, `link_2`, `neighbour` that the frontend map and the Mermaid export read; on a component, the platform's code, data access and database graphs too, as for the perimeter |
| `view:system_map` | `diagram` | `application:anchor` | the platform and the applications it contains (anchors, one level, 50 at most; an application that contains nothing is one node), the `Graph.id` range filtered on the scope with `node_count` per application, then for each of six classes (`DEPENDS_ON`, `IMPLEMENTS`, `CONTAINS`, `CONCERNS`, `DERIVES_FROM`, `SAME_AS`) two seeks of the relationship index on `cross_graph_source` and on `cross_graph_target` with `IN` on the graph ids (a link whose two ends are in graphs of different applications is always cross-graph for at least one end), counted by pair of graphs and summed by pair of applications (`f.app <> t.app`): one node row per application, one edge row per ordered pair and class; at most 1,000 rows, in practice the applications squared times six |
| `view:application_layers` | `diagram` | `application:anchor` | the `web_ui`, `transaction_engine`, `data_access`, `database` and `technical` graphs scoped on the application or its sub-applications: one seek of `Node(graph_id, type, retired)` with `IN` for the eight layers `template`, `entry_point`, `transaction`, `step`, `check`, `method`, `table`, `column` (a node row per layer, `kind` its ontology), and three seeks of `Rel(graph_id, link_type, retired)` with `IN` for the link types that join them (`submits_to`, `calls_ajax`, `navigates`, `renders`, `calls_code`, `runs_transaction`, `embedded_sql`, `row_mapping`, `header_constant` under `DEPENDS_ON`; `code_implements` under `IMPLEMENTS`; `has_step`, `has_check`, `contains` under `CONTAINS`) counted by type of both ends and link type (an edge row per layer pair and link type); the technical graph is read for `method` nodes only. **A URL is joined to the service it runs**: a seek of the `entry_point` nodes whose `handler` is `service:<name>` or `service-multi:<name>` (the event of a controller request, `web_ui` 1.2.0), then the unique key `(graph_id, natural_key)` of `transaction:<name>` in the application's graphs (hint `USING INDEX SEEK`), one edge row `entry_point` to `transaction`, label `runs_service`, kind `depends_on`, counting the URLs: derived from the two keys, not a stored link. **On a component** (a platform's code and database belong to the platform, so its own graphs hold none): the methods that its links reach and that none of its own graphs holds, collected once (a `UNION` of the `code_implements` links of its graphs and the `calls_code` links of its templates, 5,000 methods at most), one node row `method` with their number, then, by an expansion from that list through the `data_access` graphs (`embedded_sql`, `row_mapping`, `header_constant`), one node row `table` and one edge row `method` to `table` per link type; on a platform the list is empty and these rows are absent; 200 rows at most. The frontend draws it as a stack, Écrans, URL, Services, Code, Tables, Colonnes, each layer a link to the graph page filtered on its type |
| `view:component_map` | `map` | `application:anchor` | the `web_ui`, `transaction_engine`, `data_access`, `process` and `functional` graphs scoped on the application or its sub-applications, one seek of `Rel(graph_id, retired)` per class (`DEPENDS_ON`, `IMPLEMENTS`, `CONTAINS`, `CONCERNS`) counting the degree of both ends of the active links whose ends are not gaps, the 200 most connected elements, then one expansion from them for the links among them (`r.graph_id IN gids AND b IN top`): columns `source`, `link`, `target` (1,000 rows, 200 nodes), an element with no link among the 200 shows alone with `link` and `target` null |
| `view:code_reach_up` | `table` | `application:anchor`, `element:string` | the `technical`, `web_ui`, `transaction_engine`, `process` and `functional` graphs scoped on the application or its sub-applications; the element by the unique `Node(graph_id, natural_key)` index (a code element, or a rule, check, step, screen or treatment through the code that implements it, `code_implements` or `implemented_by`); a class adds its methods, a method the one it overrides; then the callers by one bounded shortest path per start (`ANY SHORTEST` over `calls`, six calls, 2,000 callers at most), the entry points, routes, functional nodes and engine beans that code implements, the engine transactions that hold the beans (`has_step`, `has_check`, `has_action`, two levels), the templates that call the code (`calls_code`), the templates, code and remote callers that request the entry points (`submits_to`, `navigates`, `calls_ajax`, `calls_remote`) and the process tasks any of them realises: one row per element with `layer`, `hops`, `via`, `below` (1,000 rows) |
| `view:chain_coverage` | `table` | `application:anchor`, `prefixes:string?` | the `technical`, `web_ui`, `data_access`, `functional` and `process` graphs scoped on the application or its sub-applications, one seek of `Node(graph_id, type, retired)` per unit (templates, entry points, rules, tasks) or of `Rel(graph_id, link_type, retired)` for the data access links, each with one optional expansion: seven fixed rows `step`, `link`, `unit`, `counted`, `total`, `linked`, `missing`, `ratio`, `missing_examples` (screen to entry point, entry point called, entry point to code, entry point to data through `reaches_data`, code to table, rule to code, task realised); a link to a gap never counts |
| `view:rules_coverage` | `table` | `application:anchor`, `prefixes:string?` | the same graphs and seeks: rules without `code_implements`, methods that realise a task (`implemented_by`) and implement no rule, and entry points, templates and transactions that belong to no journey (directly or one hop through the code, the entry point or the bean): one row per element with `finding`, `count` (before the cut), `path`, `journeys`; 400 per finding |
| `view:entry_point_chain` | `table` | `application:anchor`, `element:string?` | the `web_ui` graphs scoped on the application or its sub-applications, their entry points (seek `Node(graph_id, type, retired)`, 500 at most) or the one entry point or template named, its requests (`submits_to`, `calls_ajax`, `navigates`), and the derived `reaches_data` links of the `chain` graphs from each entry point: `screen`, `request`, `entry_point`, `reaches`, `data`, `hops`, `operations`, `path`, and `break` (`no_code`, `no_data`) for an entry point without `reaches_data` (1,000 rows) |
| `view:table_writers` | `table` | `application:anchor`, `table:string` | the `database` graphs scoped on the application or its sub-applications, the table, view or materialized view by the unique `Node(graph_id, natural_key)` index, the incoming `reaches_data` links from any application, and the screens that request each entry point (20 at most): `data`, `entry_point`, `reaches`, `operations`, `writes` (an operation other than select, lock, nextval), `hops`, `remote_hops`, `screens`, `total` and `total_writers` (the same on every row: fewer rows than `total` means a cut list), writers first (5,000 rows) |
| `view:to_review` | `table` | `graph:graph` | a `functional` or `process` graph by the `Node(graph_id, retired)` index, then the active links of its active elements whose end on the code is `derived` with cause `code_changed` (the code's body changed under the same key): `element`, `element_type`, `element_label`, `element_status`, `link`, `code`, `code_key`, `citation` (`<file_path>:<start_line>`, the path alone for a file), `since_submission`, `since_version` (`link_state_since`, `link_state_since_version`), oldest change first (500 rows) |

How an agent writes a new view from the elements a person points at: `skills/kanopai-view/SKILL.md`.

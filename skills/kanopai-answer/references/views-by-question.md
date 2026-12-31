# Views by question: parameters, rows, traps

Open this when you run a seed view and must read its rows. Parameters are the view's declared ones, passed in
`parameters` of `run_view`; `application` is an anchor id (`application:<app>`; on a shared repository, the platform).
The view's own `description` (`get_element {ref: {key: "view:<slug>", graph: "views"}}`) is the reference when it differs from this page.

## Around a rule: `view:rule_perimeter`, `view:rule_map`

`{application, rule}`; `rule` is the natural key of a `business_rule`, a `transaction_engine` check or step, or a
`process` task. The elements at one and two hops, both directions, along `realizes_rule`, `code_implements`,
`uses_data`, `concerns`, `implemented_by`, `ui_realizes`, `engine_realizes`, `contains`, `has_step`, `has_check`,
`embedded_sql`, `row_mapping`, `calls_code`, `renders`, `navigates`, `submits_to`. Never method calls. Rows: `hops`,
`via`, `graph`, `type`, `key`, `label`, `status`, `confidence`; 500 rows. `rule_map` is the same neighbourhood as a map
(the rule, 60 elements at one hop, 200 rows): only the map says which element is linked to which.

**To change or only reached** is decided by the row, not by judgement:
- *to change*: hop 1 via `realizes_rule`, `code_implements`, `implemented_by`, `ui_realizes`, `engine_realizes`,
  `uses_data`; hop 2 via `code_implements`, `implemented_by`, `ui_realizes`, `engine_realizes` (the same rule seen from
  another graph);
- *only reached* (to retest, not to modify): every other row, and every row of `view:code_reach_up` above its hop 1;
- `concerns` rows are the sources (requirements), not elements to change;
- a column at hop 1 is where the rule reads, not necessarily what changes: say "to check" on the line.

`code_implements` is stored from the code to the functional node. An engine check is reached through the class that
implements it, then the check at the next hop.

## What reaches the code: `view:code_reach_up`

`{application, element}`; `element` is a method, function or class, or a rule, check, step, screen or treatment (then
through the code that implements it). Climbs the calls by the shortest path (six calls, 2,000 callers), then the entry
points, routes, templates, remote callers (`calls_remote`), engine beans and transactions, other rules of the same code,
and the process tasks any of them realises. Rows: `layer` (`task`, `functional`, `screen`, `entry_point`, `engine`,
`code`), `hops`, `via`, `graph`, `type`, `key`, `label`, `status`, `below` (one step down); 1,000 rows, tasks first.

- It stops **without a warning** at a call made by name (a service engine dispatching on a name, a message bus,
  reflection) and at unresolved calls. No reader writes those links, but an agent may have: `agent` among the
  `contributors` of the `technical` graph (`get_graph`) says to look at the rows before announcing the limit. Search the name in the code, run the view again from the callers found, and mark
  those rows "found in the code, not from the hub".
- From an engine transaction it climbs one hop (the code that runs it): run it again from that code.
- A call through an interface is followed when the reader wrote the `overrides` link.
- A utility method reaches half the application: when the code layer fills the 1,000 rows, ask for a narrower start.
- A caller with no screen, entry point or start point above it is a batch, an API or dead code: list it apart, ask.
- A rule with no screen or journey link: its screens and steps come from this view alone; write them as reached
  through the code, never as applying the rule, and the expected effects "to specify".

**A test list that worked** (from the rows, never invented): by screen (the action that reaches the rule, one case it
accepts, one it refuses), by entry point (the request to replay; "unchanged" for a regression), by engine transaction
(data that makes each check pass and fail; the check's message is the expected result), rules that share a column
(their regression), not testable yet (each gap that stops a test). Expected effect in the words of the requirement with
its section, else "to specify"; data from the columns read, never a real person's data. Say how many rows came from the
functional graph and how many only through the code.

## From the click to the data: `view:entry_point_chain`, `view:table_writers`

These read the derived `reaches_data` links of `chain/<app>`, written by a program (`kanopai producer elevation chain
run`: free, minutes, no tokens; it replaces the chain graph). First check it is fresh: `get_graph` on `chain/<app>`
against the last re-read of `technical`, `web_ui`, `data_access`, `batch` and the database graphs; the counts of the
last run are on `get_element {ref: {key: "chain_run:<app>", graph: "chain/<app>"}}`. Stale or absent: re-run it.

`entry_point_chain {application, element?}`: `element` is an entry point or template key; absent, every entry point
(500 at most). Columns `screen`, `request`, `entry_point`, `reaches`, `data`, `hops`, `path`, `operations`, `break`
(`no_code`: nothing implements it; `no_data`: its code reaches no access within the bounds). `get_element` on `reaches`
gives `via` (the link type of each hop of `path`), `holder` and `paths`. `table_writers {application, table}`: the table
as its database graph keys it (often upper case); entry points that reach it, writers first (`writes`: an operation
other than `select`, `lock`, `nextval`; a routine `call` may write: read its body), `hops`, `remote_hops`, `screens`.

Since chain 1.1.0 a path may pass through Spring Data (`calls_repository`, `manages_entity`), an interface into its
implementations (`implemented_by`), a gateway route (`routes_to`), a queue (sender to consumer), and start from a
technical `route` or a `batch` start point (those chains: `find_elements {graph_id: "chain/<app>", kind: "link", type:
"reaches_data"}`). A table no DDL defines is reached by its name (an `unresolved_object`).

Pick five to seven witness screens with the client, each with the tables it expects. A screen that requests no entry
point has no chain (its scriptlets are `calls_code`): say the chain starts from entry points. The chain of a called
application runs first when a path crosses `calls_remote`. Where a chain breaks: `no_code` is a handler the web reader
did not resolve (its variables first: `DISPATCH_PARAMETERS`, `VIEW_RESOLVERS`, `OPENAPI_CONTRACTS`); `no_data` with the
path stopping at a controller or service is calls the code index left unresolved (an injected field, an interface with
its implementation elsewhere); stopping at a DAO that names no table is SQL built in a helper (`HIBERNATE_CONFIGS`,
`JPA_UNITS`, `PROCEDURE_BASE_CLASSES`, `view:tables_without_ddl`); an HTTP call without `calls_remote` needs the called
part's graph in `REMOTE_GRAPHS` when that part is in another repository (the launcher sets it on a shared one; a URL
built at run time stays a gap); a run that says `exhausted` hit its node budget, and a generic utility class that pulls
everything is fixed in the call resolution, not by raising `MAX_NODES`. Re-run the reader, then the chain, and compare
both numbers: a share that drops is a regression.

Traps: one path per table, the shortest; another exists when `paths` is above 1, and `operations` gathers every
path's accesses (the writes are the rows whose `operations` hold more than `select`, `lock` or `nextval`: count them from
the rows). The callers of a repository are in two places: `calls` of `technical` for the methods it declares,
`calls_repository` of `data_access` for those it inherits (`save`, `findById`). A path through `references` or `type_of` says the code handles the entity, not that this call reads
the table. A servlet class reached as a whole carries the union of its dispatch branches: prefer the dispatch entry
points. The chain stops at a call by name, reflection, an unresolved call and its bound of hops (read the `hops` of the rows, do not quote a bound); where it ends or lands on a
service, look in the code for the work it triggers without a call (event rules on the service, asynchronous or stored
jobs, messages) and name it as the point where the chain stops; screens of a TypeScript front are
not read (their HTTP calls are, as `calls_remote`). A table the client expects and the chain does not reach is a break
to record; a table reached and not expected is a question for the client. A `reaches_data` at `hypothesis` has one
guessed link on its path: find it with `get_evidence` and write the row as "the code suggests".

## The parts of a platform: `view:parts_map`

`{application}` is the platform anchor. One node per part (application or library, with its kind) and per external
system an agent linked with `talks_to`; one edge per ordered pair of parts and kind of link, with the number of links
(`calls_remote`, `calls_ajax` from a front's screens, `routes_to`, `queue` counted in channels, `uses_library`,
`talks_to`), and per confidence level: the columns `link` and `level` say which. The two ends are placed by the
`application` (or `library`) attribute of their elements, else by the application the graph is scoped on. A label ending
`(hypothesis)` is counted apart. A `not_drawn` row counts what lies beyond the 200 nodes of a map and the links with an
end under no part: say it under the picture. It reads no shared database, file or scheduled exchange, so every count is a
lower bound, and a gateway has an edge to every part it routes to.

To open one part into its code: `view:part_types {application, part}` (its types, most used first, with the graph and
key of each) then `view:type_methods {graph, type}` (the methods of one type, most called first).

## An application: `view:application_layers`, `view:component_map`, `view:parts_status`

`{application}`. Layers with their counts and the links between them; the 200 most connected elements (the links of
`technical` and `database` are not counted); per part of the landscape, files, symbols, entry points, start points,
data links and gaps (a part with 0 files: wrong path or repository not loaded). For journeys:
`find_elements {graph_id: "process/<app>", type: "process"}`, then `view:task_code_paths {graph, task?}` (what realises
each task and the tables it reaches), then the rules of each step (`realizes`, `implemented_by`). A journey the hub does
not hold is not documented: say it, and that writing it is `kanopai-write` work with its cost. A rule with no
`condition` or `effect` is written "not stated in the hub", never completed from the code in the document.

## Coverage: `view:chain_coverage`, `view:rules_coverage`, `view:unread_material`

`chain_coverage {application, prefixes?}`: nine rows, `screen_to_entry_point`, `entry_point_called`,
`entry_point_to_code`, `entry_point_to_data`, `code_to_table`, `rule_to_code`, `task_realised`, `start_point_to_code`,
`start_point_to_data`, each `total`, `linked`, `by_name_only`, `missing`, `ratio` (null when `total` is 0: say "nothing
of that kind", not 1), five `missing_examples`. Run it on the whole application, then on the perimeter the question is
about. `linked` counts tables read from DDL only: `linked` at 0 with a high `by_name_only` is a chain that works and
ends on tables known by their name, since no DDL was read; the remedy is the schema, not a re-run. Rows 4 and 9 are at 0
in both columns when the chain never ran; row 2 is low without `calls_remote`. `rules_coverage {application, prefixes?}`: `rule_without_code`, `method_without_rule`,
`outside_journey` (cut at 400, `count` is the full number; group `outside_journey` by path prefix to propose the next
perimeter). `unread_material {application}`: gaps by graph, kind, reason and extension, with each graph's coverage.

The weakest link is the lowest ratio among the links the question needs; when two are close, the earlier in the chain.
A link a reader produces is raised by a reading rule (`kanopai-read`), never by an agent writing links one by one. A
ratio that drops after an adaptation or a re-read is a regression: stop and report both numbers. A link present is not
a link right: before a ratio decides a deliverable, have a second agent that did not measure draw ten linked and ten
missing elements and check them in the code; more than two wrong in twenty and the ratio is not trusted. Paths
(`prefixes`) never apply to rules and journey steps.

## What changed: `view:to_review`

`{graph}` on `functional/<app>` and `process/<app>`: elements whose code body changed since the technical version they
were read against (`since_version`). Not flagged: new behaviour in new code, an element that cites code by evidence
only. A listed element goes back to a targeted re-read (`kanopai-write`) before a document states it as current.

## A workshop: the queue's questions

`list_pending_decisions {anchor_id, natures: ["question_to_ask"]}` (add `audiences: ["business"]` for a business
expert). Order by score ("unblocks at least N"), keep what the expert's domain covers, read each element and its
neighbours (`get_element`, `traverse` depth 1) to write the question in the client's words. Three kinds: `validation`
(an element at `hypothesis`: yes, no with a correction, unknown, a comment), `arbitration` (a `contradiction`: code
right or expert right, with both evidences shown), `open` (a question re-asked or with no element). The support file
shows, per question, the element, its source and what a yes or a no changes. The answers come back through the
workshop producer (`kanopai producer workshop open <app> "<title>" --from <page of the queue as JSON>`, its README),
held and closed with a person's key: `kanopai-write`.

**No question for a person in the queue** is not an empty workshop. The `agent_work` items and lots hold the elements
still at `hypothesis`, with their scores: settle first what the code can prove (their `resolve`, a second pass of
`kanopai-write`), then turn what stays unproved into `validation` questions in score order. When that second pass needs a go,
compose the questions now from the same items. Write the support file in `deliverables/` without asking, each question with
its kind (`validation`, `arbitration`, `open`), and say which came from the queue and which you composed.

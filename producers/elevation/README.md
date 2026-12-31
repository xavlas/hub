# @kanopai/producer-elevation

The elevation of the pilot (`docs/PILOT-BRIEF.md` section 1, item 5; VISION 6.3): for every functional link
that targets a database table, view, column or sequence, and for every `code_implements` link, it looks for the use in
the code reachable from the executable of the treatment the link belongs to, and deposits `code` evidence where it
found it. The evidence targets the node that holds the use, so it resolves and the link rises from `hypothesis` to
`asserted`. It writes nothing but evidence: an evidence-only submission (DESIGN 5.1), open to every principal, made as
the tool principal `elevation-pilot` (families `code`, `configuration`, `inference`) on behalf of the person who ran
it. Measurements of the pilot run: `docs/measurements/pilot-functional.md`, part 2.

The same code raises the links of any graph whose ontology declares them: `GRAPH` names the graph (default
`functional/<APP>`), and its ontology picks a **link profile** (`src/config.ts`, `PROFILES`): the subject whose
executable is searched, the link types that say "uses data", "implemented by" and "realized by".

| Ontology | Subject | Uses data | Implemented by (code -> subject) | Realized by (other graph -> subject) |
|---|---|---|---|---|
| `functional` | `treatment` | `uses_data`, `concerns` | `code_implements` | none |
| `process` | `task` | `uses_data` | `implemented_by` | `realizes` |

`SUBJECT_TYPE`, `DATA_LINKS`, `IMPLEMENTED_BY_LINKS` and `REALIZED_BY_LINKS` (comma-separated) override the profile of
the graph's ontology, or define one for an ontology the table does not know. Everything after the choice of the
executable (traversal, uses, text search, evidence, judgments) is the same for every profile.

It is a TypeScript helper plus a runbook (this file), because one step is the agent's judgment: a contradiction is
never deposited by a rule, only for a candidate the agent has read and judged.

## What it reads

All reads go through the MCP with the elevation's key; the only files it opens are the ones the traversal reached.

1. **The elevated graph** (`GRAPH`): the profile's data, implemented-by and realized-by links, the subject nodes,
   `unresolved_reference` gaps. A link speaks for the subjects it belongs to: a `uses_data` from a treatment or a
   task; a `concerns` from a requirement or change whose subject (`concerns` with role `subject`) is a treatment.
   Links from screens, webservices, data-model sections, data objects or requirements without a treatment subject
   are counted, not searched: no executable is linked to them.
2. **The executable** of each subject, in this order: the technical file of an implemented-by link (`code_implements`,
   `implemented_by`) gives its directory (`Executables_server/<X>/`) and all the file nodes under it are the start
   (depth 0); else, for a process task, the functional treatment it `realizes`, whose `code_implements` file in
   `functional/<APP>` (read with the functional profile) gives the executable the same way; else the technical node
   of an implemented-by link from a method or a Pro*C function is the start itself. Ties go to the smallest key.
   Several subjects with one executable share one traversal. A subject with none of these (a task that nobody tied
   to code, or whose only code link is a declared gap) is reported `no_code` and its links stay `hypothesis`.
3. **The traversal** (`src/reach.ts`): one `traverse` call of depth 1 per node, breadth first, `MAX_DEPTH` hops (8),
   at most `MAX_NODES` nodes (20,000). It follows `calls`, `references`, `instantiates`, `extends`, `type_of`,
   `returns`, `overrides` and `unresolved_calls` out of every technical node, and `contains` only out of the
   executable's own files and classes. It never follows `imports`: pilot headers include `plsdll.h`, so a depth-4
   closure over includes reaches 2,143 database targets from XPilca05 and every cited column would look used. It never
   follows a link whose status is `hypothesis` (a weak name match of CodeGraph) unless `ASSERTED_ONLY=0`. One link of
   `data_access/<app>` is followed next to `calls`: `descriptor_binding` (`producers/descriptors`), from an operation
   of a DB class (the method `DB<X>::<nom>`, the class node, or the header `DB<X>.h`) to the Pro*C function its JSON
   descriptor names, because the C++ data layer never calls a Pro*C function by name. The hop rests on the
   descriptor's declaration, not on a call read in the code, and the path in the note names it ("Pro*C function its
   descriptor binds"). The bounds are unchanged: each hop is one more node against `MAX_DEPTH` and `MAX_NODES`.
4. **Calls through a variable** (`src/members.ts`): CodeGraph 1.6 leaves `m_oData.SelectCle(...)` and
   `oCalcul.CreateAllRates(...)` unresolved. For such a call the helper reads the variable's declaration in the
   caller's own lines (a local or a parameter), else in the caller's class header (`DBBranch m_oData;` in `CBranch.h`),
   and adds the methods of the declared type the technical graph holds, or, when the type defines none, those of the
   base class its header names (two levels at most), citing the declaration lines. When the method comes from the base
   class (`PlDBClass::SelectCle`, shared by every DB class), the class of the declared type is reached too, by its
   class node or else its header file node, keyed by the operation called: only its `descriptor_binding` links of that
   operation are followed (`SelectCle` reaches `PC<T>SelectCle`, not `PC<T>Insert`), and its own access links are not
   counted as uses of the executable.
5. **Uses** (`src/access.ts`): the `embedded_sql`, `header_constant` and `row_mapping` links of `data_access/<app>`
   whose source the traversal reached; the embedded SQL of a Pro*C function the reached code calls by name (an
   `unresolved_calls` gap or a prototype in a `PC*.h` header, matched against the `functions` of the
   `unindexed_file`); then one step in the database graph: a view column to the table column it is derived from
   (`derived_column`), a synonym to its object, a routine to what its body names, a view to the relations its query
   names. A relation is used when it or one of its columns is.
6. **The bounded text search** (`src/search.ts`), when no link shows the use: only inside the line ranges of the
   reached methods and functions, comments removed, ISO-8859-1. A column is found as written in SQL text, in
   `NTUPLE_<T>::<col>` and `SI_<t>` members, or as an identifier that mirrors it (`GetBranchFlagTRGT2`,
   `m_cBranchFlagTRGT2`, `LGMAX_PAYT_MONT`), never inside a longer name and never qualified by another relation
   (`cntry.cntry_iden` is `CNTRY.CNTRY_IDEN`, not `PAYT.CNTRY_IDEN`). A column whose name several relations share
   (`ISSUER_ID`, `CNTRY_IDEN` in `PAYT`) counts only where the code ties it to the cited relation: its qualifier mirrors
   the relation (`pSIRateWhldPlan.sec_id`), or is a variable declared with such a type in the same method
   (`SC_eche rCle; rCle.sec_id`), or the relation is named within 8 lines of an unqualified occurrence.

## What it deposits

| Case | Evidence | Level |
|---|---|---|
| Use found | `code`, target the holder (technical method, function, file, struct, enum member, field; or the Pro*C `unindexed_file` of `data_access`), citation `path:line`, note with the depth, the path from the executable and how the use was found | `asserted` |
| `code_implements` or `implemented_by` from a main file | `code` on the entry point (`main`), when at least one cited datum is used by code that at most half of the distinct executables reach (the batch framework and the `JOBQ` job table, which every batch uses, do not count) | `asserted` |
| `code_implements` or `implemented_by` from a method | `code` on the method, when the traversal from the executable reaches it; when the method is itself the start (no executable file), `code` on it under the same rule as a main file | `asserted` |
| `code_implements` or `implemented_by` from database code | `code` on the trigger or routine, citing the DDL file that defines it | `asserted` |
| Not found | nothing: an absence is not a contradiction; the report lists what was searched | `hypothesis` |
| Judged contradiction | `code`, `polarity: contradicts`, target and citation of the candidate, note of the agent | `contradiction`, reviewed |

Links already declared gaps (a cited name the database graph lacks, or a database gap) are counted and left alone.

## The agent's step: judging contradiction candidates

`scan` lists candidates in the report (`candidates`): for an absent column, another column of the same relation whose
name ends with the cited one (`PAYT.BANK_CNTRY_IDEN` for `PAYT.CNTRY_IDEN`), or the same own column read from another
relation; for a `code_implements` link, a main file whose cited data are used only by shared code, with the relations
its own code uses. The agent reads the cited code and the document, and when the code of the same executable uses
something else **for the same purpose**, it writes the judgment:

```json
{ "contradictions": [
  { "link": "<functional link key>", "holder": "<candidate holder key, optional>", "note": "<what the code does instead, and why it is the same purpose>" }
] }
```

`JUDGMENTS_FILE=<file> scan` then deposits contrary `code` evidence with the candidate's target and citation and the
agent's note. A judged `code_implements` disowns the executable's code for that treatment: none of the treatment's
data claims is raised from it. Keep the judgments file with the run (it names client code and functional keys).

## Commands

```sh
KANOPAI_API_KEY=dev-elevation-key CODEBASE=codebasetest JUDGMENTS_FILE=producers/elevation/runs/judgments.json \
  node producers/elevation/src/main.ts scan
KANOPAI_API_KEY=dev-elevation-key ON_BEHALF_OF=operator DIFF_FILE=producers/elevation/runs/elevation.diff.json \
  node producers/elevation/src/main.ts submit
```

On the process graph (writes `producers/elevation/runs/elevation-process-pilot.ndjson` and its report):

```sh
KANOPAI_API_KEY=dev-elevation-key GRAPH=process/pilot CODEBASE=codebasetest \
  node producers/elevation/src/main.ts scan
KANOPAI_API_KEY=dev-elevation-key GRAPH=process/pilot ON_BEHALF_OF=operator \
  DIFF_FILE=producers/elevation/runs/elevation-process.diff.json node producers/elevation/src/main.ts submit
```

`scan` writes `producers/elevation/runs/elevation-<APP>.ndjson` for `functional/<APP>`, else
`elevation-<GRAPH with / as ->.ndjson` (header and `add_evidence` items) and
`elevation-<APP>.report.json` (one row per examined link with its outcome, depth, holder and citation; candidates;
traversal statistics per subject, with how its executable was found; the profile used; cost). The column `treatments`
of a row lists the subjects it speaks for (tasks on a process graph). `submit` validates the delta with `validate_delta`, opens, appends,
closes, polls and prints the diff with the chunked submission of `producers/functional`. Contrary evidence makes the
submission wait in `pending_review` (exit 3) until a person of the owner team approves it with the `diff_hash`:

```sh
curl -s http://localhost:3000/mcp -H "Authorization: Bearer dev-operator-key" \
  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"review_submission","arguments":{"submission_id":"<id>","decision":"approve","comment":"<what was checked>","diff_hash":"<diff_hash>"}}}'
```

| Variable | Default | Meaning |
|---|---|---|
| `KANOPAI_MCP_URL`, `KANOPAI_API_KEY` | `http://localhost:3000/mcp`, none | MCP endpoint and key (`dev-elevation-key` in the dev compose) |
| `APP` | `pilot` | graphs `functional/<APP>`, `technical/<APP>`, `data_access/<APP>` (each overridable: `FUNCTIONAL_GRAPH`, ...) |
| `DATABASE_GRAPH` | the database graphs of `application:<APP>` (`list_graphs`, in id order), else `database/<APP>` | comma-separated list, one graph per schema (`database/<app>-<schema>`). The graphs are read together: a link names the graph of its target, so a table of the second schema is raised like one of the first (a name defined in two graphs is an `ambiguity` gap of the scanner, `producers/data-access`) |
| `GRAPH` | `FUNCTIONAL_GRAPH` | the graph whose links are raised; its ontology picks the link profile |
| `SUBJECT_TYPE`, `DATA_LINKS`, `IMPLEMENTED_BY_LINKS`, `REALIZED_BY_LINKS` | the profile of the ontology | overrides of the link profile (comma-separated link types) |
| `CODEBASE` | `codebasetest` | repository root on disk, the same revision as the technical graph |
| `MAX_DEPTH`, `MAX_NODES`, `CONCURRENCY`, `ASSERTED_ONLY` | 8, 20000, 8, 1 | traversal bounds |
| `JUDGMENTS_FILE` | none | the agent's contradiction judgments |
| `ON_BEHALF_OF`, `CHUNK_SIZE`, `SUBMISSION_TIMEOUT_SECONDS`, `POLL_SECONDS`, `DIFF_FILE` | none, 5000, 3600, 5, none | as in the other producers |

Exit codes: `0` scanned or applied, `2` invalid, `3` pending_review, `4` a graph or the delta file is missing, `1`
anything else. Runs are kept in `producers/elevation/runs/`, git-ignored.

## The chain: from the click to the data (`chain`)

The same traversal, run from the code of each HTTP entry point instead of an executable, writes the chain of use case 3
(docs/SOLO-BRIEF.md, lot L5): a derived link `reaches_data` from each entry point of `web_ui/<APP>` to each table, view
or materialized view its code reaches, in the graph `chain/<APP>` (`catalog/chain/1.0.0.yaml`), replaced as a whole on
every run. It reads the hub only (no source file, no token), so it is re-run after every re-read of the graphs below.

Since `chain@1.1.0` (`catalog/chain/1.1.0.yaml`) the starts are also the routes of the technical graph that web_ui
links its handlers to, and the start points of `BATCH_GRAPH` (`batch/<APP>`: a schedule, a consumer, a main, an OFBiz
job through the transaction of the service it runs, then that service's method); the path follows `implemented_by`
into the classes of an interface, the Spring Data links of data_access (`calls_repository`, `manages_entity`), a
gateway's `routes_to` and a queue (`publishes_to` a channel a consumer start point `listens_to`); and a table without
DDL is reached as the `unresolved_object` of data_access that keeps its name. The delta is written in 1.1.0 only when
one of its links needs it, or when the graph already is: a hub without those graphs keeps its chain in 1.0.0, and a
1.0.0 graph moves to 1.1.0 by a replace a person reviews (`ontology_version_change`).

1. The entry points of `WEB_UI_GRAPH` (and, in 1.1.0, the starts above) and their `code_implements` links from
   `TECHNICAL_GRAPH` (an implementer in another technical graph is counted `code_elsewhere`; a start implemented only
   by a gap, such as a job whose service no reader read, `not_read`).
2. From each implementing method, `reachFrom` with the bounds of the elevation; from an implementing class, its own
   containment too (its methods), never another class's. One traversal per implementer, shared by the entry points it
   implements, and every one-hop read made once per run (`CachedHub`).
3. The accesses of the reached code (`usesOf`: `embedded_sql`, `row_mapping`, `header_constant`, the Pro*C functions
   called by name, one step in the database graphs), each target folded to its relation (a column to its table).
4. A `calls_remote` link (any graph among `WEB_UI_GRAPH` and `REMOTE_GRAPHS`) from a reached node to an entry point:
   in the same web_ui graph, that entry point's chain is added (four calls deep at most, no cycle); in another one, the
   `reaches_data` links of its chain graph (`chain/<x>` for `web_ui/<x>`) are added, so the called application's chain
   is run first; a called entry point without one is listed in the report (`remote_without_chain`).
5. Per entry point and relation, the best path is kept: one where no link is a hypothesis first, then one that ends on
   a write, then the fewest hops. A call the implementing method makes on lines that `other_command_lines` (web_ui, a
   Windows menu handler) gives to other commands is not followed.
   Its attributes: `hops`, `path` (natural keys from the entry point to the relation), `via` (the link type of each
   hop), `holder` and `citation` (the node holding the access and its `path:line`), `access` and `operations` (of every
   path), `remote_hops`, `paths` (distinct holders). Evidence: `code` on the holder (asserted while it resolves), or
   `inference` when one link of the path is a hypothesis (a `code_implements`, an access or a `calls_remote` at
   hypothesis, a called chain at hypothesis, or a run with `ASSERTED_ONLY=0`).
6. One `chain_run:<APP>` node with the counts: entry points, complete, `no_code`, `no_data`, `code_elsewhere`
   (`not_read` in 1.1.0), links, remote calls, `max_depth`, `exhausted`, the graphs read.

```sh
KANOPAI_API_KEY=<a key allowed to write chain/*> APP=toyapp node producers/elevation/src/main.ts chain scan
KANOPAI_API_KEY=<same key> APP=toyapp ON_BEHALF_OF=operator node producers/elevation/src/main.ts chain submit
```

`chain run` does both. On a field hub, `kanopai producer elevation chain scan|run`: the launcher gives it the
elevation key (whatever `KANOPAI_API_KEY` holds, like a reader) and, with no file argument, the delta file
`data/work/elevation/chain-<APP>.ndjson`. Run directly, the delta goes to
`producers/elevation/runs/chain-<APP>.ndjson`, with its `.report.json` (one row per entry point: outcome, implementers,
nodes reached, depth, relations, remote calls). Variables: those of the elevation (`APP`, `TECHNICAL_GRAPH`,
`DATA_ACCESS_GRAPH`, `DATABASE_GRAPH`, `MAX_DEPTH`, `MAX_NODES`, `CONCURRENCY`, `ASSERTED_ONLY`, `ON_BEHALF_OF`, ...),
plus `WEB_UI_GRAPH` (`web_ui/<APP>`), `CHAIN_GRAPH` (`chain/<APP>`) and `REMOTE_GRAPHS` (comma-separated). The views
`view:entry_point_chain` and `view:table_writers` read the graph; the skill `kanopai-answer` writes the deliverable.

## Limits

- On a process graph, the share of code reached by "at most half of the executables" is counted over the few
  executables its tasks lead to, not over every batch of the application: with one or two executables, shared
  framework code can count as specific, and an `implemented_by` from a main file rises on weaker grounds than a
  `code_implements` does on the functional graph. The data links are not affected.
- A `realizes` link from a screen, a requirement or a webservice gives no executable (only a treatment has a
  `code_implements` file); such a task is searched only through its own `implemented_by` links.
- Screens and webservices have no `code_implements` link in the functional graph, so their links are not searched.
  The elevation only adds evidence; creating those links belongs to a producer that writes the functional graph.
- A use through the generic database layer (`PlDBClassCache<...>::SelectCle` calling back `DBBranch::assignSI`) is not
  followed: the bridge stops at the inherited template method. Such uses are found by the accessors the business code
  calls (`GetBranchFlagTRGT2`), or not at all.
- An accessor whose name does not mirror the column (`GetMontantOrdre` for `PAYT.PAYT_MONT`) is not recognized.
- Build files (`CMakeLists.txt`, `.vcxproj`) are not in the technical graph, so `configuration` evidence on the build
  project that names the executable cannot resolve and is not deposited.

## Tests

`pnpm test:unit` runs the readers, the traversal, the member bridge and the whole scan on a small hub in memory with
its source files (`test/fixture.ts`), the descriptor bindings on a graph where a DB class method and an inherited
operation bind Pro*C functions that hold `embedded_sql` links (`test/descriptor-binding.test.ts`), and checks the delta with the kernel's own item validation against
`catalog/functional/1.0.0.yaml`. `test/multi-graph.test.ts` splits the fixture's database into two graphs (`database/pilot`, `database/pilot-extra`) and checks the discovery by application scope, a `DATABASE_GRAPH` list and the same outcomes as over one graph. `test/process.test.ts` runs the scan on a process graph: a task that realizes a
treatment whose executable reaches a table through a Pro*C function its descriptor binds (raised, depth 3), a task
implemented by the main file (raised, and its `implemented_by` too), and a task with no code (`no_code`, no evidence);
the delta passes the item validation against `catalog/process/1.0.0.yaml`.

`test/chain.test.ts` runs the chain on the graphs of `fixtures/toy-webapp` (`test/chain-fixture.ts`): paths and hops, a
class implementing an entry point as a whole, inference when a link of the path is a hypothesis, the breaks counted, a
column folded to its table in a second schema, a routine carried to the tables its body names, `calls_remote` to
another repository and inside one graph, each hop read once, and the delta against `catalog/chain/1.0.0.yaml` with the
kernel's validation. `test/chain-views.itest.ts` submits the same graphs to a real server, runs the chain through the
MCP with a key limited to `chain/*`, and runs the two views on the result.

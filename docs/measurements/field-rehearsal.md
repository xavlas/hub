# Field rehearsal: the runbook played end to end on the toy application (2026-10-20)

Before the first field test, the orchestrator played the field runbook on the **v0.11 zip** (rebuilt from the
repository, darwin-arm64, ports 3001/7688/7475, fresh keys) with `fixtures/toy-webapp` as the client code and a
fictional brief (BR-TOY-001: cancel an open order from the list screen). Everything went through the launcher, the
MCP and the skills a consultant's agent would follow (`kanopai-brief-assessment`, `kanopai-workshop`). Nothing of
it touches a client. The pre-field chantier (`docs/PRE-FIELD-BRIEF.md`) was launched in parallel on the two blockers
found before the rehearsal.

## 1. Loading the existing application

| Step | Result |
|---|---|
| `kanopai start`, `kanopai app add toyapp` | as in `docs/measurements/field.md` |
| `kanopai index`, `kanopai submit` | `technical/toyapp` v1 |
| `producer database`, `web-ui`, `transaction-engine`, `data-access PROFILE=java` | the four graphs applied, no review |
| `producer process submit` of the toy settlement (stand-in for the service-map agent run) | `process/toyapp` v1 |

## 2. The brief assessment

| Step | Result | Time |
|---|---|---|
| Project anchor (`project:order-cancellation`, `project_concerns` → the application): steward submits, steward-2 approves | applied | 10 s |
| Inventory of the existing application for the brief: templates, entry points, transactions, steps, checks, actions, tables, columns, `search_existing` on the brief's words | 19 templates, 16 entry points, 3 transactions, 6 steps, 4 checks, 5 actions, 3 tables; `cancel` finds the service method, the constant and the transaction | 5 s |
| The initiative delta written by hand from the skill: initiative, brief (sha256), need, 5 impacts, 1 gate, 2 unresolved references (a table the DDL lacks, an external system without anchor), `contains`, `serves`, `impact_on` (8, two of them declared gaps), `examines` | 38 items; `validate_delta` then `submit` with the agent key: applied, `initiative/order-cancellation` v1; 37 `document` evidence resolved as `document` | 3 s |
| `view:initiative_impacts`, `view:initiative_impact_perimeter` on an impact | 5 rows in 106 ms; the perimeter of the "status check" impact gives the step, the column and the code that reads it (7 rows, 49 ms) | |
| `list_pending_decisions` on the initiative | only lots (4 gaps as material to provide, 34 hypotheses as agent work): v0.11 does not list impacts as questions (pre-field P1) | |
| Workshop session from the CLI: 6 questions (5 on the impacts with no element, since `workshop@1.0.0` cannot point at an initiative; 1 on a process task), answers yes, yes, no with a correction, a free answer, unknown, yes; `close --dry-run` then `close` | 2 submissions applied (workshop, process), session closed, 2 notes | 20 s |
| Human evidence of the session on the impacts (operator, evidence-only submission on the initiative graph: two `supports`, one `contradicts` with the expert's correction) | `pending_review (introduces_contradiction)`, approved by the steward | |
| The agent's record: `discussed_in` links to the five questions, a new impact from the expert's correction, the initiative set to `assessed` | applied, v3 | 3 s |
| Statuses after the review | two impacts `confirmed`, the contradicted one `refuted`, the three others `hypothesis` | |
| The workshop support assembled from the views (versions table, need, impacts, perimeters, data, gaps, questions) | 115 lines of Markdown in 4 s | |

## 3. What the rehearsal found (to put in the skills and the runbook)

1. `submission_append` needs `seq` (the chunk number, 0 for the first); the skill's anchor example omits it, so the
   first attempt sent an empty submission that applied with 0 items.
2. An evidence written as `{"ref": "<catalog key>"}` carries no `citation`: when the citation varies per item (a
   section of the brief), write the full form `{"family": "document", "target": {"element": {"key": "brief:..."}}, "citation": "§2.1"}`;
   an `inference` evidence needs a `target` too (the element it was matched on).
3. `anchor_ref` is a field of the item, not an attribute (`reserved_attribute`); `need.priority` is one of
   `must`, `should`, `could`, `unknown`; a `gate` needs a `title`; an `unresolved_reference` node must carry its
   `gap` (`gap_required`).
4. A human evidence that contradicts goes to review (the steward), as designed. **A delta applied on the same graph
   while that review is pending invalidates its diff hash**: the approval is recorded as a comment and the submission
   is re-instructed, still pending; approve again with the new hash. On site: approve the arbitration before sending
   the next delta on the initiative.
5. In `v0.11` a "no" on a question without element refutes nothing: the consultant deposits the `contradicts` human
   evidence by hand (as the skill says); `workshop@1.1.0` (pre-field P1) lets the question point at the impact so that
   the closure does it.
6. The queue of the initiative graph shows lots only; the impacts never reach « Préparer un entretien » (pre-field P1).
7. `view:datum_whereabouts` reads the database graph only: a table the DDL lacks (an `unresolved_object` of the
   data_access graph) answers nothing; `view:tables_without_ddl` is the one to run for it.
8. The perimeter view is wide (every neighbour at one hop of every element of the impact): on a real screen it will
   list dozens of methods; the support should keep templates, entry points, transactions, checks and tables, and count
   the code.
9. `find_anchors {anchor_type: "project"}` returned nothing for the project anchor; `find_elements` on `anchors` with
   `type: project` finds it. To check (an index or a filter of `find_anchors`).
10. The zsh of the Mac does not word-split `$VAR` commands: the runbook's commands are written one per line.

## 4. Second pass on the pre-field build (v0.11-16, the same day)

A fresh zip hub built from `feat/pre-field` after the two packages merged (`workshop@1.1.0`, impacts in the queue,
`DATABASE_GRAPH`), the toy loaded again, the same initiative submitted:

| Check | Result |
|---|---|
| The queue of `application:toyapp` | the five impacts listed as `question_to_ask`, audience business (13 questions instead of 8); the queue of the initiative graph lists them too, plus the gate as a `governance_decision` |
| A session with questions on two impacts and on a screen (`initiative/<project>::impact:...`, `web_ui/<app>::template:...`) | accepted by the CLI; `workshop/toyapp` created in 1.1.0 |
| Closure: a yes on an impact, a no with a correction on another, a yes on the screen | 3 submissions (workshop, initiative evidence, web_ui evidence); the no stops the batch for the steward's review; after approval the batch resumes: the first impact `confirmed`, the contradicted one in `contradiction` (an arbitration now in the queue), the screen `confirmed`; no human evidence to write by hand |
| Proposal 12 (`workshop@1.1.0`) | recorded on this hub, draft issue `version already in the catalog` as expected, key in the catalog file |
| The second schema (`DATABASE_GRAPH=database/toyapp-audit`) | **refused by the kernel**: `a database graph with this scope has id "database/toyapp"`: the ontology declares `cardinality: one_per_scope` and the kernel derives the id from the scope. Decision 3 of the pre-field brief assumed no kernel rule: there is one (`server/src/ontology/validate.ts`, `graphIdFor`). The producers' side (P2) is ready; the kernel side needs a decision |

## 5. Third pass (v0.11-22, `many_per_scope` in the kernel, `database@1.1.0`)

Fresh zip hub built after the kernel change: the toy's two schemas load as `database/toyapp` and
`database/toyapp-audit` (both `database@1.1.0`, applied without review on a fresh hub); the Java profile of
`data-access` reads both graphs (`database graphs of application:toyapp: database/toyapp, database/toyapp-audit`)
and resolves 26 links instead of 24: `embedded_sql` 13 (11 before), one unresolved object left instead of two;
`view:datum_whereabouts` on `ORDER_AUDIT` now answers the DAO method that writes it, in `database/toyapp-audit`.
Proposal 13 (`database@1.1.0`) recorded on this hub, key in the catalog file. On a hub that already holds a
`database/<app>` graph in 1.0.0, the next run of the DDL reader waits for one steward approval (ontology version
change), then the graph is in 1.1.0.

## 6. Fourth pass (v0.12-20, the field adaptation packages except web-ui)

Fresh zip hub built from `feat/field-adapt` after five of the six packages merged (the web-ui package ran later):

| Check | Result |
|---|---|
| Memory sizing at the first start (24 GB Mac) | the launcher prints "large machine, Neo4j heap 2g/2g, page cache 1g, server 1536 MB"; the rendered `data/neo4j/conf/neo4j.conf` and the JVM arguments carry `-Xms2g -Xmx2g`; the template `config/neo4j.conf` keeps its small defaults (the rendered file is the one to edit) |
| `kanopai index --adopt` on a copy of the toy that already holds a 1.6.2 index | "the index is valid and matches the copy (42 files): CodeGraph not run", the submission applies the same graph |
| T-SQL dialect (`DIALECT=tsql`, the toy's two deliveries into `database/toyapp-tsql`) | 3 tables, 16 columns, 7 procedures, 1 view, 2 indexes, 3 undefined objects; 28 `references` (the stub chain included), 6 gaps, inserts skipped |
| Engine profile v2 (`TX_PROFILE` with wrappers, prefixes, dependencies) | 5 transactions, 11 steps (6 wrappers folded), 7 checks, 8 actions, 8 `next_step` from the dependency lists, 2 unresolved step names counted as ignored |
| Java profile with `PROCEDURE_BASE_CLASSES` across three database graphs | `database/toyapp`, `-audit`, `-tsql` read; 9 `embedded_sql`, 8 `row_mapping`; 2 `ambiguity` gaps because the Oracle and T-SQL toy schemas define the same table names (expected: on the field each base has its own tables); one procedure class without a literal name counted as ignored |

## 7. Fifth pass (v0.12-28, all six field adaptation packages)

Fresh zip hub from the fully merged branch (1,701 unit tests): `producers/web-ui` with `RENDER_TAGS=toy:render:template:.vt`,
`TEMPLATE_FALLBACK_SUFFIX=_default` and `EXTERNAL_TEMPLATE_ROOTS=charte,external` on the toy: 21 templates (two more:
the receipt page and the `_default` footer), 16 entry points, 9 `renders` (the three render-tag uses resolved),
19 `includes` with one `external_dependency` gap for the root declared outside the repository, 4 Ajax calls counted in
the perimeter, 84 % of requests resolved as before. The fallback suffix counter shows 0 on this run (the `_default`
template was reached as a direct name through the render tag): to re-check with a name that only the fallback resolves.

## 8. Sixth pass: the Fast Design View (v0.13-16, the four FDV packages merged, 2026-10-20)

A fresh zip hub (`kanopai-v0.13-16-ga324225-darwin-arm64`, ports 3001/7688/7475), the toy loaded as in section 1 (nine
graphs in 35 s), then the FDV played by the orchestrator as the agent of `skills/kanopai-fast-design`, the sessions held
from the CLI, everything through the MCP. About fifteen minutes of wall clock from the first anchor to the gate.

| Step | Result |
|---|---|
| Proposal 14 (`initiative@1.1.0`): `propose` by the operator, instruction `enrichment_of_existing`, `decide_proposal` with the agent committed | recorded in 1 s, draft issue `version already in the catalog` as expected; key written in `catalog/initiative/1.1.0.yaml` and the proposals README |
| Project anchor (steward, approved by steward-2) | applied |
| A second application `toyfront` as the target side: `kanopai app add toyfront`, `APP=toyfront kanopai index <the toy's service package>`, `submit` | `technical/toyfront` v1 (3 files, 41 nodes). `app add` switches `KANOPAI_APP` and `index` rewrites `KANOPAI_SOURCE_ROOT`: both restored by hand in `config/kanopai.env` (one current application per hub) |
| The brief assessment of section 2 re-sent in `initiative@1.1.0`, a business session on the five impacts (all yes) from the CLI, the record (`discussed_in`, state `assessed`) | applied; the five impacts `confirmed` |
| The target process (`toy-settlement-target`, 69 items: 10 tasks, 3 events, 3 gateways, 10 `derives_from`) | **refused first**: `migrating process/toyapp to process@1.1.0 needs replace_scope "graph"`. The as-is graph was loaded in 1.0.0 (the toy file): re-sent whole in 1.1.0 (`replace_scope: "graph"`, review `ontology_version_change`, steward approves), then the target applied (v3) |
| `view:process_target_coverage` | 16 rows: new 6, changed 1, kept 1, unrealized 8 (the toy's as-is steps carry no realization) |
| The design delta: 5 anchoring points (full, partial, none, none, unknown), 2 epics, 7 user stories, 62 items | **refused first**: `anchor_ref_not_allowed` on epics and user stories (`anchor: inherit`); applied without it. `view:initiative_anchoring` 5 rows, `view:initiative_epics` 7 rows |
| The queue of the initiative graph | the five anchoring points as `question_to_ask` technical, the two epics as `question_to_ask` business, the gate as `governance_decision`; the application's queue lists the anchoring points (anchor_ref) but not the epics |
| The architect's session opened from a page of `list_pending_decisions` (`--from pending.json`, audience technical) | 5 validation questions with French texts generated for anchoring points; answers yes, no + correction, yes, yes, unknown; `close` exits 3 (`introduces_contradiction`), the steward approves, `close` again applies the rest |
| Statuses after the session | three points `asserted` on `level_basis: human` with the cap `partial_coverage` (they concern steps of `process/toyapp`, whose perimeter is declared partial): **never `confirmed` while a graph they rely on is partial**; the contradicted one in `contradiction`; the unknown stays `hypothesis` with a note `expert_to_find` |
| The business session on the two epics (yes, yes) | applied at once; the epics `asserted` under the same cap |
| The arbitration session on the contradicted point (kind derived `arbitration`, answer `expert_right`) | the initiative submission waits for review (`introduces_contradiction`, `removes_other_contributors`: the agent's inference is overruled); approved: the point `refuted`, settled by a human arbitration |
| The record: the corrected point under a new key (`none`, `new_procedure`, cites the arbitration answer), the user story re-sent, nine `discussed_in` links, the design gate; the gate pronounced `passed_with_conditions` by the operator | **refused first**: `discussed_in` accepted `initiative`, `need`, `impact` and `gate` as sources only; the ontology file widened to the three new types, the hub's copy replaced and the hub restarted, then applied; the gate `confirmed` on human evidence |
| `view:unread_material` on `application:toyapp` | 6 rows in 84 ms (gap nodes and links by graph and reason; `perimeter_excludes` says JavaScript and HQL are not read); the extension column is empty on the toy (CodeGraph read every file) |
| The FDV support assembled from the views (versions, coverage table, dependencies check with rationales, epics with stories, open points, material, gate) | 95 lines of Markdown in 2 s |

What the pass found (corrected in the skills, the README and the runbook):

1. **Write every process graph in `process@1.1.0` from the start**, the as-is service map included: a later migration
   re-sends the whole graph under review (`skills/kanopai-process` section 2 and `producers/process/README.md` said 1.0.0).
2. **Epics and user stories take no `anchor_ref`**; the project's queue lists them, the application's queue does not
   (`skills/kanopai-fast-design` sections 4 and 9 said otherwise).
3. **A validated anchoring point reads `level_basis: human`, not `confirmed`**: the kernel caps at `asserted` every element
   that relies on a graph of partial coverage (`partial_coverage`), and a one-journey service map is partial by nature.
   The support says "validé par l'architecte" from the level basis (`skills/kanopai-fast-design` sections 6 and 7).
4. **After an arbitration that refutes a point, the corrected point is a new key**; the refuted one stays as the record
   of what was proposed (section 6 of the skill said "re-send whole").
5. The closure warns `atypical_endpoint` on `concerns question->anchoring_point` (harmless; `workshop@1.1.0` lists no
   typical shape for initiative targets other than impacts).
6. A second application on one hub: the launcher keeps one current application and one source root; set `APP=` per
   command and restore `KANOPAI_SOURCE_ROOT` after an index of the other application.
7. **`discussed_in` from an anchoring point, an epic or a user story**: the 1.1.0 draft kept the 1.0.0 source list;
   widened in `catalog/initiative/1.1.0.yaml` and the proposal draft before the tag (the hub re-reads the file at start).
8. **`examines` from a gate to an epic or an anchoring point**: 1.0.0 targets a need, an impact or a brief only, and
   never the initiative itself; the design gate of the skill said "the initiative and the epics". The ontology file
   widened to anchoring points and epics, the skill corrected.
9. Not checked here: the frontend's « Préparer un entretien » on anchoring points and epics (covered by the frontend
   test of the chantier), the EXPLAIN plans of the three new views on a real hub (hand-written in the tests).

## 9. Seventh pass: the CXF entry points (v0.14-9, 2026-10-21)

Fresh zip hub, the toy's code and screens only: `web_ui/toyapp` v1 in `web_ui@1.1.0`, 23 templates, 19 entry points
(servlet 3, servlet_dispatch 9, spring_route 4, jaxrs_route 2, soap_operation 1), 151 items, requests 85 % resolved
(the new Ajax call of the detail page resolves to the JAX-RS route by a guess). The three CXF endpoints carry their
handler and their `code_implements` from the technical method. Proposal 15 recorded in 2 s. Nothing to correct.

## 10. Eighth pass: the second field adaptation (v0.15-28, 2026-10-21)

Fresh zip hub, the toy loaded with every reader of the round, each submission applied at once:

| Reader | Variables | Result |
|---|---|---|
| `kanopai submit` | `SUBMIT_EXCLUDE_DIRS=src/main/webapp/js/lib` (a bare `js/lib` is a prefix from the root and drops nothing) | 1 file, 1 symbol, 1 edge dropped; `technical/toyapp` v2 |
| database, T-SQL | `SCHEMA_PATTERNS='^initial/,^\d{4}-\d+/(?:[^/]+/)*release/'`, `DATABASE_GRAPH=database/toyapp-tsql` | 8 files (the rollback never read, the initial directory first); statements by kind: cursor 5, grant 2, if_exists_drop 2, insert 3, print 1, raiserror 1, revoke 1, set 1, setuser 1, sp_rename 2, truncate 1, update 1, use 1; 1 `dynamic_sql`, 1 `dynamic_call`; 2 renames applied; 1 alter-only table; 198 items |
| web-ui | `OPENAPI_CONTRACTS='**/openapi/*.json'`, the render tag and roots of pass 5 | 24 templates, 27 entry points (jaxrs_route 5, soap_operation 3, spring_route 7, servlet 3, dispatch 9); CXF: 2 endpoints from Spring XML, 2 OpenAPI routes (1 without an implementing class); JavaScript: 2 files read, 1 without a page, 1 library; requests 34 resolved (7 guesses), 5 gaps, 87 %; 174 items |
| transaction-engine | `TX_PROFILE` with `planned_actions` | 44 beans: 6 wrappers, 1 direct step, 3 planned actions; 129 items, 3 completeness warnings (the synthetic transaction and step that hold the planned actions) |
| data-access, Java | `PROCEDURE_NAME_METHODS=procedureName`, `PROCEDURE_BASE_CLASSES=...,com.toyapp.dao.ProcedureBase`, `HIBERNATE_CONFIGS` on the two cfg files, `JPA_UNITS=audit=database/toyapp-audit` | 7 procedure classes, 12 entity accesses (4 HQL, 1 without a mapping); embedded_sql 25, row_mapping 20; 57 items |

Nothing to correct in the readers. Two notes for the runbook: the submit-time exclusion takes a path from the root or
a bare directory name, not a partial path; the planned actions hang under a synthetic transaction the completeness
constraint flags, as decision 20.5 says.


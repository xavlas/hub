# Ontology proposals

Three drafts written for the proposal path of the pilot (`docs/PILOT-BRIEF.md`, section 2, "Proposal
path"), one for the process chantier (`docs/PROCESS-BRIEF.md`) and one for the foundations chantier
(`docs/FOUNDATIONS-BRIEF.md`, `workshop` and `view`). The governance agent sent each one to `propose`,
recorded the instruction, had the steward decide with a commitment, then published it. Each published file is its
draft plus the `proposal:` line:

| Ontology | Proposal key | Published |
|---|---|---|
| `database` | `proposal:20261014T154346Z-c5b2fdbd003c1210` | `catalog/database/1.0.0.yaml` |
| `data_access` | `proposal:20261014T155005Z-8b208a9bd0e8fbcf` | `catalog/data_access/1.0.0.yaml` |
| `functional` | `proposal:20261014T155040Z-713d9921fcd38cee` | `catalog/functional/1.0.0.yaml` |
| `process` | `proposal:20261015T131045Z-e719405186cd14d1` | `catalog/process/1.0.0.yaml` |
| `workshop` | `proposal:20261016T062836Z-2e7f4250b33a25b5` (recorded 2026-10-16; `draft_issues` showed `audience: unknown key` because the running server predated F0, cleared by the restart) | `catalog/workshop/1.0.0.yaml`, committed without its `proposal:` line |
| `view` | `proposal:20261016T062837Z-fe7d0ff4944b09dc` (recorded 2026-10-16; same `audience: unknown key` note) | `catalog/view/1.0.0.yaml`, committed without its `proposal:` line |
| `web_ui` | `proposal:20261019T125545Z-63b8ec09c84f627f` (recorded 2026-10-19 on the pilot hub, no draft issue) | `catalog/web_ui/1.0.0.yaml` |
| `transaction_engine` | `proposal:20261019T125548Z-71baf033fc8d7d82` (recorded 2026-10-19, no draft issue) | `catalog/transaction_engine/1.0.0.yaml` |
| `process` 1.1.0 | `proposal:20261019T125548Z-bbcb1eb0b266746c` (`enriches: "process"`; recorded 2026-10-19; `draft_issues` named `web_ui` and `transaction_engine` as unknown ontologies because the running server predated them, cleared by the restart) | `catalog/process/1.1.0.yaml` |
| `data_access` 1.3.0 | `proposal:20261019T125549Z-7a186ff4b709c099` (`enriches: "data_access"`; recorded 2026-10-19, no draft issue) | `catalog/data_access/1.3.0.yaml` |
| `initiative` | `proposal:20261019T125549Z-f7c2bbb0311875ea` (recorded 2026-10-19; same `unknown ontology` note as `process` 1.1.0) | `catalog/initiative/1.0.0.yaml` |
| `workshop` 1.1.0 | `proposal:20261020T090103Z-4ad39df480150f9b` (`enriches: "workshop"`; recorded 2026-10-20 on a fresh field hub; the draft issue `version already in the catalog` is expected) | `catalog/workshop/1.1.0.yaml`, committed without its `proposal:` line |
| `database` 1.1.0 | `proposal:20261020T093018Z-0ac25eb008d502d4` (`enriches: "database"`; recorded 2026-10-20 on a fresh field hub; the draft issue `version already in the catalog` is expected) | `catalog/database/1.1.0.yaml`, committed without its `proposal:` line |
| `initiative` 1.1.0 | `proposal:20261020T132548Z-5e53de77e20e3cdf` (`enriches: "initiative"`, proposal 14; the draft issue `version already in the catalog` is expected) | `catalog/initiative/1.1.0.yaml`, with its `proposal:` line (recorded on the FDV rehearsal hub, 2026-10-20) |
| `web_ui` 1.1.0 | `proposal:20261021T064941Z-dde5e58362946126` (`enriches: "web_ui"`, proposal 15; the draft issue `version already in the catalog` is expected) | `catalog/web_ui/1.1.0.yaml`, with its `proposal:` line (recorded on the CXF check hub, 2026-10-21) |
| `web_ui` 1.2.0 | `proposal:20261022T091823Z-4488dc7123309341` (recorded on the demo hub on 2026-10-22) | `catalog/web_ui/1.2.0.yaml`, committed without its `proposal:` line |
| `anchors` 1.1.0 | `proposal:20261022T081115Z-8e20c58935af205e` (`enriches: "anchors"`, proposal 17; recorded on the demo hub on 2026-10-22) | `catalog/anchors/1.1.0.yaml`, committed without its `proposal:` line |
| `view` 1.1.0 | `proposal:20261022T091825Z-6668e9e313edd219` (recorded on the demo hub on 2026-10-22) | `catalog/view/1.1.0.yaml`, committed without its `proposal:` line |
| `process` 1.2.0 | none yet (`enriches: "process"`, proposal 19; propose it on the demo hub, the draft issue `version already in the catalog` is expected) | `catalog/process/1.2.0.yaml`, committed without its `proposal:` line |

The drafts below stay as the record of what was proposed; change the catalog through a new version, not here.

| File | Ontology | Graph id | Scope anchors | Replace | Filled by |
|---|---|---|---|---|---|
| `database.yaml` | `database` | `database/{application}` | application, repository | `graph` | the DDL producer `producers/database/` |
| `data_access.yaml` | `data_access` | `data_access/{application}` | application, repository | `graph` | a code scanner |
| `functional.yaml` | `functional` | `functional/{application}` | application | `anchors` (deltas only in practice) | an agent run per document, the elevation skill, workshops |
| `process.yaml` | `process` | `process/{application}` | application | `graph` (a process is re-discovered by a delta with removes) | an agent discovery run, the product owner's workshop, the elevation |
| `workshop.yaml` | `workshop` | `workshop/{application}` | application | `none` (a session is a pure delta) | the workshop producer `producers/workshop` (a consultant closing a session), the agents closing notes |
| `view.yaml` | `view` | `views` (single, always reviewed) | none (a view may carry an `application` anchor_ref) | `none` | the skill `skills/kanopai-view` (principal `agent`), the steward (seed views of `compose/config/seed-views.ndjson`) |
| `web_ui.yaml` | `web_ui` | `web_ui/{application}` | application, repository | `graph` | the deterministic reader `producers/web-ui` |
| `transaction_engine.yaml` | `transaction_engine` | `transaction_engine/{application}` | application, repository | `graph` | the deterministic reader `producers/transaction-engine` |
| `process-1.1.0.yaml` | `process` 1.1.0 | `process/{application}` | application | `graph` | as 1.0.0; the service map of a web application (an agent run with `skills/kanopai-process`) |
| `data_access-1.3.0.yaml` | `data_access` 1.3.0 | `data_access/{application}` | application, repository | `graph` | the code scanner `producers/data-access` with `PROFILE=java` |
| `initiative.yaml` | `initiative` | `initiative/{project}` | project | `graph` (pure deltas in practice) | an agent with `skills/kanopai-brief-assessment` and a project skill (principal `agent`), the consultant (workshops, gates) |
| `workshop-1.1.0.yaml` | `workshop` 1.1.0 | `workshop/{application}` | application | `none` | as 1.0.0; questions and notes may also concern screens, entry points, transactions, checks and initiative impacts |
| `database-1.1.0.yaml` | `database` 1.1.0 | `database/{application}[-{schema}]` (`many_per_scope`: one graph per schema) | application, repository | `graph` | the DDL producer `producers/database/`, one run per schema |
| `initiative-1.1.0.yaml` | `initiative` 1.1.0 | `initiative/{project}` | project | `graph` (pure deltas in practice) | as 1.0.0; an agent with `skills/kanopai-fast-design` writes anchoring points, epics and user stories, the architect's workshop confirms them |
| `web_ui-1.1.0.yaml` | `web_ui` 1.1.0 | `web_ui/{application}` | application, repository | `graph` | as 1.0.0; the deterministic reader `producers/web-ui` also reads the REST resources and SOAP services that Apache CXF mounts |
| `web_ui-1.2.0.yaml` | `web_ui` 1.2.0 | `web_ui/{application}` | application, repository | `graph` | as 1.1.0; the demo-only reader `demo/ofbiz/screens` also reads the widgets (screens, forms, grids, menus) and the request maps of a front controller |
| `anchors-1.1.0.yaml` | `anchors` 1.1.0 | `anchors` (single) | none | `none` (a delta; a graph written in 1.0.0 stays in 1.0.0) | as 1.0.0 (the steward, always reviewed); the platform and its sub-applications are declared by the anchors file of a monorepo or of the demonstrator |
| `view-1.1.0.yaml` | `view` 1.1.0 | `views` (single, always reviewed) | none | `none` (a graph written in 1.0.0 stays in 1.0.0) | as 1.0.0 (the steward's seed views, the skill `skills/kanopai-view`); the three platform views of `compose/config/seed-views.ndjson` are the first of presentation `diagram` |
| `process-1.2.0.yaml` | `process` 1.2.0 | `process/{application}` | application | `graph` | as 1.1.0; the second agentic pass (`skills/kanopai-resolve`, principal `agent`) links a gateway or an event to the method or the service that takes the decision or changes the state |

## Order and validation

`data_access` and `functional` refer to `database` (endpoints such as `database/column`), and `propose` checks a draft
against the **loaded** catalog only. Proposed before `database` is published, they get `draft_issues` such as
`link_types.uses_data.target.0: "database/@accessible": unknown ontology "database"`. These are not real errors. To
record clean proposals:

1. propose, instruct, decide and publish `database`, then restart the server;
2. propose, instruct, decide and publish `data_access` and `functional`, then restart again.

`server/test/ontology/proposals.test.ts` checks the drafts with the real loader in that order (`checkDraft` for each
draft against the catalog that holds the ones before it, then all of them loaded together). It skips a draft once
`catalog/<name>/` exists. Run it after any edit of a draft:

```sh
pnpm exec vitest run --project unit server/test/ontology/proposals.test.ts
```

## Publishing a decided proposal

1. Copy the draft to `catalog/<name>/1.0.0.yaml` and add `proposal: "<proposal key>"` after `status: published`
   (the key is the `proposal_key` returned by `propose`, for example `proposal:20261014T153012Z-3f9a`).
2. Update `server/test/ontology/catalog.test.ts`. It expects exactly three ontologies (line 40), and it expects
   `isResolvable("document")` to be `false` (line 115). Once `functional` is published, `document` becomes resolvable.
3. Restart the server (`podman-compose -f compose/podman-compose.yml up -d --no-deps kanopai-server`). Check that
   `GET /health` lists the ontology and that graph `governance` holds `ontology:<name>@1.0.0` with a `released_from`
   link to the proposal.

## Principals the producers need

Add these to `compose/config/principals.yaml` (dev only, same pattern as `codegraph-pilot`). With
`default_owner: submitter_team`, the team of the first submitter becomes the owner of the graph. Use
`team-pilot`, so that `operator` (a person of that team) can review submissions (exit criterion E1).

| Principal | Kind | Families | Writes |
|---|---|---|---|
| `ddl-pilot` | tool | `tool`, `inference` | `database/pilot`; anchors `application:pilot`, `repository:pilot` |
| `scan-pilot` | tool | `code`, `tool`, `inference` | `data_access/pilot`; same anchors |
| `functional-pilot` | tool | `document`, `inference` | `functional/pilot`; anchor `application:pilot` |
| `elevation-pilot` | tool | `code`, `configuration`, `inference` | evidence only: `add_evidence` is open to every principal on every graph, but the family must be in its list |
| `process-pilot` | tool | `document`, `inference` | `process/*`; anchor `application:pilot` |

## Proposal 1: `database`

The governance agent sends these fields to `propose`. `ontology_draft` is the content of `database.yaml`. `enriches`
is omitted (null).

- **title**: `database: the Oracle schema of an application, read from its DDL scripts`
- **why**: The pilot application keeps its data in an Oracle schema. About 2,060 DDL and SQL*Plus files under
  `Bases/Dev` describe it: 504 files under `Tables/` (tables and views), 350 index files, 135 triggers,
  168 procedure and function files, 48 package files, types, sequences, synonyms, materialized views, scheduler jobs,
  and 752 scripts of migrations and data fixes. Specifications, code and workshops talk about these tables and columns. No graph holds them, so no link
  can target a column, and no claim about data can be checked.
- **missing_today**: The catalog has no node type for a table, a column, an index, a trigger or a PL/SQL unit. The
  `technical` ontology is frozen from CodeGraph and replaced by CodeGraph, and its links never leave its graph.
  CodeGraph also reads none of the files under `Bases/` (0 files in `technical/pilot`). Today, a requirement that
  cites `CNTRY.CNTRY_FLAG_SEPA`, or a Pro*C statement that updates `PAYT`, can only point to a gap.
- **proposed_name**: `database`
- **anchor_types**: `["application", "repository"]`
- **anchors**: `["application:pilot", "repository:pilot"]`
- **interfaces**: Other graphs link to this one:
  - `data_access/<app>` links code to the schema: technical nodes → relations, columns, sequences and routines,
    class `depends_on`.
  - `functional/<app>` links functional nodes to the schema: `concerns` and `uses_data` toward relations, columns and
    routines (`concerns`, `depends_on`), and `code_implements` from triggers and packages to business rules
    (`implements`).
  - A client-variant graph of this ontology links to it with `variant_of` (`derives_from`).

  Its code-bearing nodes resolve `code` evidence: views, materialized views, triggers, procedures, functions,
  packages and bodies, types, scheduler jobs, and script files. No link leaves a base graph.
- **producers**: The deterministic DDL producer `producers/database/`, a tolerant TypeScript parser of the pilot
  DDL subset. The pilot team runs it on `Bases/Dev` with principal `ddl-pilot`, and it submits
  `database/pilot` with `replace_scope: "graph"`. Later, the same producer can run on
  `Bases/Custom/<client>` to build variant graphs.
- **evidence_families**: `["tool", "inference"]`
- **commitment** (for `decide_proposal`): producer `producers/database (DDL reader)`, team `team-pilot`,
  principal `ddl-pilot`, evidence families `["tool", "inference"]`.

Instruction hint (is it an enrichment?): no. It cannot enrich `technical`, which is frozen to CodeGraph's schema and
replaced by CodeGraph. There is no `landscape` ontology to enrich, and the subject is the inside of one application,
not the links between applications. Verdict: `new_graph_type`.

## Proposal 2: `data_access`

- **title**: `data_access: how the code of an application reaches its database schema`
- **why**: Following a requirement to the columns it uses takes three steps. The executable reaches library code
  through the technical graph. That code runs SQL, holds header constants or maps rows. The SQL and the mappings name
  tables and columns of the database graph. The last hop is found neither by CodeGraph nor by the DDL reader but by
  a third producer, a code scanner. VISION 4.3 puts a cross-graph link in the graph of the producer that found it.
- **missing_today**: Nothing in the catalog can hold a link from a technical node to a database node.
  - `technical` links never leave their graph.
  - A link type of `database` with technical sources would live in `database/pilot`, and the next replace by
    the DDL producer would retire it. `one_per_scope` also forbids a second `database` graph for the same scope.
  - The 357 pilot Pro*C files that hold `EXEC SQL` have no technical node at all: CodeGraph 1.6 does not read
    `.pc` files.
- **proposed_name**: `data_access`
- **anchor_types**: `["application", "repository"]`
- **anchors**: `["application:pilot", "repository:pilot"]`
- **interfaces**: Every link has class `depends_on` and goes to `database/<app>`: relations, columns, sequences,
  routines, and `undefined_object` gaps. The source is a node of `technical/<app>` (method, function, file, enum,
  enum_member, struct, field, class) or one of this graph's own `unindexed_file` nodes. There are three link types:
  - `embedded_sql`: SQL in the code;
  - `header_constant`: `CONST_<table>.h` `LGMAX_<COLUMN>`, and `TABLE_<T>` / `CLE_<T>` in `DB<Table>.h`;
  - `row_mapping`: `NTUPLE_<TABLE>` enums, `SI_<table>` host structures, JPA entities.

  When either side is replaced, the kernel classifies these links `intact`, `derived` or `orphaned`, and they are
  counted in `link_states_elsewhere`. The elevation skill of `functional` traverses them from executables and cites
  their technical source nodes as `code` evidence.
- **producers**: A deterministic code scanner, `producers/data_access/` (TypeScript), with principal
  `scan-pilot`. It reads the files that `technical/pilot` lists and the `.pc` files, resolves names by key
  with `find_elements` against `database/pilot`, and submits `data_access/pilot` with
  `replace_scope: "graph"` on every scan.
- **evidence_families**: `["code", "tool", "inference"]`
- **commitment**: producer `producers/data_access (code scanner)`, team `team-pilot`, principal
  `scan-pilot`, evidence families `["code", "tool", "inference"]`.

Instruction hint: the alternative to weigh is "an enrichment of `database`". That would mean link types with
any-graph technical sources, placed in a second graph of the `database` ontology. It is rejected for three reasons:
- that graph would need `cardinality: many` (whose instruction checks the syntax only, MVP-STATUS item 11);
- it would mix two producers with two replace cycles in one ontology;
- the evidence families differ: no `code` in `database`.

Verdict: `new_graph_type`.

## Proposal 3: `functional`

- **title**: `functional: documents, requirements, rules, screens, treatments and webservices of an application`
- **why**: VISION 2.4 and 7.2 name `functional` as a first entry of the catalog. The pilot pours two pilot SPECs
  into it: `SPEC600`, one treatment change with six requirements, and `SPEC564B`, a large change across five modules.
  It then checks their claims against the code. A requirement that names an executable and columns becomes a set of
  hypotheses, which code evidence raises to `asserted` or contradicts (VISION 6.3).
- **missing_today**: There is no ontology for specification documents and the changes they specify, nor for
  requirements with their ids, business rules, modules, screens, treatments (an executable and its shell) or
  webservices with their message formats. Document evidence also has nothing to resolve against: VISION 6.2 says it
  must resolve once a corpus is loaded, and decision D13 accepts it as declared until then. The
  `fixture_functional` of the tests is a test fixture, not a catalog entry.
- **proposed_name**: `functional`
- **anchor_types**: `["application"]`
- **anchors**: `["application:pilot"]`
- **interfaces**:
  - `code_implements` (`implements`, stored in `functional/<app>`): from `technical/<app>` (main file of an
    executable, dialog class, webservice class) and from `database/<app>` (trigger, package), to treatments,
    screens, webservices and business rules.
  - `concerns` (`concerns`) and `uses_data` (`depends_on`): from documents, changes, requirements and functional
    objects, to `database/<app>` relations, columns and routines.
  - The elevation skill adds `code` or `configuration` evidence on technical or database nodes to these links.
  - Later workshop and migration graphs would link to its requirements and rules.
- **producers**:
  - An agent run per document, with principal `functional-pilot`. A small CLI in `producers/functional/` writes
    the delta file and submits it (open, append, close, poll, diff), resolving every name with `search_existing` and
    `find_elements` before linking.
  - The elevation skill (evidence only).
  - Workshops (`human` evidence).
- **evidence_families**: `["document", "inference", "code", "configuration", "human"]`
- **commitment**: producer `producers/functional (agent run per document) and the elevation skill`, team
  `team-pilot`, principal `functional-pilot`, evidence families `["document", "inference"]`. The elevation
  skill deposits `code` and `configuration` as `elevation-pilot`.

Instruction hint: no ontology in the catalog covers documents or requirements, and `functional` is the VISION 7.2
entry itself. Verdict: `new_graph_type`.

## Proposal 4: `process`

Proposed after the pilot, when `functional`, `technical`, `database` and `data_access` were published, so the draft
checks clean against the loaded catalog. `ontology_draft` is the content of `process.yaml`. `enriches` is omitted
(null): `functional` is written per document, `process` per process (see the instruction below).

- **title**: `process: business processes of an application as a minimal BPMN subset, linked to functional, code and data`
- **why**: The product owner wants to see the settlement of a stock order on pilot as a BPMN diagram, each step
  with its sourced evidence and linked to every other graph, so that one goes from the process down to the line of
  code. The material describes the steps in pieces: SPEC564B gives the screens of the Ordre de bourse module (2.1.4)
  and the treatment `XSord01.exe` FSORDEXEC (2.3.4); the code has `Executables_server/XSord01` and `XSord02` and the
  settlement vocabulary in `LibBrnSecDll` (10 files), `LibBseAcctDll` (3) and `LibTaxDll` (2); the tables are
  `SORD`, `SORD2LEV`, `SALE`, `SALE2*` and `VSALE*`. Nothing holds the order of these steps, who performs them, or
  where the flow branches, and a workshop with the pilot expert has no element to confirm or correct.
- **missing_today**: The catalog has no node type for a process, a lane, a task, an event or a gateway, and no link
  of class `precedes` between business steps. `functional` holds documents, requirements, rules, modules, screens,
  treatments and webservices, each keyed by its own identity and shared by every document; it has no notion of a
  step in a sequence, an actor lane, a start or end event, or a branch. A process step realized by a screen and a
  treatment, implemented by a Pro*C function and writing `SALE`, can only be told today as text in a requirement.
- **proposed_name**: `process`
- **anchor_types**: `["application"]`
- **anchors**: `["application:pilot"]`
- **interfaces**: Every cross-graph link is stored in `process/<app>`:
  - `realizes` (`implements`): from `functional/<app>` requirements, screens, treatments, webservices and business
    rules to tasks. Stored from the functional node to the task (VISION 6.6, "écran implémente étape de parcours").
  - `implemented_by` (`implements`): from `technical/<app>` code (main file of an executable, method, Pro*C function)
    and from `database/<app>` programs (trigger, package) to tasks, the convention of `functional` `code_implements`.
  - `uses_data` (`depends_on`): from tasks and data objects to `database/<app>` relations, columns and routines.
  - Document evidence targets the `document` nodes of `functional/<app>`; the elevation cites `technical/<app>` and
    `data_access/<app>` nodes as `code` evidence. A `traverse` from a task follows incoming `implements` to the
    treatment and its code, then `depends_on` through `technical` and `data_access` to the tables.
- **producers**:
  - An agent discovery run with principal `process-pilot`: a CLI in `producers/process/` (validate, submit,
    export-bpmn, render) writes the delta from the code, the SPECs and the hub graphs, resolving every name with
    `search_existing` and `find_elements` before linking. Everything enters at `hypothesis`.
  - The product owner's workshop (`human` evidence, supports or contradicts, overrules), submitted as a delta by a
    person (`operator`), as in the arbitration of the pilot.
  - The elevation (`producers/elevation`, generalized to a second graph) as `elevation-pilot`: `code` and
    `configuration` evidence on `implemented_by` and `uses_data` links.
- **evidence_families**: `["document", "inference", "human"]` (the elevation adds `code` and `configuration` as its
  own principal).
- **commitment**: producer `producers/process (agent discovery run, principal process-pilot) and
  producers/elevation (elevation-pilot)`, team `team-pilot`, evidence families `["document", "inference"]`.

Instruction (is it an enrichment of `functional`?): no. Both would hold pilot knowledge read in SPECs and link to
the same code, so the question is real. Four facts decide it:
- `functional` is one graph per application written per document, and its shared nodes are keyed by their own name.
  A process is written and re-discovered per process, and its elements have no identity outside their process (a
  task is `task:<process>/<task>`).
- The process adds what `functional` lacks: a `precedes` order, lanes, events and gateways, and the BPMN
  well-formedness constraints (every flow node in a lane, a start and an end, incoming and outgoing flows). In
  `functional` these constraints would apply to graphs that hold no process at all.
- The producers differ: an agent discovery from the code and the SPECs plus a workshop, not a run per document.
- A process links to `functional`, it does not restate it: tasks are realized by functional nodes, they do not copy
  requirements.

Verdict: `new_graph_type`.

## Proposal 5: `workshop`

Written by the foundations chantier in a cloud session without a hub: `catalog/workshop/1.0.0.yaml` is committed as a
copy of the draft, without its `proposal:` line. Propose it **before** the server is restarted on that catalog (a loaded
`workshop@1.0.0` makes `propose` report "already in the catalog" as a draft issue, and the catalog sync records the
release without its `released_from` link), then add the line and restart. The calls are spelled out in
`producers/workshop/README.md`, "Publishing workshop@1.0.0". `enriches` is omitted (null).

- **title**: `workshop: sessions with the experts of an application, their questions, answers and notes`
- **why**: The workshop of 2026-10-15 with the pilot expert answered twelve of seventeen questions on the process;
  an agent turned the answers into a delta on `process/pilot`. Nothing recorded the session itself: which
  questions were put, which element each one was about, what the expert answered, what stayed open for whom. The
  frontend's decision queue needs that record to ask the next questions and to hand the open notes to the agents.
- **missing_today**: No ontology holds a session, a question, an answer or a note. The anchor type `workshop` of
  `anchors@1.0.0` names a series of workshops, it holds no content. A human evidence can confirm an element, but a
  "no" as human evidence is an arbitration that refutes (DESIGN 4.6), and an "I do not know" or a free answer has no
  place at all.
- **proposed_name**: `workshop`
- **anchor_types**: `["application"]`
- **anchors**: `["application:pilot"]`
- **interfaces**: Every link is stored in `workshop/<app>`: `concerns` (`concerns`) from questions and notes to elements
  of `process`, `functional`, `technical`, `database` and `data_access` graphs; `decides` (`decides`) from a "yes"
  answer to its element; `contradicts` (`contradicts`) from a "no" answer to its element, which makes the element a
  contradiction and the session submission reviewed. A "yes" also deposits `human` evidence on the element through an
  evidence-only submission on the element's graph, citing the session.
- **producers**: `producers/workshop`, a CLI run by the consultant (person key) that keeps a session in a local file
  and closes it into a batch of submissions; the agents list and close open notes with the same CLI (`notes`,
  `handle`) as principal `agent`.
- **evidence_families**: `["human", "inference"]`
- **commitment**: producer `producers/workshop (sessions closed and notes handled by operator; open notes read by agent)`, team
  `team-pilot`, principal `operator`, evidence families `["human", "inference"]`. `agent` cannot be named in the
  commitment: `decide_proposal` requires every committed principal to be allowed every committed family, and `agent`
  (a tool) may not deposit `human`; it closes notes with `inference` evidence.

Instruction (is it an enrichment of `process` or `functional`?): no. A session is about elements of five ontologies at
once, it is written per session by a person, never replaced, and its answers must not be restated by a re-discovery of
the process (`process` is `replace: graph`). Verdict: `new_graph_type`.

## Proposal 6: `view`

Written by the foundations chantier (F3) in a cloud session without a hub, like `workshop`: `catalog/view/1.0.0.yaml`
is a copy of the draft without its `proposal:` line. Propose it **before** the server is restarted on that catalog,
then add the line and restart. `enriches` is omitted (null). Calls (`KANOPAI_KEY_OPERATOR` proposes, the steward
instructs and decides; no principal approves its own submission):

- **title**: `view: stored, reviewed, read-only Cypher views of the hub, run by run_view`
- **why**: The frontend's explorer needs shared questions on the hub that are richer than the bounded operations: the
  process as a BPMN diagram, the paths from a task to its code and tables, the tables used without DDL, and later the
  cartography of every application. Free Cypher from the frontend was refused (FOUNDATIONS-BRIEF 1.ter): a query must
  be read and approved by a human before it runs, and it must be kept, versioned and readable by agents.
- **missing_today**: No ontology holds a query. The example queries of `docs/READ-LAYER.md` are documentation, not
  elements: nobody can list them, review a new one, or run one through the MCP.
- **proposed_name**: `view`
- **anchor_types**: `["application"]` (the optional `anchor_ref` of an application-specific view)
- **anchors**: omitted (the graph `views` is global)
- **interfaces**: No link. A view addresses the read layer (`docs/READ-LAYER.md`) through its Cypher text; an
  application-specific view carries the anchor in `anchor_ref`. The MCP operation `run_view` reads the graph `views`.
- **producers**: the skill `skills/kanopai-view` (principal `agent`, `inference` evidence) writes views from the
  elements a person points at; the steward submits the seed views of `compose/config/seed-views.ndjson`; every
  submission is reviewed by a second person (`always_review`).
- **evidence_families**: `["human", "inference"]`
- **commitment**: producer `skills/kanopai-view (views written by agent; seed views submitted by steward)`, team
  `platform`, principals `["agent", "steward"]`, evidence families `["inference"]`. `human` cannot be committed with
  `agent` (a tool may not deposit `human`); the steward's seed carries `human` evidence all the same, since a person
  may deposit every family but `tool`.

Instruction (is it an enrichment of `governance`?): no. A view is neither a proposal nor a release; it is written by
agents and reviewed per view, it is read by `run_view` and the explorer, and its graph is global. Verdict:
`new_graph_type`.

## Proposals 7 to 11: the field chantier

Written by the field chantier (`docs/FIELD-BRIEF.md`) in a cloud session without a hub, like `workshop` and `view`:
each catalog file is a copy of its draft without its `proposal:` line. On the local hub, after deploying this
catalog, `propose` reports one draft issue for each, `version: <ref> is already in the catalog`: it is expected (the
copy is loaded), the proposal is recorded all the same. Propose in this order (the later drafts refer to the earlier
ones): `web_ui`, `transaction_engine`, `process` 1.1.0, `data_access` 1.3.0, `initiative`. The operator proposes, the
steward instructs and decides; then add the `proposal:` line after `status: published` in each catalog file and
restart. Principals of the field zip: `web-ui` and `transaction-engine` (tools, `[tool, inference]`), `scan`
(`[code, tool, inference]`), `agent` (writes `initiative/*`).

### Proposal 7: `web_ui`

- **title**: `web_ui: templates, entry points, requests and the code behind them, read where CodeGraph does not read`
- **why**: The first field test is a server-rendered Java web application. Its screens are JSP, JSPF, FreeMarker and
  Velocity templates; its HTTP entry points are servlets declared in `web.xml` that dispatch on a request parameter
  (`task=`, `command=`, `action=`) to a method; the business rules sit partly in scriptlets. CodeGraph 1.6.2 reads none
  of these files, so the technical graph has no screen, no entry point and no link from a screen to the code it calls.
- **missing_today**: `technical@1.0.0` has `route` (Spring MVC routes CodeGraph reads) and `component` (Vue
  components) and nothing else of the user interface; `functional@1.0.0` has `screen` as documents title it, with no
  way to say which template it is. Nothing can hold "this form submits to this servlet value, implemented by this
  method", nor the 40 % of template calls a reader cannot resolve, which must be gaps.
- **proposed_name**: `web_ui`
- **anchor_types**: `["application", "repository"]`
- **interfaces**: `code_implements` (`implements`) from `technical/class` and `technical/method` to entry points (and to
  a `technical/route`); `calls_code` (`depends_on`) from templates to technical classes and methods; requests
  (`navigates`, `submits_to`, `calls_ajax`, `depends_on`) to entry points, templates and `technical/route`, also from
  `technical/component`, `function`, `method` and `file` (a Vue component or a script CodeGraph read); `includes`
  (`contains`) to `technical/component`. `process` 1.1.0 links templates and entry points to tasks (`ui_realizes`);
  `initiative` links impacts to them (`impact_on`).
- **producers**: the deterministic reader `producers/web-ui` (`parse`, `submit`, `run`), principal `web-ui`.
- **evidence_families**: `["tool", "inference"]`
- **commitment**: producer `producers/web-ui (deterministic reader)`, team `project`, principal `web-ui`, evidence
  families `["tool", "inference"]`.

Instruction (is it an enrichment of `technical` or `functional`?): no. `technical` is frozen to CodeGraph's schema and
replaced by CodeGraph alone; its links never leave its graph. `functional` is written per document by agents and its
screens are titles, not files. A third producer reads these files, so its links live in its own graph (VISION 4.3).
Verdict: `new_graph_type`.

### Proposal 8: `transaction_engine`

- **title**: `transaction_engine: the transactions, steps, checks and actions an engine is configured with`
- **why**: The back end of the field application runs configured transactions: Spring XML files declare, for each
  transaction, an ordered list of steps, and for each step its checks (the business rules that accept or refuse the
  request) and its actions (a call to a back-end service). The business rules live in the checks; CodeGraph reads no
  XML.
- **missing_today**: no ontology holds a configured transaction, its order of steps, or the check that implements a
  rule; `functional/business_rule` is a rule as documents name it, with no configuration behind it.
- **proposed_name**: `transaction_engine`
- **anchor_types**: `["application", "repository"]`
- **interfaces**: `code_implements` (`implements`) from `technical/class` to each bean; `uses_code` (`depends_on`) to
  the classes a bean refers to; `runs_transaction` (`depends_on`) from the technical method that runs a transaction.
  `process` 1.1.0 links its nodes to tasks and gateways (`engine_realizes`); `initiative` links impacts to them.
- **producers**: the deterministic reader `producers/transaction-engine`, principal `transaction-engine`.
- **evidence_families**: `["tool", "inference"]`
- **commitment**: producer `producers/transaction-engine (deterministic reader)`, team `project`, principal
  `transaction-engine`, evidence families `["tool", "inference"]`.

Instruction (is it an enrichment of `technical` or `web_ui`?): no. Its source is configuration, its producer is
another reader with its own replace cycle, and its nodes are business objects (a check is a rule) that a workshop
confirms, which neither graph is. Verdict: `new_graph_type`.

### Proposal 9: `process` 1.1.0 (`enriches: "process"`)

- **title**: `process 1.1.0: target processes and the screens and transactions that realize steps`
- **why**: the service map of a web application is one process per user journey, read from its screens and entry
  points; the initiative's target process must be compared with the as-is one.
- **missing_today**: `realizes` comes from functional nodes only; nothing says that a target task derives from an
  as-is task, and nothing tells a target process from an as-is one.
- **proposed_name**: `process`; **enriches**: `process`
- **what changes**: the attribute `target` on `process`; the link types `ui_realizes` (from `web_ui/template`,
  `web_ui/entry_point`, `technical/route`, `technical/component`), `engine_realizes` (from the four node types of
  `transaction_engine` to tasks and gateways) and `derives_from` (target flow node to as-is flow node). Every 1.0.0 type
  is otherwise unchanged; a 1.0.0 graph migrates by a reviewed replace.
- **producers** and **commitment**: as 1.0.0 (`producers/process`, principal `process`, `["document", "inference"]`).

### Proposal 10: `data_access` 1.3.0 (`enriches: "data_access"`)

- **title**: `data_access 1.3.0: Hibernate mappings and the hosts of a Java application`
- **why**: the Java profile of the code scanner reads Hibernate `.hbm.xml` mappings, stored-procedure calls and native
  SQL in DAOs.
- **what changes**: `descriptor` also holds a `.hbm.xml` file (key pattern, `format`, `classes`, `mappings`; `bindings`
  no longer required); `row_mapping` gains the mechanism `hibernate_mapping`; `embedded_sql` gains the host
  `hibernate`. Every other 1.2.0 type is unchanged. The pilot profile and `producers/descriptors` stay on 1.2.0.
- **commitment**: producer `producers/data-access (PROFILE=java)`, team `project`, principal `scan`, evidence families
  `["code", "tool", "inference"]`.

### Proposal 11: `initiative`

- **title**: `initiative: a project's brief, its needs, its impacts on the applications, its gates and workshops`
- **why**: the field test assesses a business brief against the existing application: what it needs, what it
  changes (impacts as hypotheses on screens, steps, checks, tables), what is missing, and the questions for the
  experts; gates decide whether it moves on.
- **missing_today**: no ontology holds a brief, a need, an impact or a gate; `functional/document` is a specification
  of one application, and an initiative belongs to a project that may touch several applications.
- **proposed_name**: `initiative`
- **anchor_types**: `["project"]` (and `application` as the optional anchor_ref of an impact)
- **interfaces**: `impact_on` (`concerns`) to any node of `web_ui`, `transaction_engine`, `process`, `functional`,
  `technical`, `database`, `data_access`, and to application and external system anchors; `targets` (`concerns`) to a
  target `process/process`; `discussed_in` (`concerns`) to workshop sessions, questions and answers.
- **producers**: an agent with `skills/kanopai-brief-assessment` and the project skill written on site (principal
  `agent`, `["document", "inference"]`); the consultant records workshops and gates (`human`).
- **commitment**: producer `skills/kanopai-brief-assessment (agent run per brief version)`, team `platform`, principal
  `agent`, evidence families `["document", "inference"]`.

Instruction (is it an enrichment of `functional` or `workshop`?): no. Its scope is a project, not an application; a
brief is assessed, gated and closed with the initiative; and its impacts are hypotheses about elements of seven
ontologies. Verdict: `new_graph_type`.

## Proposal 12: `workshop` 1.1.0 (`enriches: "workshop"`)

Written by the pre-field chantier (`docs/PRE-FIELD-BRIEF.md`, decision 1) without a hub, like the field chantier's
drafts: `catalog/workshop/1.1.0.yaml` is a copy of `workshop-1.1.0.yaml` without its `proposal:` line. On the local hub,
after deploying this catalog, `propose` reports `version: workshop@1.1.0 is already in the catalog` as a draft issue:
expected, the proposal is recorded all the same. The operator proposes, the steward instructs (`enrichment_of_existing`) and
decides; then add the `proposal:` line after `status: published` in the catalog file, fill the key in the table above,
and restart.

- **title**: `workshop 1.1.0: questions on screens, transactions, checks and initiative impacts`
- **why**: the brief assessment (`skills/kanopai-brief-assessment`) validates the impacts of an initiative in a
  workshop, and the questions of the first field test bear on screens (`web_ui`) and on the checks of the transaction
  engine (`transaction_engine`). `workshop@1.0.0` lets a question concern only elements of `process`, `functional`,
  `technical`, `database` and `data_access`, so a "yes" on an impact could not deposit its human evidence by itself.
- **missing_today**: `concerns`, `decides` and `contradicts` refuse a target in `web_ui`, `transaction_engine` or
  `initiative`; the workaround (a question without element naming the impact in its text, then a manual evidence
  submission) is written in the skill.
- **proposed_name**: `workshop`; **enriches**: `workshop`
- **what changes**: the three link types accept `web_ui/*`, `transaction_engine/*` and `initiative/*` as targets next to
  the five ontologies of 1.0.0; the typical shapes of `concerns` add a question or a note on `process/gateway`,
  `web_ui/template`, `web_ui/entry_point`, `transaction_engine/check` and `initiative/impact`. Every node type, the
  graph rules and the constraints are unchanged. A `workshop/<application>` graph written in 1.0.0 cannot migrate
  (`replace: none`, and a graph changes version only by a replace): `packages/workshop-session` writes to an existing
  graph in its own version, and a new graph starts at 1.1.0.
- **producers** and **commitment**: as 1.0.0 (`producers/workshop` and the frontend's interviews, principal
  `operator`, `["human", "inference"]`).

Instruction: an enrichment of `workshop` (same graph, same producers, wider targets). Verdict: `enrichment_of_existing`.

## Proposal 13: `database` 1.1.0 (`enriches: "database"`)

Written by the pre-field chantier (`docs/PRE-FIELD-BRIEF.md`, decision 3; `docs/DECISIONS.md` 16.5) without a hub, like
proposal 12: `catalog/database/1.1.0.yaml` is a copy of `database-1.1.0.yaml` without its `proposal:` line, and
`propose` reports `version: database@1.1.0 is already in the catalog` as a draft issue on a hub that runs this catalog
(expected, the proposal is recorded all the same). The operator proposes, the steward instructs
(`enrichment_of_existing`) and decides; then add the `proposal:` line after `status: published` in the catalog file,
fill the key in the table above, and restart.

- **title**: `database 1.1.0: one database graph per schema of an application`
- **why**: the application of the first field test has five Oracle schemas. A run of the DDL reader replaces the whole
  graph it names, so each schema needs its own graph; `database@1.0.0` (`cardinality: one_per_scope`) gives every
  graph of the scope `application:<app>`, `repository:<repo>` the single id `database/<app>`, and the kernel refused
  `database/toyapp-audit` in the field rehearsal (`docs/measurements/field-rehearsal.md` section 4).
- **missing_today**: a second schema of an application can only be written over the first, or under another
  application anchor, which would split the application in the views, the queue and the code scanner.
- **proposed_name**: `database`; **enriches**: `database`
- **what changes**: the graph rules only: `cardinality: many_per_scope` (a kernel cardinality added with this version,
  DESIGN 3.1) and `id_pattern: "database/{application}[-{schema}]"`: `database/<app>` for the first or only schema,
  `database/<app>-<schema>` (the schema owner in lower case) for the others, all with the application's scope. Every node
  type (`schema` included), link type and constraint is unchanged; the description says how the graphs are named.
- **producers** and **commitment**: as 1.0.0 (`producers/database`, principal `ddl` in the field zip and `ddl-pilot`
  on the pilot hub, `["tool", "inference"]`), one run per schema with `DATABASE_GRAPH`; the producer writes 1.1.0, and a
  1.0.0 graph migrates at its next run by a replace that a steward reviews (`ontology_version_change`).

Instruction: an enrichment of `database` (same producer, same types, more graphs per scope). Verdict:
`enrichment_of_existing`.

## Proposal 14: `initiative` 1.1.0 (`enriches: "initiative"`)

Recorded on the FDV rehearsal hub on 2026-10-20 (`proposal:20261020T132548Z-5e53de77e20e3cdf`). The rehearsal widened
three links of 1.0.0 before the tag: `contains` (anchoring points and epics are parts), `discussed_in` (a point, an
epic or a story is discussed too) and `examines` (a design gate examines epics and anchoring points).

Written by the Fast Design View chantier (`docs/FDV-BRIEF.md`, decisions 1, 2 and 4) without a hub, like proposals 12 and
13: `catalog/initiative/1.1.0.yaml` is a copy of `initiative-1.1.0.yaml` without its `proposal:` line, and `propose`
reports `version: initiative@1.1.0 is already in the catalog` as a draft issue on a hub that runs this catalog
(expected, the proposal is recorded all the same). The operator proposes, the steward instructs
(`enrichment_of_existing`) and decides; then add the `proposal:` line after `status: published` in the catalog file,
fill the key in the table above, and restart.

- **title**: `initiative 1.1.0: anchoring points, epics and user stories of a target process`
- **why**: the Fast Design View step of the field process asks, for each function of the target process of an
  application, where it anchors in the back end (a service, a procedure, a rule, a table, an interface), what already
  covers it on the target side and which scenario realises it; and it groups the target steps into epics with user
  stories. `initiative@1.0.0` holds the brief, the needs, the impacts and the gates, but nothing that says "this target
  step depends on that legacy element, and this existing service covers half of it".
- **missing_today**: the dependency check and the EPIC list of the Fast Design View can only be written as free text on
  an impact, which no view can count and no workshop can confirm one by one.
- **proposed_name**: `initiative`; **enriches**: `initiative`
- **what changes**: three node types: `anchoring_point` (`title`, `kind` in service, procedure, rule, table, interface;
  `coverage` in full, partial, none, unknown; `scenario` in port_to_front, existing_service, extend_service,
  new_service, new_procedure, unknown; `rationale`; optional application anchor like an impact), `epic` (`title`,
  `description`, `acceptance_criteria`, `order`) and `user_story` (`title`, `kind` in screen, bff, service, batch, other;
  `change_kind` in create, modify, impact; `complexity` in S, M, C, VC, unknown; `description`); six link types:
  `anchors_on` (concerns, anchoring point to `transaction_engine/*`, `technical/*`, `database/*`, `web_ui/*` or an
  `unresolved_reference`, a gap allowed), `equivalent_to` (concerns, to `technical/*` of another application or an
  `unresolved_reference`, a gap allowed), `concerns_step` (concerns, to `process/task`), `groups` (contains, epic to
  `process/task`), `breaks_down` (contains, epic to user story) and `delivers` (implements, user story to `process/task`,
  `web_ui/template`, `web_ui/entry_point` or `transaction_engine/*`). Anchoring points and epics join the `part` group
  (held by the initiative); two constraints are added (`anchoring_points_are_located`, `user_stories_are_in_an_epic`).
  Every 1.0.0 node type, the other link types, the graph rules and the evidence rules are unchanged: the new elements are
  hypotheses on document evidence (the brief node) or inference evidence until the architect's workshop confirms them,
  and `workshop@1.1.0` already accepts `initiative/*` targets.
- **producers** and **commitment**: as 1.0.0 (principal `agent`, `["document", "inference"]`, and the consultant for the
  workshop); a new initiative graph starts at 1.1.0, a graph written in 1.0.0 stays in 1.0.0 unless a reviewed replace
  migrates it (`ontology_version_change`).

Instruction: an enrichment of `initiative` (same graph, same producers, three more types for the design step). Verdict:
`enrichment_of_existing`.

## Proposal 15: `web_ui` 1.1.0 (`enriches: "web_ui"`)

Recorded on the CXF check hub on 2026-10-21 (`proposal:20261021T064941Z-dde5e58362946126`): the toy's two JAX-RS routes and one SOAP operation applied as
entry points of `web_ui/toyapp` in 1.1.0, each with its `code_implements` link from the technical method.

Written by the CXF entry points chantier (`docs/CXF-ENTRY-POINTS-BRIEF.md`, decision 1) without a hub, like proposals 12
to 14: `catalog/web_ui/1.1.0.yaml` is a copy of `web_ui-1.1.0.yaml` without its `proposal:` line, and `propose` reports
`version: web_ui@1.1.0 is already in the catalog` as a draft issue on a hub that runs this catalog (expected, the
proposal is recorded all the same). The operator proposes, the steward instructs (`enrichment_of_existing`) and decides;
then add the `proposal:` line after `status: published` in the catalog file, fill the key in the table above, and
restart.

- **title**: `web_ui 1.1.0: the REST resources and the SOAP operations that Apache CXF mounts, as entry points`
- **why**: the target side of the field application exposes its services through Apache CXF: REST resources annotated
  with JAX-RS and about a hundred SOAP services annotated with JAX-WS, mounted by a `CXFServlet` of `web.xml`.
  `web_ui@1.0.0` holds the servlets of `web.xml`, their dispatch values and the Spring MVC routes; the CXF endpoints
  exist in the technical graph as classes and methods only, so the Fast Design View finds an equivalent on the target
  side by its code and never by its URL or its operation name (`docs/measurements/field-rehearsal.md` section 8).
- **missing_today**: no `entry_point` says that `GET /ws/orders/{id}/status` or the SOAP operation `notifyCancellation`
  exists, which method implements it, or which template calls it.
- **proposed_name**: `web_ui`; **enriches**: `web_ui`
- **what changes**: the `kind` of an `entry_point` gains `jaxrs_route` and `soap_operation`; the description of
  `entry_point`, its `url`, `http_method`, `handler` and `declared_in` attributes and the one of `code_implements` say
  how the two kinds are read (a JAX-RS route is keyed by its verb and its URL, the CXF mount, the class path and the
  method path; a SOAP operation by `POST` and `<mount>/<service>#<operation>`). Nothing else changes: every node type,
  link type, constraint and graph rule of 1.0.0 is unchanged, and a graph written in 1.0.0 is not broken by two more
  values of an enum.
- **producers** and **commitment**: as 1.0.0 (`producers/web-ui`, principal `web-ui` in the field zip, `["tool",
  "inference"]`); the producer writes `web_ui@1.1.0` for a new graph and keeps the version of an existing graph (as
  `packages/workshop-session` does), writing no CXF entry point into a 1.0.0 graph; `ONTOLOGY=web_ui@1.1.0` migrates it
  by a replace that a steward reviews (`ontology_version_change`).

Instruction: an enrichment of `web_ui` (same graph, same producer, two more kinds of entry point). Verdict:
`enrichment_of_existing`.

## Proposal 16: `web_ui` 1.2.0 (`enriches: "web_ui"`)

Written by the OFBiz demonstrator chantier (`docs/OFBIZ-DEMO-BRIEF.md`, decision 1) without a hub, like proposals 12 to 15:
`catalog/web_ui/1.2.0.yaml` is a copy of `web_ui-1.2.0.yaml` without its `proposal:` line, and `propose` reports
`version: web_ui@1.2.0 is already in the catalog` as a draft issue on a hub that runs this catalog (expected, the
proposal is recorded all the same). The operator proposes, the steward instructs (`enrichment_of_existing`) and decides;
then add the `proposal:` line after `status: published` in the catalog file, fill the key in the table above, and
restart.

- **title**: `web_ui 1.2.0: the widgets of a widget engine and the request maps of a front controller`
- **why**: a monolith built on a front controller and a widget engine has no template written in a page language for
  its pages: a page is a named screen described in XML, composed of other screens, forms, grids and menus by
  inclusion, and its URLs are the request maps of a controller XML file whose events call a service or a method.
  `web_ui@1.1.0` has no engine for such a template and no kind of entry point for such a URL, so the user interface
  of the demonstrator's monolith cannot be written without a wrong value.
- **missing_today**: no `template` says that the screen `OrderHeaderView` exists, which decorator, forms and FreeMarker
  templates it includes, which service its action calls; no `entry_point` says that `/ordermgr/control/orderview`
  exists and which view it shows.
- **proposed_name**: `web_ui`; **enriches**: `web_ui`
- **what changes**: the `engine` of a `template` gains `widget` (one named screen, form, grid or menu of a widget XML
  file, key `template:<path>#<name>`) and the type gains two optional attributes, `widget_kind` (`screen`, `form`,
  `grid`, `menu`) and `widget_name`; the `kind` of an `entry_point` gains `controller_request` (one request map, url
  `<mount-point>/control/<uri>`, `http_method` `ANY`, handler the event); `navigates` may start from an `entry_point`
  (the response of a request that leads to another request) and `calls_code` may end on a `technical/file` (the script
  a widget action runs, when the technical graph holds the file); the descriptions of `template`, `entry_point`, its
  `url`, `handler` and `declared_in` attributes, `includes`, `navigates`, `submits_to`, `calls_code`, `renders`,
  `code_implements` and the constraint `entry_points_are_implemented` say how widgets and controller requests are
  read. Nothing is named after a product: a widget engine and a front controller are what the ontology names. Every
  other node type, link type, constraint and graph rule of 1.1.0 is unchanged, and a graph written in 1.0.0 or 1.1.0 is
  not broken by one more value of two enums.
- **producers** and **commitment**: the demo-only reader `demo/ofbiz/screens` (principal `web-ui`, `["tool",
  "inference"]`, never in the field zip); the field reader `producers/web-ui` keeps writing 1.1.0 for a new graph. A
  graph in 1.1.0 migrates by a replace that a steward reviews (`ontology_version_change`).

Instruction: an enrichment of `web_ui` (same graph, a second reader, one more engine and one more kind of entry point).
Verdict: `enrichment_of_existing`.

Amendment of 2026-10-22 (OFBiz platform brief, decision 5, `docs/DECISIONS.md` 23.5), before 1.2.0 was recorded on a
hub that keeps it: `includes` and `renders` may also end on `web_ui/template`, a template of the web_ui graph of
another application, because a platform of several applications has one web_ui graph per application and a decorator
in another application's component is a node of that graph, not a gap. Nothing else changes; the draft and the catalog
file stay identical. A hub that already registered the earlier text of 1.2.0 must be rebuilt, or the amendment proposed
again, before a reader writes such a link.

## Proposal 17: `anchors` 1.1.0 (`enriches: "anchors"`)

Written by the OFBiz platform chantier (`docs/OFBIZ-PLATFORM-BRIEF.md`, decision 1) without a hub, like proposals 12 to 16:
`catalog/anchors/1.1.0.yaml` is a copy of `anchors-1.1.0.yaml` without its `proposal:` line, and `propose` reports
`version: anchors@1.1.0 is already in the catalog` as a draft issue on a hub that runs this catalog (expected, the
proposal is recorded all the same). The operator proposes, the steward instructs (`enrichment_of_existing`) and decides;
then add the `proposal:` line after `status: published` in the catalog file, fill the key in the table above, and
restart.

- **title**: `anchors 1.1.0: a platform contains applications`
- **why**: a system made of components (one large application whose components have their own code, screens and data)
  is declared today as a flat list of applications: nothing says that they belong together, so a person who wants the
  whole system has nothing to pick, and no read can answer for the whole. `anchors@1.0.0` has `application_has_repository`
  and nothing between two applications.
- **missing_today**: no link says that `application:ofbiz` is made of `application:ofbiz-order`,
  `application:ofbiz-accounting` and the others; `list_pending_decisions` and the anchor-scoped views of the seed can
  only be asked one application at a time.
- **proposed_name**: `anchors`; **enriches**: `anchors`
- **what changes**: one link type, `application_contains` (class `contains`, source `application`, target
  `application`, `gap: never`): a platform contains a sub-application. One level is enough and the reads go no
  further. The grammar has no acyclicity constraint, so a cycle is not refused by the catalog; the reads that follow
  the link take one level and ignore an application that contains itself. Every other node type, link type,
  constraint and graph rule of 1.0.0 is unchanged. Nothing is named after a product.
- **reads**: `list_pending_decisions {anchor_id}` on an application that contains applications reads the graphs scoped
  on it and on each contained application (at most 50, the lots say which graph); the six anchor-scoped seed views
  (`tables_without_ddl`, `perimeter_resources`, `unread_material`, `datum_whereabouts`, `rule_perimeter`, `rule_map`)
  do the same in their Cypher. `find_anchors` is unchanged: the containment links are read with `find_elements` on the
  anchors graph.
- **versions**: the anchors graph is single and `replace: none`, so a graph written in 1.0.0 stays in 1.0.0 (a version
  change needs `replace_scope: graph`); a new anchors graph starts at the latest published version. A hub that must hold
  the link starts its anchors graph at 1.1.0: the demonstrator's hub is reloaded from scratch.

Instruction: an enrichment of `anchors` (same graph, one more link type). Verdict: `enrichment_of_existing`.

## Proposal 18: `view` 1.1.0 (`enriches: "view"`)

Written by the triage and maps chantier (`docs/TRIAGE-MAPS-BRIEF.md`, decision 4) without a hub, like proposals 12 to 17:
`catalog/view/1.1.0.yaml` is a copy of `view-1.1.0.yaml` without its `proposal:` line, and `propose` reports
`version: view@1.1.0 is already in the catalog` as a draft issue on a hub that runs this catalog (expected, the
proposal is recorded all the same). The operator proposes, the steward instructs (`enrichment_of_existing`) and decides;
then add the `proposal:` line after `status: published` in the catalog file, fill the key in the table above, and
restart.

- **title**: `view 1.1.0: the presentation diagram, rows that draw a graph of named things`
- **why**: the Views screen of the demonstrator listed every seed view whatever the scope and nothing drew the system.
  A person who picks a platform wants its applications and what links them, then one application's layers, then its
  most connected elements. The first two are counts over many links (how many links join the web_ui graph of one
  component to the database graph of another), not elements the hub holds, so `map` (a bounded map of hub elements,
  with the element references `run_view` returns) does not fit, and a `table` of those counts is a list of numbers.
- **missing_today**: no presentation says that the rows of a view are the nodes and edges of a diagram; the frontend can
  neither draw nor export as Mermaid a view such as the system map.
- **proposed_name**: `view`; **enriches**: `view`
- **what changes**: the `presentation` of a `view` gains `diagram`. A view of that presentation returns the columns
  `source`, `target`, `label`, `count`, `kind`: one row per edge (the names of its two ends, what the edge is, how many
  links it sums up, the relation class of those links) and one row per node that has to show on its own (`target`
  null, `label` its display name, `count` the elements it holds, `kind` what it is: `application`, or the ontology of a
  layer). The description of `presentation` says it; the description of `cypher` and the graph description now say a
  `CALL { }` subquery is a plain read that the plan check accepts (the three platform views are `UNION ALL` of
  sub-queries, one seek each) while the call of a procedure stays refused. Nothing else changes: every node type,
  attribute, link type, constraint and graph rule of 1.0.0 is unchanged, and `run_view` needs no new check.
- **reads**: `run_view` treats `diagram` as a `table`: rows, columns, `truncated` and the cursor, no `elements`, no
  `process_ids`. The frontend draws the rows (a node row has a null target) and exports them as Mermaid.
- **versions**: the `views` graph is single and `replace: none`, so a graph written in 1.0.0 stays in 1.0.0 and cannot
  hold a view of presentation `diagram` (the kernel refuses the value); a new views graph starts at the latest
  published version. The demonstrator's hub is reloaded from scratch; a field hub keeps the thirteen 1.0.0 views until
  its `views` graph is recreated. `compose/config/seed-views.ndjson` declares `view@1.1.0`.

Instruction: an enrichment of `view` (same graph, one more value of an enum). Verdict: `enrichment_of_existing`.

## Proposal 19: `process` 1.2.0 (`enriches: "process"`)

Written by the process gateways chantier (`docs/PROCESS-GATEWAYS-BRIEF.md`, decision 1) without a hub, like proposals 12
to 18: `catalog/process/1.2.0.yaml` is a copy of `process-1.2.0.yaml` without its `proposal:` line, and `propose` reports
`version: process@1.2.0 is already in the catalog` as a draft issue on a hub that runs this catalog (expected, the
proposal is recorded all the same). The operator proposes, the steward instructs (`enrichment_of_existing`) and decides;
then add the `proposal:` line after `status: published` in the catalog file, fill the key in the table above, and
restart.

- **title**: `process 1.2.0: gateways and events realised by the code and by the transaction engine`
- **why**: on the demonstrator, the gateway « Is payment term preauthorized? » of `process/ofbiz-order` stays a
  hypothesis although its decision is plain in the code: a test on the online payment methods of the order in the
  checkout helper, which authorises them or leaves the order created. The agent that wrote the service map found it and
  could only write it in the gateway's description: in 1.1.0 `implemented_by` (code to step) targets a task only, and
  `engine_realizes` a task or a gateway. If the hub has the information, it must be able to record it.
- **missing_today**: no link says which method takes the decision of a gateway, nor which method or service makes the
  state change of an end event (an order set to Rejected); the realisation rule of the kernel (DECISIONS 24.1 and 25.1),
  which applies to any node an `implements` link goes to, never sees one.
- **proposed_name**: `process`; **enriches**: `process`
- **what changes**: `implemented_by` targets `task`, `gateway` and `event` (sources unchanged: `technical/@code`,
  `database/@program`, `unresolved_reference`); `engine_realizes` targets `task`, `gateway` and `event` (sources
  unchanged); their descriptions and typical shapes say how a gateway (the condition that chooses the outgoing flow)
  and an event (the state change) are linked, the code evidence citing the file and the line. Nothing else changes:
  lanes stay actors a person confirms, `ui_realizes` stays on tasks, every node type, attribute, constraint and graph
  rule of 1.1.0 is unchanged, and a graph written in 1.1.0 is not broken by a wider target.
- **producers** and **commitment**: as 1.1.0 (`skills/kanopai-process`, principal `process`, which writes 1.2.0 for a new
  graph); the second agentic pass (`skills/kanopai-resolve`) writes the links with `code` evidence as the principal
  `agent`, which may write `process/*` since this chantier. A graph in 1.1.0 migrates by a replace that a steward reviews
  (`ontology_version_change`); the demonstrator's hub starts the graph fresh at 1.2.0.

Instruction: an enrichment of `process` (same graph, two link types with a wider target). Verdict:
`enrichment_of_existing`.

## Design notes the reviewers will ask about

**Where code-to-database links live.** They live in `data_access/<app>`, a graph made almost only of cross-graph
links, replaced by the scanner alone. Neither graph they join can retire them: a replace of `technical/<app>` or of
`database/<app>` classifies them (DESIGN 4.7). The links have no endpoint in their own graph. The kernel supports
this: a replace scope decides such a link by the graph scope (`server/src/store/lookups.ts`).

**Which way `implements` points.** VISION 6.6 defines `implements` as "A réalise B", and its example is a method
implementing a rule. DESIGN 4.3 stores `method -[implements]-> rule` in the functional graph. `code_implements`
therefore goes from the code to the treatment, screen, webservice or rule. A requirement does not point to code: it
`concerns` its subject, and the subject is implemented by code. This keeps "what implements X" one incoming
`implements` hop, whichever graph holds the link.

**What the elevation raises.** A requirement that cites a column is a `concerns` link with role `cited`. It records
what the document says, and code cannot make it truer. What code can verify is `uses_data` from the treatment (or
screen, webservice, rule) to the column. The functional agent derives it from the document (hypothesis). The
elevation skill raises it with `code` evidence on the technical node that reads the column, reached from the
executable's main file through `depends_on`. When nothing reachable uses the column, it deposits contrary `code`
evidence instead, which makes a contradiction. `code_implements` is raised by `configuration` evidence on the build
project that names the executable.

**Document evidence resolves.** In `functional`, `document` lists `resolves_evidence: [document]`, which makes the
family resolvable for the whole hub. A document evidence must then target the document node:
`{element: {key: "document:SPEC600"}}`, with the section and requirement id in `citation`. The
`{uri, section}` shape the brief describes would be downgraded to `inference`. Both shapes cap at hypothesis, so
the level is the same, but the family is then verified (VISION 6.2) rather than declared.

**Gaps under real keys.** In `database`, an object named by a statement whose kind is certain gets its own key
with a `missing_source` gap. For example, `CNTRY.tab` comments on `CNTRY_FLAG_SEPA` without declaring it in its
`CREATE TABLE`, and no file read adds the column. When the definition is found, the gap closes in place, and the
links of other graphs keep their target (they stay `intact`). A name whose kind is unknown is an `undefined_object`
instead. In `functional` and `data_access`, a name that matches nothing is a local gap node with the name kept,
reached by a link declared as a gap.

**Facts measured on the material** (they shaped the drafts):
- The technical graph has 0 of the 357 `.pc` files and 0 of the files under `Bases/`.
- A `#define` has no technical node, so the 363 `CONST_*.h` headers are file nodes only.
- 356 `NTUPLE_<TABLE>` enums have `enum_member` nodes named after columns.
- Only one `FOREIGN KEY` is declared in `Bases/Dev`.
- The 94 view definitions are in 91 files under `Tables/`, and there is no views folder.
- Some files are UTF-8 (the scheduler files), most are ISO-8859-1.
- The owner prefix `pildba.` appears about 300 times.
- `BRANCH_AMT_LIMIT_RTG` is in `CONST_branch.h` and `DBBranch.h`, but in no DDL file.
- Executable `XAdm67` exists in the code, but its main class does not match the treatment that SPEC564B gives that
  name. This is a candidate contradiction for the elevation.

**Not modelled yet** (a new version would add them): journeys (processes have their own proposal since, Proposal 4), file formats
as nodes (the layout stays on the change), the JSON object descriptors of `JSON/*.json`, which the C++ data layer is
generated from, and grants.

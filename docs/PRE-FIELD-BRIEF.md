# Pre-field chantier brief: workshop questions on every graph, one database graph per schema

Decided by the product owner on 2026-10-20, before the first field test on a client application (a server-rendered
Java web application with several Oracle schemas and a SOAP back end whose transactions are configured in XML;
`docs/FIELD-BRIEF.md`). A rehearsal of the field runbook on the neutral toy application found two blockers in
`v0.11`; this chantier removes them. No kernel change.

## 1. The two blockers

| # | Blocker | Where |
|---|---|---|
| 1 | A workshop question or note cannot concern a screen, a transaction, a check or an initiative impact: `workshop@1.0.0` restricts `concerns` (and the links written from an answer) to `process/*`, `functional/*`, `technical/*`, `database/*`, `data_access/*`. The brief assessment validates **impacts** in a workshop, and the field questions bear on **screens** and **checks**. The queue also never lists an impact at hypothesis as a question to ask. | `catalog/workshop/1.0.0.yaml`, `server/src/read/pending.ts`, `packages/workshop-session`, the frontend's interview preparation |
| 2 | The DDL reader always writes `database/<application>` with `replace: graph`: loading a second schema of the same application replaces the first. The field application has five schemas. The code scanner and the elevation resolve table names in a single `DATABASE_GRAPH` (`database/<application>`). | `producers/database`, `producers/data-access`, `producers/elevation`, the skills |

## 2. Decisions

| # | Decision | Why |
|---|---|---|
| 1 | **`workshop@1.1.0`** (`enriches: workshop`): the link types `concerns`, `decides` and `contradicts` (whichever of them points at an element of another graph) accept `web_ui/*`, `transaction_engine/*` and `initiative/*` as targets, next to the five ontologies of 1.0.0; the typical shapes add `question->process/gateway`, `question->web_ui/template`, `question->web_ui/entry_point`, `question->transaction_engine/check`, `question->initiative/impact`, and the same for `note`. Published through the proposal path (`docs/proposals/README.md`, proposal 12). The code pins `workshop@1.1.0` (`WORKSHOP_ONTOLOGY` in `packages/workshop-session/src/batch.ts`, the READMEs); the hub keeps `workshop/<app>` graphs written in 1.0.0 (pure deltas, no replacement). | The session model, the closure batch and the frontend already take any element ref; only the ontology refuses. A minor version is the catalog's way. |
| 2 | **The queue lists initiative impacts** (`initiative/impact` at `hypothesis` or `to_confirm`) as `question_to_ask`, audience `business`, with their own French and English messages ("impact d'initiative encore en hypothèse : à confirmer ou refuter par le métier"), so that « Préparer un entretien » offers them as validation questions. `initiative/gate` at hypothesis is a `governance_decision` for the audience `governance` ("gate à prononcer"). Nothing else of the initiative graph enters the per-element items (needs, briefs and acceptance criteria stay lots of agent work). | Decision 1 lets the question exist; this decision makes the queue propose it. `server/src/read/pending.ts` already does this for process tasks and gateways (`EXPERT_TYPES`). |
| 3 | **One database graph per schema**: `producers/database` takes `DATABASE_GRAPH` (default `database/<APP>`, unchanged); when an application has several schemas, each run names its graph `database/<app>-<schema>` (the schema owner in lower case, e.g. `database/toyapp-audit`), and the delta header's `scope` stays the application's anchors. The README says so, and `kanopai producer database` of the field zip passes the variable through as it does for the others. | No kernel change: a graph id is free text under the ontology's `write.graphs` glob (`database/*`), the ontology does not enforce the template, and the views already collect every `database` graph of an application (`g.ontology = 'database' AND $application IN g.scope`). |
| 4 | **The code scanner and the elevation resolve names across every database graph of the application**: `DATABASE_GRAPH` accepts a comma-separated list; when unset, the producers read the graphs of ontology `database` scoped on `application:<APP>` (`list_graphs`) and search them in that order; a name found in two graphs is an `ambiguity` gap with both candidates, as the scanner already does for two tables. The Java profile does the same. | Five schemas on the field; a name is resolved where it lives. |
| 5 | The toy application gets a **second schema** `fixtures/toy-webapp/db-audit/` (owner `AUDIT`, the table `ORDER_AUDIT` the DAO writes to and that the first schema lacks) so that the tests of decisions 3 and 4 run on it: after both schemas are loaded, the `embedded_sql` link to `ORDER_AUDIT` resolves to `database/toyapp-audit` instead of being a gap. | A measured proof, on the toy, that the field case works. |
| 6 | Skills (`kanopai`, `kanopai-codegraph`, `kanopai-process`, `kanopai-brief-assessment`, `kanopai-project-skills`, `kanopai-operate`, `kanopai-workshop`) and `catalog/database/1.0.0.yaml`'s description say "one database graph per schema, `database/<app>-<schema>`" where they said `database/<app>`; `kanopai-workshop` says a question may concern a screen, a transaction, a check or an impact. | The consultant's agent reads the skills, not this brief. |
| 7 | Models: Opus 5.5 on package P1 (ontology, read layer, frontend); Sonnet on package P2 (producers) and the docs. | Token budget. |

## 3. What done means

- P1: `catalog/workshop/1.1.0.yaml` validated by the loader tests and listed in `docs/proposals/` (proposal 12, published
  on the local hub by the orchestrator, key recorded); `WORKSHOP_ONTOLOGY` is 1.1.0 and the closure of a session with a
  question on a `web_ui/template`, a `transaction_engine/check` and an `initiative/impact` validates against the new
  ontology in the unit tests of `packages/workshop-session` and `producers/workshop`; `list_pending_decisions` lists an
  impact at hypothesis as `question_to_ask` (business) and a gate as `governance_decision`, in both languages, with
  tests on the fake store; the frontend's interview preparation derives the `validation` kind for an impact (test on the
  toy fixture).
- P2: `producers/database` writes `DATABASE_GRAPH`; `producers/data-access` (both profiles) and `producers/elevation`
  resolve across several database graphs; the toy's second schema exists; the unit tests cover the resolution across two
  graphs and the ambiguity case; the READMEs and skills are updated.
- `pnpm lint` and `pnpm test:unit` green; `docs/DECISIONS.md` part 16 (French) records the agents' decisions;
  `docs/MVP-STATUS.md` section 13 says what the orchestrator checks on the zip hub (the rehearsal of
  `docs/measurements/field.md` played again with two schemas and a question on an impact).

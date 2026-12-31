# Process graph: the settlement of a stock order on pilot (2026-10-15)

Chantier `docs/PROCESS-BRIEF.md`. Everything below was run on the live hub by the orchestrator after the agents' work was merged into `feat/process`.

## 1. Ontology `process@1.0.0`

Entered by the proposal path: proposal `proposal:20261015T131045Z-e719405186cd14d1` (by `agent`), instruction with verdict `new_graph_type` (functional is per document, a process per process; order, lanes, events and gateways have no place in functional; tasks link to functional nodes instead of restating them), decision approved by `steward` with a commitment, release `ontology:process@1.0.0` with `released_from`. Three governance submissions, all auto-approved. Minimal BPMN subset: `process`, `lane`, `task`, `event`, `gateway`, `data_object`, `unresolved_reference`; links `process_contains`, `lane_member` (contains), `starts_with`, `ends`, `sequence_flow` (precedes), `message_flow`, `uses_data` (depends_on), `realizes`, `implemented_by` (implements, stored from the implementing thing to the task). One graph per application (`process/{application}`), a kernel limit on graph ids (one slash, anchor types only) recorded as a decision.

## 2. Discovery (agent run, not submitted by the agent)

Sources: `XSord01` to `XSord04` and their shells, `CStockOrder.cpp`, the order dialogs, SPEC564B sections 1, 2.1.4 and 2.3.4, and the hub graphs. 138 references resolved with `get_element` before any link (search before create). The model follows a sale order; purchase specifics are workshop questions.

| Element | Count |
|---|---|
| Lanes | 6: back-office (actor), XSord01, XSord02, XSord03, XSord04 (systems), Depository (external) |
| Tasks | 17: 9 script, 1 send, 7 user |
| Events | 7: 1 start (message), 1 intermediate (message), 5 end |
| Gateways | 7, all exclusive |
| Sequence flows / message flows | 37 / 2 |
| Data objects | 10: 3 files, 7 groups of tables |
| Links to `functional/pilot` | 77 `realizes` (47 requirements, 17 rules, 7 treatment, 6 screens) |
| Links to `technical/pilot` | 54 `implemented_by` (47 methods, 7 functions) |
| Links to `database/pilot` | 61 `uses_data` to 22 tables and `SORD.SORD_STAT` |
| Declared gaps | 27: 4 `unresolved_reference` nodes (treatments `XSord02.exe`, `XSord03.exe`, `XSord04.exe` and the screen "Détail d'une instruction SETL", absent from the SPECs read), 5 `realizes` to them, 18 `uses_data` to tables whose DDL is absent from `Bases/Dev` (`LSOR`, `VHOLD2SORD`, `VSALE`, `SETI`, `SETR`) |
| Evidence | 421: 149 `document` (SPEC564B), 272 `inference` with file:line citations |

Submission `s-20261015T134654Z-e93b4beaffc7d56a` by `process-pilot` on behalf of `operator`: 345 items, auto-approved (new graph, nothing broken elsewhere), `process/pilot` version 1. The producer's offline BPMN checks: 0 errors, 0 warnings.

## 3. Elevation on the process graph (generalized producer, profile `process`)

Run `elevation-20261015T134723Z`, 14,272 MCP calls, 57 s; submission `s-20261015T134820Z-5f803d1ac88d17f6`, auto-approved, version 2.

| | |
|---|---|
| Links examined (`implemented_by`, `uses_data`) | 115 |
| Raised to `asserted` with `code` evidence | **79** (69 %): 41 by a method reached, 18 by an `embedded_sql` link, 13 by text in a reached method, 6 by the start node's own code, 1 via references |
| Searched, not found | 7 |
| Gaps (tables without DDL) | 18 |
| No executable to start from | 11 |
| Depth of the proof | 0 to 8 hops, most at 1 to 4 |

The 17 task nodes stay at `hypothesis`: their own evidence is the document and the agent's inference; the links to code and data are what the code proves. A task becomes `confirmed` only by the workshop.

## 4. From the process to the line of code

`traverse` from `task:settlement-stock-order/reconcile-setl-instructions`, classes `implements` and `depends_on`, both directions, depth 3, across the five graphs: 600 nodes (truncated at the budget), 496 technical methods including `RapprocherSETL` and `main`, 39 Pro*C functions, tables `SETI` and `SETR` at hop 3. The export writes `settlement-stock-order.bpmn` (BPMN 2.0 with DI, well-formed) and `settlement-stock-order.html` (standalone viewer with the evidence panel) under `producers/process/runs/process/pilot/` (git-ignored: client vocabulary).

## 5. Open for the workshop

The discovery agent left 17 questions in its run notes (sender of FSORDEXEC, purchase orders, COMPTA A VENTILER handling, pre-settlement ordering, orders without SETL, manual Dénouer, rejected and suspended instructions, scheduling, trade confirmation, CRN settlement, old orders, VESTING A VENTILER ordering, ATT COMPTA, lanes, manual controls, business vocabulary). The product owner's answers enter as `human` evidence through a delta, as in the pilot's arbitration.

## 6. The workshop with the product owner (2026-10-15) and the final state

Twelve of the seventeen questions were answered by the product owner (pilot expert) through the orchestrator (eleven with a yes carrying `human` evidence, one, Q7, with "I do not know", recorded on 2026-10-16 as the `unknown` answer of session 1 in `workshop/pilot`); an agent turned the answers into a delta (`workshop-2026-10-15.ndjson`, 82 items, kept in the scratchpad: client vocabulary), validated with the producer (0 errors) and submitted by the person principal `operator`.

| Submission | Result |
|---|---|
| `s-20261015T140948Z-6a07a9815d29088c` (workshop, by `operator`) | `pending_review` for `removes_other_contributors` (two flows of the discovery agent retired, three of its elements rewritten), approved by `steward`, `process/pilot` v3. 10 nodes upserted (2 lanes, 3 tasks, 2 gateways, 1 `unresolved_reference`), 33 links created, 2 retired, 58 evidence created (11 shared `human` evidence, one per answered question, cited 77 times; 47 `inference` on code). Transitions: 38 `hypothesis` → `asserted`, 28 new `asserted`, 3 new gaps, 10 new `hypothesis`. |
| `s-20261015T141109Z-cf31bb9c9142c7a6` (elevation re-run) | 130 links examined, **87 raised**, 14 absent, 18 gaps, 11 no executable; 5 more `hypothesis` → `asserted`; v4. |

What the answers changed: an external lane for the order giver with a message flow to the start event; the purchase branch after the definitive accounting (sale-or-purchase gateway, ATTENTE ENCAISSEMENT, automatic SEPA direct debit, its outcome gateway, a manual direct-debit task found in the code only); the depository flow confirmed as default of the settlement trigger; a trade-confirmation task (`XSord05`, its own lane); the CRN accounting settlement recorded as a sub-process gap; human confirmation of the lanes, the manual imputation step, the "ordres spécifiques" branch, the order of the SETL instruction and the vesting allocation, the suspended-instruction wait, and the business vocabulary of the 17 original tasks.

Final state of `process/pilot` v4: 60 nodes, 324 links; 8 lanes, 20 tasks, 9 gateways, 7 events, 43 sequence flows, 3 message flows. Tasks: **7 `confirmed`** (human evidence), **12 `asserted`** (code evidence), 1 `hypothesis` (`generate-direct-debit-manually`, read in the code, not yet shown to the product owner). Graph statuses: asserted 150, hypothesis 204, gap 30. The BPMN export (20 tasks, 8 lanes) and the HTML page were regenerated.

Still open: Q4 (pre-settlement ordering), Q7 (rejected instruction handling), Q9 (scheduling), Q12 (old orders), Q14 (ATT COMPTA), Q16 (manual settlement controls), the CRN sub-process, and two questions the workshop agent raised from the code: **Q18**, the code generates the SEPA direct debit (or sets ECHEC PRELEVEMENT) at reconciliation, before the definitive accounting, and ECHEC PRELEVEMENT even prevents the DENOUE status (`CStockOrder.cpp:12215-12221`), whereas the product owner placed the direct debit after the definitive accounting: the model follows the product owner, the code says otherwise, to settle; **Q19**, what moves a purchase from ATTENTE ENCAISSEMENT to TRAITE.

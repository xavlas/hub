# OFBiz demo load: measurements

Written by demo/ofbiz/load/load.sh on 2026-10-22, status: complete.
Codebase: a12cafc. Total: 295 s.

| Step | Graph | Seconds | Items | Gaps |
|---|---|---|---|---|
| app add ofbiz | anchors | 1 | n/a | n/a |
| component anchors | anchors | 2 | n/a | n/a |
| kanopai index | technical/ofbiz | 93 | 49159 | n/a |
| kanopai submit | technical/ofbiz | 57 | 322279 | n/a |
| groovy | technical/ofbiz | 5 | 1674 | n/a |
| entity-model | database/ofbiz | 12 | 38829 | n/a |
| data-access | data_access/ofbiz | 9 | 4461 | n/a |
| screens framework | web_ui/ofbiz-framework | 6 | 1612 | 142 |
| services framework | transaction_engine/ofbiz-framework | 5 | 1635 | n/a |
| screens order | web_ui/ofbiz-order | 6 | 3186 | 177 |
| services order | transaction_engine/ofbiz-order | 6 | 2170 | n/a |
| screens accounting | web_ui/ofbiz-accounting | 6 | 6211 | 74 |
| services accounting | transaction_engine/ofbiz-accounting | 6 | 3519 | n/a |
| screens party | web_ui/ofbiz-party | 6 | 2263 | 82 |
| services party | transaction_engine/ofbiz-party | 5 | 1123 | n/a |
| screens product | web_ui/ofbiz-product | 6 | 4764 | 122 |
| services product | transaction_engine/ofbiz-product | 6 | 3881 | n/a |
| screens manufacturing | web_ui/ofbiz-manufacturing | 6 | 1015 | 10 |
| services manufacturing | transaction_engine/ofbiz-manufacturing | 6 | 327 | n/a |
| screens humanres | web_ui/ofbiz-humanres | 5 | 2225 | 3 |
| services humanres | transaction_engine/ofbiz-humanres | 6 | 599 | n/a |
| screens marketing | web_ui/ofbiz-marketing | 6 | 2092 | 41 |
| services marketing | transaction_engine/ofbiz-marketing | 5 | 465 | n/a |
| screens workeffort | web_ui/ofbiz-workeffort | 6 | 838 | 55 |
| services workeffort | transaction_engine/ofbiz-workeffort | 5 | 753 | n/a |
| screens content | web_ui/ofbiz-content | 6 | 2000 | 27 |
| services content | transaction_engine/ofbiz-content | 6 | 1444 | n/a |

## Triage and maps (2026-10-22, hub reloaded from scratch on v0.18-21)

With the kernel's realisation rule, the 19 tasks of the order-to-cash map are `asserted` (basis `realized`: a screen, a
service or a method proven by a reader realises each) and leave the queue: the platform's queue falls from 89 to 59
items (6 questions left: the gateways and events nothing realises; 52 lots of agent work; 1 of material). Triage: 29
lots `agent_resolvable` (each with the arguments of `kanopai-resolve`), 28 `reader_to_add`, 2 `human`; the 88,441
library references are `out_of_perimeter`, hidden by default. The three platform views on `application:ofbiz`:
`system_map` 69 rows in 391 ms, `application_layers` 18 rows in 237 ms, `component_map` 200 nodes in 268 ms.
Proposals 16 (`web_ui@1.2.0`) and 18 (`view@1.1.0`) recorded on this hub.

## The second pass (`kanopai-resolve`, 2026-10-22)

One Sonnet run on the lot `technical/ofbiz` / `unresolved_target` (50 of 64,964 elements, 10 minutes, 200 k tokens):
38 declared `unresolvable` (30 JDK receivers such as `Locale` or `String`, 7 vendored JavaScript bundles, 1 JavaScript
built-in) and 12 `resolved` with the target named (fluent `EntityQuery` chains, a multi-catch's common ancestor, an
overload). The 50 verdicts applied in one submission (`technical/ofbiz` v3); the lot fell by 38, then by the 12 resolved
once a resolved verdict leaves the queue too (fixed after the run). What the run says to the readers rather than to
agents: resolve a receiver by its declared type and declare JDK receivers `external_dependency`, a string literal is a
`String`, propagate the return type of fluent chains, pick the overload by arity, treat vendored bundles as out of
perimeter; and `src/test` was excluded at the root only (fixed: a slashed entry matches anywhere in the tree). The
skill's example put the verdict under `attributes` (fixed).


## Frontend round 4, phase 1 (2026-10-22, hub recreated from scratch on v0.19-13, `kanopai-v0.19-13-g0095f95`)

The load above is this reload (the same codebase, the same readers; the order-to-cash map submitted after it). With the
two kernel rules of `docs/DECISIONS.md` 25.1, the 19 tasks of the order-to-cash map stay `asserted` but their basis is
`realized_unverified` (every realising link is an agent's hypothesis): the platform's queue rises from 59 to 90 items,
25 questions (the 19 tasks as "réalisation à vérifier par un agent" and the 6 gateways, all `agent_resolvable` with the
arguments of `kanopai-resolve`), 63 lots of agent work, 2 of material; by triage 48 `agent_resolvable`, 28
`reader_to_add`, 3 `human`, 11 `out_of_perimeter` (hidden). The queue of `application:ofbiz-order` holds 41 items (25
questions, 15 lots, 1 material). The proposals of `v0.19` are not re-recorded on this hub (their keys are in the catalog
files).

## Frontend round 4, phase 2 (2026-10-22, hub recreated from scratch on v0.19-42, `kanopai-v0.19-42-gafcd93e`)

The load above is this reload. The two seed views revised in phase 2 (`docs/DECISIONS.md` 25.4) run on Neo4j:
`view:application_layers` 19 rows in 758 ms on `application:ofbiz` and 17 rows in 64 ms on `application:ofbiz-order`
(which now shows the methods and tables its links reach); `view:task_code_paths` 158 rows on `process/ofbiz-order`
(screens and services followed); `view:system_map` 69 rows in 418 ms.

## Frontend round 4, phases 3 and 4 (2026-10-22, hub recreated on v0.19-78, `kanopai-v0.19-78-ge8a8ead`)

The load above is this reload. The platform's queue holds 90 decisions and no question for a person: 88 agent work, 2
material; by triage 35 `agent_resolvable` (the 278 elements of the order-to-cash map, in three families of the
second-pass block), 13 `reader_to_improve` (67,826 elements: CodeGraph's unresolved and guessed calls, the screens
reader's guessed decorators and menus), 28 `reader_to_add`, 3 `human`, 11 `out_of_perimeter` (hidden). The rule views
of a component read its platform's graphs: `view:rule_perimeter` on `application:ofbiz-order` for « Store the order »
returns 200 rows (truncated) in 197 ms, after the second hop stopped following a table's columns (it listed 196 columns
before): the 9 tables, the 2 Java methods and the 2 services at one hop, then the methods and files that touch the same
tables. `view:rule_map` answers in 135 ms.

## The first second pass played from the queue's button (2026-10-22, `process@1.2.0`, hub `kanopai-v0.20-8-g310621d`)

The prompt of « Lancer la seconde passe » on `application:ofbiz-order`, with only the family « Éléments de processus non
réalisés » ticked (15 elements of `process/ofbiz-order` in four unfolds by type), played as written: the orchestrator as
the lead agent (the checks of section 0, the report), one Sonnet sub-agent for the family (7 minutes, 211 k tokens, one
run, one submission of 15 items applied at the first try).

| Outcome | Elements |
|---|---|
| Settled by the code (`implemented_by` with `code` evidence, the link `asserted`, the node `asserted` with basis `realized`) | 4: « Is payment term preauthorized? » and « Is payment authorized? » (`CheckOutHelper.processPayment`, lines 1183 and 1218), « Customer order received » (`ShoppingCartEvents.initializeOrderEntry`, line 1640), « Order rejected » (`OrderChangeHelper.rejectOrder`, line 94) |
| Unresolvable, back as questions for the business with the agent's note | 11: 4 gateways no code decides (a merge, a parallel split, a parallel join, a split made by two data rules), 1 end event no code writes as one state, 5 lanes, the process |

The queue of `process/ofbiz-order` went from 36 decisions (35 agent work) to 32 (11 questions for a person, 20 agent work,
1 material); the family's report was deposited on « Payment received? » with its verdict kept (advice `accept`). The panel
« Passes d'agent » first showed « 15 tranchés, 100 % » and « 8 soumissions »: fixed (it reads the report's counts, counts
a submission once, and the estimate counts one run per graph, not per unfold).


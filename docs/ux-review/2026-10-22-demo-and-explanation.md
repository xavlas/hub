# UX review, 2026-10-22: the demonstration and the explanation of a codebase

Reviewer: Claude (product and UX review, no code changed). Hub: the OFBiz demo hub (`kanopai-v0.19-darwin-arm64`,
platform `application:ofbiz`, ten component applications, 27 graphs, `process/ofbiz-order`). Branch at review time:
`feat/triage-maps` (`5499a04`).

## How this was reviewed, and its limits

- **Code**: `frontend/src` (App, chrome, every page and component of the journeys, explorer, views, process and queue
  screens; the interview and workshop screens only skimmed), the frontend tests and their fake MCP
  (`frontend/test/fake-mcp.ts`, `frontend/test/fixtures/`), and the briefs listed in the request.
- **Payloads**: every number below comes from the live demo hub through `demo/ofbiz/load/mcp.ts` (principal `agent`):
  `find_anchors`, `list_graphs`, `get_graph`, `find_elements`, `get_element`, `get_evidence`, `traverse`,
  `search_existing`, `list_pending_decisions` on `application:ofbiz` and `application:ofbiz-order`, and `run_view` on
  `view:system_map`, `view:application_layers`, `view:component_map`, `view:task_code_paths`, `view:process_bpmn`,
  `view:unread_material`.
- **Geometry**: the sizes of the drawings were obtained by running the frontend's own pure functions on the real
  payloads (`layoutDiagram` of `frontend/src/components/views/diagram.ts`, `toMermaidDiagram` of `packages/mermaid`),
  and by re-running the ring layout of `frontend/src/components/map/map.ts` on the component maps.
- **Browser**: the coordinator allowed a look at the real screens, but typing the hub key into the key gate was refused
  by the permission system, so the only screen seen is the key gate itself (finding 22, marked *observed in the
  browser*). Everything else is reasoned from the code and the payloads; where a pixel size is given, it is computed,
  not seen.

## 1. Verdicts

**Axis A, the ten-minute demonstration.** On the OFBiz hub, a consultant cannot show today, in ten minutes, how code
and documents become knowledge that answers questions, without hitting a wall in the first three clicks. The entry
page reads nothing from the hub; a first visit opens on *OFBiz Work effort* (the first anchor by id), not on the
platform; on the platform, three of the sixteen links of *Parcours* lead to a process graph that does not exist
(`process/ofbiz`) and six lead to forms that ask for a key nobody in the room knows. The default view of the
platform, the system map, is drawn as a 3,143 × 196 px ribbon with anchor ids as labels and 58 curved edges, and
nothing on it can be clicked. The strongest moment the hub has, the order-to-cash BPMN written from documents whose 19
tasks the code raised to `asserted`, loses its punchline: a click on a task shows two sequence flows and a lane, never
the screens, services, methods and tables the hub holds for it, because the panel asks `traverse` for the task's own
graph only. The queue (step 6 of the script) shows counters that contradict each other: "71 décisions en attente" and
"À traiter (70 462)". The ten-minute script of `docs/DEMO-EIL.md` is written for the toy; there is no OFBiz script, and
OFBiz has no functional graph for its "Règles métier" steps. The three worst problems are small to fix (section 4).

**Axis B, explaining a codebase to someone who does not know it.** A newcomer cannot learn from the UI what OFBiz is
made of. The names are kernel ids (`technical/ofbiz`, `web_ui/ofbiz-order`, eyebrow `transaction_engine@1.0.0`); the
application page has no description and no summary of its parts; the counts mix nodes and links and are dominated by
what the readers could not resolve (149,962 of the 323,953 elements of `technical/ofbiz` are gaps, 46 %). The
drill-down goes application → graph → the first 50 nodes in index order (22 of them gaps labelled `df`, `p`,
`contexts.addFirst`) → element, and stops there, since the element page cannot see across graphs. The layers view is
the right idea but speaks in type names (`entry_point`, `template`, `step`), leaves the 3,564 services disconnected
from everything else, and on a component (Order) shows neither code nor tables, which belong to the platform. The
kernel already holds the pieces of a good explanation (the system map rows, the layers counts, the 118 realisation
links of the process, the process itself); the UI does not assemble them into "system → application → layer →
element".

## 2. The four pain points named by the product owner

**Parcours as an entry point: low value today.** It is not the landing page (`App.tsx`: the index route is the queue);
`JourneysPage.tsx` reads nothing from the hub beyond the selected application, so the first screen shows no number, no
picture, nothing about OFBiz. Of its 16 links (`journeys.ts`), on `application:ofbiz`: 4 go to the bare explorer root
(including "Retrouver la règle dans l'explorateur" and "Explorer le voisinage d'un élément", which need a search the
link does not carry), 2 to the queue, 1 to `view:unread_material` (whose first rows are `technical/ofbiz` gaps with
examples such as `"".equals`), 6 to views whose required parameter is empty (`prefixes`, `datum`, `rule`), and 3 to
`process/ofbiz` (graph page "Graphe introuvable.", and `view:task_code_paths` with that graph preset). None links to the
three maps built for the platform (`system_map`, `application_layers`, `component_map`). The four journeys are the right
questions; as a page of links they are a table of contents, not a demonstration.

**Does the explorer explain a system to a newcomer: no.** Names: graph ids and `ontology@version`. Counts: nodes and
links as two numbers, status chips in English with raw numbers (`gap 149962`). Labels: the platform is called `ofbiz`
(lower case) with the description "Application ofbiz, declared on site with kanopai app add." (not shown anyway). The
platform page shows 3 graph cards then a "Sous-applications" table whose rows say only "3 graphes". Drill-down: the
graph page lists types sorted by count, so link types come first (`unresolved_calls` 81,486, `calls`, `contains`), and
the element list is the first page of the index; the element page lists links "par classe et par graphe" but only ever
one graph (finding 1). Search on the platform does not reach the components (finding 5).

**The views screen's defaults and the diagram presentation: the defaults are right in intent, wrong in effect.** The
list shows all 16 seed views on every application (the filter is on `anchor_ref`, which no seed view carries), with
English names and about 2,200 words of English descriptions; 5 of them cannot answer on OFBiz (four initiative views
and the target-process coverage). The default view is only a link on the list; it runs when opened. The `diagram`
presentation is a generic layered layout: on the system map it produces a ribbon 16 times wider than tall, on the
layers view it works on the platform (8 nodes, 1,284 × 132 px) but with raw type names. The `map` presentation of the
component map draws 200 nodes in a viewBox of about 2,300 units into at most 640 px: labels at about 3 px.

**Do the process view and the service map read as a story: half.** The BPMN of order-to-cash is the best screen of
the product: a real process, lanes, 19 tasks painted `asserted` by the code, gateways and events in `hypothesis`, a
panel on click. But the story stops at the diagram: what realises each task (61 `ui_realizes` from screens, 25
`engine_realizes` from services, 32 `implemented_by` from methods, 61 `uses_data` to tables) is shown neither on the
tasks nor in the panel. The paths view that should tell it (`view:task_code_paths`) returns 72 chains in which "Store
the order" appears 18 times, two of the five steps of every chain are link keys of 150 to 200 characters, and screens
and services are not followed. The service map as a picture of services (the transaction-engine layer) is an island in
the layers diagram.

## 3. Findings

Severity: **blocking** (the demo or the explanation fails on that screen), **major** (works, but misleads or loses the
client), **minor** (friction).

| # | Finding | Where (file, screen) | What the client sees | Why it hurts | Severity |
|---|---|---|---|---|---|
| 1 | The links of an element never cross graphs. `traverse` is called without `graphs`; the kernel then keeps the start graph and `anchors` (`server/src/read/traverse.ts`: `requestedGraphs ?? [startGraph, ANCHORS]`) and returns the rest only as `frontier` counts, which the frontend ignores. The fake MCP ignores the graph scope, so the tests pass. | `components/Inspector.tsx`, `components/workshop/ElementLinks.tsx`, `components/explorer/Neighbourhood.tsx`; the process panel, the workshop, the explorer element page | Task "Store the order": 3 links (two `sequence_flow`, one `lane_member`). The hub holds 4 realisation links (`OrderServices::createOrder`, `CheckOutHelper::createOrder`, services `storeOrder`, `resetGrandTotal`) and 9 `uses_data` (OrderHeader, OrderItem…). Entry point `/ordermgr/control/processorder`: 4 of 6 links; the task it realises and the Java method behind it are missing. | The cross-graph link is the product's thesis; on screen it does not exist. Drill-down from a step to the code stops at the first click. | blocking |
| 2 | The system map, default view of the platform, is a ribbon of 3,143 × 196 px: 11 nodes in 8 columns, 58 curved edges, about 38 pairs of edge labels overlapping (estimated from the layout's label positions); node labels are anchor ids with counts (`application:ofbiz-order (2 592)`); nodes are not clickable (`ResultDiagram.tsx` has no navigation); each component has two opposite arrows to the platform (`implements 269`, `depends_on 190`) whose meaning is not said. | `components/views/ResultDiagram.tsx`, `diagram.ts`; Vues → System map | A thin strip to scroll sideways, roughly a third of it visible at 1,440 px, the platform at the far left, Order and Framework at the far right. | The one picture meant to show "the whole system" cannot be read or used to drill down. | blocking |
| 3 | A first visit selects the first anchor by id, not the platform: `HubContext.tsx` falls back on `applications[0]`, which is `application:ofbiz-workeffort` on this hub. The platform's label is `ofbiz`, its description a launcher boilerplate. | `chrome/HubContext.tsx`; every screen | The demo opens on "OFBiz Work effort" (process: none, queue: Work effort's lots). | The consultant must fix the selector before saying a word; the platform looks like the least finished item of the list. | major |
| 4 | Parcours is static, not the landing page, and on the platform 3 of 16 links lead to `process/ofbiz` (absent), 6 to views with an empty required parameter, 4 to the explorer root; no link to the three maps. | `pages/journeys/journeys.ts`, `App.tsx`; `/parcours` | Four cards of link text; "Voir le processus" → "Graphe introuvable."; "Lire le périmètre de la règle" → a form asking for `rule (string)`. | Step 1 of the script fails on OFBiz; the page tells nothing about the application. | major |
| 5 | Search on a platform reads only the platform's own graphs, and gaps outrank real elements. | `components/explorer/useSearch.ts` (`search_existing` on the selected anchor only); Explorateur → Aller à un élément | On `application:ofbiz`: "Store the order" → 20 hits, all technical (`this.getDelegator().store`…), the task absent; "OrderHeader" → 18 of 20 hits are `unresolved_reference` gaps, the table is 12th; "order" → 19 files and a field. | The first question a client asks ("where is X") returns noise from the entry the demo starts on. | major |
| 6 | The views list ignores the scope: the filter keeps views without `anchor_ref`, i.e. all 16; names and descriptions are English (33 to 235 words each, about 2,200 in all); 5 views cannot answer on OFBiz. Decision 5 of `docs/TRIAGE-MAPS-BRIEF.md` asked for a scope filter. | `pages/views/ViewsPage.tsx`; Vues | 16 cards: "Epics of an initiative", "Coverage of a target process", "Perimeter of an impact"… beside "System map". | The client cannot tell which question the hub can answer here; the consultant scrolls past English paragraphs. | major |
| 7 | The queue's triage chips count the wrong thing: the kernel returns `counts.by_triage`; the frontend reads a top-level `summary` (the shape of the test fixture) and falls back on counting the items read, a lot counting its elements. The frontend sends no `triages` parameter, so the hidden out-of-perimeter items can never be shown. | `components/queue/usePendingQueue.ts`, `triage.ts`, `test/queue-triage.test.tsx`; File de validation | On the platform: "71 décisions en attente", then "À traiter (70 462)", "Un agent peut trancher (68 085)", "Lecteur à ajouter (2 019)", "Une personne (358)", "Hors périmètre (0)". The kernel says 29, 28, 3 and 11. The line "11 hors périmètre masqués" never appears. | Two numbers for the same thing on one screen; the triage, the point of the last chantier, looks broken. | major |
| 8 | The component map is unreadable: 200 nodes on rings, viewBox of 2,278 (platform) and 2,984 (Order) units in a box of at most 640 px, so 11 px labels render at about 3 px; centred on the most linked element, a Groovy file (`OrderReturnServicesScript.groovy`) on the platform and the template `CommonQuoteDecorator` on Order; 59 unlinked nodes on the platform's outer ring; colour by status only (nearly all `asserted`), no type legend, no edge label. | `components/map/map.ts`, `NeighbourhoodMap.tsx`, `views/ResultMap.tsx`; Vues → Most connected elements | A grey disc of dots; the types (61 tables, 68 templates, 31 files on the platform) cannot be told apart. | The drill-down step between layers and elements gives nothing to read. | major |
| 9 | The layers diagram speaks in type names and leaves the services disconnected: `transaction → step → check` (3,564 / 3,564 / 1,473 on the platform) has no edge to entry points or methods; on a component the code and the tables are missing, since they are scoped on the platform (Order: 5 node rows, `method` only as an edge end with no count, no `table`, no `column`). | `view:application_layers` (seed view), `ResultDiagram.tsx`; Vues → Layers of an application | Platform: `entry_point (7 012) → template (3 969) → method (15 812) → table (852) → column (12 995)`, and apart `transaction → step → check`. Order: `entry_point`, `template`, `method`, and the island. | OFBiz is a service platform; the picture says its services touch nothing, and Order has no data. | major |
| 10 | Graph cards and graph pages lead with what the readers could not resolve. | `components/explorer/GraphCard.tsx`, `StatusSplit.tsx`, `pages/explorer/GraphPage.tsx`; explorer | `technical/ofbiz`: "Nœuds 76 973 · Liens 246 980", chips `asserted 172018`, `gap 149962`, `hypothesis 1973` (no thousands separator in chips); "Par type" starts with `unresolved_calls 81 486`, `calls`, `contains`, `unresolved_reference`; the first page of elements holds 22 gaps of 50, labels `df`, `p`, `contexts.addFirst`. | The client's first impression of the code is that half of it is missing, and the first elements shown are fragments. | major |
| 11 | Names are kernel ids everywhere and the application has no summary. | `ExplorerPage.tsx`, `GraphCard.tsx`, `TopBar.tsx`; explorer | Cards titled `technical/ofbiz`, `data_access/ofbiz` (7 nodes, 4,454 links), `database/ofbiz`, eyebrows `technical@1.0.0`; the anchor's `description` attribute is never displayed. | Nothing says "this is the code, these are the screens, these are the services, this is the data". | major |
| 12 | The process view shows status only: no task carries what realises it, the panel cannot show it (finding 1), "Masquer les data objects" is offered although OFBiz's process has none, the header counts are English words. The links are already in the browser: `readProcessGraph` reads every link of the process graph, the cross-graph ones included. | `pages/process/ProcessPage.tsx`, `components/bpmn/diagram.ts`, `BpmnViewer.tsx`; Processus en grand | "5 lanes · 19 tasks · 6 gateways · 3 events · … flows"; blue tasks, purple gateways; a click on "Store the order" shows its inference evidence and two flows. | The punchline (the documents' process is realised by this code and these tables) is invisible. | major |
| 13 | `view:task_code_paths` does not read as a story: 72 chains, "Store the order" repeated 18 times (once per table), "Create the sales invoice" 12 times; the `implemented_by` and `access` steps show link labels of 150 to 200 characters (`implemented_by(technical/ofbiz::method:applications/…->task:…)`); screens and services are not followed. | `components/views/ResultPaths.tsx`, `paths.ts`, seed view; Vues and "Chemins vers le code" | Long lines of machine keys with arrows. | The task → code → table answer exists and cannot be read aloud. | major |
| 14 | Kernel texts arrive in English or in a mix inside a French UI: `explanation.next_step` ("The code realises this element (technical/ofbiz::method:…OrderServices::createOrder, through an implements link)…", "Add supporting evidence of family code, configuration, contract or tool…"); view names, descriptions, parameter names; queue reasons such as "gateway de processus encore en hypothesis dans process/ofbiz-order", with two sentences glued without a full stop ("…document et inference Une seconde passe agentique…"). | `Inspector.tsx`, `ElementPage.tsx`, `ViewPage.tsx`, `QueueItem.tsx`; kernel messages | Paragraphs of English and system terms under a French title. | A client stops reading; the language decision of round 3 covers the queue only. | major |
| 15 | The queue contradicts itself for a client: the section "Une question à poser à quelqu'un" holds the 6 gateways, each chipped "Un agent peut trancher" with the action "Lancer dessus une seconde passe agentique"; four lanes (`OFBiz`, `Accounting`…) are agent work with score 0; a "Matière à fournir" lot of 11 `missing_source` references whose samples are test files the perimeter excludes on purpose (`excluded:framework/base/src/test/…`); a lot's subject is a count ("63 965 éléments · lot · technical/ofbiz") and unfolds into link keys of 250 characters. | `components/queue/QueueSection.tsx`, `QueueItem.tsx`; kernel `server/src/read/pending.ts`; File de validation | An 8-column table where the questions for people are said to be work for an agent, and the material to provide is files nobody wants. | Step 6 of the script ("this is how a hypothesis becomes confirmed") has no clean example to point at. | major |
| 16 | View forms ask for raw parameters with no help: label = parameter name, the type in mono (`rule  string`, `prefixes  string`, `datum  string`), no example, no picker; the only example is inside the English description and is a toy key (`rule:toyapp:order-cancel`). On OFBiz a `rule` is a check or task natural key nobody can type from memory. | `components/views/ViewParameterForm.tsx`; Vues → any view with a string parameter | An empty text field. | Half the views and six Parcours steps are unusable without a terminal to look up keys. | major |
| 17 | On a view page, the English description (up to 235 words), the approval sentence and the Cypher box come before the form and the result. | `pages/views/ViewPage.tsx`; Vues → a view | The diagram of the default view starts below the fold. | The answer is the last thing on the page. | minor |
| 18 | A component's page has no code and no data, and the platform's list of components says almost nothing. | `ExplorerPage.tsx` (`SubApplicationRow`); explorer on `application:ofbiz-order` and `application:ofbiz` | Order: 3 cards (`process/ofbiz-order`, `transaction_engine/ofbiz-order`, `web_ui/ofbiz-order`); the platform: rows "OFBiz Order · application:ofbiz-order · 3 graphes", no header row, no size, no link to what the components share. | Drilling from the system to a component loses the tables and the code the component uses. | major |
| 19 | The breadcrumb is plain text with ids. | `chrome/TopBar.tsx` | "OFBiz Order / Explorateur / Élément", "Explorateur / Vues / view:system_map". | No way back up the drill-down but the sidebar; the element's name is absent. | minor |
| 20 | The ten-minute script is written for the toy; the hub on the machine is OFBiz, which has no functional graph and no business rules, so steps 1 to 4 of `docs/DEMO-EIL.md` ("Règles métier", `rule_perimeter`, `rule_map`) have nothing to show; no OFBiz script exists. | `docs/DEMO-EIL.md` section 3 | — | The consultant improvises the demonstration on the hub that is actually loaded. | major |
| 21 | The screens were never checked on the real hub: the tests use the synthetic toy fixture and a fake MCP that differs from the kernel on the two points of findings 1 and 7; `docs/MVP-STATUS.md` section 21 checked the payloads ("answer on the platform under 400 ms"), not the screens. | `frontend/test/fake-mcp.ts`, `test/fixtures/` | — | Bugs that a client sees in the first minute pass a green test suite. | major |
| 22 | *Observed in the browser*: the key gate keeps the key in `sessionStorage`, "Elle reste dans cet onglet (sessionStorage) et part avec lui": a link opened in a new tab asks for the key again. | `chrome/KeyGate.tsx`; every new tab | The gate in the middle of a demo after a middle-click or a pasted link. | Friction in front of the client. | minor |

## 4. Proposals

Effort: **S** hours, **M** a day, **L** several days. "Kernel" says when a proposal touches the server or a seed view
(a decision for the product owner under the project rules).

| # | Change | Effort | Value for the demo / for the client | Builds on | Findings |
|---|---|---|---|---|---|
| P1 | Pass `graphs` to `traverse` in the Inspector, `ElementLinks` and `Neighbourhood`: the element's application graphs, its platform's graphs and `anchors` (at most 20, the contract's bound), and show the returned `frontier` as "n liens vers <graphe> non affichés". Make the fake MCP apply the kernel's default scope so the tests see what the hub does. | S | Demo: a click on a task shows its screens, services, code and tables. Client: the drill-down crosses layers. | `traverse` (`graphs`, `frontier`), `HubContext` (`parentOf`, `childrenOf`), `list_graphs` | 1, 12, 21 |
| P2 | Read `counts.by_triage` for the chips, send `triages: ["out_of_perimeter"]` when that chip is pressed, and replace the queue fixtures' shape with a recorded page of the real hub. | S | The queue's numbers agree (71, 29, 28, 3, 11). | `list_pending_decisions` counts, `triage.ts` | 7, 21 |
| P3 | On first open, select the root of the tree when the hub has a platform; show the anchor's description under the title; give the platform a readable label in `demo/ofbiz/load/anchors.ndjson` ("Apache OFBiz"). | S | The demo opens on the system, not on Work effort. | `treeOf`, `find_anchors` | 3, 11 |
| P4 | On a platform, call `search_existing` on the platform and on each component (11 calls, merged), list real elements first and fold the `unresolved_reference` hits under "Références non résolues (n)". | S | "Where is Store the order / OrderHeader" answers from the entry the demo starts on. | `useSearch`, `childrenOf` | 5 |
| P5 | A "Vue d'ensemble" page at `/`: the application's description; what it is made of in French (screens, URLs, services, methods, tables) from `view:application_layers` as clickable tiles; on a platform, the components as a grid of cards (label, size, links to the others from `view:system_map`); the processes with their BPMN; three prefilled questions. Parcours becomes a section of it, the queue keeps its own entry. | M | Demo: the first screen says what OFBiz is, with numbers. Client: the top of the drill-down. Decision for Ronan: it replaces the Parcours page decided on 2026-10-21. | `system_map`, `application_layers`, `process_bpmn`, `list_graphs`, `list_pending_decisions` counts, `journeys.ts` | 4, 11, 18, 20 |
| P6 | Draw the system map as a hub and its spokes (the platform holds the shared code and the entity model) with the anchors' labels, one edge per pair with the summed count and the classes in a tooltip; a click selects the component and opens its overview; the same rows as a matrix table under it. | M | The one picture of the whole system becomes readable and the way down. | `view:system_map` rows, `HubContext` labels and `setApplication`, `@kanopai/mermaid` unchanged | 2 |
| P7 | Show the layers as a fixed left-to-right stack in French (Écrans, URL, Services, Code, Tables, Colonnes), each layer opening the graph page filtered on its type; in the seed view, add the link from a URL to the service it runs and, on a component, the platform's methods and tables reached from the component's graphs. | S frontend, M seed view (kernel) | OFBiz's services join the picture; Order gets its data. | `view:application_layers`, `GraphPage` type filter | 9, 18 |
| P8 | Draw `map` views as layered columns by type (the layout of the diagram presentation), colour by type with a legend, cap the drawing at about 60 nodes with the rest in a table under it; keep the rings for one element's neighbourhood, where they work. | M | The component map becomes the bridge from layers to elements. | `layoutDiagram`, `NeighbourhoodMap`, `view:component_map` | 8 |
| P9 | List only the views that can answer on the selected application (anchor views; graph views when a graph of the ontology they need exists, from a small frontend table view → ontology), with a French title and a one-line question for each seed view; fold the English description and the Cypher under "Détails" and put the form and the result first. | S | The views screen reads as "questions the hub answers here". | `ViewsPage`, `declaration.ts`, the pattern of `PRESENTATION_LABELS` | 6, 14, 17 |
| P10 | Replace the text fields of `rule`, `task` and `datum` by a search with suggestions (`find_elements` by type: check, task, table, on the application's graphs) and offer directory suggestions for `prefixes` from the technical graph. | M | Every view and Parcours step runs without a terminal. | `useSearch`, `find_elements` (`natural_key_prefix`, `file_path_prefix`) | 16, 4 |
| P11 | One French name per ontology above the id ("Code", "Écrans et URL", "Services", "Accès aux données", "Base de données", "Processus"); counts split into known elements and unresolved references; chips formatted with `fr-FR`; on the graph page, node types before link types and the default list without gaps. | S | The code no longer looks half missing; the client reads what each graph is. | `GraphCard`, `StatusSplit`, `GraphPage` | 10, 11 |
| P12 | On each task of the BPMN, an overlay "2 écrans · 1 service · 9 tables" from the links `readProcessGraph` already loads; at the top of the panel, a "Réalisé par" section grouping `ui_realizes`, `engine_realizes`, `implemented_by` and `uses_data` with the other ends' labels; hide the data-object checkbox when there are none; French header words. | S to M | Demo: the punchline of the process on the diagram itself. Client: each step tells which screens, services and tables do it. | `readProcessGraph`, bpmn-js overlays (already used for the contradiction badge), `Inspector` | 12, 1 |
| P13 | Show `paths` results grouped by their first element (one block per task, its code and tables as chips, link cells reduced to their type); add screens and services to the task's paths through a seed view or the links of P12. | S frontend, M seed view (kernel) | "Store the order: CheckOutEvents.createOrder, OrderServices.createOrder, 9 tables" read aloud in one line. | `ResultPaths`, `pathsOf`, `view:task_code_paths` | 13 |
| P14 | A preset "Questions pour le métier" on the queue (triage `human`, audience business), plain rows, lots folded under "Travail technique (n lots)"; in the kernel, an `agent_resolvable` item is not a `question_to_ask`, a `missing_source` of an excluded path is out of perimeter, and the glued messages get their full stop. | S frontend, S to M kernel | Step 6 of the script gets a clean example; the client sees only what is asked of them. | `QueuePage` filters, `pending.ts`, `pending-messages.ts` | 15, 14 |
| P15 | Route `explanation.next_step` through the language table the queue already uses, or until then show it folded under "Pourquoi ce statut ?". | M kernel, S folded | The element page reads in French. | `KANOPAI_LANGUAGE`, `pending-messages.ts` | 14 |
| P16 | Record the OFBiz payloads used in this review as test fixtures (OFBiz is public), add a parity test of the fake MCP (traverse scope, `counts.by_triage`), write the OFBiz ten-minute script once P1 to P12 land, and check every screen in a browser on the demo hub before closing the chantier. | S to M | The next regression of this kind is caught before a client sees it. | `frontend/test/fake-mcp.ts`, `docs/DEMO-EIL.md` | 20, 21 |
| P17 | Make each breadcrumb item a link with the element's label; decide whether a local hub may keep the key in `localStorage`. | S | No dead end in the drill-down; no gate after a new tab. Decision for Ronan on the key (a security trade-off). | `TopBar.tsx`, `KeyGate.tsx` | 19, 22 |

## 5. Proposed order for the next frontend chantier

1. **Make the existing screens tell the truth on the real hub (half a day, no design decision): P1, P2, P3, P4,
   and the fixture part of P16.** These are defects, not designs: the cross-graph links, the triage counters, the
   default application and the platform search fail on the hub that is loaded, and each fix is a few hours. P1 alone
   restores the product's main argument in three screens.
2. **The way down from the system (two days): P5, P6, P11.** The overview page, a system map one can read and click,
   and graph names a client understands give "system → application" its first two steps. P5 needs Ronan's decision,
   since it replaces Parcours.
3. **The process as a story (one to one and a half days): P12, P13, P7.** With P1 done, the overlays and the
   "Réalisé par" panel are the strongest ten seconds of the demo; the layers stack gives "application → layer".
4. **The views as questions (one day): P9, P10, P8.** Curated list, pickers instead of keys, a component map one can
   read: "layer → element".
5. **Language, queue and the script (half a day plus the decisions): P14, P15, P17, then the OFBiz script and a
   browser check of every screen (P16).** P14 and P15 touch the kernel and go to Ronan first.

About five to six days in all; steps 1 and 3 give the largest gain for the smallest cost.

## 6. Three things that already work and must not be broken

1. **The process view.** `ProcessPage` with bpmn-js builds the BPMN from the graph in the browser (36 nodes, 246
   links of `process/ofbiz-order`, read by `readProcessGraph`), paints each task, gateway and event by status, keeps the
   panel on click, the full screen, the export and the path to an interview. It is the screen closest to a story;
   P12 builds on it and must keep its counts and filters.
2. **The evidence-first element and the rule that the frontend computes nothing the kernel computes.** Statuses,
   levels, scores, triage and counts come from the hub as they are; the element page shows attributes, evidence with
   the code excerpt on demand through `/app/source`, origin and history. Keep the rule (finding 7 is the one place
   where the frontend recounts, and it is wrong because of it).
3. **Bounded, fast, reviewed reads, and their exports.** Views are approved Cypher shown read-only, parameters travel
   in the address (`viewPath`), results page with "Voir plus", CSV and Mermaid exports are deterministic and shared
   with the `kanopai-impact` skill; on OFBiz the views answered in 9 to 280 ms. The platform tree with its
   `PerimeterNote` is the right model for "pick OFBiz, then a component". Every proposal above adds presentation on top
   of these reads, never a free query or a frontend computation.

## Appendix: the measurements behind the findings

| Read | Result on the demo hub |
|---|---|
| `find_anchors` | 11 applications, first by id `application:ofbiz-workeffort`; platform label `ofbiz` |
| `list_graphs` on `application:ofbiz` | `technical/ofbiz` (76,973 nodes, 246,980 links; asserted 172,018, gap 149,962, hypothesis 1,973), `database/ofbiz` (14,116 / 24,713), `data_access/ofbiz` (7 / 4,454) |
| `list_graphs` on `application:ofbiz-order` | `process/ofbiz-order` (36 / 246), `transaction_engine/ofbiz-order` (1,173 / 997), `web_ui/ofbiz-order` (1,383 / 1,803) |
| `view:system_map` on the platform | 69 rows (11 nodes, 58 edges), 31 ms; layout 3,143 × 196 px, 8 columns |
| `view:application_layers` | platform 18 rows, 262 ms, 1,284 × 132 px; Order 13 rows, 9 ms, 693 × 132 px, no table layer |
| `view:component_map` | platform 200 nodes, 246 links, 280 ms, centre a Groovy file, 59 unlinked; Order 200 nodes, 273 links, 33 ms |
| `view:task_code_paths` on `process/ofbiz-order` | 72 rows, 169 ms; "Store the order" 18 rows |
| `list_pending_decisions` on the platform | total 71 (questions 6, material 2, agent work 63); by triage 29 / 28 / 3 / 11; 60 items returned (out of perimeter hidden) |
| `traverse` depth 1 from "Store the order" | 3 links without `graphs`; the process graph holds 4 realisation and 9 `uses_data` links for it |
| `traverse` depth 1 from `/ordermgr/control/processorder` | 4 links without `graphs`, 6 with the application's graphs (adds `ui_realizes` to the task and `code_implements` from `CheckOutEvents::createOrder`) |
| `search_existing` on the platform | "Store the order": 20 technical hits, no task; "OrderHeader": 18 gaps of 20, the table 12th |

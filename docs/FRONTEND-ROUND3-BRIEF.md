# Frontend round 3 brief: the explorer, the views screen, the kernel explains in the client's language

Decided by the product owner on 2026-10-19. `docs/FRONTEND-BRIEF.md` (design round 1) and `docs/FRONTEND-BUILD-BRIEF.md`
(round 2) hold the earlier decisions; `docs/DECISIONS.md` 12.4 lists what round 2 left for round 3. The repository is
at `v0.10`. This round makes `/app` usable by a consultant alone on a client PC: the explorer and the views screen
replace curl, and the queue speaks the client's language. Built in a cloud session on branch `feat/frontend-round3`
(no hub there: unit tests with the mocked MCP of `frontend/test`; the check on a hub is done locally afterwards).

## 1. Decisions

| # | Decision | Why |
|---|---|---|
| 1 | **The explorer** (artboard 5 of the design canvas, `docs/FRONTEND-BRIEF.md`): the application anchor, its graphs as cards (ontology, version, counts, status split from `get_graph`), the element inspector (attributes, evidence with code excerpt on demand, links by class and by graph, history), navigation from an element to its evidence and down to the code excerpt, a bounded neighbourhood drawing (depth 1 or 2, `traverse` with the limits of `frontend/src/mcp/limits.ts`), search by natural key or label (`search_existing`, `find_elements`). No global graph drawing. | The consultant must answer "what does the hub know about X" without a terminal. |
| 2 | **The views screen**: the list of the stored views (`find_elements` on graph `views`), each with its description, parameters and presentation; a form built from the declared parameters; `run_view` with pagination; the four presentations rendered: `table` (sortable, export CSV), `paths` (steps as a list with links to the inspector), `map` (bounded nodes and edges, reusing the neighbourhood drawing), `bpmn` (the existing process viewer). The Cypher is shown read-only. No free Cypher. | Decided on 2026-10-15: views are the only query surface of the frontend. |
| 3 | **The kernel explains in the client's language**: a `language` parameter of the server (`KANOPAI_LANGUAGE`, `fr` or `en`, default `en`) and a message table for the reasons and suggested actions of `list_pending_decisions` (and the `explanation` of statuses if it is the same mechanism); the frontend shows what the kernel returns, it translates nothing. | Decided on 2026-10-16: agents and people must read the same text. |
| 4 | The round-2 leftovers: the legend counts of the process view (every status showed 12 on the pilot hub: find why), the "si tout était réglé" total that adds lot sizes, the governance section without the last decided item, lazy loading of the bpmn-js bundle, a natures filter on the queue, ticking the elements of an unfolded lot. | Found on the hub on 2026-10-16. |
| 5 | Out of this round: the governance pages (submissions, proposals), the client portfolio page, an "initiative" screen (decided after the first field test). | Scope kept to what the field test needs. |
| 6 | Models: Sonnet on the screens and tests; Opus 5.5 at most on the language mechanism of the kernel. | Token budget. |

## 2. Facts to build on

- Stack and conventions: `docs/FRONTEND-BUILD-BRIEF.md` section 1 (React 19, Vite 6, the MCP client of
  `frontend/src/mcp`, limits, `HubContext`, the selection store, the French labels, Ubuntu and the Capgemini tokens of
  `docs/BRAND-TOKENS.md`); the test fixture `frontend/test/fixtures/toyapp.ts` and the mocked MCP of the tests.
- Operations: `get_graph`, `get_element`, `find_elements`, `search_existing`, `traverse`, `get_history`,
  `list_graphs`, `find_anchors`, `run_view`, `get_ontology` (`server/src/mcp/tools.ts`, schemas in
  `server/src/mcp/schemas.ts`); the view ontology `catalog/view/1.0.0.yaml` and the seed views of
  `compose/config/seed-views.ndjson` (presentations and parameter declarations).
- `GET /app/source` gives bounded code excerpts when `KANOPAI_SOURCE_ROOT` is set, else 404: the inspector shows the
  citation without code in that case.
- The queue's reasons and actions are built in `server/src/read/pending.ts`; the language table must live next to
  them, with a unit test that every message key has both languages.
- The explorer and views are entries of the sidebar already drawn disabled in round 2.

## 3. What done means

- The explorer and the views screen work on the toy fixture in the frontend tests (list, open, run with parameters,
  the four presentations, inspector navigation, neighbourhood drawing bounded); the sidebar entries are enabled.
- `list_pending_decisions` answers in French when `KANOPAI_LANGUAGE=fr`, with unit tests on both languages; the
  compose and the field zip set it from configuration (`compose/.env.example`, `config/kanopai.env`).
- The round-2 leftovers of decision 4 are fixed with a test each; the bpmn-js bundle is a separate chunk loaded on
  the process and workshop routes only.
- `pnpm lint` and `pnpm test:unit` green; `docs/FRONTEND-BUILD-BRIEF.md` gets a section "Round 3"; `docs/DECISIONS.md`
  part 15 records the agents' decisions in French; `docs/MVP-STATUS.md` says what the local check on a hub must
  verify (the explorer on the pilot application, the three seed views run from the screen, the queue in French).

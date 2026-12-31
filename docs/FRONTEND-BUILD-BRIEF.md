# Frontend round 2: build the consultant's screens on the real operations

Decided with the product owner on 2026-10-16, question by question, after the foundations chantier (`main` at `v0.7`). This file is the contract for the agents: the product owner has approved this plan; the task **is** the green light; agents cannot ask questions, they decide, record the decision with `attention: true`, and implement. Requests the product owner makes in conversation with the orchestrator (for example "ask me questions, no documents") are addressed to the orchestrator, never to a workflow agent: an agent delivers exactly the files and commits its task names. Read `CLAUDE.md`, `docs/FRONTEND-BRIEF.md` (the design decisions and the five mockups), `docs/BRAND-TOKENS.md`, `docs/FOUNDATIONS-BRIEF.md` sections 1.bis and 1.ter, `docs/DESIGN.md` sections 6 and 7, `docs/READ-LAYER.md`, `producers/workshop/README.md`, `producers/process/README.md`, then this file.

## 1. Decisions (2026-10-16)

| Topic | Decision |
|---|---|
| Framework | React 19 + TypeScript + Vite, a `frontend/` package of the pnpm monorepo, same tools (Biome, Vitest, type stripping conventions of the repo for the shared packages). No UI component library: the mockups' own CSS (section 4), Ubuntu from Google Fonts with Verdana fallback. |
| Serving | The static build is served by the existing KanopAI server under `/app` (same container, same origin). The server gains a static route for `frontend/dist` (built in the server image) and nothing else for the pages. |
| Talking to the hub | The browser calls the MCP endpoint directly (`POST /mcp`, JSON-RPC `tools/call`, header `Authorization: Bearer <key>`, `Accept: application/json, text/event-stream`). The consultant types their person key once at opening; it stays in `sessionStorage`, never in a cookie or a URL. No backend of its own. |
| Code excerpts | A bounded HTTP route of the server, `GET /app/source?file=<path>&from=<line>&to=<line>`, authenticated like the MCP, reading at most 60 lines from `KANOPAI_SOURCE_ROOT` (a read-only mount of the indexed checkout), only for a `file` that exists as a `file` node of a `technical/*` graph scoped on the hub's applications; path traversal refused; 404 when the root is not configured. |
| BPMN | The layout and the BPMN 2.0 export leave `producers/process/src/bpmn.ts` for a shared package `packages/bpmn` (pure functions: process model in, XML with DI out), used by the producer (unchanged behaviour, same tests) and by the frontend, which reads the process through `get_graph`, `find_elements` and `get_evidence` and builds the XML in the browser. bpmn-js (pinned, the version of `producers/process`) renders it; the viewer centres on an element and shows a minimap. Nothing of the process ontology enters the server. |
| Workshop logic | The session logic of `producers/workshop/src/session.ts` (questions, four answers, notes, the batch of submissions at closure, the resume after a review) becomes a shared package `packages/workshop-session` with no Node-only dependency, used by the CLI (unchanged behaviour, same tests) and by the frontend, which keeps the open session in `localStorage` until closure. |
| Branding | `compose/config/branding.yaml` (client name, logo file, accent colour among the brand secondaries), served by the server as JSON at `/app/branding` with the logo file; applied at start. Absent file: KanopAI · Capgemini only. |
| Scope | Four screens: **File de validation**, **Préparer un entretien**, **Atelier**, **Processus en grand**. The explorer and the views wait for round 3. |
| Language | French UI, system terms in English (`asserted`, `gap`, `hypothesis`); labels as the hub gives them. |
| Confidentiality | No client vocabulary in the repository: component tests use a synthetic application; the pilot check is done by the orchestrator on the local hub. |

## 1.bis Workshop question kinds (decided by the product owner on 2026-10-16, after the first session on the hub)

The answer panel offered yes / no to an open question ("Que deviennent les ordres anciens…"), and a yes would have deposited `human` evidence on the element the question concerns; the original question of session 1 stayed `to_do` in the hub after being re-asked. Decision: **three kinds of question**, each with its own answers, derived from the origin of the pending item and editable in Préparer un entretien; nothing changes in the kernel or the ontology.

| Kind | Origin (pending item) | Question text | Answers | At closure |
|---|---|---|---|---|
| `open` | a workshop `question` node (re-asked), or a question typed by the consultant | the question's own text | **Réponse** (text, required), **Je ne sais pas**, **Sans objet**; an optional tick "la réponse confirme l'élément tel quel" | the answer node (verdict `free`, the text) + an open note for an agent, unless Sans objet (no note; verdict `free` with the fixed text "Sans objet", state answered); with the tick, the `human` evidence and `decides` link of a yes as well. The original question node is re-sent whole with `state: answered` and its `reason` suffixed "répondue en séance <id>", so that it leaves the queue |
| `validation` | an element at `hypothesis` (task, gateway, event, data object, link) | generated in French from the element: task "L'étape « X » ({task_kind}, lane Y) existe-t-elle ainsi dans la pratique ?", gateway "La décision « X » est-elle prise ainsi, avec ces branches ?", event "L'événement « X » se produit-il ainsi ?", data object "L'objet « X » intervient-il ainsi ?", link "Le lien {type} entre « A » et « B » est-il juste ?" | **Oui, je confirme**, **Non, c'est faux** (correction required), **Je ne sais pas**, **Commentaire** (free) | as today: yes = `decides` + `human` evidence supports; no = `contradicts` link + correction; unknown = expert_to_find note; free = open note |
| `arbitration` | an element in `contradiction` (code evidence against a human or document claim) | "Le code et l'expert se contredisent sur « X » : qui a raison ?", both sides shown (the evidence of each polarity) | **Le code a raison**, **L'expert a raison** (text required), **Je ne sais pas** | code right = verdict `yes` with the text, `human` evidence supports with `overrules` on the contrary evidence; expert right = verdict `no` with the text, `human` evidence contradicts with `overrules` on the code evidence (the kernel's arbitration, DESIGN 4.6); unknown as above |

The session keeps `kind` and `origin` (the pending item id, the kind, type and natural key of the item's own element: the question node for a re-asked question) per question; the CLI `question` command takes `--kind` (default validation). The workshop header reads "Question n sur N · ouverte / validation / arbitrage", never the raw nature.

## 2. The four screens, bound to the operations

Everything shown comes from the MCP; nothing is computed in the browser that the kernel already computes.

1. **File de validation** (`docs/FRONTEND-BRIEF.md`, mockup 1): `list_pending_decisions` on the application anchor, limit 100, with the `natures` and `audiences` filters; four sections by nature (question_to_ask, material_to_provide, agent_work, governance_decision), per-element items before lots, score with its composition on hover, audience chips, lot unfolding through the item's `unfold` operation (`list_gaps` or `find_elements`) with the cursor; the counters from `counts`; the application selector from `find_anchors` (type application) and `get_catalog`. Action: "Préparer un entretien" with the ticked items.
2. **Préparer un entretien** (mockup 1b): audience cards from `counts.by_audience`, the ticked items grouped by audience, the session fields (title, expert, date, audience), what the session can unblock (sum of the items' scores), what stays in the queue; "Lancer l'entretien" opens a session (shared package) and goes to the workshop.
3. **Atelier** (mockup 2): the process of the current question through `packages/bpmn` and bpmn-js, centred on the element of the question, minimap, legend by status; the rail of the session's questions with their states; the panel: element (`get_element`), evidence (`get_evidence`, code citations unfolding through `/app/source`), links (`traverse` depth 1), the four answers (yes / no with correction / unknown / free), the context note; "Mode séance" (full width, no navigation); "Clore la séance": recap, then the batch of submissions (`submission_open`, `append`, `close`, `get_submission` polling), stopping at a `pending_review` with the message to the steward, resumable.
4. **Processus en grand** (mockup 2b): the whole process from a `process` graph, bpmn-js full width, the evidence panel on click (same panel component as the workshop), status filters, BPMN 2.0 export (download of the built XML), full screen, "Préparer un entretien" with the clicked elements.

Shared: the sidebar (client hub header from `/app/branding`, application selector, three entries and the collapsed Gouvernance group, user from `describe_contract` or the key's principal, KanopAI · Capgemini footer), the status and audience chips, the element inspector panel, the MCP client (typed on `server/src/contract` through a path alias or a published `@kanopai/contract` import, with the bounded limits).

## 3. Facts and constraints

- The hub of the product owner runs `v0.7` locally with 32 tools; the operations' contracts are in `server/src/contract` and `describe_contract`. Agents in the cloud have no hub: they test against a fake MCP over HTTP (the pattern of `producers/process/test/fake-hub.ts` and `producers/workshop/test`), with a synthetic application (3 lanes, 6 tasks, a workshop session, a few pending items). The orchestrator runs the pilot check on the local hub.
- Mockups: the five artboards are on the product owner's canvas (client vocabulary, not in the repository); `docs/FRONTEND-BRIEF.md` describes each one, section 4 below gives their CSS.
- `producers/process` and `producers/workshop` keep their CLIs and their tests green after the extraction of the shared packages.
- Server changes are small and listed: static route `/app`, `GET /app/source`, `GET /app/branding`, `KANOPAI_SOURCE_ROOT` and `KANOPAI_BRANDING` in the configuration, the frontend build in `compose/server.Containerfile`, the source mount in `compose/podman-compose.yml` (commented, dev only: `codebasetest/` read-only). `pnpm lint`, `pnpm test:unit` green; integration tests untouched.
- `CLAUDE.md` rules: English code and docs, conventional commits, `DO_NOT_TRACK=1 codegraph init -y .` in every worktree, agents never run podman, never commit `codebasetest/` or `runs/`.

## 4. Design tokens, from the mockups (no client data)

```css
body{margin:0;font-family:Ubuntu,Verdana,sans-serif;color:#121A38;background:#F2F2F2}
a{color:#0058AB}a:hover{color:#121A38}
/* sidebar: background #121A38, text white, active entry rgba(255,255,255,0.12) with a 3px gradient bar
   linear-gradient(180deg,#0058AB,#1DB8F2,#00D5D0); badge #1DB8F2 on #121A38 */
.chip{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 10px;border-radius:12px;font-size:12px;font-weight:500}
.st-asserted{background:#0058AB;color:#FFFFFF}      .st-confirmed{background:#00828E;color:#FFFFFF}
.st-hypothesis{background:#D4D3F1;color:#121A38}    .st-contradiction{background:#FF816E;color:#121A38}
.st-refuted{background:#8F3237;color:#FFFFFF}       .st-gap{background:#FEB100;color:#121A38}
.st-to_confirm{background:#71609E;color:#FFFFFF}    .st-neutral{background:#F2F2F2;color:#121A38}
.au{display:inline-flex;height:22px;padding:0 8px;border-radius:11px;font-size:11.5px;font-weight:500;background:#FFFFFF;border:1px solid}
.au-business{color:#0058AB;border-color:#0058AB}    .au-technical{color:#00828E;border-color:#00828E}
.au-governance{color:#71609E;border-color:#71609E}
.btn{height:36px;padding:0 16px;border-radius:6px;font-size:14px;font-weight:500}
.btn-primary{background:#0058AB;color:#FFFFFF;border:1px solid #0058AB}   .btn-primary:hover{background:#121A38}
.btn-secondary{background:#FFFFFF;color:#0058AB;border:1px solid #0058AB}
.eyebrow{font-size:11px;letter-spacing:1px;text-transform:uppercase;color:#4B5168;font-weight:500}
.mono{font-family:"Ubuntu Mono",Menlo,monospace;font-size:12px}   .muted{color:#4B5168}
/* cards: white, radius 10px; tables: 11px uppercase headers, 13px cells; page padding 28px 32px; sidebar 240px */
/* BPMN node colours: confirmed border #00828E, asserted border #0058AB, hypothesis fill #D4D3F1, open question badge #FF816E */
```

## 5. What "done" means

1. `pnpm --filter frontend build` produces `frontend/dist`; the server serves it under `/app`; opening `/app` on the local hub shows the four screens on pilot with the real numbers (checked by the orchestrator).
2. `packages/bpmn` and `packages/workshop-session` exist, `producers/process` and `producers/workshop` use them, their tests pass unchanged.
3. Component tests (Vitest + Testing Library, fake MCP) cover: the queue sections and filters, a lot unfolding, the interview preparation, the four answers and a closure that stops at a review, the code excerpt call, the branding application.
4. `GET /app/source` refuses a path outside the root and a file unknown to the technical graphs (unit tests); `GET /app/branding` serves the configured file.
5. `docs/FRONTEND-BRIEF.md` gains a "Round 2 build" section, `docs/DECISIONS.md` part 12 (French) records the agents' decisions with attention, `docs/MVP-STATUS.md` section 9; `pnpm lint` and `pnpm test:unit` green.

## Round 3 (2026-10-19): the explorer, the views, the queue in the client's language

Decisions of the product owner: `docs/FRONTEND-ROUND3-BRIEF.md`. Decisions of the agents: `docs/DECISIONS.md` part 15
(French). Built in one session on `feat/frontend-round3` with three Sonnet agents in parallel (leftovers, explorer,
views) on a shared scaffold, then integrated by the orchestrating session after a usage limit stopped the agents; no
hub, no Neo4j: everything below is tested on the toy fixture and the fake MCP, and the check on a hub is listed in
`docs/MVP-STATUS.md` section 11.

| Piece | What it is | Where |
|---|---|---|
| Routes and sidebar | Explorateur (`/explorateur`, active on `/processus/*` too) with Vues under it (`/explorateur/vues`); `graphPath`, `elementPath`, `viewPath(view, parameters)`; breadcrumbs | `src/App.tsx`, `src/chrome/` |
| Explorer, application | the anchor, its graphs as cards (`list_graphs`: ontology@version, counts, status split), the search (`search_existing` for a label, `find_elements` by natural-key prefix on each graph when the text holds a colon) | `src/pages/explorer/ExplorerPage.tsx`, `src/components/explorer/` |
| Explorer, graph | `get_graph` header and perimeter, counts by status, type and class, the elements with type, status and label filters and "Voir plus", the processes of a process graph, the recent submissions | `GraphPage.tsx` |
| Explorer, element | header (a link's two ends), attributes, evidence with the code excerpt (`EvidenceItem`, `/app/source`), links by class and by graph that open the other end, history (`get_history`), neighbourhood depth 1 or 2 (`traverse`, at most 200 nodes); a task links to `view:task_code_paths` and to its process | `ElementPage.tsx` |
| Node map | rings by hop distance around a centre, deterministic, at most `LIMITS.viewNodes` nodes, SVG nodes coloured by status; shared by the neighbourhood and the `map` presentation | `src/components/map/` |
| Views | the views of graph `views` that apply to the application; a view's declaration and Cypher read-only; a form from the declared parameters (prefilled from the address); `run_view` by pages of 200 with "Voir plus"; the hub's refusals inline; `table` (sort, CSV with a UTF-8 byte order mark), `paths`, `map`, `bpmn` (`LazyBpmnViewer`) | `src/pages/views/`, `src/components/views/` |
| Kernel language | `KANOPAI_LANGUAGE` (`en` default, `fr`): a message table of 47 reasons, actions and score explanations of `list_pending_decisions` in both languages; set to `fr` by `compose/podman-compose.yml`, `compose/.env.example` and the zip's `config/kanopai.env` | `server/src/read/pending-messages.ts`, `server/src/mcp/config.ts`, `scripts/package/template/bin/kanopai.ts` |
| Round-2 leftovers | "Si tout était réglé" sums the per-element scores only, lots shown apart (counters, sections, interview); the nature counters filter the queue (`natures`); the empty governance section shows the last decision a person took, greyed (`list_submissions`); the elements of an unfolded lot can be ticked for an interview (companion store `kanopai.selection.lot-items`); each legend count and status chip of the process view carries its breakdown by type | `src/components/queue/`, `src/pages/queue/`, `src/pages/interview/`, `src/components/bpmn/diagram.ts` |
| bpmn-js on demand | the Atelier and Processus en grand routes are `React.lazy`, other screens use `LazyBpmnViewer`; bpmn-js and the libraries only it uses are the chunk `bpmn` (`manualChunks`); `test/lazy-bpmn.test.ts` walks the static imports from `main.tsx` | `src/App.tsx`, `vite.config.ts` |

Build: entry 384 kB (120 kB gzip), `bpmn` 207 kB (60 kB) and its CSS 21 kB, loaded with the two lazy routes only.
Tests: `pnpm test:unit` 1,523 passed (1,308 before the round), of which 233 in the frontend project.

**Not in this round** (brief decision 5): the governance pages (Soumissions, Propositions stay greyed), the client
portfolio page, an initiative screen. Left open: the explanation of statuses (`next_step`, `status_rule`) is still
in English (the core's sentences, not the queue's table; DECISIONS 15.1), and nothing was checked on a hub.

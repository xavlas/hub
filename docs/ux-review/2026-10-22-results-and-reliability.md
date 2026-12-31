# UX review, axis C: reliability and use of the results (2026-10-22)

Reviewer: Claude (Opus 5.5), read-only. Scope: how a consultant and a client trust what the hub says, act on the queue,
run the second agentic pass, hold workshops and get deliverables, and where the web UI misleads or wastes them.

**Method.** Code of branch `feat/triage-maps` at `5499a04` (kernel read layer, message table, skills, frontend and its
tests) and live MCP payloads of the demo hub `kanopai-v0.19-darwin-arm64` (Apache OFBiz), read through
`demo/ofbiz/load/mcp.ts` as principal `agent`: `list_pending_decisions` on `application:ofbiz` and
`application:ofbiz-order`, with and without the `triage` filter, `list_gaps`, `get_evidence` (50 elements),
`get_element`, `find_elements`, `list_submissions`, `list_graphs`, `run_view view:system_map`. **No browser.** Midway,
the coordinator relayed a hub key so that the browser pane could be used. I did not type it into the key gate: under
the safety rules, a credential handed on by another agent is not one I may enter (it has to come from the person in
chat, or from the project's own fixtures). What the screens show is therefore derived from the React code applied to
the real payloads. These derivations are marked *derived*; the five checks to make on screen are at the end.

## 1. Verdict

The kernel now knows what each pending item is worth, but the queue screen does not pass that knowledge on, and in
places it contradicts it. On the OFBiz platform the page shows 60 rows. 57 of them carry one of two paragraphs of about
250 characters, and those two texts make up 97 % of the 15,292 characters of « Action suggérée ». The triage chips show
the wrong numbers because the frontend reads a field the kernel never sends. The six « questions à poser » are all
marked « un agent peut trancher ». The three « une personne » lots hold excluded test files, Groovy files another graph
already reads, and inferred column references. So nothing on the page is really for a person, while « Tout cocher la
file » + « Préparer un entretien » readily make a business interview out of 15 agent items. The second pass exists only as 29 per-row buttons that
produce 18 distinct one-lot prompts. Covering the resolvable lots would take about 1,370 runs of 50 elements, and
nothing groups, batches or tracks them. What a pass settles is invisible: no screen reads a verdict. An `unresolvable`
verdict removes the element from the queue even when only a person can settle it. And the measured run of the morning
(50 verdicts, 200 k tokens) is absent from the current hub without any screen noticing. A client cannot be shown this
queue today. The foundations are sound (the kernel owns words and numbers, lots are bounded, the workshop closure is
honest). The fixes are mostly small, and they come before any new mechanism.

## 2. Findings

Severity: **blocking** (a client cannot use or trust the screen), **major** (wrong or wasteful, a workaround exists),
**minor**.

| # | Finding | Where | What the person sees | Why it hurts | Severity |
|---|---|---|---|---|---|
| 1 | « Action suggérée » repeats the same long paragraph on almost every row (pain point 1, confirmed) | `QueueSection.tsx` Row, `<td className="queue-action">{item.suggested_action}</td>`; `pending.ts` replaces the action by the triage text (`TRIAGE_TEXT`); keys `triage_agent_resolvable_action`, `gap_reader_action` | On `application:ofbiz`, 60 rows: 29 carry « Lancer dessus une seconde passe agentique : le skill kanopai-resolve avec les arguments de resolve (le bouton Relancer un agent copie le prompt)… » (250 chars; 16 byte-identical, the others differ only by the graph name) and 28 carry « Rien à fournir : la source est déjà là. Ajouter ou étendre un lecteur… » (243 chars). 14,868 of the 15,292 characters of the column. In the 260 px column at 13 px, that is about 7 lines per row, roughly 400 lines of the same two texts (*derived* from `queue.css`). On `ofbiz-order`, 17 of 21 rows carry the agent paragraph | The 3 rows that say something different drown. The text is written for an agent or a developer (« les arguments de resolve », « list_gaps déplie le lot ») and describes the button beside it | blocking |
| 2 | The reason column ends 57 times with the triage sentence, glued on without a full stop | `pending.ts` (final map): `` `${c.item.reason} ${t(text.reason)}` `` | « …seulement des preuves document et inference Une seconde passe agentique peut probablement le trancher… »; « lane de processus encore en hypothesis… un lane se confirme par le code »; « 63965 gaps unresolved_target » next to « 63 965 éléments » in the subject column | It reads as machine output. The reason repeats the triage chip, and the system terms in a French sentence look like bugs | major |
| 3 | The triage chips read a field the kernel does not send | `triage.ts` `triageCounts(items, summary)` reads `summary`; the kernel sends `counts.by_triage` (item counts) and no `summary`; the test fixture `queue-triage.test.tsx` invents `summary` and returns the `out_of_perimeter` lots, which the real kernel hides | *Derived* from the payload: « Hors périmètre (0) », « Lecteur à ajouter (2 019) », « Un agent peut trancher (68 085) », « Une personne (358) », « À traiter (70 462) ». The note « N hors périmètre masqués » never appears, although 11 lots and 86,391 library elements are hidden. Clicking « Hors périmètre » gives empty sections (« Rien en attente. »), because the filter runs on the client over items the kernel never sent | The 86 k hidden elements are hidden without any trace, and the screen contradicts the kernel. The tests pass on a shape the hub does not produce | blocking |
| 4 | Counters disagree with the list and mix units | `QueuePage.tsx` (header, counters, chips), `Sidebar.tsx` `QueueBadge`: `counts.total` and `by_nature` include the hidden items | « 71 décisions en attente », « Toutes (71) », sidebar badge 71, « Travail d'agent 63 », but 60 rows and 52 in the agent work section. Audience chips count items (71) next to triage chips that count elements (70 462) | The first thing a client checks, whether the numbers add up, fails on the first screen | major |
| 5 | Nature and triage contradict each other on the six questions | `pending.ts`: `process_expert_reason` makes gateways `question_to_ask`/business; `triageOf` makes the same items `agent_resolvable` and replaces their action | Section « Une question à poser à quelqu'un », counter « Questions à poser 6 », audience « Métier », and on the same rows a « Relancer un agent » button and the agent paragraph | The consultant cannot tell whether to call the expert or run the agent. The only « questions » are agent work | blocking |
| 6 | No item is really for a person: the three `human` lots are mis-triaged | `pending.ts` `gapTriage`, `triageOf`; lots of `application:ofbiz` | « Une personne (358) »: `technical/ofbiz` `missing_source` (11; samples `excluded:framework/base/src/test/…`, test files the consultant excluded) with « Fournir la source manquante (DDL, code ou document) »; `process/ofbiz-order` `unsupported_format` (4 Groovy files, which a light reader of `technical/ofbiz` now reads) with « Fournir la source dans un format que le producteur lit »; `database/ofbiz` 343 `column_references` hypotheses with « Lancer le producteur d'élévation » | The person is asked to supply code that is already there or was excluded on purpose. The « personne » class is not credible, so the whole triage is not either | blocking |
| 7 | An `unresolvable` verdict drops the item from the queue, including items only a person can settle | `verdicts.ts` `excludedByVerdict` (both verdicts), `pending.ts` lines 1149-1153 (every per-element item, gateways and contradictions included); `apply.ts` subtracts it from the lots | Nothing, and that is the problem: after a pass on the process gateways, which the skill says are « for a person (a workshop question) » when the step is manual, the six questions would vanish from the queue and from « Préparer un entretien » | The pass meant to lighten the queue silently deletes the questions it cannot answer. It contradicts VISION 3.2 (« le silence est une réponse ») | blocking |
| 8 | What a second pass settled cannot be seen anywhere (pain point 3, second half, confirmed) | `grep verdict frontend/src` finds no agent verdict; `Inspector.tsx` `EvidenceItem` shows family, citation and note only; `get_evidence.verdict {verdict, note, at, by}` is never rendered; no screen lists runs | No run, no verdict, no « dont N jugés » on a lot. On the current hub: no `unresolvable` counter on `technical/ofbiz`, none of the first 50 elements of the lot carries a verdict (50 `get_evidence` read), and `list_submissions` on that graph holds no `kanopai-resolve` submission. The run measured this morning (50 elements, 10 min, 200 k tokens, `docs/measurements/ofbiz.md`) is not on this hub, and no screen could have told | An expensive result disappears without notice, and a client can never be shown « what the agent settled and why » | blocking |
| 9 | Lot listings and the next run ignore the verdicts | `list_gaps` and `find_elements` have no verdict filter; `pending.ts` `resolveOf` always sets `cursor: null`; `apply.ts` `COUNT_NODES`/`COUNT_LINKS` subtract only `unresolvable`, while `verdicts.ts` (fix `5499a04`) also drops `resolved` | « Déplier » and « Voir plus » show judged elements with no mark. The lot count includes the `resolved` elements that the per-element reads leave out. Every prompt starts the lot from its first element, so a second run on the same lot reads the same 50, skips them all (the skill's rule) and settles nothing new | Agent time is wasted on elements already paid for, and count and listing disagree | major |
| 10 | No batch over the resolvable lots (pain point 3, confirmed) | `ResolveAgent.tsx`, one button per row; `resolveOf` | On `application:ofbiz`: 29 « Relancer un agent » buttons for 18 distinct prompts. The 14 buttons on process element rows give 3 prompts (6 gateways → the same `{type: "gateway"}` prompt, 3 events, 5 lanes), and each acts on the whole class, not on the row's element. 10 web UI lots of the same family (1,871 guessed links) are 10 separate rows. 68,085 resolvable elements in 14 lots and 3 classes = about 1,370 runs of 50, which at the measured 10 min and 200 k tokens per run is about 230 hours and 275 M tokens | The consultant must click, paste and track dozens of runs by hand, with no estimate, no order and no progress. The only path offered to cover the lots cannot be finished | blocking |
| 11 | The copied prompt does not match the skill's input | `triage.ts` `resolvePrompt`; `skills/kanopai-resolve/SKILL.md` section 0.3 | « Avec le skill kanopai-resolve, traite le lot process/ofbiz-order / gateway de processus encore en hypothesis dans process/ofbiz-order : seulement des preuves document et inference Une seconde passe… : {"graph_id":…,"status":"hypothesis","gap_reason":null,"type":"gateway","kind":"node","cursor":null} ». The skill expects `operation`, `gap_reasons` or `statuses`, `kind`, `type` and the `triage`. The prompt carries neither the hub URL, nor the cursor, nor the budget | The agent has to translate the arguments. A wrong unfold costs a whole run | major |
| 12 | « Relancer un agent » is misplaced (pain point 2, part one) | `QueueSection.tsx`: in the unlabeled « Déplier » column, `queue.css` `.queue-unfold { width: 90px }`; `ResolveAgent.tsx` `void copyText(prompt)` | A secondary button squeezed next to « Déplier » on every row instead of once per group. The first click copies silently, and a refusal only shows after a second click on « Copier ». On a hub served over http by name or IP, `navigator.clipboard` is unavailable (not a secure context) | The main action on agent work looks like a detail of the row, and its failure is silent on a client network | major |
| 13 | « Tout cocher la file » is the wrong button (pain point 2, part two) | `QueuePage.tsx` bottom bar; `queue.ts` `isSelectable` (any `question_to_ask` or any element); `InterviewPage.tsx` « Tout cocher le reste »; `LotUnfold.tsx` (a checkbox on every element of every lot) | On `ofbiz-order` it ticks 15 items: the 6 gateways triaged `agent_resolvable` and 9 agent-work elements (3 events, 5 lanes, 1 process). « Préparer un entretien (15) » then becomes a business interview with « L'élément « X » (lane) est-il juste ainsi ? ». A library call in an unfolded lot can be ticked for an expert too | No real action applies to « everything in the queue ». The button sits next to the interview and builds an interview that should not exist | major |
| 14 | The queue does not lead to the proof | `components/queue` contains no link; `elementPath` exists in `chrome/paths.ts` | Element and lot sample labels are plain text | « Sur quoi vous basez-vous ? » sends the consultant to the explorer to search by natural key, in front of the client | major |
| 15 | The evidence shown hides what makes it opposable | `Inspector.tsx` `EvidenceItem` (used by the explorer and the Atelier) | For the gateway « Shipment packed »: « inference · Warehouse Fulfillment Path (lines 165-185) », without the document (`file:applications/order/src/docs/asciidoc/_include/Help-order-view.adoc`), without « déclarée document, comptée inference », without who and when (`origin`), and without the verdict and its note | The citation does not locate anything. VISION 3.1 asks for « une réponse localisée » | major |
| 16 | `asserted` can rest on a guessed link, and the screen does not say so | Decision 24.1 (`meta.ts`); `StatusChip.tsx`; explanation `level_basis: "realized"` | The 19 order-to-cash tasks show the same `asserted` chip as a code-read node. 30 of the 32 `implemented_by` links of `process/ofbiz-order` are `hypothesis`/`inference`, the other 2 are gaps (`find_elements`). The explanation says « The code realises this element » without saying the link is guessed | The client hears « le code le montre » where an agent guessed the link from a document. The rule is the product owner's choice, but the display must not overstate it | major |
| 17 | The Atelier shows kernel and agent text to the expert | `QuestionPanel.tsx`: `question.reason` and `element.explanation.next_step` | In « Mode séance » the room reads « …Une seconde passe agentique peut probablement le trancher… » and « Add supporting evidence of family code, configuration, contract or tool that resolves to an existing element… resolves_evidence » (English, untranslated) | The expert is shown internal plumbing, in the wrong language, during the most valuable hour of the engagement | major |
| 18 | A single « non » stops the closure, and the steward has no screen | `ClosureView.tsx` `stewardMessage` (« merci de l'approuver ou de la rejeter (review_submission) »); no review screen in `frontend/src` | « La séance attend la revue d'un steward », plus a message asking for an MCP call. « Copier le message » gives no feedback | A client steward cannot act without a terminal, so the human evidence of the session waits indefinitely | major |
| 19 | After the closure nothing says what changed, and nothing can be sent | `ClosureView.tsx` phase `closed`; `workshop/storage.ts` (localStorage) | A table: graph, submission id, status. No « 4 confirmés, 1 en contradiction, la file passe de 21 à 17 », no minutes. The session lives in one browser. No `workshop/*` graph exists on the demo hub: the flow has never been closed on OFBiz data | The workshop produces no deliverable and no visible effect | major |
| 20 | Deliverables do not carry the level of what they show | `view:system_map` rows `source, target, label, count, kind`; `ResultMermaid.tsx`; `ViewResult.tsx` (CSV for tables only) | Nodes labelled « application:ofbiz-accounting ». Edges count links of every level together (« ofbiz → ofbiz-order implements 269 »). The Mermaid text pasted into a client document says nothing of what is guessed. The queue and a session cannot be exported | A support given to the client mixes asserted and supposed links, which is exactly what the hub exists to prevent | major |
| 21 | Raw system keys next to French labels | `ResolveAgent.tsx` `TriageChip` shows `{triage}`; `StatusChip.tsx`; the « Si tout était réglé » card | The chip shows `agent_resolvable`, the filter says « Un agent peut trancher ». « Si tout était réglé : 247 + 70 447 éléments en lots » | One concept carries two names on the same screen, and the headline card means nothing to a client | minor |
| 22 | No grouping of the lots | `queue.ts` `sortSection` (lots by size) | Agent work opens on the 63,965-callee lot. Reader and agent lots alternate, and the 27 web UI lots (10 hypotheses, 17 for a reader) are one row per sub-application | The structure of the work (four families) has to be rebuilt in one's head | minor |

## 3. Proposals

Effort: S hours, M a day, L several days. « Kernel » marks a change of the read layer's rules: per `CLAUDE.md`, the
product owner decides it first.

| # | Change | Effort | Value | Builds on |
|---|---|---|---|---|
| P1 | Show each kernel action once per group. A non-human row shows a one-line chip (« Seconde passe d'agent », « Lecteur à ajouter ») and the kernel's `suggested_action` appears once, in the group header. The frontend still translates nothing: it shows the kernel's text once instead of 29 times | S | Removes about 14,000 of the 15,292 characters of the platform page (finding 1) | `TRIAGE_TEXT`, `pending-messages.ts`, `QueueSection.tsx` |
| P2 | Read the kernel's counts. `triageCounts` uses `counts.by_triage`. Header and counters say « 60 affichées · 11 lots hors périmètre masqués (86 391 éléments) », with the element count from one `triage: ["out_of_perimeter"]` call (11 items). Record a fixture from the demo hub so that the tests use the real shape | S | The numbers add up (findings 3, 4) | `usePendingQueue.ts`, `triage.ts`, `frontend/test/fixtures` |
| P3 | Fix the punctuation and the numbers of the texts in the message table: a full stop before the triage sentence, numbers formatted per language, the type in the client's words (« couloir », « événement »). Show the triage chip with its French title | S | The text reads as written by a person (findings 2, 21) | `pending-messages.ts` (its both-languages test) |
| P4 | Remove « Tout cocher la file » and « Tout cocher le reste ». Allow ticking only on items whose triage is `human` (and on elements of human lots). « Préparer un entretien » counts « questions pour une personne » | S | No more agent work in an interview (finding 13) | `isSelectable`, `LotUnfold.tsx` |
| P5 | Each label in the queue (row, sample, unfolded element) links to the element page | S | « Sur quoi ? » in one click (finding 14) | `elementPath`, `ElementPage.tsx` |
| P6 | The evidence item shows the target (document path or element), « déclarée X, comptée Y » when demoted, who and when, and a verdict badge with its note | S | Opposability visible on every screen that shows evidence (findings 8, 15) | `EvidenceView` already holds `target`, `declared_family`, `origin`, `verdict` |
| P7 | **Kernel.** A verdict never removes a person's item. An `unresolvable` hypothesis of a process, functional or initiative graph, or a contradiction, stays in the queue with triage `human` and the verdict note as its reason (« l'agent a cherché : … ; à demander à l'expert »). Only code-graph gaps leave | S | The pass hands work to people instead of deleting it (finding 7) | `excludedByVerdict`, `triageOf` |
| P8 | **Kernel.** Nature follows triage for process hypotheses: an `agent_resolvable` gateway is agent work until a verdict sends it to the expert. Fix the three mis-triaged human lots: `missing_source` on an `excluded:` key → `out_of_perimeter`; `unsupported_format` of a file another graph of the perimeter reads → `reader_to_add`; `database` hypotheses → `agent_resolvable` (the elevation) | S | Questions are really questions, « une personne » is credible (findings 5, 6) | `triageOf`, `gapTriage`, the source table in the header of `pending.ts` |
| P9 | The batch second pass (design below) | L in all (M frontend, S skill, M read layer) | One prompt for the resolvable work, an estimate, progress, and a record of what was settled (findings 8-12) | `resolve`, `list_submissions` (`tool.run_id`), the verdict model |
| P10 | Display the realization honestly: a chip « asserted · réalisé (lien supposé) » when `level_basis` is `realized` and the realizing link is a hypothesis; the explanation names the link and its level | S (kernel adds the link's status to the explanation) + S frontend | `asserted` is not oversold (finding 16) | `realized_by`, `StatusChip.tsx` |
| P11 | Clean the Atelier: the kernel returns the reason without the triage sentence (a separate field), and « Mode séance » hides `next_step` (or the explanation messages get the language table) | S (hide) / M (translate) | The room sees the question, not the plumbing (finding 17) | `QuestionPanel.tsx`, `pending.ts` |
| P12 | Closure summary and minutes: what each answer changed (confirmed, contradicted, notes), the queue before and after, and an export in Markdown or CSV from `recapData`/`answerEffects` | M | A deliverable after each session (finding 19) | `packages/workshop-session` already computes the effects |
| P13 | A minimal steward screen: the `pending_review` submissions of the perimeter, their diff, approve or reject with the `diff_hash` | L | A client steward can unblock a session (finding 18) | `list_submissions`, `get_submission_diff`, `review_submission`; the governance pages were left out of round 3: the product owner decides |
| P14 | Deliverables that carry the level: `view:system_map` labels nodes with the anchors' labels and splits each edge into asserted and hypothesis counts (a view revision through a proposal); a CSV export of the queue | M | A support the client can hold the hub to (finding 20) | `view@1.1.0`, `csv.ts` |

### The batch second pass (P9)

**Principle: sample first, decide by family.** Covering every resolvable element is out of reach: about 1,370 runs on the
platform. The morning's run already showed the pattern: 30 of 50 « unresolvable » were JDK receivers, a reader's job.
So one click must buy a **measure per family** (what share an agent settles), and the next step is chosen from that
measure: continue, add a reader, or accept the gaps.

**1. How the queue groups the resolvable lots.** At the top of agent work, one block « Seconde passe d'agent », with the
kernel's action text once in its header and one row per **family** = (ontology, status, gap reason, kind) across the
graphs of the perimeter. On `application:ofbiz`:

| Family | Lots | Elements | Last pass | Settled / unresolvable / left |
|---|---|---|---|---|
| Appels non résolus du code (`technical`, `data_access` · `unresolved_target`) | 2 | 63,982 | — | — |
| Hypothèses du code (`technical` · `hypothesis`) | 1 | 1,973 | — | — |
| Liens d'écran supposés (`web_ui` · `hypothesis`) | 10 | 1,871 | — | — |
| Liens de processus supposés (`process` · `hypothesis` · links) | 1 | 244 | — | — |
| Éléments de processus non réalisés (`process` · `hypothesis` · nodes: 6 gateways, 3 events, 5 lanes, 1 process) | 1 | 15 | — | — |

A row expands to its lots (one per sub-application) and a lot expands to its elements, as today. Each row has a
checkbox. The per-row « Relancer un agent » buttons go away.

**2. What one click produces.** « Préparer la passe (5 familles) » shows an estimate taken from the measure, labelled as
such (« mesuré le 2026-10-22 : environ 10 min et 200 k tokens pour 50 éléments »), then copies **one prompt**:

- a batch id (`resolve-2026-10-22-1`) and the hub's MCP URL (never a key);
- for each family, the **sample lot** (its largest lot by default) with its `unfold` verbatim (`list_gaps {graph_id,
  statuses, gap_reasons, kind}` or `find_elements {…}`), the start (unjudged elements only, once R1 below exists), the
  budget (50), and the `run_id` `<batch>/<family>/<graph>`;
- the rules: one submission per lot (one graph per header, as the skill requires), lots in the given order, stop and
  report on the stop conditions of the skill (section 8), and the run report written as the `note` of the shared catalog
  evidence `kanopai-resolve:<run id>` that every verdict of the run cites (no kernel change: the catalog already holds
  shared evidence with a note);
- a final table, one line per lot.

A second button, « Étendre à la famille », copies the prompt for the other lots of a family whose sample had a good
yield. That is the only way to go beyond the sample, and it is a deliberate choice.

**3. How runs and verdicts are shown afterwards.** The hub runs no agent (decision 4), so progress is read from what
arrives in the hub:

- the browser keeps the batch record (id, lots, counts before), as it keeps workshop sessions;
- a « Passes d'agent » panel (under the block, and in the explorer for an application) lists the `list_submissions`
  of the perimeter's graphs whose `tool.name` is `kanopai-resolve`, grouped by `run_id` prefix, and refreshes every
  30 s while a batch is open: « 3 / 5 familles · 150 éléments lus · 12 tranchés (preuve code ou configuration) ·
  12 cible nommée · 38 non tranchables · 88 restants »; per lot: waiting / submitted (id, status) / applied, and the
  lot's count before → after;
- each number opens the list of the elements concerned with their verdict note (needs R1) and links to the element page;
- the family row then shows its yield and the run report's advice, e.g. « 0 % tranché par l'agent, 60 % récepteurs
  JDK : prochaine étape un lecteur, pas une autre passe ».

**4. What the kernel or read layer must add (the smallest set).**

- R1 (M): a `verdict` filter (`none`, `unresolvable`, `resolved`) on `list_gaps` and `find_elements`, so that a run
  starts on unjudged elements and the panel lists the judged ones.
- R2 (S): count `resolved` alongside `unresolvable` in the graph counters (`apply.ts`), and give each lot a `judged`
  count, so that count and listing agree.
- R3 (S): P7, a verdict never removes a person's item.
- R4 (S): `resolve.arguments` becomes the lot's `unfold` verbatim plus a `family` key and the `triage`, so that the
  prompt needs no translation.
- Skill (S): a « batch » section in `kanopai-resolve` (a list of lots, one submission per lot, the report in the shared
  evidence's note).
- Optional, kernel, to present to the product owner (M): a verdict reason code (`library`, `runtime_name`,
  `ambiguous`, `manual_step`, `not_in_tree`), so that `library` feeds `out_of_perimeter` and `manual_step` produces a
  question. The simpler alternative is to keep the free text and count the reasons from the run report.

## 4. Proposed order

1. **What the screen says is true** (one day, frontend and message table only): P2, P1, P3, P4, P5. After this the
   queue can be shown without apologies.
2. **The kernel's routing rules** (half a day, the product owner's go first): P7, P8, R2, R4.
3. **The batch second pass** (several days): grouping, prompt, skill batch mode, runs panel, R1; measured on the
   demo hub with one sample run per family.
4. **Trust in what is shown** (a day): P6, P10, P11.
5. **Deliverables and governance** (later, the product owner decides): P12, P14, then P13.

## 5. Three things that work and must not be broken

1. **The kernel owns the words and the numbers.** One message table in two languages, tested key by key
   (`pending-messages.ts`); scores explained as « un décompte, pas une prédiction »; the « Si tout était réglé » card
   refusing to add lot sizes to scores. The fixes above change the table or how often its text is shown, never move
   the wording into React.
2. **Lots with a bounded unfold.** 68,085 resolvable elements fit in 29 rows (14 of them lots), with samples, a cursor and « Voir plus »
   by 20, inside the partition bounds. The batch design groups lots into families. It never replaces them by element
   lists.
3. **The workshop's honesty at closure.** An expert's « non » is a `contradicts` link, not human evidence; the dry run;
   the review gate; « Reprendre » is safe to repeat; each answer's effect is shown before anything is sent. The
   verdict model (an inference evidence by a tool, with its reason, cleared when the element changes) is the right
   basis for showing what a pass settled. It only needs to be read.

## Checks to make on screen (not observed here)

1. On `application:ofbiz`, the triage chips: expected « Hors périmètre (0) » and « Un agent peut trancher (68 085) »,
   and no « masqués » note (finding 3).
2. The height of one agent-work row and the number of screens of agent work (finding 1).
3. « Tout cocher la file » on `ofbiz-order`, then « Préparer un entretien »: 15 items, all agent work (finding 13).
4. « Relancer un agent » on two different gateway rows: the same prompt (finding 10).
5. « Hors périmètre » chip: every section « Rien en attente. » (finding 3).

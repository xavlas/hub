# Foundations chantier: measurements (FOUNDATIONS-BRIEF)

The single checklist of the local measurements, one section per item of "what done means" (brief section 3). The cloud
agents wrote the code and the commands; every measured column stays empty, marked "to measure locally", until the
product owner's local session runs it on the hub. Order of the session: sections 1, 2, 3, 4, 5, 6. Keys are those of
`compose/.env`. After any catalog change, restart the server: remove the exited `producer-codegraph` and
`codegraph-index` containers, then `REUSE_INDEX=1 podman-compose -f compose/podman-compose.yml up -d --build kanopai-server`.

## 1. Publication of `workshop@1.0.0` and `view@1.0.0`: measured on 2026-10-16

Per ontology (`docs/proposals/README.md`, Proposal 5 for workshop and Proposal 6 for view; `producers/workshop/README.md`
"Publishing workshop@1.0.0"):

1. `propose` with `KANOPAI_KEY_OPERATOR`: `ontology_draft` = `docs/proposals/<name>.yaml`; `anchor_types ["application"]`;
   `draft_issues` must be `[]`. workshop: anchors `[application:pilot]`, families `[human, inference]`. view: no
   anchors, families `[human, inference]`.
2. `record_proposal_instruction` with `KANOPAI_KEY_STEWARD`: `proposal {key, graph: "governance"}`, verdict `new_graph_type`.
3. `decide_proposal` with `KANOPAI_KEY_STEWARD`: outcome `approved`, rationale, and the commitment:
   workshop `{producer: "producers/workshop (sessions closed and notes handled by operator; open notes read by agent)", team: "team-pilot", principal: "operator", evidence_families: ["human","inference"]}`;
   view `{producer: "skills/kanopai-view (views written by agent; seed views submitted by steward)", team: "platform", principals: ["agent","steward"], evidence_families: ["inference"]}`.
   If `decide_proposal` refuses, check that the principals may deposit every committed family.
4. Add `proposal: "<key>"` after `status: published` in `catalog/<name>/1.0.0.yaml`
   (`perl -0pi -e 's/^status: published\n/status: published\nproposal: "<key>"\n/m' catalog/<name>/1.0.0.yaml`), fill the
   table of `docs/proposals/README.md`, run `pnpm exec vitest run --project unit server/test/ontology/`, commit.
5. Restart the server (above, `principals.yaml` changed too).

| Check | Command | Measured |
|---|---|---|
| `/health` lists `workshop@1.0.0` and `view@1.0.0` | `curl -s localhost:3000/health` | both listed after the rebuild (`up -d --build kanopai-server`, 2 polls of 5 s) |
| `tools/list` returns 32 tools | `tools/list` JSON-RPC call | 32 |
| Startup log `configuration loaded` has `audience_defaults` = 7 | `podman logs` | `audience_defaults":7` |
| `governance` holds `ontology:workshop@1.0.0` and `ontology:view@1.0.0` with `released_from` | `find_elements {graph_id: "governance", type: "ontology_release"}` | both releases `asserted`, each with a `released_from` link to its proposal |
| `get_catalog` audiences: workshop `[business, governance]`, view `[technical, governance]`, technical / database / data_access `[technical]`, functional / process `[business]`, governance / anchors `[governance]` | `get_catalog` | as expected for the 12 catalog entries (data_access 1.0.0 to 1.2.0 and governance 1.0.0 / 1.1.0 included) |
| Proposal keys | | workshop: `proposal:20261016T062836Z-2e7f4250b33a25b5` / view: `proposal:20261016T062837Z-fe7d0ff4944b09dc`; `draft_issues` showed `audience: unknown key` on both because the running server predated F0 (expected, cleared by the restart) |

## 2. `producers/workshop` and session 1: measured on 2026-10-16

Record session 1 following `producers/workshop/README.md` "Recording session 1 (2026-10-15)": first confirm which of Q4,
Q7, Q9, Q12, Q14, Q16 was partly answered (17 questions minus 6 open is 11, 12 were answered). **Settled from the delta:** its `evidence_catalog` holds 11 shared `human` evidence (Q1, Q2, Q3, Q5, Q6, Q8, Q10, Q11, Q13, Q15, Q17); the twelfth "answer" of 2026-10-15 was Q7, "the expert does not know", which is the answer `unknown` (state `expert_to_find`) of the four-answer model. Session 1 therefore holds 11 yes, 1 unknown, 5 to do; `open pilot ...
--audience business --date 2026-10-15`; 17 `question` commands; 12 `answer ... yes`; 9 notes (Q4, Q7, Q9, Q12, Q14, Q16
with `--question`; CRN, Q18, Q19); then, with the operator key, `close pilot-2026-10-15-1 --cite-submission
s-20261015T140948Z-6a07a9815d29088c --dry-run`, then the real close.

| Check | Command | Expected | Measured |
|---|---|---|---|
| Close | `KANOPAI_API_KEY=$KANOPAI_KEY_OPERATOR node producers/workshop/src/main.ts close ...` | one applied submission on `workshop/pilot` (owner `team-pilot`), exit 0 | applied, exit 0 (validation 0 errors; 10 atypical endpoints: questions on gateways, lanes, the process node and an event, warnings only) |
| Submission id | | | `s-20261016T063340Z-3ed8376a46dd7b5b`, `workshop/pilot` v1 |
| Open notes | `KANOPAI_KEY_READER=... node producers/workshop/src/main.ts notes pilot` | 9 open notes | 9 (n1 `expert_to_find` for Q7, created by the `unknown` answer; 8 `follow_up`) |
| `handle` with the operator key | `handle` on one note, then `notes` | applied at once, 8 open notes left | not run: every open note is a real one, handling it would be false; to run on a test application |
| `handle` with the agent key (optional) | `handle` on one note | `pending_review` (`removes_other_contributors`); reject it with the steward | not run (same reason) |
| A "no" stops the batch | throwaway session on a test application: one yes on another graph and one no | `close` exits 3 after the workshop submission, nothing sent on the other graph; approve as steward, `close` again sends the evidence submission and closes the session | not run (needs a test application on the hub); the unit tests cover the stop and the resume |
| A "no" (optional) | throwaway session on a test application, one answer "no" | submission `pending_review` (`introduces_contradiction`), element in `contradiction`; reject with the steward | not run |
| `open --from` on a real page | `jq '.result.structuredContent' > page.json`, then `open pilot ... --from page.json` | per-element items accepted, lots refused (exit 4) | not run |

## 3. list_pending_decisions on pilot: measured on 2026-10-16

Prerequisites: the server restarted on the branch that carries `list_pending_decisions` (32 tools), and, for the
workshop items, `workshop@1.0.0` published and session 1 recorded in `workshop/pilot` (F1).

Command (reader key of `compose/.env`, anchor `application:pilot`, the largest page; follow `next_cursor` if it is
not null):

```sh
curl -s http://localhost:3000/mcp \
  -H "Authorization: Bearer dev-reader-key" \
  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_pending_decisions","arguments":{"anchor_id":"application:pilot","limit":100}}}' \
  | jq '.result.structuredContent | {counts, next_cursor, items: [.items[] | {id, nature, audience, score: .score.total, direct: .score.direct_dependants, chain: .score.chain_dependants, bonus: .score.path_bonus, truncated: .score.truncated, count: .lot.count, reason}]}'
```

Time it with `time` around the same command (the brief asks for a bounded read: note the wall time and the number of
items). For a workshop-only check: `"arguments":{"graph_id":"workshop/pilot"}`.

### The 13 items of the mockup (FRONTEND-BRIEF, "Numbers to use") and what the operation should return

| # | Mockup item | Expected item(s) | Nature | Audience | Score | Measured item id | Measured nature | Measured audience | Measured score | Difference explained |
|---|---|---|---|---|---|---|---|---|---|---|
| 1-6 | The 6 open workshop questions of session 1 | one per question of `workshop/pilot` in state `to_do` or `expert_to_find` | question_to_ask | the concerned element's ontology: `business` for process elements; `business` + `technical` when the element is in a code / human contradiction | dependants of the concerned element below asserted at 1 + 2 hops, + 10 when it completes a task -> code -> table path | `question:pilot-2026-10-15-1/q12` 78, `q16` 43, `q4` 38, `q14` 21, `q9` 19, `q7` 9 (expert_to_find) | question_to_ask | business | as listed, `truncated` false | none: the six questions are there, ranked by the dependants of their element |
| 7-8 | Q18 and Q19 of the settlement process | per element: the element in `contradiction` if the expert said no (else the open note, agent_work) | question_to_ask (contradiction) or agent_work (open note) | `business` + `technical` when code evidence and the workshop answer oppose | as above | `note:pilot-2026-10-15-1/n9` (Q18) 13, `n10` (Q19) 14 | agent_work | business | 13 / 14 | Q18 is an open note, not a contradiction: no expert said "no" yet, so the audience is business only; "both" will appear when the answer is recorded |
| 9 | The 240 functional links searched and not found | `lot:functional/pilot:agent_work:hypothesis` | agent_work | technical (missing code evidence) | the lot count: every hypothesis of the graph (6,194 on 2026-10-15), not 240 | `lot:functional/pilot:agent_work:hypothesis` | agent_work | technical | 6,194 | as expected: the hub does not record "searched and not found" |
| 10 | The 27 declared gaps of the process | `lot:process/pilot:material_to_provide:<gap reason>`, one lot per gap reason | material_to_provide | business (process), technical for `missing_source` | the lot count | `lot:process/pilot:material_to_provide:missing_source` 18, `...:unresolved_target` 12 | material_to_provide | technical / business | 18 / 12 | 30 gaps on v4 (27 at discovery plus the CRN sub-process gaps): as expected |
| 11 | The 5 tables without DDL | inside item 10 (18 `uses_data` gaps to `LSOR`, `VHOLD2SORD`, `VSALE`, `SETI`, `SETR`) and the `database/pilot` / `data_access/pilot` gap lots | material_to_provide | technical | the lot count | folded into item 10 and `lot:database/pilot:material_to_provide:missing_source` 4,167 | material_to_provide | technical | 18 / 4,167 | as expected; the view `tables_without_ddl` names the 5 tables (section 4) |
| 12 | The proposal path | proposals in state `open` (awaiting instruction) or `instructed` (awaiting decision) | governance_decision | governance | 0 | none | | | | nothing pending at the time of the measure (workshop and view were decided an hour before) |
| 13 | Submissions reviewed by a human (3) | submissions in `pending_review` on the graphs scoped on the anchor, `governance` and `anchors` | governance_decision | governance | the submission's item count | none | | | | nothing pending at the time of the measure |

Expected differences, to confirm or correct with the measure:

- Item 9: the hub does not record that the elevation searched a link and found nothing (PILOT-REPORT), so the lot is
  every hypothesis of `functional/pilot`, searched or not; the 240 are among them.
- Item 11: the counters are by gap reason, not by target type, so the 5 tables without DDL are not a lot of their own;
  their 18 `uses_data` gaps are counted in the process lot of their gap reason.
- Items 12 and 13: the operation lists what is pending only. With the 4 ontologies approved and the 3 human reviews
  decided, both are empty unless a proposal (workshop, view) or a review is pending at the time of the measure; the
  mockup's greyed "last decided" line is the frontend's, from `list_submissions` and `find_elements` on `governance`.
- Not in the mockup: the lots of `technical/pilot` (about 219,846 gaps on `application:pilot`, mostly
  `unresolved_target` and `external_dependency`), `database/pilot` and `data_access/pilot`, and the process
  elements still at hypothesis that no workshop question names.

### Counts (to fill)

| | Measured |
|---|---|
| `counts.total` | 59, `next_cursor` null (limit 100) |
| `counts.by_nature` | question_to_ask 29 (6 workshop questions, 22 process elements at hypothesis: 10 data objects, 6 events, 5 gateways, the task `generate-direct-debit-manually`, and 1 lot of 182 process links at hypothesis), material_to_provide 11 lots, agent_work 19 (8 open notes, 11 lots: technical/pilot external_dependency 111,551, unresolved_target 99,036, hypothesis 12,281, parse_failure 366; database hypothesis 30,800, parse_failure 103; functional hypothesis 6,194, ambiguity 2; data_access hypothesis 3,182, unresolved_target 2,689, ambiguity 894) |
| `counts.by_audience` | business 40, technical 19 |
| Items with `score.truncated` | 0 |
| Wall time of the call | 2.22 s (curl, 59 items); `workshop/pilot` alone: 14 items (6 questions, 8 notes) |

Finding for the product owner: the 22 process elements at hypothesis (data objects, events, gateways never shown to the expert, plus the manual direct debit task) outranked the workshop questions in the "question to ask" section (top item: the data object `cession-and-payment`, score 202). **Decided on 2026-10-16** (DECISIONS 11.8): tasks and gateways at hypothesis are expert questions; data objects, events and links at hypothesis are agent work (code evidence first), technical. Re-measured after the rule (server rebuilt): 59 items in 3.2 s, `question_to_ask` 12 (the 6 workshop questions, 5 gateways, the task `generate-direct-debit-manually`), `agent_work` 36 (8 open notes, 10 data objects, 6 events, the lot of 182 process links at hypothesis, 11 lots of the other graphs), `material_to_provide` 11; audiences business 23, technical 36. The six workshop questions now sit in the top seven of their section.

## 4. run_view on pilot: measured on 2026-10-16

Steps (the commands are in `skills/kanopai-view/SKILL.md`). If a seed view is refused with `partition_scan` or
`plan_unavailable`, run its `EXPLAIN` as `kanopai_reader`, add `USING INDEX SEEK` (or a hint on `o` in
`tables_without_ddl`) and resubmit the seed (reviewed again):

1. `view@1.0.0` published and the server restarted (section 1).
2. Submit the seed views as `steward`:
   `KANOPAI_API_KEY=<steward key> node producers/functional/src/main.ts submit compose/config/seed-views.ndjson`
   (exit 3: `pending_review`, graph `views` is always reviewed), then approve as `steward-2` with
   `review_submission` and the printed `diff_hash`.
3. Run each view with the reader key and record the rows, `truncated` and `elapsed_ms`; run `EXPLAIN` of each Cypher
   in Neo4j Browser (reader account) and record its leaf operators. Example:
   `time curl -s http://localhost:3000/mcp -H 'Authorization: Bearer dev-reader-key' -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"run_view","arguments":{"view":"view:process_bpmn","parameters":{"graph":"process/pilot"}}}}' | jq '.result.structuredContent | {columns, rows: (.rows|length), process_ids, truncated, elapsed_ms}'`

| View | Parameters | Rows | `truncated` | `elapsed_ms` | Leaf operators of the plan |
|---|---|---|---|---|---|
| `view:process_bpmn` | `graph: process/pilot` | 1 (`settlement-stock-order`) | false | 48 | NodeIndexSeek |
| `view:task_code_paths` | `graph: process/pilot` | 63 | false | 107 | NodeIndexSeek |
| `view:tables_without_ddl` | `application: application:pilot` | 449 (the 5 tables of the mockup among them: `SETI`, `SETR`, `LSOR`, `VHOLD2SORD`, `VSALE`, all `missing_source`) | false | 102 | NodeUniqueIndexSeekByRange (Graph), NodeIndexSeek x2 |

Seed submission `s-20261016T063417Z-7e1c813c052660e4` by `steward`, `pending_review` (graph `views` always reviewed), approved by `steward-2`. The first `tables_without_ddl` was **refused** `PARTITION_REQUIRED` / `partition_scan`: the planner started from `DirectedRelationshipIndexSeek: RANGE INDEX (s)-[r:DEPENDS_ON(graph_id, retired)]->(o) WHERE graph_id STARTS WITH $autostring_6`, a prefix seek on the relationship index that the rule reads in the Details text (the real Neo4j 5.26 format is therefore confirmed). Fix: collect the graph ids from the `Graph` label (`WITH collect(g.id) AS gids`) and use `graph_id IN gids` on nodes and links; resubmitted (`s-20261016T063839Z-4943a63f3df0dce0`, approved by `steward-2`), `views` v4.

Expected: `process_bpmn` returns the settlement process id; `tables_without_ddl` lists the 5 tables without DDL of
the mockup (item 11) among its rows; every plan starts from `NodeIndexSeek` or `NodeUniqueIndexSeekByRange`.

Refusals to check (one call each, with a throwaway view submitted and approved, then removed):

| Query | Expected refusal |
|---|---|
| `MATCH (n:Node) WHERE n.retired = false RETURN n.label LIMIT 10` | `PARTITION_REQUIRED`, `partition_scan` (`NodeByLabelScan` of `Node`) | measured: `PARTITION_REQUIRED` "does not start from the partition (NodeByLabelScan: n:Node)" |
| `MATCH (n:Node) WHERE n.graph_id STARTS WITH '' AND n.retired = false RETURN n.label LIMIT 10` | `PARTITION_REQUIRED`, `partition_scan` (a prefix seek or a scan; note the leaf operator and its Details text, which the rule reads) | measured: `PARTITION_REQUIRED` "(NodeIndexSeek: RANGE INDEX n:Node(graph_id, retired) WHERE graph_id STARTS WITH $autostring_0 AND retired IS NOT NULL, cache[n.retired])" |
| `MATCH (n:Node {id: $id}) SET n.x = 1 RETURN n` | `FORBIDDEN`, `writing_operator` (`SetProperty`), or `write_refused` if Neo4j already refuses the EXPLAIN in READ access mode | measured: `FORBIDDEN` "the view's plan writes (SetProperty: n.x = $autoint_0)", refusal `writing_operator` |

The three throwaway views were submitted and approved (`s-20261016T063945Z-ef72f1dc77c66033`), run, then removed by a delta of `remove` items (`s-20261016T064036Z-104c9bd149527a76`, approved): `views` holds the three seed views only.

## 5. `process/pilot`: declared perimeter and French labels: measured on 2026-10-16

Procedure: `producers/process/README.md` "Retranslating existing labels".

1. Export the 20 task labels: `KANOPAI_KEY_READER=dev-reader-key node producers/process/src/main.ts export-bpmn process/pilot`
   (or `find_elements` on `process/pilot`, type `task`, 200 per page).
2. Write `producers/process/runs/retranslate-labels.ndjson` (git-ignored): header with the perimeter (covers "The
   settlement of a stock order read in SPEC564B sections 2.1.4 and 2.3.4, XSord01 and XSord02, the workshop of
   2026-10-15", excludes the processes not modelled, depth, coverage partial), then each task whole with its French title.
3. `KANOPAI_KEY_PROCESS=dev-process-key ON_BEHALF_OF=operator node producers/process/src/main.ts validate producers/process/runs/retranslate-labels.ndjson`
4. Same command with `DIFF_FILE=/tmp/retranslate.diff.json ... submit`. If `pending_review`
   (`removes_other_contributors`), the steward approves it after checking in the diff that no other principal's evidence
   is removed.
5. Any other existing process delta of pilot needs a header perimeter before `validate` passes.

| Check | Expected | Measured |
|---|---|---|
| `validate` | 0 errors, no "looks English" warning on tasks | 0 errors, 0 warnings (20 `upsert_node`, `document` evidence on SPEC564B resolved) |
| `submit` outcome | applied, or `pending_review` then applied | `pending_review` (`removes_other_contributors`: 3, the tasks written by the workshop delta of `operator`; diff totals: nodes retired 0, links retired 0), approved by `steward`, applied: `s-20261016T063750Z-9cee81654c9a168f`, `process/pilot` v5 |
| `get_graph process/pilot` shows the perimeter | `covers`, `excludes`, `depth`, `coverage` set | yes (`covers`, `excludes` 2, `depth`, `coverage: partial`); statuses unchanged (asserted 150, hypothesis 204, gap 30) |
| The 20 task labels read in French | `find_elements` type `task` | yes, the 20 titles; descriptions stay in English until the next discovery run |

## 6. Closing checks: 2026-10-16

| Check | Command | Expected | Measured |
|---|---|---|---|
| Unit tests and lint | `pnpm install && pnpm lint && pnpm test:unit` | green except the 2 `producers/codegraph/test/cli.test.ts` failures | lint green (Biome 310 files, tsc); `pnpm test:unit` 1,165 passed, 2 skipped, 80 files (the two codegraph CLI cases passed on the Mac, where the binary exists) |
| Integration tests | `pnpm test` | green; `mcp.itest.ts` expects 32 tools | `pnpm test:integration` 91 passed in 12 files, on its own test Neo4j container; the hub's Neo4j and server were stopped for the run (never two Neo4j in the VM) and restarted after, data intact |
| `EXPLAIN` of the pending queries (statusNodes, statusLinks, workshopNodes and its count, submissions, proposals, fetchMany, `Evidence(id)`, hop queries) | Neo4j Browser as `kanopai_reader` | index seeks | not run: the full queue answered in 2.2 s on pilot, no slow query to explain yet |
| `run_view` itest (not written: needs Neo4j for `EXPLAIN`) | consider `server/test/read/read.itest.ts` running the seed views on the scenario hub | | not written (open point for the next chantier) |
| `docs/MVP-STATUS.md` section 8 updated with the measured figures | | | done on 2026-10-16 |

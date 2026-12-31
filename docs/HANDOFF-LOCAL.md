# Handoff to the local session (Mac): finish the foundations chantier

> **History.** The foundations chantier is finished. The current rules are in `AGENTS.md`.

Written on 2026-10-16 by the cloud session that implemented the chantier. Read this file first, then
`CLAUDE.md`, `docs/FOUNDATIONS-BRIEF.md` (sections 1.bis, 1.ter and 4) and `docs/DECISIONS.md` parts 11.4 to 11.7.
Ronan is the product owner: talk to him in French, ask decisions one at a time with AskUserQuestion, recommendation
first; never present a document "to validate". Do not launch a multi-agent workflow unless he says go. Never push with
force, never commit on `main` directly.

## 1. Where things stand

- Branch `feat/foundations-58x2ea` on `origin` (private repo `Wirlax/kanopai-hub`, Ronan's personal account),
  40 commits ahead of `feat/foundations` (itself at `main` = tag `v0.6`). Everything is pushed; the tree is clean.
- Done in the cloud, unit-tested with fake stores and fake hubs (`pnpm lint` green; `pnpm test:unit` 1,159 passed,
  6 skipped, 2 failed: the two known `producers/codegraph/test/cli.test.ts` cases, which need the real CodeGraph
  binary and are not part of the chantier):
  - F0: optional `audience` key in the ontology grammar, default table `compose/config/audiences.yaml`, audiences in
    `get_catalog` and `get_ontology`.
  - F1: `workshop@1.0.0` (`docs/proposals/workshop.yaml`, `catalog/workshop/1.0.0.yaml` without its `proposal:`
    line yet), `producers/workshop` (open, question, answer, note, show, close, notes, handle), skill section
    "Workshop notes".
  - F2: `list_pending_decisions` (`server/src/read/pending.ts`), 31st tool.
  - F3: `view@1.0.0` (`docs/proposals/view.yaml`, `catalog/view/1.0.0.yaml` without `proposal:`), `run_view`
    (`server/src/read/run-view.ts`, 32nd tool), `compose/config/seed-views.ndjson`, skill `skills/kanopai-view`,
    `agent` may write graph `views` (`compose/config/principals.yaml`).
  - F4: process delta header needs a perimeter; `producers/process/DISCOVERY.md`; `CLIENT_LANGUAGE` (default `fr`).
  - Docs: `docs/DECISIONS.md` 11.4 to 11.7, `docs/MVP-STATUS.md` section 8, `docs/measurements/foundations.md`
    (the single checklist, measured columns empty), `docs/FOUNDATIONS-BRIEF.md` section 4.
- Nothing has touched the hub: the podman stack, Neo4j, `codebasetest/` and the workshop delta
  `workshop-2026-10-15.ndjson` exist only on the Mac. Every step below needs them.

## 2. Steps, in order (`docs/DECISIONS.md` 11.6 is the French version; the commands are in the files named)

1. **Pull and check**: `git fetch origin feat/foundations-58x2ea && git checkout feat/foundations-58x2ea`, then
   `pnpm install && pnpm lint && pnpm test:unit`. Expect only the two codegraph CLI failures. Run
   `DO_NOT_TRACK=1 codegraph init -y .` if the index is stale.
2. **Publish the two ontologies through the proposal path, before any server restart on this catalog** (once the
   server has loaded a catalog file, `propose` reports the ontology as already in the catalog):
   `producers/workshop/README.md` "Publishing workshop@1.0.0" has the `mcp` shell helper and the three calls;
   `docs/proposals/README.md` Proposals 5 and 6 have the exact arguments and commitments; `docs/measurements/foundations.md`
   section 1 has the checks. For each of `workshop` then `view`: `propose` (operator key, `draft_issues` must be `[]`),
   `record_proposal_instruction` (steward, `new_graph_type`), `decide_proposal` (steward, `approved`, with the
   commitment). Then add `proposal: "<key>"` after `status: published` in `catalog/<name>/1.0.0.yaml`, fill the
   table of `docs/proposals/README.md`, run `pnpm exec vitest run --project unit server/test/ontology/`, commit.
3. **Rebuild and restart the server** (server code and `principals.yaml` changed): remove the exited
   `producer-codegraph` and `codegraph-index` containers, then
   `REUSE_INDEX=1 podman-compose -f compose/podman-compose.yml up -d --build kanopai-server`. Never `down -v`, never
   two Neo4j. Check `/health` lists `workshop@1.0.0` and `view@1.0.0`, `tools/list` returns 32 tools, the startup log
   says `audience_defaults` 7, `get_catalog` gives the audiences (technical, database, data_access: technical;
   functional, process: business; governance, anchors: governance; workshop: business + governance; view: technical +
   governance), and `governance` holds `ontology:workshop@1.0.0` and `ontology:view@1.0.0` linked by `released_from`.
4. **Session 1 (2026-10-15)**: `producers/workshop/README.md` "Recording session 1". First settle the count: match the
   11 shared `human` evidence of `workshop-2026-10-15.ndjson` (Ronan's scratchpad) to the 17 questions; the one of
   Q4, Q7, Q9, Q12, Q14, Q16 that carries an evidence is answered yes and keeps its note; if none, the count is 11 and
   the README and `docs/measurements/process-pilot.md` are corrected (decision 11.7). Then `open`, 17 `question`,
   the `answer ... yes` commands, 9 `note` commands (French texts typed locally, never committed: `runs/` is
   git-ignored), `close --cite-submission s-20261015T140948Z-6a07a9815d29088c --dry-run`, then the real `close`
   with the operator key. Expect one applied submission on `workshop/pilot`, exit 0, then `notes pilot` lists
   9 open notes. Close one with `handle` under the operator key (applied at once). Optional: a throwaway session on a
   test application with one "no" and one "yes" on another graph: `close` exits 3 after the workshop submission and
   sends nothing else; approve as steward, `close` again sends the evidence submission and closes the session; reject
   instead and `close` re-sends the session.
5. **Seed views**: `docs/measurements/foundations.md` section 4. Submit `compose/config/seed-views.ndjson` with the
   generic CLI as `steward` (exit 3, graph `views` is always reviewed), approve as `steward-2`, run the three views
   (`process_bpmn`, `task_code_paths`, `tables_without_ddl`) with the reader key; record rows, `truncated`,
   `elapsed_ms`. Run `EXPLAIN` on each Cypher in Neo4j Browser (reader account) and compare the leaf operators with
   the rule in `server/src/read/run-view.ts` (`PARTITION_EQUALITY`): the plan check was validated on hand-written
   plans only, the real Neo4j 5.26 `Details` format must be confirmed. A view refused with `partition_scan` or
   `plan_unavailable` is corrected (`USING INDEX SEEK`, a predicate on every property of the composite index) and
   re-submitted. Check the two refusals with a throwaway view (a writing clause: `writing_operator`; a query starting
   from `MATCH (n)`: `partition_scan`).
6. **The queue on pilot**: `docs/measurements/foundations.md` section 3. `list_pending_decisions` on
   `application:pilot` (limit 100, timed), then on `workshop/pilot`. Fill the table of the 13 mockup items and
   the counts; explain the differences (item 9 is the whole functional hypothesis lot, item 11 is folded into the
   gap-reason lots; the `technical/pilot` lots are now `agent_work`, after the per-element items). Look at
   `score.truncated` on the process items. Test `open --from` on a saved page (`jq '.result.structuredContent'`).
   `EXPLAIN` the new pending queries if the operation is slow (the per-item `resolveRef` of workshop items is the
   slowest part).
7. **Label catch-up on `process/pilot`**: `docs/measurements/foundations.md` section 5. Export the 20 task labels,
   write `producers/process/runs/retranslate-labels.ndjson` (git-ignored, header with the perimeter, French titles,
   each task sent whole with its own evidence only), `validate` then `submit` as `process-pilot` on behalf of
   `operator`. If it goes to `pending_review` (`removes_other_contributors`), read the diff: no other principal's
   evidence may disappear, then approve as steward. Any other existing process delta now needs a header perimeter.
8. **Closing**: `pnpm test` (integration; `mcp.itest.ts` expects 32 tools and calls `list_pending_decisions` on
   `application:demo`; consider a `run_view` itest on the scenario hub), check that `get_graph process/pilot` shows
   the perimeter, fill `docs/measurements/foundations.md`, update `docs/MVP-STATUS.md` section 8 with the measured
   figures, then revisit with Ronan "searched and not found" hypotheses now that the real queue is visible (11.7).
   Then, on his decision: fast-forward merge on `main`, tag `v0.7`, push.

## 3. Things to know before you start

- The two publication steps must come before the restart (step 2 then 3); the order matters.
- `pnpm test:unit` once showed a timing failure in `server/test/submission/hardening.test.ts` ("applies nothing on a
  graph while another submission's apply waits for its retry") under full-suite load; it passes alone and the file was
  not touched. Re-run the file if it shows up.
- Ten commits of the first cloud workflow carry the trailer `Co-Authored-By: Claude Opus 5.5`; later ones say
  `Claude`. Cleaning them means rewriting pushed history: Ronan's call at merge time (squash, or leave as is).
- `catalog/workshop/1.0.0.yaml` and `catalog/view/1.0.0.yaml` are identical to their drafts in `docs/proposals/`;
  `server/test/ontology/proposals.test.ts` treats a catalog copy without a `proposal:` line as a pending draft, and
  `catalog.test.ts` checks the copy equals the draft once the line is removed. Both tests keep passing after you add
  the line.
- Decided and not to reopen (11.7): the consultant closes notes with the person key; `close` stops at a
  `pending_review` and resumes after the decision; code-graph `unresolved_target` and `external_dependency` lots are
  agent work; "searched and not found" is deferred until measured; the session 1 count is settled from the delta.
- Open after this chantier, for Ronan when he wants: whether equality seeks on `label_key` or `Submission(status)`
  should count as partition starts in `run_view` (one name in `PARTITION_EQUALITY`); the `task_code_paths` view follows
  code -> `DEPENDS_ON` -> table only, not the task's own `uses_data` links; the perimeter is enforced by the producer's
  `validate`, not by the kernel; `docs/MODULES.json` does not list `explainLayer` and `runLayerBounded`.
- Next chantier after the measures: F5, frontend round 2 (a one-page stack proposal to Ronan, then the build), on the
  real operations `list_pending_decisions`, `run_view` and the workshop graph.

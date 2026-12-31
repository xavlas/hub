# MVP status

> This page stops at v0.24 (2026-10-26). For later versions, read `docs/DECISIONS.md` (from part 29) and the notes of the
> GitHub releases.

State of `feat/mvp-kernel` on 2026-10-14, updated on 2026-10-15 for the pilot and for the hardening sprint
(`docs/DECISIONS.md` part 7; code on the branch `integrate/hardening`, not yet merged into `feat/pilot-run`;
sections 3 to 6 and rows 8, 14, 15, 16 and 18 of section 1 reflect it). Compared with `VISION.md` chapter 12 (what the MVP contains, what is declared
simplified, the exit criteria), `docs/MVP-BRIEF.md` section 4 (what "done" means) and `docs/DESIGN.md` section 12.6
(what "green" means). Written by the completeness critic from the code, the tests, the measurements
(`docs/measurements/`) and `docs/DECISIONS.md`.

**Pro*C bridge (2026-10-15, `docs/DECISIONS.md` part 8).** Pro*C is no longer a known hole in the code: on
`feat/post-pilot`, `producers/codegraph` writes a shadow `.kanopai.cxx` next to each `.pc` so CodeGraph indexes its
functions under the `.pc` path (switch `PROC_BRIDGE=0`), and `producers/data-access` hangs `embedded_sql` on those
functions. `pnpm lint` is green and `pnpm test` passes 1,069 tests (5 skipped). It is **not yet measured on the hub**:
the re-index was blocked by a permission refusal, so the hub still reads `technical/pilot` v9, `data_access/pilot`
v3 (10,394 `embedded_sql`, 6,997 of them from `.pc` files on `unindexed_file` gaps) and `functional/pilot` v10.
Expected effect: about 6,446 Pro*C function nodes and the 6,997 links moved to functions with `code` evidence, but only
about 39 call gaps resolved (not the 1,800 of the brief) and an elevation that barely moves, because C++ does not call
the Pro*C functions by name (`docs/measurements/proc-bridge.md`).

**Frontend design round 1 (2026-10-15, `docs/DECISIONS.md` part 10).** No code: five mockups made with Claude Design
under the Capgemini brand (validation queue, interview preparation, workshop, full process view, application explorer),
decided question by question with the product owner and recorded in `docs/FRONTEND-BRIEF.md`. They assume three
things the kernel does not have: a `workshop` ontology, a `list_pending_decisions` read operation with audience and
unblock score, and a `view` ontology with `run_view`. `docs/FOUNDATIONS-BRIEF.md` proposes them, to be validated
before any work starts. Nothing in this round changes the states below.

**Foundations chantier (2026-10-15, `docs/FOUNDATIONS-BRIEF.md`, `docs/DECISIONS.md` part 11).** Code written in cloud
sessions on `feat/foundations-58x2ea`, with no hub, no Neo4j, no CodeGraph binary and no client code. The hub steps are
pending: nothing below is measured on the hub. Details in section 8.

**Frontend round 3 (2026-10-19, `docs/FRONTEND-ROUND3-BRIEF.md`, `docs/DECISIONS.md` part 15).** The explorer, the views
screen and the queue in the hub's language (`KANOPAI_LANGUAGE`), unit-tested on the toy fixture; the hub check is listed
in section 11.

**What was run for the 2026-10-15 update:** on `integrate/hardening`, `pnpm lint` was clean (Biome on 256 files, then
`tsc --noEmit`) and `pnpm test:unit` passed 942 tests and skipped 5, in 60 files. The integration suite passed 90 of 90
against a reduced test Neo4j before the six review fixes and was run again after them; the hub was not restarted on the
new code, so nothing in this update is measured on the hub.

**What was run for the original report (2026-10-14):** `pnpm lint` was clean (Biome on 166 files, then `tsc --noEmit`).
`pnpm test:unit` passed 756 tests and skipped 1, in 42 files and 4 s. `pnpm test:coverage-meta` reported 100% of
branches and lines in `server/src/core/meta.ts`. No container was started. The integration figures, end-to-end figures
and smoke figures come from the final verification run recorded in `docs/measurements/smoke-pilot.md`. That run
reported `pnpm test` with 843 passed and 1 skipped, so 87 integration tests, and `pnpm smoke` with 14 of 14 checks
passed.

**States used below:**

- **done**: built, and tested or measured.
- **simplified as declared**: one of the three simplifications of VISION 12, or a scope cut of the brief, and built as
  declared.
- **partial**: built, but a part of the contract is missing, untested, or held only by convention.
- **missing**: not built.

Estimates are in agent-hours: the working time of one agent. They exclude wall time spent waiting on the podman VM
and the time of a human reviewer.

## 1. VISION 12: what is complete in the MVP

| # | Item (VISION 12) | State | Evidence | What remains, estimate |
|---|---|---|---|---|
| 1 | Graphs with their scope (owner, contributors, ontology and version, scope, version, perimeter) | done | `GraphView` in `server/src/contract/types.ts`. Graphs are created by their first submission (DESIGN 5.3). Smoke check 3 found `graphs_in_scope` = `technical/pilot` for `application:pilot` | — |
| 2 | Elements with a kernel id and a natural key | done | `server/src/core/ids.ts` (deterministic `hash(graph_id, natural_key)`, D01); `server/test/core/ids.test.ts`; idempotent export and import in `server/test/mcp/mcp.itest.ts` | — |
| 3 | Links with their class | done | The ten classes are the Neo4j relationship types (`server/src/contract/vocabulary.ts`, `server/src/store/cypher.ts`). Smoke check 2 lists 10 classes; pilot has `depends_on` 381,563, `contains` 116,437, `implements` 190 | — |
| 4 | Anchors and their references | done | `catalog/anchors/1.0.0.yaml` (six types), `anchor_ref`, the built-in `unresolved_anchor` type (DESIGN 3.2). Anchor submissions are always reviewed (`pipeline.itest.ts` "reviews anchors always…"). Approval is refused while referenced anchors are unknown | Anchor merge beyond a `same_anchor` link is deferred (DESIGN 13.2) |
| 5 | Origin of every element | done | `Origin` in `contract/types.ts`, with the principal, team, `on_behalf_of` and tool. `origin_tool` is the tool principal (DECISIONS 1.4). `get_element` returns it | — |
| 6 | Evidence and its resolution (a family is verified, not declared) | done, with a declared exception | `effectiveFamily` in `server/src/core/meta.ts`, `resolves_evidence` in the catalog, `pipeline.itest.ts` "re-resolves evidence when the cited symbol disappears and comes back". `contract` and `document` are accepted as declared because no ontology resolves them (D13, attention) | Resolve `contract` and `document` once an ontology carries those objects (content, not kernel) |
| 7 | Confidence levels and caps | done | `meta.ts` has 100% branch coverage; `server/test/core/meta.test.ts`. Pilot has 485,910 `asserted` links and 12,280 `hypothesis` links, exactly the number DESIGN 8.5 predicts | Calibrate the 0.6 threshold and the caps on real reviews (VISION 14, DESIGN 13.2) |
| 8 | Derived statuses | done, extended after the pilot | `meta.ts` (priority order of VISION 6.4). Contradiction is symmetric (D40, attention). Pilot has 441,811 asserted, 207,741 gap and 12,280 hypothesis | Low finding `vision-09`: the `overruled` flag of a `contradicts` link never resets (DECISIONS 2.3), 1 h Hardening H5 adds the `refuted` status (a human arbitration against a claim) and records the arbitration on the element; this is one status more than VISION 6.4 lists, to be accepted or refused by the product owner. The eight arbitrated contradictions of the hub keep the stored status `contradiction` until a recalculation (not written) |
| 9 | History | done | `:Event` nodes and `get_history`; smoke check 9 (first entry `created`). Every element keeps its evidence, which accumulates | Export carries no history (D25, attention) |
| 10 | Ontology validation (strict types, free enrichment) | done | `server/src/ontology/validate.ts`; `server/test/ontology/validate-item.test.ts`, which includes `possible_typo` (D26). Smoke check 11 refuses an unknown type with a hint | — |
| 11 | Completeness constraints of the fixed vocabulary (four kinds) | done | `server/src/ontology/completeness.ts`; `completeness.test.ts` and `completeness.itest.ts`. Smoke check 10: `symbols_are_contained` 0, `files_have_language` 0, `references_resolved_or_gap` 54 (the constraint measures, it does not block) | `many` cardinality checks syntax only; `violations_before` is always `null` (DECISIONS 2.2), 2 h |
| 12 | Catalog with its first entries | simplified as declared (brief 1) | `catalog/anchors`, `catalog/technical` (frozen from CodeGraph 1.6.2), `catalog/governance`; `server/test/ontology/catalog.test.ts`. VISION 12 names `landscape` and `functional` as first content; the brief defers them | `functional` and `landscape` ontologies, about 4 h each, best done through the proposal path (item 15) |
| 13 | Ontology enrichment | done | Free attributes with typo warnings (D26); `validate-item.test.ts` | — |
| 14 | Ontology versioning (a new version; graphs migrate or are re-submitted) | partial | The loader keeps several versions (`latest()` in `server/src/ontology/loader.ts`). A migration needs `replace_scope: "graph"` and `ontology_version_change` is a review reason. Hardening H3 added one real migration, `governance` 1.0.0 to 1.1.0, by a replace submission that the catalog sync submits and a steward approves; it is tested on the fake store only and has not run on a real Neo4j or on the hub. Open low finding `bugs-08`: instruction fails when a new version drops the type of a retired node that a foreign link touches | Run the `governance` migration on the hub and in an integration test, plus the `bugs-08` fix, 3 h |
| 15 | Proposal of a new graph type, recorded in `governance`, instructed by an external skill, approved by hand | partial | `propose`, `record_proposal_instruction` and `decide_proposal` (`server/src/submission/governance.ts`); `pipeline.itest.ts` "records a proposal, its instruction and a decision with a commitment" (an approval without a commitment is refused). Catalog sync writes `ontology_release` nodes. The last step (publish the YAML with `proposal:`, restart, `released_from` link) is manual by design, and no test covers it. A steward can still rewrite a proposal directly (convention, DECISIONS 1.3) | A test from proposal to `released_from`, 1 h. A first real run of the path, which item 12 provides Hardening H3 makes an instruction correctable (`supersedes`, `current`) and checks the committed principals and families at `decide_proposal`; while a governance migration waits for review, the three governance writes answer `INVALID_STATE` |
| 16 | Write rights and roles (per graph and anchor, owner, steward) | done | `server/src/core/principals.ts`; `principals.test.ts`; `mcp.itest.ts` (FORBIDDEN write, owner review, tool cannot review, submitter cannot review). Hardening H2 closes `security-self-approval`: `review_submission` is refused to the submitter, the person and team of `on_behalf_of`, and anyone a submitting tool acts for, stewards included. A removal also checks rights (DECISIONS 3.12). Open low finding: `security-id-team-namespace` | Separate the id and team namespaces, 1 h |
| 17 | Mechanical instruction of a submission, and auto-approval of what breaks nothing | done | `server/src/submission/instruct.ts`, `review.ts`; `review.test.ts` (`computeReview` matrix); `pipeline.itest.ts` (concurrency and `STALE_DIFF`, resume after a crash, failed apply). Every pilot submission was auto-approved and applied. Apply is not atomic for readers (D12, attention: `applying_graphs` is the guard) | Repair command for a half-applied graph (DECISIONS 2.2), 3 h |
| 18 | The MCP with all its operations | done | 30 tools in `server/src/mcp/tools.ts` (DESIGN 6.4 and 6.5); `mcp.itest.ts` "lists the 30 tools with input and output schemas"; `describe_contract` covers the vocabulary (`server/test/mcp/contract.test.ts`); smoke checks 2 to 11 | The exact tool set stays open (VISION 14). Open low findings: internal error messages leak to callers, no staging quota, `get_submission` reads on the admin driver (`vision-08`), about 3 h in total Hardening H4 adds a node budget and link filters to `traverse` and three filters to `find_elements`; the producers still use the old budget |
| 19 | Search for elements already declared under an anchor | done | `search_existing` and `find_anchors` (fulltext partitioned by anchor); `server/test/read/read.itest.ts`; `probable_duplicates` in the diff (D30) | — |
| 20 | Read layer: read-only Cypher access to Neo4j, physical schema = logical model | partial (declared) | The `kanopai_reader` account (`ensureReaderUser` in `server/src/store/schema.ts`); `docs/READ-LAYER.md`, with a drift test and example queries in `read.itest.ts`; `kanopai doctor`; smoke check 13. Read-only holds by convention only: Neo4j Community has no role-based access control, and the reader can write (D18, attention; VISION 11.5 and 14 anticipate this) | A read-only Bolt proxy before the hub is shared beyond the delivery team, about 6 h. Low finding `security-reader-user-admin-reset`, 1 h |

## 2. VISION 12: what is declared simplified

| # | Capability | State | Evidence | What remains, estimate |
|---|---|---|---|---|
| S1 | Structural `graph diff`: additions, removals and status changes counted by anchor, type and class, with what breaks elsewhere | simplified as declared | `GraphDiff` in `contract/types.ts` (`by_anchor`, `by_type`, `by_class`, `status_transitions`, `breaks_elsewhere`, `link_states_elsewhere`), `server/src/submission/diff.ts`, `get_submission_diff` with seven pageable sections; `diff.test.ts`. No reviewer has read a real diff yet | The readable presentation waits for exit criterion E1. Low finding: offset paging of diff sections is O(n²) on large re-indexes, 1 h |
| S2 | `local` and `hub`: the same software, synchronized by export and import of graphs selected by anchor | simplified as declared, with gaps | `kanopai export` and `kanopai import` (`server/src/mcp/export.ts`, `import.ts`); `export-import.test.ts` (selection by anchor, anchors first, dependency order, refusal without the `importer` role); `mcp.itest.ts` (round trip into an empty instance, same ids, a second import changes nothing). Exercised only on a 3-node demo graph. The format is our own and is replayed as submissions, not the database tools of VISION 11.5 (D24, attention). Export carries no history (D25). `derived` and `orphaned` states are lost, and the import refuses unless the operator passes `--accept-link-state-loss` | An exported `unresolved_anchor` fails validation on import (open M6 defect), 2 h. Export and import of `technical/pilot` at full size, 2 h plus VM time. Carrying link states needs a change to the frozen contract, 6 h |
| S3 | Link status after replacement, computed on the indexer's natural keys, and measured | simplified as declared, measurement partial | Composed natural key (D08) and fallback keys (D27, D28); `server/test/submission/scenario.itest.ts` (VISION 10 scenario on a fixture: intact 1, derived 2, orphaned 1, nothing deleted, `impacted_by` notification, re-targeting). `docs/measurements/codegraph-natural-keys.md`: over a real pilot revision, 99.81% of nodes are found again by the composed key, against 92.27% by the CodeGraph id. The smoke re-submission re-sent the same index, and no other graph links to `technical/pilot`, so `link_states_elsewhere` examined 0 | Count the links that stay `intact` after a real re-index with real cross-graph links (exit criterion E3) |

## 3. MVP-BRIEF section 4: what "done" means

| # | Criterion | State | Evidence | What remains, estimate |
|---|---|---|---|---|
| B1 | `podman-compose -f compose/podman-compose.yml up` starts Neo4j and the server, and runs the CodeGraph producer on `codebasetest`, which submits `technical/pilot` for `application:pilot` | done, with a known workaround | `compose/podman-compose.yml`. The final verification ran `up -d --build`: built and started in 51 s, producer exited 0 after 2 min 4 s. podman-compose 1.6.0 still re-runs the one-shot `codegraph-index` four times per `up`; after the fix each extra run copies nothing and costs seconds, but on a cold volume they still compete with Neo4j | Make the extra runs impossible rather than cheap, for example by moving the index step into the producer service or dropping the dependency, 2 h |
| B2 | The MCP operations answer on pilot data, and Neo4j Browser shows the data under the documented schema | done | `docs/measurements/smoke-pilot.md`, checks 3 to 13 (anchor neighbourhood, traverse by class, gaps, evidence, history, completeness, read layer); `docs/READ-LAYER.md` and its drift test | — |
| B3 | Unit tests for every module, an integration suite against a real Neo4j, and a smoke test script for the MCP end to end | done | 756 unit tests (this run), 87 integration tests (843 − 756, final verification), `pnpm test:scale` (600,194 items, heap peak 457 MB, `docs/measurements/ingestion.md`), `pnpm smoke` 14 of 14. The producer integration test ran on the committed 33-file index, not on a live CodeGraph 1.6.2 (`CODEGRAPH_BIN` unset; 1.6.2 did run in the producer image end to end). `pnpm test:scale` was not re-run after the 34 indexes were added | Re-run `pnpm test:scale`, 0.5 h plus VM time |
| B4 | `README.md` (run, test, connect an agent), `docs/DESIGN.md`, `docs/DECISIONS.md` in French | done | `README.md`: run, restart, smoke, connect an agent, read layer, dev keys, tests, producer, CLI. `docs/DECISIONS.md`: 80 entries to look at, plus what was deferred and 18 open low findings | No guide yet for writing a second producer (see section 5) |
| B5 | `pnpm lint` and `pnpm test` pass on `feat/mvp-kernel` | done | Lint clean and unit tests green in this run; `pnpm test` 843 passed, 1 skipped at the final verification | — |

**DESIGN 12.6, "green":** met. `pnpm lint` and `pnpm test` pass, and `pnpm smoke` passes against the compose stack,
including the re-submission step (`KANOPAI_SMOKE_REINDEX=1`, version 7 in 79.0 s end to end). Three facts from the last
run qualify it:

- **First-load apply time.** The only first-load apply time on record, 592.8 s, was measured while the VM was stalled.
  The estimate for an undisturbed first load is about 2 minutes. It was not re-measured, because that needs
  `down -v`, which only the user may run.
- **Re-index instruction time.** Instructing a re-index of pilot takes 50 to 145 s, above the one-minute budget of
  DESIGN 5.12.
- **Server memory.** After the smoke test the server's RSS was 849 MB, above its 768 MB heap cap
  (`--max-old-space-size`). Memory outside the heap makes up the difference. With Neo4j at 1.57 GB this fits in the
  3.7 GB VM, but with little margin.

## 4. The three exit criteria of VISION 12

Updated after the pilot (2026-10-14, branch `feat/pilot-run`; `docs/PILOT-REPORT.md`,
`docs/measurements/pilot-exit-criteria.md`) and for the product owner's review of 2026-10-15. The pilot put real
cross-graph links on the hub (`database/pilot`, `data_access/pilot` and `functional/pilot` pointing into
`technical/pilot`) and ran the three criteria against them. **E1 is met (2026-10-15), with two defects of the diff
confirmed. E2 is met with defects, of which the hardening sprint fixes the import ones in code, without a new E2 run.
E3 is counted but not applied.**

| Criterion | Simplification it releases | Where it stands | What it takes, estimate |
|---|---|---|---|
| **E1. A submission review held by a real responsible** | S1, the structural diff | **Met on 2026-10-15.** The product owner, Ronan Thiebaut, acting as `operator` (owner of `technical/pilot`), read the pending submission `s-20261014T204814Z-5adcea4b4d0c1831` (CodeGraph re-index of the September revision, 658,814 items, 122 breaks elsewhere) with `review_submission` and its `diff_hash`, and **rejected** it: an owner does not replace the current code with an older revision (`docs/measurements/pilot-exit-criteria.md`, addendum 2026-10-15). Three earlier approvals, made by an agent with the person's key, were not reviews. What the diff lacked for the decision: the code revision itself (only a snapshot hash) and the nominative list of the 66 evidence that stop resolving. The same day the product owner arbitrated the eight contradictions of `functional/pilot` as `human` evidence. Hardening H2 now refuses self-approval in the kernel, and the diff reports `refuted` apart from the contradictions it introduces. Still open: make the diff readable as listed (evidence that stops resolving, far end of each impact, revision, an existing `derived_to` id), 6 h | The diff improvements above. Rejection, not approval, was the outcome, so applying E3 is no longer decided by this review |
| **E2. A mission run on a local instance, then submitted** | S2, local and hub | **Met, with defects; the import defects are fixed in code, not re-run.** A second instance imported the five pilot graphs by anchor (792,254 items; export 37.5 s, import 2 min 43 s), produced the functional delta of a third SPEC (SPEC597, 94 items), and that graph was exported and imported into the hub (`functional/pilot` v6). Hardening H1 (on `integrate/hardening`) fixes the owner reset and the demotion of the families: the export carries the depositor of each evidence and the graph owner, and the target checks the families against that depositor's rights in its own principals file (capped at `inference` when it does not know it). The levels survive only if both instances share their principals. Not fixed: re-importing a pure-delta graph (`replace: none`) still duplicates its shared evidence; `import --dry-run` still validates each batch alone and can report false `unknown_endpoint` errors; `governance` is not in an export by anchor | Run E2 again against the fixed import (about 2 h) after the 6 GB VM change, and the dry-run and shared-evidence fixes, about 3 h |
| **E3. A re-index that does not lose what was costly** | S3, link status after replacement | **Counted, not applied; E1 rejected it.** The September revision (`~/workspace/git/pilot`), indexed with CodeGraph 1.6.2 on the host (not in the producer container, for memory), was submitted as a replacement of `technical/pilot` v8: 658,814 items, instruction 40.6 s, review required (`breaks_elsewhere`). `link_states_elsewhere`: 18,606 links of other graphs examined, 18,550 `intact` (99.70 %), 14 `derived` (one case-only file rename), 42 `orphaned` (symbols added after September), plus 66 evidence that stop resolving; 18 elevation-raised functional links would go from asserted to hypothesis (a function SPEC564B added later). Nothing confirmed by a person was touched. The hub still holds v8, so the restore was not needed and not measured | The E1 review rejected this submission, so nothing was applied. To measure E3 without a decision to replace current code, re-index a newer revision, or apply the September one on a throwaway instance, then check `impacted_by` and `link_state_changed` and re-submit the current index: about 1 h plus VM time |

## 5. Onboarding a second producer: what the delivery team has today

- **Another application indexed by CodeGraph: ready now.** The producer takes `APP` and `REPO` and runs outside the
  compose (README, "The CodeGraph producer outside the compose"). The delivery team adds a principal to
  `principals.yaml` and restarts, because principals load at startup only. A steward then submits and reviews the two
  anchors.
- **A producer of another kind (functional analysis, landscape, workshop, vocabulary): the kernel accepts it, and
  since 2026-10-15 the delivery team has a guide.**
  - The pilot published the `database`, `data_access` and `functional` ontologies through the proposal path, and four
    producers wrote to the hub (`catalog/`, `docs/PILOT-REPORT.md`). No `landscape` ontology exists.
  - Hardening H6 wrote `docs/PRODUCER-GUIDE.md` (14 sections, the nine questions answered for the four pilot
    producers), the onboarding skill `skills/kanopai-onboarding/SKILL.md` of VISION 8.2, and a minimal producer
    (`docs/examples/minimal-producer.ts`, 5 elements, tested against a fake backend and the published ontology).
    Neither the guide nor the skill has been followed by a producer written by someone who was not in the pilot.
  - The example was run once by accident against the live hub and then undone; it is a real submission by default.
- **Defects of the pilot (`docs/measurements/pilot-exit-criteria.md`, section 5), after the hardening sprint (code on
  `integrate/hardening`, not run on the hub):**
  - Fixed in code: 1 (owner reset), 2 and 3 (families demoted, evidence principal dropped), 9 (self-approval). The
    import fix is tested in the integration suite on a round trip, not on the pilot graphs.
  - Not fixed: 4 (shared evidence of a pure-delta graph is duplicated), 5 (`import --dry-run` validates each batch
    alone), 6 and 7 (the diff does not list the evidence that stops resolving and does not name the code revision),
    8 (VM memory; a 6 GB VM is recommended), 10 (`governance` absent from an export by anchor).
  - Also fixed: the instruction of a proposal can be corrected (H3), `traverse` has a node budget (H4), and the
    arbitration of a contradiction is recorded and gives `refuted` (H5).
- **Security before anyone outside the team gets a key.**
  - Dev defaults: fixed by hardening H2. No key value remains in `principals.yaml` or in the compose; keys come from
    `compose/.env` (`cp compose/.env.example compose/.env`), and the compose sets `KANOPAI_REQUIRE_KEYS=1`, so an unset
    key stops the server. The dev values themselves remain published in `compose/.env.example`.
  - Self-approval (item 16): fixed by hardening H2.
  - Read layer: read-only by convention only (item 20).
  - Ports: published on loopback only, which holds today.

## 6. Verdict

Yes, with two conditions. The MVP is usable by the delivery team to onboard a second producer, provided the hardening
branch is merged and the stack restarted on it (see below), and the hub stays on loopback. The kernel itself is sound:

- it meets every item of VISION 12 at contract level, or the brief's declared simplification of it;
- it is green by DESIGN 12.6, and on `integrate/hardening` `pnpm lint` and `pnpm test:unit` (942 tests) are green;
- it carries 661,832 real elements on the technical graph, plus about 130,000 more in the database, access and functional
  graphs of the pilot.

**Where the exit criteria stand.** E1 is met: a real responsible (the product owner) read a diff and decided, and he
rejected the submission. E2 is met with defects that are now fixed in code. E3 is counted but not applied. The pilot
also showed what a real producer meets: a diff that is hard to read, an import that loses information, an instruction
that cannot be corrected, a traversal budget that stops too early, and an arbitration that does not settle a
contradiction. The sprint addresses all of these except the diff.

**Before a demonstration outside the team, in this order:**

1. Merge `integrate/hardening` into `feat/pilot-run` (product owner's approval), run `cp compose/.env.example
   compose/.env`, restart the stack, and approve the `governance` migration in person (7.4 of the decisions).
2. Recalculate the eight arbitrated contradictions so that they read `refuted`, and replay the controls (a), (c), (d)
   and (e), which no agent could play without writing to the hub. Raise the VM to 6 GB first.
3. Fix the readability of the diff (defects 6 and 7, about 6 h) and the dry-run of the import (defect 5).
4. Have a person who was not in the pilot write a producer from `docs/PRODUCER-GUIDE.md`. That is the first real test of
   the guide.

The weak point is no longer the kernel but the interaction of its parts on real data: the new defects of this sprint
(a migration that waits for review, a seed that needs a second steward, a status that needs a recalculation) can only be
found on the hub.

## 7. Decisions taken while writing this report

| Title | Decision | Rationale | Alternatives | Attention |
|---|---|---|---|---|
| Onboarding skill counted as missing | VISION 8.2's onboarding skill is reported as missing for the second producer, not as out of scope | VISION 12 says the MVP contains everything the document describes, and 8.2 says the skill is "fourni avec KanopAI". VISION 13 puts discovery skills outside the kernel, not this one. The brief does not mention it | Treat it as out of scope because the brief limits producers to CodeGraph: that would hide the main obstacle to a second producer | true |
| `landscape` and `functional` reported as a scope cut | Their absence is "simplified as declared (brief 1)", not missing | The brief is more recent than VISION and defers them explicitly, and the kernel does not assume one ontology (fixture ontologies prove it) | Report them as missing against VISION 12's last paragraph | true |
| Read layer reported as partial | The read-only read layer is "partial (declared)", not done | It holds only by convention on Neo4j Community (D18). VISION 12 lists it as complete, but 11.5 and 14 anticipate the convention | Mark it done, since it is documented | true |
| Ontology versioning reported as partial | The mechanism exists, but with no migration test and an open crash (`bugs-08`) on that path, it is reported as partial | A guarantee with no test and a known defect on its only path is not complete | Mark it done on the code alone | false |
| Unit of the estimates | Agent-hours of one agent's work, excluding VM wall time and human review | The brief asks for agent-hours; VM and human time vary with the machine and the people | Wall-clock days | false |
| Coverage check run | `pnpm test:coverage-meta` was run besides `pnpm lint` and `pnpm test:unit` | It runs the unit project only, with no container, and writes only the git-ignored `coverage/`; it checks M1's acceptance criterion | Rely on earlier reports | false |

## 8. Foundations chantier (2026-10-15, measured on the hub on 2026-10-16)

Four packages and the process producer change, from `docs/FOUNDATIONS-BRIEF.md` section 1. State: **done and measured on
the pilot hub** (figures in `docs/measurements/foundations.md`). Measurements: `docs/measurements/foundations.md` (the single checklist). Decisions:
`docs/DECISIONS.md` parts 11.4 to 11.6.

| Package | What it is | State | Evidence | What remains |
|---|---|---|---|---|
| F0 | Optional `audience` key of ontologies, default table `compose/config/audiences.yaml` (7 ontologies), audiences in `get_catalog` and `get_ontology` | done, measured | `audience_defaults` 7 in the startup log; `get_catalog` gives the 12 audiences expected | nothing |
| F1 | `workshop@1.0.0` (`catalog/workshop/1.0.0.yaml`, `docs/proposals/workshop.yaml`) and `producers/workshop` (open, question, answer, note, close as a batch of submissions, notes, handle) | done, measured | `workshop@1.0.0` published (`proposal:20261016T062836Z-2e7f4250b33a25b5`); session 1 recorded: 17 questions, 11 yes, 1 unknown (Q7), 5 to do, 9 open notes, submission `s-20261016T063340Z-3ed8376a46dd7b5b` applied | the optional checks on a test application (`handle`, a "no" that stops the batch) were not run |
| F2 | `list_pending_decisions`: bounded queue with natures, audiences, unblock score, lots | done, measured | 59 items on `application:pilot` in 2.2 s (29 questions, 11 material lots, 19 agent-work items), no truncated score; the 6 workshop questions, Q18 / Q19 notes and the expected lots are there | decision on the 22 process elements at hypothesis that outrank the questions (DECISIONS 11.8) |
| F3 | `view@1.0.0` (`catalog/view/1.0.0.yaml`, `docs/proposals/view.yaml`), `run_view` with a plan check, three seed views (`compose/config/seed-views.ndjson`), skill `skills/kanopai-view` | done, measured | `view@1.0.0` published (`proposal:20261016T062837Z-fe7d0ff4944b09dc`); three seed views run in 48 to 107 ms (1, 63 and 449 rows); the three refusals confirmed on real plans; `tables_without_ddl` rewritten once (prefix seek on the relationship index refused by the plan check, as designed) | a `run_view` itest |
| F4 | Process producer: declared perimeter in the delta header, client language and English-title hint, label catch-up procedure | done, measured | `process/pilot` v5: perimeter declared, the 20 task titles in French (`s-20261016T063750Z-9cee81654c9a168f`, reviewed by `steward` for `removes_other_contributors`) | descriptions still in English until the next discovery run |

**What was run (2026-10-16, on the Mac):** `pnpm lint` green (Biome 310 files, tsc); `pnpm test:unit` 1,165 passed, 2 skipped,
80 files (the two codegraph CLI cases pass where the binary exists); `pnpm test:integration` 91 passed in 12 files on its
own test Neo4j (the hub stopped for the run). The server exposes **32 tools**. No `run_view` itest exists yet.

**Against brief section 3 ("what done means"):**

| # | Criterion | State |
|---|---|---|
| 1 | `workshop` and `view` published through the proposal path | done (both releases carry `released_from`) |
| 2 | `producers/workshop` with tests; session 1 recorded; an agent can list and close open notes | done (`notes pilot` lists the 9 open notes; `handle` not exercised on a real note) |
| 3 | `list_pending_decisions` returns the 13 pilot items | done with the expected differences (lots instead of the hand-drawn aggregates; Q18 / Q19 as notes) |
| 4 | `run_view` runs the seed views within the bounds; a writing query and a query without a partition start are refused | done on real plans |
| 5 | `process/pilot` has a declared perimeter | done (v5) |
| 6 | Measurement file, DECISIONS part 11, MVP-STATUS, lint and tests green | done; `pnpm test` green (unit and integration) |

**Open points, decided by the product owner on 2026-10-16** (`docs/DECISIONS.md` 11.7): the partly answered question
of session 1 is settled locally from the delta; the consultant closes the notes with the person key; the batch stops
at a `pending_review` and resumes after the decision; "searched and not found" hypotheses stay in the hypothesis lot
until the queue is measured on pilot; the `unresolved_target` and `external_dependency` lots of the code graphs
are agent work, sorted after the per-element items.

## 9. Frontend round 2 (2026-10-16)

Seven work items from `docs/FRONTEND-BUILD-BRIEF.md`, built by two workflows. State: **code done, unit-tested; hub check
pending** (the orchestrator opens `/app` on pilot after rebuilding the server image). Decisions: `docs/DECISIONS.md` part 12.

| Item | What it is | State | Evidence | What remains |
|---|---|---|---|---|
| A1 | `packages/bpmn`: model, `processesOf`, layout, `toBpmn`, viewer helpers; `producers/process` uses it | done, checked on the pilot hub (2026-10-16) | process export byte-identical (`cmp`); 79 files, 1,165 tests | the frontend consumes it (S2, S3) |
| A2 | `packages/workshop-session` and `producers/workshop` on it | done, checked on the pilot hub (2026-10-16) | 1,168 passed, 6 skipped; CLI `open` / `show` smoke run | no closure ran on the real hub; submission code duplicated with `producers/functional` |
| A3 | `/app` static build, `/app/source`, `/app/branding`, image build stage | done, checked on the pilot hub (2026-10-16) | 16 tests in `server/test/mcp/app.test.ts` | Cypher of `storeKnownFile` never run on Neo4j; rebuild the image; source mount |
| A4 | `frontend/` scaffold: MCP client, key gate, chrome, components, fake MCP | done, checked on the pilot hub (2026-10-16) | 34 tests in 4 files; real answer shapes checked on the hub with the reader key | no browser check |
| S1 | File de validation and Préparer un entretien | done, checked on the pilot hub (2026-10-16) | 10 component tests; `pnpm test:unit` 1,232 passed; queue shape read on the hub (59 items) | elements of a lot cannot be ticked; no natures filter |
| S2 | Atelier and closure | done, checked on the pilot hub (2026-10-16) | 7 component tests (5 runs in a row); `pnpm test:unit` 1,252 passed with `--maxWorkers=4` | merge with S1 and S3; no visual check on the hub |
| S3 | BPMN viewer and Processus en grand | done, checked on the pilot hub (2026-10-16) | 28 new tests; `pnpm test:unit` 1,245 passed, 6 skipped; drawing checked in a real browser on the toy fixtures | 518 kB bundle; pilot check |

**What was run (per branch, 2026-10-16):** `pnpm lint` green and `pnpm --filter frontend build` green on the screen branches;
`pnpm test:unit` as in the table. The screen branches are not merged yet, so the combined tree has not been run. At default
parallelism, one server test (`pending.test.ts`, "flags truncated when a score read hits its budget") timed out twice on a
loaded machine; it passes alone and with `--maxWorkers=4`. No integration test was run, and nothing was written to the hub.

**Against `docs/FRONTEND-BUILD-BRIEF.md` section 5 ("what done means"):**

| # | Criterion | State |
|---|---|---|
| 1 | `frontend/dist` builds, the server serves it under `/app`, the four screens show the real pilot numbers | build done on each branch; serving and the pilot check pending (orchestrator) |
| 2 | `packages/bpmn` and `packages/workshop-session` exist, the producers use them, their tests pass unchanged | done (process export byte-identical, workshop CLI output unchanged) |
| 3 | Component tests: queue sections and filters, a lot unfolding, interview preparation, the four answers and a closure that stops at a review, the code excerpt call, the branding | done on the branches (S1, S2, A4 tests); to re-run after the merge |
| 4 | `/app/source` refuses a path outside the root and a file unknown to the technical graphs; `/app/branding` serves the file | done in unit tests; not yet on the hub |
| 5 | FRONTEND-BRIEF "Round 2 build", DECISIONS part 12, MVP-STATUS section 9; lint and unit tests green | documents done; lint and unit tests green per branch, to re-run on the merged tree |

**Hub check of 2026-10-16 (orchestrator, local hub, browser):** the server image rebuilt with the frontend stage serves
`/app`; the key gate accepts a person key (`whoami`); the queue shows the 59 pilot decisions with the counters,
the audience filter and the four sections; three ticked items open an interview session, the workshop renders the
settlement process with bpmn-js centred on each question's task, with its evidence (human, inference, document), its
links and the four answers; the full process view draws the 60 nodes with the minimap and the status markers;
`GET /app/source` returns a real line of `XSord04.cpp` and refuses a traversal and an unknown file. Defects found and
fixed at integration: `find_anchors` called with a page of 200 (limit 100); two selection formats under the same
storage key (unified on the queue's store); a fixture link at hypothesis that broke a queue test. Left for round 3:
the process view's legend counts (confirmed / asserted / hypothesis all read 12 on pilot, to check against
`countsOf`), the reasons and suggested actions of the queue come from the kernel in English, the "si tout était réglé"
total adds the lot counts (273,736), the governance section does not show the last decided item, the bundle is 518 kB.

## 10. Delivery chantier (2026-10-19)

Brief: `docs/DELIVERY-BRIEF.md`, branch `feat/delivery`. The hub becomes a zip that runs on a client PC without podman or
docker. Decisions of the agents: `docs/DECISIONS.md` part 13. State: **package built and unit-tested on the Mac, release
workflow written but not run, field smoke test and measurements pending.** D2 (the generic skills) is a separate
workflow: until it is merged, the zip holds only `kanopai-onboarding` and `kanopai-view`.

| Item | What it is | State | Evidence | What remains |
|---|---|---|---|---|
| D1 launcher | `kanopai start`, `stop`, `status`, `keys`, `app add`, `index`, `submit`, `producer`, `logs`, `skills install` over the bundled Node 24.18.0, Temurin JRE 21, Neo4j 5.26.30 and CodeGraph 1.6.2 | done, never started from a zip | `help` and `status` run from an unzipped copy; 15 workspace links recreated; the server and the eight producers import; `codegraph --version` answers 1.6.2; the Neo4j command line, run by hand on spare ports, starts in about 6 s and stops in about 11 s | smoke stage |
| D1 build | `node scripts/package/main.ts --platform <platform>`: verified downloads cached in `dist/cache`, hoisted production install, layout check, zip. Server and producer changes: `KANOPAI_HOST`, `COPY_TOOL=node`, a `.js` `CODEGRAPH_BIN` | done | zips darwin-arm64 313 MB (763 MB unzipped), win-x64 305 MB, linux-x64 327 MB; `unzip -t` passes on darwin and win; 22 new tests; `pnpm lint` and `pnpm test:unit` green (1,309 tests) | rebuild once D2 is merged |
| D1 release | `.github/workflows/release.yml`: on a tag `v*` or by dispatch, each platform builds its zip, unzips it and runs `scripts/package/smoke.ts`; then one release with the three zips (a draft when dispatched) | written, YAML parsed, port step run locally; **not run on GitHub** | action versions and Node 24.18.0 checked against GitHub | first dispatch on the branch; fix what the Windows runner finds |
| D1 docs | README "Run it from the zip", `docs/README-FIRST.md` in the zip, DECISIONS part 13 | done | | |

**Against `docs/DELIVERY-BRIEF.md` section 4, D1:** zip built for the three platforms (win-x64 and linux-x64 on the Mac,
not runnable there): done. `pnpm lint` and `pnpm test:unit` green, unit tests of the layout and the env generation:
done. README section and DECISIONS part 13: done. Unzipped darwin-arm64 folder started with `./kanopai.sh start` on
free ports, `whoami`, `/app` 200, `app add sample`, `index`, `submit` applying `technical/sample`, `stop` leaving no
process: **the smoke stage** (`node scripts/package/smoke.ts <unzipped-dir> --sample <dir>`, one line per check, the
same script that the workflow runs on each platform). Workflow on a tag and on dispatch: written, first run pending.

Measurements file: `docs/measurements/distribution.md` (zip size per platform, start, index, submit and stop times for
the sample, memory of Neo4j and the server). **Not written yet: the smoke stage fills it.**

**Open points** (`docs/DECISIONS.md` 13.3): the Windows zip has never started on Windows, and its stop is a hard kill
(`taskkill`); a fresh hub holds none of the governance decisions the dev hub recorded for the `workshop` and `process`
ontologies, which the smoke test does not cover; the JRE follows the latest Temurin 21 at each build, so the version used
is the one in each zip's `VERSIONS.json`.

## 11. Frontend round 3 (2026-10-19)

Brief: `docs/FRONTEND-ROUND3-BRIEF.md`, branch `feat/frontend-round3` (with `main` merged up to `cf36380`). Decisions of
the agents: `docs/DECISIONS.md` part 15; what was built: `docs/FRONTEND-BUILD-BRIEF.md` "Round 3". State: **code done,
unit-tested on the toy fixture and the fake MCP; hub check pending** (no hub, no Neo4j in the session that built it).

| Item | What it is | State | Evidence | What remains |
|---|---|---|---|---|
| Explorer | `/explorateur`: the application anchor, its graph cards, the search by label and natural key; the graph page; the element page with attributes, evidence and code excerpt, links by class and graph, history, neighbourhood depth 1 or 2 (at most 200 nodes) | done, not checked on a hub | `frontend/test/explorer/` (4 files), `frontend/test/map.test.tsx` | hub check below |
| Views | `/explorateur/vues`: the views of graph `views`, a view's Cypher read-only, the form from its declared parameters, `run_view` by pages of 200, the four presentations (`table` with sort and CSV, `paths`, `map`, `bpmn`) | done, not checked on a hub | `frontend/test/views/` (4 files, 67 tests) | the three seed views run from the screen on pilot |
| Kernel language | `KANOPAI_LANGUAGE` (`en` default, `fr`): reasons, actions and score explanations of `list_pending_decisions` from a table of 47 messages in both languages; `fr` in the compose file, `compose/.env.example` and the zip's `config/kanopai.env` | done, not run on a hub | `server/test/read/pending-messages.test.ts` (every key, both languages, same placeholders), `server/test/read/pending.test.ts` "language", `server/test/mcp/contract.test.ts`, `serve.test.ts`, `scripts/package/test/launcher.test.ts` | the explanation of statuses (`next_step`, `status_rule`) stays English (DECISIONS 15.1) |
| Round-2 leftovers | unblock total of per-element items only, lots apart; natures filter; last human decision greyed in the empty governance section; elements of an unfolded lot ticked for an interview; legend counts with their breakdown by type | done, not checked on a hub | `frontend/test/queue-unblock`, `queue-natures`, `queue-governance`, `queue-lot-ticks`, `process/legend-counts` | the 12 / 12 / 12 legend: cause not found in the code, to compare on the hub |
| bpmn-js on demand | lazy Atelier and Processus en grand routes, `LazyBpmnViewer`, chunk `bpmn` | done | `frontend/test/lazy-bpmn.test.ts`; build: entry 384 kB (120 kB gzip), `bpmn` 207 kB (60 kB) + 21 kB CSS | network check in a browser |

**What was run (2026-10-19, combined tree):** `pnpm lint` green (Biome on 473 files, `tsc` on the repository and on
`frontend/`); `pnpm test:unit` 1,523 passed and 6 skipped in 113 files (1,308 before the round); `pnpm --filter ./frontend
build` green. `pnpm test:integration` was not run.

**What the local check on a hub must verify** (orchestrator, after rebuilding the server image: remove the exited
`producer-codegraph` and `codegraph-index` containers, then `REUSE_INDEX=1 podman-compose -f compose/podman-compose.yml up
-d --build kanopai-server`, never `down -v`; `KANOPAI_SOURCE_ROOT=/source` with the dev mount for the code excerpts):

1. **The queue in French.** The server log line "configuration loaded" says `"language":"fr"` (the compose default;
   nothing to add to `compose/.env`). `list_pending_decisions` on `application:pilot` returns the same items and
   counts as before (59 on 2026-10-16) with French reasons and actions, the system terms in English (for example
   « 240 éléments en hypothesis dans functional/pilot : … »); the File de validation shows them as the hub gives
   them. With `KANOPAI_LANGUAGE=en` the texts are those of v0.10, unchanged.
2. **The leftovers on the queue.** "Si tout était réglé" no longer reads 273,736 but the sum of the per-element scores,
   with "+ N éléments en lots" apart; each nature counter filters its section; the governance section, when nothing
   waits, shows greyed the last submission a person reviewed (the hub had three on 2026-10-15: the E1 rejection, the
   arbitration, the workshop; the workshop closures since add more); an element ticked in an unfolded lot appears in Préparer un entretien and opens a session.
3. **The explorer on the pilot application.** `/app/explorateur` shows the five pilot graph cards with their
   counts and status split (`technical/pilot` about 176,000 nodes); a search by a task label and by a natural key
   (with ":") opens the element; the graph page of `process/pilot` lists its elements by type and the process
   `settlement-stock-order` with its link to the full view; the element page of a task shows its evidence, a code
   citation unfolds the excerpt (`/app/source`), the links by class and by graph open the other end, the history pages,
   the neighbourhood draws at depth 1 then 2 within 200 nodes and a reasonable time, "Chemins vers le code" opens
   `view:task_code_paths` already filled.
4. **The three seed views run from the screen.** `view:process_bpmn` with `graph = process/pilot` draws the
   settlement process (bpmn-js loaded on demand) with its link to the full view; `view:task_code_paths` with the same
   graph shows the task → code → table chains (and one task with `task`); `view:tables_without_ddl` with
   `application = application:pilot` shows the table, sorts both ways, and its CSV opens in Excel with the accents
   intact. Note each `elapsed_ms` and whether `truncated` shows; a refused view shows the hub's message and hint.
5. **The legend of the process view.** On `/app/processus/process%2Fpilot/settlement-stock-order`, each legend count
   and status chip has a breakdown by type in its tooltip; compare it with `find_elements` on `process/pilot` by
   type (`task`, `gateway`, `event`) and status. If the counts match, the 12 / 12 / 12 of 2026-10-16 was the data; if
   not, the defect is in the reading of the graph (`readProcessGraph`).
6. **The bundle.** Opening `/app` loads `index-*.js` without `bpmn-*.js` (browser network tab); the first process or
   workshop loads it.
7. **The zip.** A fresh `kanopai start` writes `KANOPAI_LANGUAGE=fr` in `config/kanopai.env`; an older `kanopai.env`
   without the line also gets `fr`.

**Hub check (2026-10-19 afternoon, orchestrator, server image rebuilt from `fce5a10`, pilot hub, built-in browser at
1440 px):** 1. the queue answers in French (59 decisions, the reasons and suggested actions translated, the system terms in
English), checked by the MCP and in the File de validation. 2. "Si tout était réglé" reads 1 251 with "+ 272 485 éléments
en lots" apart; the natures filter works; the greyed last decision of the governance section and the ticking of an
unfolded lot were not exercised. 3. the explorer shows the six pilot graph cards with their counts and status split;
a search by the natural key of a task returns 20 results of the process graph, the exact key not first (ranking by label:
a round-4 item); the element page of `task:settlement-stock-order/abandon-order` shows its four evidence (document, human,
inference with "déplier", document), the links by class and graph, the history of six events, and the depth-1
neighbourhood draws three neighbours; the cap explanation ("The graph it relies on is partially covered…") is English,
as DECISIONS 15.1 says. 4. `view:tables_without_ddl` runs from the screen on `application:pilot`: 200 rows in 327 ms,
truncated with "Voir plus", the CSV button present; the two other seed views were not run from the screen. 5. the legend
12 / 12 / 12 is the data: `find_elements` on `process/pilot` gives 12 `confirmed`, 12 `asserted` and 12 `hypothesis`
flow nodes by confidence level (tasks 19 asserted + 1 hypothesis by status, gateways 4 + 5, events 1 + 6), so the legend
counts levels, not statuses, and no defect is in the reading. 6. opening `/app` loads `index-*.js` only; the process page
then loads `ProcessPage-*.js`, `BpmnViewer-*.js` and `bpmn-*.js`. 7. the zip was not rebuilt (v0.11 comes with the field
foundations).

**Open points:** the explanation of statuses in English in a French interface (product owner's choice: extend the table
to the core or hide `next_step`); "1 éléments" (no singular in the queue's sentences); the governance pages, the client
portfolio and an initiative screen are out of this round.

## 12. Field chantier (2026-10-19)

Brief: `docs/FIELD-BRIEF.md`, branch `feat/field-foundations` (from `v0.10`, `main` merged in). Decisions of the agent:
`docs/DECISIONS.md` part 14. State: **built and unit-tested on the neutral toy application `fixtures/toy-webapp`, no
kernel change**, then **measured on a hub the same afternoon** (orchestrator, `docs/measurements/field.md`): the zip rebuilt
from the branch runs the five producers on the toy against a real hub (every submission applied, the Java keys of the
real CodeGraph index resolved), the five views pass the plan check and run, the five catalog files went through the
proposal path on the pilot hub (keys in `docs/proposals/README.md`) and are loaded after the restart; the brief
assessed end to end (item 5) is left for the field test.
`pnpm lint` is green and `pnpm test:unit` passes 1,583 tests (3 skipped) in 123 files, `main` and its frontend round 3 merged in (1,372 before that merge).

| Item | What it is | State | Evidence | What remains |
|---|---|---|---|---|
| Catalog | `web_ui@1.0.0`, `transaction_engine@1.0.0`, `initiative@1.0.0`, `process@1.1.0` (the flag `target`, `ui_realizes`, `engine_realizes`, `derives_from`), `data_access@1.3.0` (Hibernate mappings as descriptors, `hibernate_mapping`, host `hibernate`); drafts and proposals 7 to 11 in `docs/proposals/`; `docs/DESIGN.md` 3.6 | done, not proposed | loaded by the server's loader in `server/test/ontology/catalog.test.ts`; drafts checked in publication order by `checkDraft` (`proposals.test.ts`); the minor versions compared type by type with 1.0.0 and 1.2.0 | the proposal path on the local hub, then the `proposal:` lines |
| `fixtures/toy-webapp` | toyapp: 13 JSP and JSPF (one ISO-8859-1 with CRLF), 3 FreeMarker, 3 Velocity, 2 Vue components, a `web.xml` with four servlets, four Spring routes, two Hibernate mappings, DAOs with a stored-procedure call, two Spring XML transaction graphs, their Java classes and an Oracle DDL | done | `fixtures/toy-webapp/README.md` | |
| `producers/web-ui` | `parse`, `submit`, `run`: templates, includes, forms, links, Ajax calls, scriptlet calls, servlets and their dispatch values, Spring routes and the views they render, resolved in the technical graph through the MCP; gaps with the name kept | done on the toy | 20 templates, 14 entry points, 7 gaps, 100 links asserted, the delta validated by the kernel; 27 of 32 requests and 18 of 19 code calls resolved; CLI against a fake MCP (exit codes 0, 3, 4, 5, 1); README | the code of a client; `.js` files are not read |
| `producers/transaction-engine` | the same shape on Spring XML: transactions, ordered steps, checks, actions, the classes behind them and those they use, the Java that runs each transaction; a JSON profile for the client's naming | done on the toy | 3 transactions, 6 steps, 4 checks, 5 actions, 2 gaps, 46 links, delta validated by the kernel, a profile test, CLI against a fake MCP; README | the client's profile, written on site |
| `producers/data-access` Java profile | `PROFILE=java`: SQL strings with their host (JDBC, JPA, Hibernate), stored-procedure calls, JPA, `.hbm.xml` mappings; `data_access@1.3.0`; the pilot profile unchanged | done on the toy | 2 descriptors, 12 row mappings, 11 embedded SQL links, the delta validated against 1.3.0, the pilot tests unchanged; README section | the code of a client |
| Seed views | `initiative_impact_perimeter` (map), `initiative_impacts`, `datum_whereabouts`, `process_target_coverage`, `perimeter_resources` in `compose/config/seed-views.ndjson` (eight views), `docs/READ-LAYER.md` | done, plans not confirmed | parameters declared = used, partition start, final `LIMIT`, and the plan rules of `run_view` on the plan each view's indexes give (`server/test/read/run-view.test.ts`); validation against `view@1.0.0` | `EXPLAIN` and a run on a hub |
| Skills | `skills/kanopai-brief-assessment` (need, impacts, gaps, questions, workshop support, gates, target process), `skills/README.md` (nine skills), `skills/kanopai-process` (a web application's journeys, the target flag) | done | | tried on a real brief |
| Field zip | the two producers in `PRODUCER_DIRS` and the launcher (`kanopai producer web-ui`, `transaction-engine`), their principals, `agent` writes `initiative/*` | done, zip not rebuilt | `scripts/package` tests | rebuild v0.11 |

**Against `docs/FIELD-BRIEF.md` section 3:** the five catalog files exist, are validated by the server's loader in unit
tests, are described in `docs/DESIGN.md` 3.6 and drafted in `docs/proposals/` (not yet proposed on a hub): done in the
cloud part. `producers/web-ui` finds on the toy every screen, fragment, include, form, link and Ajax call, every servlet
entry point and route, every scriptlet call to a Java class, writes `web_ui/toyapp` with `code_implements` links resolved
through a mocked MCP and gaps for the rest, and has a README: done. `producers/transaction-engine` the same on the two
toy graphs: done. The Java profile of `producers/data-access` with tests on the toy mappings and DAO: done. The five
views with unit tests of their Cypher against the plan rules of `run_view`: done (the plans are written by hand from
the indexes). The skill, the skills index and the web application section of `kanopai-process`: done. `pnpm lint`,
`pnpm test:unit`, `docs/DECISIONS.md` part 14 and this section: done.

**What the local measurement must check** (results in `docs/measurements/field.md`):

1. The field zip v0.11 rebuilt with the new producers: `kanopai producer web-ui --help` and
   `kanopai producer transaction-engine --help` from the unzipped folder; the eight seed views applied at the first
   start.
2. The proposal path for the five catalog files (`docs/proposals/README.md`, proposals 7 to 11), the `proposal:` lines
   added, the server restarted, `ontology_release` nodes linked to their proposals.
3. The producers on the toy against a real hub: `kanopai app add toyapp`, `kanopai index` and `kanopai submit` on
   `fixtures/toy-webapp`, then `producers/database` (`SCHEMA_DIR=db SCHEMA_OWNER=TOYAPP`), `data-access` with
   `PROFILE=java`, `web-ui` and `transaction-engine`: every submission applied, and the counts compared with those of
   the unit tests. The two assumptions the unit tests cannot check: the keys and qualified names CodeGraph 1.6.2 gives
   to Java symbols (the toy's technical graph is built from the sources by the light Java reader), and what it writes
   for Spring routes and Vue components (the route matching rule of `producers/web-ui`).
4. The views run: `EXPLAIN` of each of the five new views passes the plan check as the tests assume, and each runs in
   under a second on the toy, after an initiative of a few impacts is written by hand on `project:<a toy project>`.
5. One brief assessed end to end with `skills/kanopai-brief-assessment` on the toy, a workshop session opened from it.

**Open points** (`docs/DECISIONS.md` 14.4): a workshop question cannot point to a screen, a transaction or an impact
(`workshop@1.0.0`), so the human evidence on an impact is a manual step until a `workshop@1.1.0`; `.js` files are not
read; neither reader has seen client code; the dev compose does not know the two new principals.

## 13. Pre-field chantier (2026-10-20)

**Checked on the zip hub (2026-10-20, orchestrator, `docs/measurements/field-rehearsal.md` sections 4 and 5):** P1 (impacts in the queue, questions on impacts and screens, a no that puts an impact in contradiction through the closure) and P3 (two database graphs for one application, the Java profile resolving across them) both verified on fresh field hubs; proposals 12 and 13 recorded.

Brief: `docs/PRE-FIELD-BRIEF.md`, branch `feat/pre-field`. Decisions of the agents: `docs/DECISIONS.md` part 16. Three
packages: P1 (`workshop@1.1.0`, the queue and the frontend), P2 (one database graph per schema, in the producers) and
P3 (several graphs of one ontology for one scope: the cardinality `many_per_scope` and `database@1.1.0`, decided by the
product owner after the rehearsal found the kernel's one-graph-per-scope rule). P3 is the chantier's only kernel change.

### P1: workshop questions on screens, checks and impacts; impacts and gates in the queue

State: **built and unit-tested, no hub** (package P1, decisions 1 and 2 of the brief). `pnpm lint` is green and
`pnpm test:unit` passes 1,608 tests (3 skipped) in 122 files on the P1 branch.

| Item | What it is | State | Evidence | What remains |
|---|---|---|---|---|
| `workshop@1.1.0` | `concerns`, `decides`, `contradicts` also target `web_ui/*`, `transaction_engine/*`, `initiative/*`; typical shapes of a question or a note on a gateway, a template, an entry point, a check and an impact; every node type unchanged. `catalog/workshop/1.1.0.yaml`, draft `docs/proposals/workshop-1.1.0.yaml`, proposal 12 in `docs/proposals/README.md` | done, not proposed | loaded by the server's loader and compared with 1.0.0 type by type (`server/test/ontology/catalog.test.ts`); the draft checked by `checkDraft` after `initiative` (`proposals.test.ts`); the catalog sync counts 20 releases | the proposal path on the local hub, then the `proposal:` line and the key |
| `packages/workshop-session` | `WORKSHOP_ONTOLOGY = "workshop@1.1.0"` for a new graph; an existing `workshop/<app>` is written in its own version (`get_graph`, DECISIONS 16.1); French question texts for an impact, a screen and a check | done | a session with a yes on a `web_ui/template`, a no on a `transaction_engine/check`, a yes and a free answer on an `initiative/impact`: the closing batch passes the kernel's validation against 1.1.0, each cross-graph target is allowed by 1.1.0 and refused by 1.0.0, and the evidence parts on `initiative/<project>` and `web_ui/toyapp` validate (`test/batch.test.ts`); new graph 1.1.0, existing graph 1.0.0, a failing `get_graph` stops the closure (`test/close.test.ts`) | |
| `producers/workshop` | the CLI, unchanged in code; README (what a question may concern, the version rule) | done | `close` of the same session through the CLI and a fake MCP: header `workshop@1.1.0`, `decides` to the screen and the impact, `contradicts` to the check, validated by the kernel; a 1.0.0 graph keeps 1.0.0; `handle` on a 1.0.0 graph (`test/cli.test.ts`) | |
| Queue | `list_pending_decisions`: an initiative impact at `hypothesis` or `to_confirm` is a `question_to_ask` (business), a gate at `hypothesis` a `governance_decision` (governance), with messages in English and French; the other hypotheses of an initiative are one agent-work lot counted without them; under an application anchor, the impacts whose `anchor_ref` is that application (DECISIONS 16.1) | done | fake store tests (`server/test/read/pending.test.ts`, "initiative impacts and gates"): the graph, the project anchor, the application anchor, an impact a workshop question already asks about, more impacts than the cap (lots unfolded by `list_gaps` with the type), French texts; `pending-messages.test.ts` checks both languages of every key | `EXPLAIN` of the `anchor_ref` query on a hub |
| Frontend | no code change: the interview preparation derives `validation` for an impact at hypothesis | done | `frontend/test/interview-kinds.test.tsx`: the toy's `impactItem` ticked, kind `validation`, the French text of an impact, the element `initiative/order-tracking::impact:...` stored in the session | |
| Skills and docs | `skills/kanopai-workshop` (what a question may concern, the version rule, impacts in the queue), `skills/kanopai-brief-assessment` section 6 (the question concerns the impact itself; give each impact its `anchor_ref`), `skills/kanopai-onboarding`, `docs/DESIGN.md` 3.6 | done | | |

**Against `docs/PRE-FIELD-BRIEF.md` section 3 (P1):** `catalog/workshop/1.1.0.yaml` is validated by the loader tests and
listed as proposal 12 (the key is the orchestrator's, after the proposal path); `WORKSHOP_ONTOLOGY` is 1.1.0 and the
closure of a session with questions on a `web_ui/template`, a `transaction_engine/check` and an `initiative/impact`
validates against the new ontology in the unit tests of `packages/workshop-session` and `producers/workshop`;
`list_pending_decisions` lists an impact at hypothesis as `question_to_ask` (business) and a gate as
`governance_decision`, in both languages, with tests on the fake store; the frontend's interview preparation derives
the `validation` kind for an impact (test on the toy fixture). Done, short of the hub.

**What the orchestrator checks on the zip hub (P1 part):**

1. Proposal 12 (`enriches: "workshop"`) on the local hub; the `proposal:` line in `catalog/workshop/1.1.0.yaml`, the key
   in `docs/proposals/README.md`; `/health` lists `workshop@1.1.0`.
2. The rehearsal of `docs/measurements/field.md` on a hub **without a `workshop/toyapp` graph** (a graph created in
   1.0.0 stays in 1.0.0 and refuses a question on an impact): an impact of `project:<toy project>` with
   `anchor_ref: application:toyapp` at `hypothesis` shows in the queue of `toyapp` (`question_to_ask`, business) and in
   "Préparer un entretien" as a validation; a session with a yes on it, a question on a screen and one on a check closes
   (`workshop/toyapp` created in 1.1.0), and the impact reaches `confirmed`.
3. A session on `workshop/pilot` (1.0.0) still closes, in 1.0.0.
4. `EXPLAIN` of the queue's `anchor_ref` query (index `node_anchor_ref_id`).

### P2: one database graph per schema

State: **built and unit-tested on the toy application, not measured on a hub.** `pnpm lint` is green and
`pnpm test:unit` passes 1,602 tests (7 skipped).

| Item | What it is | Evidence | What remains |
|---|---|---|---|
| `producers/database` | `DATABASE_GRAPH` (default `database/<APP>`, refused unless `database/<name>`) is the graph of the delta header and names the delta and scratch files of a run; the scope stays the application's anchors | `test/graph.test.ts`: the toy's two schemas read into `database/toyapp` and `database/toyapp-audit`, the first with no variable | |
| `producers/data-access` | `DATABASE_GRAPH` is a comma-separated list; unset, the graphs of ontology `database` scoped on `application:<APP>` (`list_graphs`), else `database/<APP>`. Both profiles. A relation, sequence or routine name defined in two graphs is an `ambiguity` gap naming both (`database/a::table:X`); each resolved target keeps the graph it was found in | `test/multi-graph.test.ts` (toy: `embedded_sql` to `ORDER_AUDIT` is a gap with one schema, resolves to `database/toyapp-audit` with both, the delta validated against `data_access@1.3.0`; ambiguity), `test/cli.test.ts` (discovery, list, missing graph: exit 4) | owner-qualified names do not choose the graph; dotted names and synonyms are not checked for ambiguity (`docs/DECISIONS.md` 16.4) |
| `producers/elevation` | the same variable; every graph read as one set (access links, carried links, names, database code); no ambiguity gap (it writes evidence only) | `test/multi-graph.test.ts`: the fixture split into two graphs gives the same outcomes as one graph, a graph left out of the list drops its rows | |
| `fixtures/toy-webapp/db-audit` | second schema, owner `AUDIT`: `ORDER_AUDIT` (written by `OrderDao.audit`), sequence `SEQ_AUDIT` | read by `producers/database` in `graph.test.ts`; its nodes written by hand in `producers/data-access/test/toy-database.ts` | |
| Skills, catalog text | `kanopai`, `kanopai-codegraph`, `kanopai-process`, `kanopai-brief-assessment`, `kanopai-project-skills`, `kanopai-operate`, `kanopai-workshop` say one database graph per schema, `database/<app>-<schema>`; the description of `catalog/database/1.0.0.yaml` said so too, and went back to its published text in P3 (`database@1.1.0` carries it) | text only | |
| Field zip launcher | no change: `kanopai producer` passes the terminal's `DATABASE_GRAPH` through | `scripts/package/template/bin/kanopai.ts` (`cmdProducer`) | the zip is not rebuilt in this chantier |

**What the orchestrator checks on the zip hub** (the rehearsal of `docs/measurements/field.md` played again with two
schemas; P1 adds the question on an impact; item 1 needs P3, the second rehearsal pass refused it with `database@1.0.0`):

1. `kanopai producer database run` with `SCHEMA_DIR=db SCHEMA_OWNER=TOYAPP` (graph `database/toyapp`), then with
   `SCHEMA_DIR=db-audit SCHEMA_OWNER=AUDIT DATABASE_GRAPH=database/toyapp-audit`: both submissions applied, and
   `list_graphs {anchor_id: "application:toyapp", ontology: "database"}` returns the two graphs (the filter reads the
   graph's scope; the unit tests only know a fake). The views' `g.ontology = 'database' AND $application IN g.scope`
   collect both.
2. `kanopai producer data-access scan` with `PROFILE=java` and no `DATABASE_GRAPH`: the log says
   `database graphs of application:toyapp: database/toyapp, database/toyapp-audit`, and the link of
   `OrderDao.audit` to `ORDER_AUDIT` targets `database/toyapp-audit` (a gap in v0.11). Then `DATABASE_GRAPH=database/toyapp`
   alone: it is a gap again.
3. `kanopai producer elevation scan` on a functional or process graph of the toy: the same outcomes as before, and a
   `database graphs of application:toyapp` line.
4. The `kanopai` launcher does not export `DATABASE_GRAPH`: run the database producer with the variable as a prefix.

**Open points** (`docs/DECISIONS.md` 16.4): a name qualified by its owner (`AUDIT.ORDER_AUDIT`) does not pick the graph,
so a table of the same name in two schemas stays an `ambiguity` gap even when the code says which; a client variant
scoped on the same application would be read with the base graph; `DATABASE_GRAPH` exported in a shell limits the
scanner and the elevation to the graphs it names.

### P3: several graphs of one ontology for one scope (`many_per_scope`, `database@1.1.0`)

State: **built and unit-tested, no hub** (the product owner's decision of 2026-10-20, after the second rehearsal pass
refused `database/toyapp-audit`: `docs/measurements/field-rehearsal.md` section 4; `docs/DECISIONS.md` 16.5). `pnpm lint`
is green and `pnpm test:unit` passes 1,642 tests (3 skipped) in 125 files.

| Item | What it is | State | Evidence | What remains |
|---|---|---|---|---|
| Kernel | `graph.cardinality: many_per_scope`: the id pattern ends with a documented suffix `[-{<name>}]`; a graph of a scope is named by the id the scope gives (`graphIdFor`) or that id followed by `-<suffix>` (`[a-z0-9][a-z0-9-]*`, `graphIdFits`); `validateHeader` and `submission_open` accept it, and no "already exists with this scope" check applies. `single`, `one_per_scope` and `many` are unchanged | done | `server/test/ontology/loader-rules.test.ts` (the suffix required by `many_per_scope`, its name, refused elsewhere), `endpoints-header.test.ts` (accepted and refused ids, the message, `one_per_scope` unchanged), `server/test/submission/pipeline.test.ts` ("several graphs of one scope": `database/demo` and `database/demo-audit` applied on one scope, other ids refused at open; `database@1.0.0` and `technical` refuse a suffix; a 1.0.0 graph migrated to 1.1.0 by a reviewed replace) | |
| `database@1.1.0` | 1.0.0 with `cardinality: many_per_scope` and `id_pattern: "database/{application}[-{schema}]"`; the description says one graph per schema, `database/<application>-<schema>`; every type and constraint unchanged. `catalog/database/1.1.0.yaml`, draft `docs/proposals/database-1.1.0.yaml`, proposal 13 | done, not proposed | compared with 1.0.0 type by type (`catalog.test.ts`); the draft checked by `checkDraft` after workshop 1.1.0 (`proposals.test.ts`); the catalog sync counts 21 releases | the proposal path on the local hub, then the `proposal:` line and the key |
| `producers/database` | writes `database@1.1.0` for every graph; `DATABASE_GRAPH` must be `database/<APP>` or `database/<APP>-<schema>` (refused before reading otherwise); a 1.0.0 graph migrates at its next run (one reviewed replace, exit 3 until approved); README | done | `test/graph.test.ts`: the toy's second schema read into `database/toyapp-audit` passes the kernel's header, item and endpoint checks in 1.1.0, and 1.0.0 gives the rehearsal's `graph_id_mismatch`; `delta.test.ts` and `cli.test.ts` expect 1.1.0 | |
| `producers/data-access`, `producers/elevation` | no code change: they select database graphs by ontology name (`list_graphs` with `ontology: "database"`), any version | done | the elevation's split fixture now mixes a 1.0.0 and a 1.1.0 graph (`multi-graph.test.ts`) | |
| Docs | `docs/DESIGN.md` 3.1 (grammar, rules, graph ids of a scope), 3.6, 5.3, 11.2; `docs/PRODUCER-GUIDE.md` step 1; `docs/proposals/README.md` (proposal 13); `docs/READ-LAYER.md` unchanged (it already reads "the database graphs scoped on the application"); the skills were already right (P2) | done | | |

**What the orchestrator checks on the zip hub (P3, then P2's list above):**

1. The field zip rebuilt from `feat/pre-field`: `/health` lists `database@1.1.0`. Proposal 13 (`enriches: "database"`) on
   the local hub; the `proposal:` line in `catalog/database/1.1.0.yaml`, the key in `docs/proposals/README.md`.
2. The two toy schemas loaded: `kanopai producer database run` with `SCHEMA_DIR=db SCHEMA_OWNER=TOYAPP` gives
   `database/toyapp`, then with `SCHEMA_DIR=db-audit SCHEMA_OWNER=AUDIT DATABASE_GRAPH=database/toyapp-audit` gives
   `database/toyapp-audit`, both applied in `database@1.1.0` with the scope `application:toyapp`, `repository:toyapp`;
   `list_graphs {anchor_id: "application:toyapp", ontology: "database"}` returns the two.
3. The Java profile (`kanopai producer data-access scan`, `PROFILE=java`, no `DATABASE_GRAPH`) resolves `ORDER_AUDIT` in
   the second graph: the `embedded_sql` link of `OrderDao.audit` targets `database/toyapp-audit::table:ORDER_AUDIT`.
4. On a hub that already holds `database/toyapp` in 1.0.0 (the hub of the rehearsal), the first run of the producer
   waits for review (`ontology_version_change`, exit 3); after a steward's approval the graph is in 1.1.0 and the next
   runs follow the usual review rules.

## 15. Fast Design View chantier (2026-10-20)

**Checked on the zip hub (2026-10-20, orchestrator, `docs/measurements/field-rehearsal.md` section 8):** the FDV played
end to end on the toy with `skills/kanopai-fast-design`: proposal 14 recorded, a target process in `process@1.1.0` with
`derives_from`, five anchoring points (full, partial, none, none, unknown), two epics and seven user stories, the three
views, the queue items for the architect and the business, four CLI sessions (impacts, anchoring points with a no,
epics, the arbitration), the support assembled from the views, the design gate pronounced.

Brief: `docs/FDV-BRIEF.md`, branch `feat/fdv`. Decisions of the agents: `docs/DECISIONS.md` part 18. Four packages:
P1 (`initiative@1.1.0`, `view:initiative_anchoring`, `view:initiative_epics`), P2 (`skills/kanopai-fast-design`), P3
(anchoring points and epics in the queue, the French validation texts), P4 (`view:unread_material`, the onboarding
skill's sections on unread material and on several applications in one repository). No kernel change. Four findings
corrected after the rehearsal (process graphs in 1.1.0, no `anchor_ref` on epics, the `partial_coverage` cap read as
`level_basis`, a refuted point corrected under a new key).

## 16. CXF entry points chantier (2026-10-21)

**Checked on the zip hub (2026-10-21, orchestrator):** a fresh zip (`v0.14-9`) with the toy loaded: `web_ui/toyapp` applied
in `web_ui@1.1.0` with `jaxrs_route 2, soap_operation 1, CXF servlets 1` in the perimeter header; the three endpoints
(`GET /ws/orders/{id}/status`, `POST /ws/orders/{id}/cancel`, `POST /ws/BillingPort#notifyCancellation`) are entry
points with their handler and a `code_implements` link from the technical method; the `@WebServiceClient` stub skipped
(`soap_client_stub 1`); proposal 15 recorded and its key in the catalog file.

Brief: `docs/CXF-ENTRY-POINTS-BRIEF.md`, branch `feat/cxf-entry-points`, one Sonnet agent. Decisions of the agent:
`docs/DECISIONS.md` part 19 (an `ONTOLOGY` variable to migrate a 1.0.0 graph under review; the CXF servlet is a mount,
not an entry point). Not measured: the parse time of the XML scan on a large repository.

## 17. Field adaptation, second round (2026-10-21)

**Checked on the zip hub (2026-10-21, orchestrator, `docs/measurements/field-rehearsal.md` section 10):** a fresh zip
(`v0.15-28`) with the toy loaded by every reader of the round: the index submitted with one directory dropped at
submission (`SUBMIT_EXCLUDE_DIRS`, 1 file, 1 symbol, 1 edge); the T-SQL toy read through ordered patterns (the initial
directory first, the rollback never read: 8 files, statements counted by kind, 1 `dynamic_sql` gap apart from the
`dynamic_call`, 2 `sp_rename` applied, 1 alter-only table); the web UI with 27 entry points (2 CXF endpoints from Spring
XML, 2 OpenAPI routes of which 1 without an implementing class, 7 Spring routes with the views by constant), the
JavaScript URLs of the included script as requests of the page (34 requests resolved, 87 %); the engine with 1 direct
step and 3 planned actions; the Java data access with 7 procedure classes named by their method and 12 entity accesses
(4 HQL, 1 without a mapping) as `embedded_sql` of host `hibernate`.

Brief: `docs/FIELD-ADAPT-2-BRIEF.md`, branch `feat/field-adapt-2`, six Sonnet agents (27 minutes). Decisions of the
agents: `docs/DECISIONS.md` part 20. No kernel change, no new ontology version. Left: the parse time of the XML scans on
the field repository, the planned actions' synthetic transaction flagged by a completeness warning on a real hub.

## 18. EIL demonstrator chantier (2026-10-21)

**Checked on the zip hub (2026-10-21, orchestrator, `docs/DEMO-EIL.md`):** a fresh zip (`v0.16-11`) with the toy loaded
by every reader plus its functional graph (`fixtures/toy-webapp/spec/functional-toyapp.ndjson`, 102 items, applied at
once); `view:rule_perimeter` on the cancellation rule returns 31 rows in 150 ms (the screen and the treatment that apply
it, the method and the route that implement it, the engine check, the two columns, the two gaps the specification
names); `view:rule_map` returns 32 elements and 37 links; `@kanopai/mermaid` renders it (91 lines); the skill
`kanopai-impact` played by the orchestrator produced the three deliverables kept in `docs/examples/eil/` (impact
analysis: 8 elements to change, 13 only reached, 2 gaps; the diagram; a test book of nine tests, two not testable yet).
The Parcours page is covered by the frontend tests; not driven in a browser by the orchestrator (the key gate).

Brief: `docs/EIL-DEMO-BRIEF.md`, branch `feat/eil-demo`, three Sonnet agents (12 minutes). Decisions of the agents:
`docs/DECISIONS.md` part 21. No kernel change, no new ontology version. One correction after the rehearsal: the Vue
component key of the toy follows CodeGraph's qualified name (the spec delta and the web-ui test fake). Next for the
demonstrator: the OFBiz monolith (`docs/OFBIZ-BRIEF.md`).

## 19. OFBiz demo chantier (2026-10-21)

**Loaded on the demo hub (2026-10-21 evening, orchestrator, `docs/measurements/ofbiz.md`):** Apache OFBiz `release24.09`
(1,147 Java, 473 Groovy, 528 FreeMarker, 1,051 XML) read in about four minutes into 26 graphs by the demo-only readers of
`demo/ofbiz/` (never in the zip): `technical/ofbiz` (330,314 items), `database/ofbiz` (852 entities, 268 views, 5,543
fields, 2,468 relations: 38,829 items), `data_access/ofbiz` (4,763 items), one `web_ui/<component>` and one
`transaction_engine/<component>` for each of the nine business components and the framework (from 873 to 6,266 items
per screens graph; 36 to 3,881 per services graph). The platform anchor `application:ofbiz` and ten component anchors
carry them. The order-to-cash service map (`process/ofbiz-order`, 36 nodes and 246 links, 25 questions in the queue for the
business workshop) was written by one Opus agent run from the OFBiz documentation and the graphs, and submitted by the
orchestrator (`demo/ofbiz/process/README.md`, measurements section "The order-to-cash service map").

Brief: `docs/OFBIZ-DEMO-BRIEF.md`, branch `feat/ofbiz-demo`, five Sonnet agents (29 minutes) and one Opus agent for the
service map. Decisions: `docs/DECISIONS.md` part 22. One generic change shipped: `web_ui@1.2.0` (engine `widget`, kind
`controller_request`, proposal 16 to record); two generic fixes found by the load: a label over 4,000 characters is cut
by the kernel (a minified script was one 180,000-character unresolved reference) and the unresolved reference's name
attribute is cut like its key. Not done: proposal 16 on the hub, the tag.

## 20. OFBiz platform chantier (2026-10-22)

**Checked on the demo hub (2026-10-22, orchestrator, `docs/measurements/ofbiz.md` section "The platform"):** the hub
reloaded from scratch (the anchors graph is single and does not migrate: it starts at 1.1.0); `application:ofbiz`
contains its ten components; the queue, `unread_material` and `perimeter_resources` on the platform cover every
component; the Groovy files and methods are in `technical/ofbiz`; the order component's screens link to the framework's
decorators; proposal 17 recorded and its key in `catalog/anchors/1.1.0.yaml`. The selector tree and the platform page
are covered by the frontend tests (one of them is timing-sensitive under a loaded machine; it passes alone).

Brief: `docs/OFBIZ-PLATFORM-BRIEF.md`, branch `feat/ofbiz-demo`, three Sonnet agents (25 minutes). Decisions:
`docs/DECISIONS.md` part 23. Generic and shipped: `anchors@1.1.0`, the aggregated reads (`server/src/read/containment.ts`,
the six views), the queue natures (reader gaps are agent work), the selector and platform page, the launcher starting
a new anchors graph at the latest version. Demo-only: the Groovy reader, the cross-component resolution of the screens
reader. Known limit: `list_gaps`, `find_elements` and `search_existing` on an anchor read the platform alone.

## 21. Triage and maps chantier (2026-10-22)

**Checked on the demo hub (2026-10-22, orchestrator, `docs/measurements/ofbiz.md` section "Triage and maps"):** the
kernel rule "realised by the code" lifts the 19 order-to-cash tasks to `asserted` on reload; the platform's queue shows
the triage (29 resolvable lots with their `kanopai-resolve` arguments, 28 readers to add, 2 human; the libraries hidden)
and 6 questions instead of 34; `view:system_map`, `view:application_layers` and `view:component_map` answer on the
platform under 400 ms; proposals 16 and 18 recorded. A `kanopai-resolve` run on the technical graph's unresolved
callees is played by the orchestrator after this section is written (its numbers go to the measurements).

Brief: `docs/TRIAGE-MAPS-BRIEF.md`, branch `feat/triage-maps`, one Opus agent (the kernel) and four Sonnet agents
(31 minutes). Decisions: `docs/DECISIONS.md` part 24 (24.1: the source of an `implements` link realises its target;
the link's own level does not count; the verdict properties are `agent_verdict*`). Kernel change: the status derivation
(`server/src/core/meta.ts`, two indexed queries, the instruct pass reordered) and the verdict attributes of an inference
evidence; `VISION.md` 6.3 gains the rule "only a person confirms; the code may assert". Not run: the Neo4j scenario
integration test (`scenario.itest.ts`, whose expectations changed with the rule).

## 22. Frontend round 4 (2026-10-22)

**Checked on the demo hub (2026-10-22, orchestrator, in the browser at 1,440 px, after each phase; screenshots sent to
the product owner):** the home page of « Apache OFBiz » (what it is made of, the clickable system map, the components,
the journeys with live links); the Views screen as eleven French questions that run at once, the rule chosen in a
search; the layers of Order as a stack, the most connected elements in columns by kind, the paths to the code by task;
the process opening at a readable zoom with « 3 écrans · 3 URL · 3 méthodes · 4 tables » under each task and the
« Réalisé par » panel; the queue with no question for a person, the readers' volume under « Lecteur à améliorer », one
« Lancer la seconde passe » button for a lead agent and its sub-agents; statuses, types and links in French. Measured
on Neo4j: the revised seed views (`application_layers`, `task_code_paths`, `rule_perimeter`, `rule_map`) answer in 64 to
758 ms (`docs/measurements/ofbiz.md`).

Brief: `docs/FRONTEND-ROUND4-BRIEF.md`, branch `feat/frontend-round4`, after two Opus UX reviews
(`docs/ux-review/2026-10-22-*.md`). Four phases decided by questions: phase 1 (one Opus agent on two kernel rules, one
Sonnet agent on the corrections), phase 2 (four Sonnet agents: home page, process, batch second pass, evidence and
steward page), phase 3 (Opus on the reader triage and the queue's texts, Sonnet on the Views screen and the lead-agent
pass), phase 4 (Opus on the nature rule and the named realiser, Sonnet on the labels and the process zoom). Decisions:
`docs/DECISIONS.md` part 25 (25.1 to 25.11). Kernel changes: a verdict takes out agent work only; a realisation through
hypothesis links only is `realized_unverified`; the triage class `reader_to_improve`; the nature follows the triage
(what an agent cannot settle comes back as a question with its note); the queue's and the explanations' texts in the
client's words, rendered at read time in the hub's language; the verdict and `level_basis` filters of `list_gaps` and
`find_elements`. Left: the reader rules (typing the receiver of a Java call, one decorator link per web application),
the next chantier; a rule chosen through the address shows its key until it is searched again; the minimap overlaps the
diagram while the task panel is open; the queue fixtures are rewritten, not re-recorded, from a hub running the final
kernel; the lead agent's report deposit was not played on a hub (no pass was run in this chantier).

## 23. Process gateways chantier (2026-10-22)

**Checked on the demo hub (2026-10-22, orchestrator, in the browser):** `process/ofbiz-order` starts in `process@1.2.0`;
the first second pass played from the queue's button (one family, one Sonnet sub-agent, the orchestrator as lead
agent) linked two gateways and two events to the Java code that decides them, with the file and line as `code`
evidence, and they show « affirmé · réalisé par le code » with « implémenté par CheckOutHelper.processPayment »; the 11
elements the code does not decide (lanes, the process, merges and parallel gateways) came back as questions for the
business with the agent's note; the panel « Passes d'agent » shows 4 settled, 11 unresolvable, 2 submissions and the
lead agent's advice (`docs/measurements/ofbiz.md`, last section).

Brief: `docs/PROCESS-GATEWAYS-BRIEF.md`, branch `feat/process-gateways`, one Opus agent (14 minutes). Decisions:
`docs/DECISIONS.md` 26.1 (`process@1.2.0`: `implemented_by` and `engine_realizes` target a gateway or an event; no kernel
code changed, the realisation rule already held for any node type; the principal `agent` writes `process/*`).
Orchestrator fixes after the played pass: the panel's counts and the run estimate. Left: proposal 19 recorded on a hub
(its key), the `process` profile of the elevation producer (it raises task links only), the 244 guessed process links
and the 19 realisations to verify (two families of the button, not played).

## 24. Run and build kits chantier (2026-10-23)

**Checked on the demo hub (2026-10-23, orchestrator, in the browser and on the command line):** the page « Kit des
équipes » (Gouvernance) lists the seven run skills, each with its French one-line summary, and a project skill placed in
the hub's `project-skills/` folder, never a build skill; a kit downloaded through the server holds the chosen skills,
`CLAUDE.md` and `AGENTS.md` (identical, the hub address filled), `KANOPAI-MANQUES.md` and a French `README.md`, and none
of the hub's keys or passwords (every value of `config/kanopai.env` searched in the unzipped kit); a build skill is
refused (400), the reader's key is refused (403); `kanopai kit` writes the same zip offline; `kanopai skills install` on
a project with its own `CLAUDE.md` copies the fifteen skills (not `_kit`) and writes the build instructions between the
kanopai markers, once, the project's own text kept.

Brief: `docs/RUN-BUILD-KITS-BRIEF.md`, branch `feat/run-build-kits`, two Sonnet agents (20 minutes). Decisions:
`docs/DECISIONS.md` 27.1 (the audience of each skill, `kanopai-use`, `kanopai-adapt`, `kanopai-tool-fork`, the
instruction files and the gaps template of `skills/_kit/`, the audit of the twelve skills against v0.22) and 27.2 (the
shared zip writer `packages/kit`, the routes `GET /app/kit/catalog` and `POST /app/kit`, the page, `kanopai kit`, the
installer's marked section). Orchestrator fix after the tour: the French `summary` of each run skill. Left: the skills
were not played by an agent on a real engagement; `kanopai-tool-fork`'s worked example is fictitious.


## 25. Field version v0.24 (2026-10-26)

**Checked on fresh hubs** (zip built from `feat/field-v024`, ports 3001/7475/7688, OFBiz as the codebase, orchestrator,
command line):
- `app add order --in platform` applies `application:order`, linked to `repository:platform` and contained in the
  platform, with no key typed;
- a second hub started on busy ports says « port … is in use », then prints the operator key at its next start;
- a web-ui run with `APP=platform` and two web roots writes one graph;
- `index --adopt` on a copy whose file changed exits 4 and names the file.

The rehearsal also found that a freshly built, untouched OFBiz index was refused at adoption for three XML files over
1 MiB. CodeGraph 1.6.2 stores a size stamp, not a hash, for a file it never reads. This is fixed, and the adoption of an
untouched copy now succeeds (exit 0, CodeGraph not run).

**Checked on the demo hub** (code updated in place, data kept, previous code in `.bak-before-v024`; in the browser):
- a process task realised through hypothesis links shows « affirmé · non vérifié »;
- the « Préparer un entretien » list still shows the plain « affirmé » chip (another component, left).

The workshop's effect lines, « Non, à corriger » and the initiative arbitration text are covered by tests only. The demo
hub has no initiative, and launching a session would write to it.

**Built:**
- Brief `docs/FIELD-V024-BRIEF.md`, branch `feat/field-v024`, four agents in worktrees: launcher, producers and
  frontend on Sonnet, skills on Opus.
- Decisions `docs/DECISIONS.md` part 28: the monorepo loaded once on the platform, `app add --in`, `--adopt` that fails,
  the first start, one exclusion rule, `map_property` by id, the client's vocabulary on screen, `kanopai-hld`, the brief
  assessment for the deck's slides 12 and 13, and `.gitignore` for `node_modules` links.
- `pnpm lint` and `pnpm test:unit` green: 2,942 tests, run outside the sandbox, since the tests listen on localhost.
- The field manual and runbook are rewritten with one `.cmd` script per step. They are kept outside the repository and
  were never run: they need Windows, and the product owner chose no Windows test before departure.

**Left:**
- the preparation list's chip;
- the HLD skill, never played by an agent;
- a Windows run of the zip and the scripts;
- the published v0.23 zips keep the leading-dash password bug until v0.24 is released.

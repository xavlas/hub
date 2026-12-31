# Kernel freshness chantier: brief

The kernel lot of the solo consultant chantier (`docs/SOLO-BRIEF.md`, decision 2). It follows v0.26 on its own branch
(`feat/solo-kernel`) and never enters the v0.26 zip. Designed on 2026-12-03 from the mission's gaps M-047, M-048 and
M-049 (cited "the mission"; background kept outside the repository in `local/solo/`). Two implementation lots follow
this brief without being able to ask: every name in "Fixed names" is final.

## The yardstick, for this lot

A consultant alone re-reads the code of a new release. The hub then tells him, without a git comparison, which rules
and journey steps rest on code whose body changed ("to review"), keeps what he corrected inside the readers' graphs,
and says why each retired element was retired. The owner's constraint: do not blow up complexity. Each point below is
the smallest change that does it; what does not fit small is cut and said.

## Measured facts in the code (branch `feat/solo-kernel` at `202d2f3`)

How a reader replaces its graph

- Readers submit `replace_scope: "graph"`: `producers/codegraph/src/mapping.ts:231`, `producers/web-ui/src/delta.ts:118`,
  `producers/transaction-engine/src/delta.ts:56`, `producers/data-access/src/delta.ts:74` and `:120`,
  `producers/database/src/delta.ts:82`. The descriptors producer writes pure deltas into the same `data_access` graph
  (`producers/descriptors/src/cli.ts:121`) under the same principal `scan` as data-access.
- Pass 3 retires every active element of the scope not re-submitted, whoever made it:
  `server/src/submission/instruct.ts:1954` (`retireScope` streams `streamScopeIds`, `server/src/store/lookups.ts:138`, whose
  rows already carry `origin_principal`, `lookups.ts:164`). The only brake is counting them:
  `instruct.ts:2103` (`removesOtherContributors`), which makes the submission reviewed (`REVIEW_REASONS`,
  `server/src/contract/vocabulary.ts:306`). An element of the scope is also treated as "retired by this submission" when
  evidence and endpoints are resolved: `instruct.ts:675` (`retiredBySubmission`, called at `:899`, `:1567`, `:1837`).
- The origin of an element is immutable and records the authenticated principal: `instruct.ts:1294`-`:1305`;
  `origin_tool` is the tool principal's id, never the header's tool name (`:1301`).
- Evidence of other principals survives a replace: `supersededOf` (`instruct.ts:1027`-`:1039`) drops only the inline
  evidence of the submitting principal that it does not cite again; `evidence_ids` are never shrunk (`docs/DESIGN.md:197`).
  So contrary evidence and arbitrations deposited on a reader's element already survive its re-run.
- Retirement writes `retired`, `retired_in_submission`, `retired_at` only (`server/src/store/apply.ts:135`, `:152`;
  `docs/DESIGN.md:202`). The cause exists only as the `reason` of the `retired` event: `"replace_scope"`, `"removed"`
  (explicit remove item, `instruct.ts:2013`) or `"endpoint_removed"` (a link of the graph whose endpoint was retired,
  `instruct.ts:2076`), written at `instruct.ts:2109`. The plan line has no cause (`server/src/submission/plan.ts:43`).

How cross-graph links are classified after a replace

- Only links of other graphs touching the replaced graph are classified (`docs/DESIGN.md` 4.7, line 1235): an endpoint
  retired (orphaned, or derived with a successor), form-changed (`derived`, cause `form_changed`) or revived.
  `touches` (`instruct.ts:2204`) and `classifyForeign` (`instruct.ts:2214`-`:2303`) implement it with the pure
  `endpointStateAfter` (`server/src/core/meta.ts:420`). There is no fourth state "retired" for a link of another graph:
  it is orphaned, and becomes retired only when its own owner removes it.
- "Form changed" means a changed `_form_hash` on an updated node (`instruct.ts:1225`), the hash of the ontology's
  `form` attributes (`server/src/ontology/hashes.ts:48`). For technical symbols the form is the signature, return type,
  visibility and modifiers (`catalog/technical/1.0.0.yaml:70`): **a changed method body changes nothing in the form**.
- A derived or orphaned link counts in `breaks_elsewhere` (`instruct.ts:2301`), which makes the submission reviewed
  (`docs/DESIGN.md` 5.6, line 1413).
- A link that its own producer re-submits is reset to `intact` on both ends (`instruct.ts:1714`; `docs/DESIGN.md:1260`).
- A derived link keeps its status `to_confirm` and its own-graph endpoints become `fragile`, hence `to_confirm`
  (`docs/DESIGN.md` 4.4; `classifyForeign` at `instruct.ts:2294`-`:2296`). A `to_confirm` implements link still realises
  its target (`meta.ts:184`), so a rule's level does not drop.

What a submission's diff holds

- `GraphDiff` (`server/src/contract/types.ts:251`): totals by action, status transitions, `link_states_elsewhere`,
  `breaks_elsewhere` (total, by graph, a sample of `Impact`), `removes_other_contributors`, review. The full list of
  impacts is `report/impacts.ndjson` (`get_submission_diff` section `impacts`). Nothing says "code changed".

How the code reader keys a symbol and what it knows of its body

- Key `<kind>:<file_path>#<qualified_name>[~n]` (`docs/DESIGN.md` 8.3, line 1720): stable across a body change.
- A symbol node carries its lines, CodeGraph id and declaration facts (`producers/codegraph/src/mapping.ts:417`-`:443`,
  `catalog/technical/1.0.0.yaml:40`-`:60`), **no fact of its body**. The file node carries `content_hash`, volatile
  (`catalog/technical/1.0.0.yaml:125`), checked against the copy for Pro*C shadows only (`mapping.ts:159`-`:165`).
- The producer runs where the indexed copy is (`producers/codegraph/src/config.ts:171`-`:190`, `paths(c).dir` holds
  `.codegraph/codegraph.db`), so it can read the source CodeGraph read. CodeGraph's `content_hash` is the sha256 of the
  file decoded as UTF-8 (`producers/codegraph/src/proc-bridge.ts:304`, `utf8Hash`, not exported).
- The ontology is pinned `technical@1.0.0` in the producer (`producers/codegraph/src/config.ts:82`) and in the demo
  Groovy reader (`demo/ofbiz/groovy/src/delta.ts:14`), which writes into the same `technical/ofbiz` graph. A published
  catalog file never changes; the grammar is strict (`server/src/ontology/grammar.ts:33`, `z.strictObject`).
- A volatile attribute that changes rewrites the element without an event (`docs/DESIGN.md:1223`): the first run that
  adds an attribute to every symbol costs one rewrite, no history.

Where rules and steps meet the code

- A rule read from code has a `code_implements` link from the method to the rule, stored in `functional/<app>`
  (`catalog/functional/1.1.0.yaml:17`-`:23`, `:325`-`:333`); a process task has `implemented_by` from the code, stored in
  `process/<app>` (`catalog/process/1.2.0.yaml`). Both are cross-graph links whose source is in `technical/<app>`, so
  4.7 already examines them at each technical re-read.

The current method's workaround

- `docs/METHOD.md:258`-`:276` (corrections as replayable scripts, a git comparison by hand for changed methods) and
  `skills/kanopai-document/SKILL.md:141`-`:160` ("to review" section "not computed").

## Point 1: "to review" when the code changed (M-048)

### Design

1. **The ontology declares a body fingerprint.** New node-type grammar key `fingerprint: <attribute>` (optional, the
   name of a declared string attribute of the type; the loader refuses anything else). New catalog file
   `catalog/technical/1.1.0.yaml`, a copy of 1.0.0 that adds the attribute `body_hash` (string, optional, volatile) to the
   symbol attributes, `fingerprint: body_hash` to the shared symbol definition (`x-symbol`), and `fingerprint:
   content_hash` to `file`. Nothing else changes; its header says so and says how a 1.0.0 graph migrates (its next
   reader run, reviewed once for `ontology_version_change`).
2. **The code reader computes it.** `producers/codegraph` emits `technical@1.1.0` and, for every symbol whose file it can
   read, `body_hash = symbolFingerprint(text, start_line, end_line)`: the lines `start_line`..`end_line` (1-based,
   inclusive) of the file decoded as UTF-8, `\r` removed, each line trimmed, blank lines dropped, joined by `\n`,
   sha256, first 24 hex characters. The file read is the one CodeGraph read (the raw `cg.files.path`, the shadow for a
   Pro*C file), and only when its UTF-8 sha256 equals `cg.files.content_hash`; otherwise `body_hash` is omitted for the
   symbols of that file. The run log says `fingerprints: <n> of <m> symbols` (`producers/codegraph/src/cli.ts`). One file
   in memory at a time (iterate symbols ordered by file; add the `ORDER BY` if the query lacks it).
3. **The kernel compares it at instruction, pass 1.** For an existing node updated by the submission, when its type
   declares a fingerprint and both the stored and the new value are non-empty strings that differ, the node goes into a
   new set `codeChanged` (next to `formChanged`, `instruct.ts:1225`). Absent before (a graph read with 1.0.0) or absent
   now (file not readable) never flags: **existing graphs need no migration step and their first re-read flags
   nothing**.
4. **Pass 3 flags the links of other graphs.** `touches` also returns true for `codeChanged`; `endpointStateAfter` takes a
   new input `code_changed` with the lowest precedence (retired, then revived, then form changed, then code changed):
   state `derived`, cause `code_changed`. Whenever `classifyForeign` changes a link's `link_state`, it also writes
   `link_state_since` (the submission id) and `link_state_since_version` (the replaced graph's version after this
   submission, `versionBefore + 1`); a link already derived by `code_changed` keeps its first `since` (the earliest
   unreviewed reading). The owner's re-submission writes the full property map without them, so they vanish when the
   link is reset to intact.
5. **Not a break.** A link whose only new cause is `code_changed` is not counted in `breaks_elsewhere` and does not make
   the re-read reviewed: it is counted in a new diff field `to_review_elsewhere {total, by_graph: {<graph>: {owner,
   links}}}`; its `Impact` rows (cause `code_changed`) still go to `report/impacts.ndjson`. No notification is added.
6. **Explained.** New explanation case `code_changed_link` (after `derived_link` in `EXPLANATION_CASES`), chosen by
   `explain()` when the link is derived and every non-intact end has cause `code_changed`; `StateInput` gains the optional
   boolean `code_changed` (links only). Sentences, English then French in `server/src/read/explanation-messages.ts`:
   - `status_rule`: `to_confirm: the code under this link changed` / `to_confirm : le code sous ce lien a changé`.
   - `next_step`: `The body of the code at one end of this link changed in a later reading while its key stayed the same.
     Re-read that code: if the claim still holds, re-submit the link with fresh code evidence; otherwise correct or retire
     it.` / `Le corps du code à une extrémité de ce lien a changé lors d'une lecture plus récente, sa clé restant la même.
     Relire ce code : si l'affirmation tient toujours, soumettre à nouveau le lien avec une preuve de code récente ;
     sinon la corriger ou la retirer.`
   The rule or step itself is `to_confirm` through `fragile` (case `fragile_node`, unchanged).
7. **Visible to an agent.** `ElementView` gains `state_causes?: {source?: LinkStateCause; target?: LinkStateCause}` and
   `state_since?: {submission_id: string; graph_version: number}` for links (`get_element`, `find_elements`, `traverse`).
   A seed view `view:to_review` (parameter `graph`, a functional or process graph) returns one row per active element of
   that graph with an active link whose `source_state_cause` or `target_state_cause` is `code_changed`; columns
   `element`, `element_type`, `element_label`, `element_status`, `link`, `code`, `code_key`, `citation`
   (`<file_path>:<start_line>` of the code node), `since_submission`, `since_version`; ordered by `since_version`,
   `element_label`; limit 500. It starts from the `Node(graph_id, ...)` partition index like the other seed views, so it
   passes the plan check.

### Alternatives rejected

- **Put `body_hash` in the `form`.** No kernel change, but every symbol's form hash changes on the first 1.1.0 run, so
  every cross-graph link of every hub turns derived at once, and "derived" would mean two things. Rejected.
- **A new status `to_review`.** Ripples through `STATUSES`, the status priority, `list_gaps`, the frontend, counts and
  both languages. `to_confirm` already means "an element to look at again" and is already shown everywhere. Rejected.
- **Hash in the kernel or a kernel diff of the file.** The kernel reads no source (VISION: the producer observes, the
  kernel discovers nothing). Rejected.
- **Flag elements that cite the code only by evidence** (code evidence without a link). Needs evidence re-resolution on
  changed nodes and a new evidence state. Functional 1.1.0 already requires a `code_implements` link on a rule read from
  code, so links cover the need. Deferred, written as a limit.
- **Flag only methods and functions.** A link to a class or a file claims that this code realises the element; any change
  in it may change the claim. Fingerprints on all symbols and files; the view shows the code key so the consultant can
  see a class-level or file-level flag for what it is.

### Data added and where it is computed

| Data | Where written | Where computed |
|---|---|---|
| grammar key `fingerprint` | `server/src/ontology/grammar.ts`, `loader.ts` | loader check: a declared string attribute of the type |
| `body_hash` (symbols), `fingerprint` declarations | `catalog/technical/1.1.0.yaml` | `producers/codegraph/src/fingerprint.ts` (`symbolFingerprint`) |
| set `codeChanged` | `instruct.ts` pass 1 (`node()`) | stored vs new fingerprint value |
| link cause `code_changed` | `LINK_STATE_CAUSES`, `endpointStateAfter` (`meta.ts`) | pass 3 `classifyForeign` |
| `link_state_since`, `link_state_since_version` | link properties, `RESERVED_PROPERTIES`, `docs/DESIGN.md` 2.2 | pass 3, any change of `link_state` |
| `to_review_elsewhere` | `GraphDiff`, `diff.ts`, `OUTPUTS` schema | pass 3 counters |
| case `code_changed_link` | `EXPLANATION_CASES`, `meta.ts` `explain`, `explanation-messages.ts` | read time from stored causes |
| `state_causes`, `state_since` | `ElementView`, `server/src/read/views.ts` | read time from stored properties |
| `view:to_review` | `compose/config/seed-views.ndjson` | Cypher at read time |

### Existing hubs and graphs

No migration script. A technical graph at 1.0.0 moves to 1.1.0 at its next reader run: one reviewed submission
(`ontology_version_change`, approved on the consultant's go in solo mode), every symbol rewritten once without an event,
no link flagged (absent before). From the second re-read on, a body change flags. Old links have no `link_state_since`
(read as unknown). Submissions pending review at the upgrade may come back to review once, because the diff gained a
field (the re-instruction gives another hash). The demo Groovy reader moves to `technical@1.1.0` too (it writes into
`technical/ofbiz`), without fingerprints.

### Risk to what works today

- `form_changed`, `orphaned` and revival keep their precedence and their review effect: `code_changed` is checked last
  and never counted as a break.
- Re-submitting a link resets it, as today for derived links: a writer that re-upserts links without re-reading the code
  clears the flag. The skills say it (re-submit a flagged link only after re-reading its code).
- Links of other reader graphs to changed methods (`data_access`, `web_ui`, `transaction_engine`) are flagged until those
  readers re-run and reaffirm them; the re-read procedure re-runs every reader anyway.
- Producer cost: one extra read of each source file at submit; skipped files are counted, never guessed.
- Known limits, written in the method: a comment-only edit flags (comments are in the body); the `~n` overload shift of
  4.7 stays; new behaviour in new code is not flagged (it is uncovered code, the coverage's job).

## Point 2: corrections that survive a re-read (M-047)

### Design

1. **Header field `keep_contributions: true`**, allowed only with `replace_scope` (else `INVALID_ARGUMENT` at
   `open_submission`), stored on the `Submission` node. Default absent: behaviour unchanged for everyone else.
2. **A contribution** is an active element of the graph whose `origin_principal` differs from the submitting principal.
   Under `keep_contributions`, the replace never retires a contribution: `retireScope` skips it (the stream already carries
   `origin_principal`) and counts it in a new diff field `kept_contributions`; `retiredBySubmission` returns false for it
   (its three callers pass the element's origin principal; `NodeBrief` gains `origin_principal` in `NODE_BRIEFS`). Links of
   the graph whose endpoint is retired still follow it (`endpoint_removed`): a contribution on code that disappeared goes
   away with the code.
3. **The five readers set it** (codegraph, web-ui, transaction-engine, data-access, database): one line in each header
   builder and one assertion in each header test.
4. **Who contributes.** The agent principal of the field template and of the dev compose gains write on
   `technical/*`, `web_ui/*`, `transaction_engine/*`, `data_access/*`, `database/*`. Contributions are pure deltas
   submitted by `agent`, never with a reader's key.
5. **Corrections of a reader's own element are evidence, not edits.** A wrong reader link or node is contradicted by an
   evidence (`add_evidence`, polarity `contradicts`), settled by a human arbitration when needed. This already survives
   a re-run (fact above). Removing or re-upserting a reader's element is not protected (the next run revives or
   overwrites it): the method forbids it.

Links from other graphs to a contributed node stay intact across a re-run, because the node is not retired.

### Alternatives rejected

- **Change the default of every replace.** Silent for flows that rely on it (a steward's migration replace, graphs first
  loaded under another key, imports). Opt-in per submission is one header field and keeps every other behaviour.
- **Key contributions on the header's tool name.** The origin records the tool principal, not the header name
  (`instruct.ts:1301`); a new origin property would be needed and old elements lack it. Rejected; the limit (data-access
  and descriptors share `scan`) is written.
- **A registry of corrections that the kernel replays** (attribute edits, removals of reader elements). Large: a second
  write path, conflict rules with the reader's own state. Cut; the method's rule (evidence, not edits) covers the
  mission's cases. Stays the "L" item of the mission's triage.
- **Key on `updated_by`.** An evidence added to a reader's element would make it look contributed and keep it after the
  code is gone. Rejected.

### Data added and where it is computed

| Data | Where |
|---|---|
| `SubmissionHeader.keep_contributions?: boolean` | `server/src/contract/types.ts`, `server/src/mcp/schemas.ts`, header validation in `server/src/submission/` |
| `Submission.keep_contributions` | stored with the submission (`docs/DESIGN.md` 2.2 Submission label) |
| `GraphDiff.kept_contributions: number` | `diff.ts`, counted in `retireScope` |
| `NodeBrief.origin_principal` | `server/src/store/lookups.ts` |
| reader headers | the five producers' header builders |
| agent write globs | `scripts/package/template/config/principals.yaml`, `compose/config/principals.yaml` |

### Existing hubs and graphs

Nothing to migrate: the first reader run with the flag keeps what others posted since. One consequence to know: an
element posted earlier under a principal other than the reader's (an old principal name, a manual load with the
operator's key) is now kept instead of retired; the diff's `kept_contributions` shows the number at every run.

### Risk to what works today

- Reader re-runs are reviewed less often (fewer `removes_other_contributors`); a reviewer used to that reason no longer
  sees it for contributions, and sees `kept_contributions` instead.
- A contribution that the reader later reads itself keeps its agent origin and stays after the code drops the fact,
  unless its endpoint goes. The coverage skill lists contributions; the method says to remove a contribution once the
  reader covers it.
- Widening the agent's rights lets it submit a replace on a reader graph; such a replace retires the reader's elements
  and is reviewed (`removes_other_contributors`), as today for any principal.

## Point 3: why a link was retired (M-049)

Small once the two others are designed: the cause is already known at the retirement.

- New element property `retired_cause` ∈ `RETIRED_CAUSES = ["replace_scope", "removed", "endpoint_removed"]` (the reasons
  already written on the `retired` event), on nodes and links. `RetirePlanLine` gains `cause`; the apply's retire step
  sets `retired_cause = row.cause` next to `retired_in_submission` (`server/src/store/apply.ts:135`, `:152`). A revival
  rewrites the full property map, so the cause disappears. `ElementView.retired_cause?` (`get_element`,
  `find_elements {include_retired: true}`).
- Meaning, written in the method: `replace_scope` the reader no longer reads it (or a replace retired it), `removed` a
  principal's explicit decision, `endpoint_removed` it followed an endpoint that was retired.
- Existing tombstones keep no cause (absent); `get_history` still shows the event's reason. An apply that resumes a plan
  written before the upgrade writes no cause. No migration.
- Rejected: a separate "retired by whom" field (the submission says it), a fourth link state "retired" for links of other
  graphs (they are orphaned, which is the honest state until their owner decides).

## Fixed names (both lots and the skills use these, none renames them)

| Thing | Name |
|---|---|
| Ontology | `technical@1.1.0`, file `catalog/technical/1.1.0.yaml` |
| Grammar key on node types | `fingerprint: <attribute>` |
| Symbol attribute | `body_hash` (string, optional, volatile); `file` uses `fingerprint: content_hash` |
| Producer function | `symbolFingerprint(text: string, startLine: number, endLine: number): string` in `producers/codegraph/src/fingerprint.ts` |
| Link state cause | `code_changed` |
| Explanation case | `code_changed_link` |
| Link properties | `link_state_since` (submission id), `link_state_since_version` (integer) |
| `ElementView` fields | `state_causes`, `state_since`, `retired_cause` |
| Header field / Submission property | `keep_contributions` |
| Diff fields | `kept_contributions`, `to_review_elsewhere` |
| Retirement | property `retired_cause`, vocabulary `RETIRED_CAUSES` (`replace_scope`, `removed`, `endpoint_removed`) |
| View | `view:to_review` (parameter `graph`; columns listed in point 1) |
| Acceptance tests | `producers/codegraph/test/freshness.itest.ts`, `server/test/submission/freshness.test.ts` |

## Lots

Both lots branch from `feat/solo-kernel` after this brief, in their own worktree (`DO_NOT_TRACK=1 codegraph init -y .`
first), and touch no file outside their list. The worktree of this brief holds two uncommitted modifications that are
not part of this chantier (`demo/ofbiz/screens/src/main.ts`, `producers/transaction-engine/src/main.ts`): neither lot
commits them. A lot is done when its commits are on its branch, `pnpm lint` and `pnpm test:unit` are green there, and its
own integration tests pass (`pnpm test:integration` with the test Neo4j; podman operations are run by the orchestrator).

### K1, kernel and code reader (branch `kernel/freshness`, model Opus)

Owns: `server/src/**`, `server/test/**`, `catalog/technical/1.1.0.yaml`, `producers/codegraph/**`, the header builders
and header tests of `producers/web-ui`, `producers/transaction-engine`, `producers/data-access`, `producers/database`
(`src/delta.ts` and the test that asserts the header, nothing else), `demo/ofbiz/groovy/**`,
`compose/config/seed-views.ndjson` (the line `view:to_review` only), `docs/DESIGN.md` (sections 2.2, 3.1, 3.4, 4.4, 4.7,
5.1, 5.4, 5.5, 5.6, 8.4), `docs/READ-LAYER.md` (element fields and the new view).

Order of commits, by priority (a later step may be dropped if the night is short, never an earlier one): (1) grammar,
catalog, `symbolFingerprint` and the producer; (2) pass 1 and pass 3, cause, since properties, diff field, explanation;
(3) `ElementView` fields and `view:to_review`; (4) `keep_contributions` and the five headers; (5) `retired_cause`;
(6) the acceptance tests; (7) DESIGN and READ-LAYER.

Tests:
- unit: loader accepts `fingerprint` on a string attribute and refuses it otherwise; `endpointStateAfter` precedence with
  `code_changed` (keep `pnpm test:coverage-meta` at 100 %); `explain` picks `code_changed_link` and only then; both
  languages of the new case in `server/test/read/explanation-messages.test.ts`; `symbolFingerprint` ignores indentation,
  `\r` and blank lines, changes on one changed character, is stable under a line shift; the producer omits `body_hash`
  when the file's hash differs; header validation of `keep_contributions`; `retired_cause` for the three causes; the seed
  view parses and is counted in `server/test/ontology/seed-views.test.ts`.
- `server/test/submission/freshness.test.ts`: the scenario below on the in-memory store with hand-computed fingerprints.
- `producers/codegraph/test/freshness.itest.ts`: the acceptance test below, real server, test Neo4j.
- The existing suites stay green, among them the VISION 10 scenario (`server/test/submission/scenario.*`), which stays on
  `technical@1.0.0`.

Done means: the acceptance test passes, `breaks_elsewhere` and the review reasons are unchanged on the existing
scenario, and `describe_contract` lists the new cause, case and causes of retirement.

### K2, method, skills and rights (branch `kernel/freshness-method`, model Sonnet)

Owns: `docs/METHOD.md`, `docs/GUIDE-AGENT.md` (re-read and corrections steps only), `docs/DECISIONS.md` (one new section,
in French, from the decisions of this brief), `skills/kanopai-document/SKILL.md`, `skills/kanopai-rules/SKILL.md`,
`skills/kanopai-operate/SKILL.md`, `skills/kanopai-adapt/SKILL.md` (section 8), `skills/kanopai-coverage/SKILL.md` when the
branch already holds it (it comes from the v0.26 lot L4; when absent, the coverage text goes into `docs/METHOD.md`
section 8 and the lot's report says it must be moved once L4 is merged), `scripts/package/template/config/principals.yaml`
and `compose/config/principals.yaml` (the `agent` write globs only), and the tests that read those principals files if
one breaks.

Tests: the existing tests of the package and of the principals loader stay green with the widened globs; a test, in the
package's tests or the principals loader's, asserts that the field template's `agent` may write `technical/*` and is
still a tool (it never reviews). The skill texts name only the fixed names above.

Done means: the texts below are in place, no text still says that "to review" is not computed or that a reader's re-run
erases contributions, and `pnpm lint`, `pnpm test:unit` are green.

### Integration

The orchestrator merges K1 then K2 into `feat/solo-kernel` (fast-forward or merge commit), runs `pnpm lint`, `pnpm test`,
then rebuilds the local hub and runs the acceptance test once more. The seed-views file will conflict trivially with the
v0.26 lots L4 and L5 (appended lines): keep every line.

## Acceptance test (`producers/codegraph/test/freshness.itest.ts`)

On a temporary copy of `fixtures/toy-webapp`, against a real server and the test Neo4j, with the keys of the existing
producer integration test plus `agent`.

1. **First reading.** Build `technical/toyapp` at `technical@1.1.0` from the copy: the file nodes and the `verify`
   methods (with their classes) of `AmountPositiveCheck`, `CustomerActiveCheck` and `CreditLimitCheck`
   (`src/main/java/com/toyapp/engine/checks/`), keyed as in `producers/functional/test/journey-create-order.json`, lines
   found in the copy by the test, `body_hash` from `symbolFingerprint` on the copy's text. Submit as `codegraph`,
   `replace_scope: "graph"`, `keep_contributions: true`.
2. **Rules.** As `agent`, the three rules of that journey in `functional/toyapp` (`functional@1.1.0`), each with its
   `code_implements` link from its `verify` method and code evidence citing its line (the journey writer of
   `producers/functional` if callable as a function, otherwise hand-written items).
3. **A correction.** As `agent`, a pure delta into `technical/toyapp`: one node the reader did not emit (a `method` of
   `OrderService`, key and lines from the copy) and one `calls` link from `OrderService::create` to
   `AmountPositiveCheck::verify`; then, in `functional/toyapp`, a `code_implements` link from the contributed method to the
   rule "The amount of an order is strictly positive". Also one contrary evidence on a reader link (a `contains` link) and
   one explicit `remove` of another reader link.
4. **Scripted change.** In the copy: in `AmountPositiveCheck.verify`, change the comparison of the amount (one operator,
   same lines, same signature); in `CreditLimitCheck.java`, insert one blank line above the class (line shift only);
   delete the `verify` method of `CustomerActiveCheck` from the copy.
5. **Re-read.** Rebuild the technical delta from the copy with the same builder and submit it as in step 1.

Must then be shown:
- The `code_implements` link of the amount rule: `link_state` `derived`, `state_causes.source` `code_changed`,
  `state_since.graph_version` 4 (the technical graph's version after the re-read: 1 the first reading, 2 and 3 the agent's
  two submissions, 4 the re-read) and `state_since.submission_id` the re-read; explanation case `code_changed_link`; status
  `to_confirm`. The rule: status `to_confirm`, case `fragile_node`.
- The credit limit rule's link: `intact` (a line shift is not a change).
- The customer rule's link: `orphaned` (its method is gone), status `gap`, as today.
- `view:to_review {graph: "functional/toyapp"}`: exactly one row, the amount rule, `code_key` its method, `since_version`
  4.
- The re-read's diff: `to_review_elsewhere.total` 1; `breaks_elsewhere` counts the customer rule's orphaned link and
  the code evidence that no longer resolves (customer rule and its link), and nothing for the amount rule;
  `kept_contributions` 2; `removes_other_contributors` 0. (The test principals give `agent` write on `technical/*`.)
- The contributed node and `calls` link are active with origin `agent`; the functional link to the contributed node is
  `intact`; the contrary evidence is still held by its reader link; the explicitly removed reader link is active again,
  revived by the reader (the documented limit, asserted so that it stays visible).
- Retired elements: the removed method has `retired_cause` `replace_scope`, and so has its own `contains` link (a link of
  the reader, not submitted again, is retired by the replace itself; `endpoint_removed` is for a kept contribution);
  the link removed in step 3 had `retired_cause` `removed` before the re-read.
- Then, as `agent`, re-submit the amount rule's link with fresh code evidence: link `intact`, rule back to its level,
  `view:to_review` empty.
- Control 1: the same re-read without `keep_contributions` retires both contributions (behaviour of today).
- Control 2: a graph first read at `technical@1.0.0` then re-read at 1.1.0 after the same change flags nothing
  (`to_review_elsewhere.total` 0); its review reasons hold `ontology_version_change`.

## What the skills and the method will say once the lot is in

`skills/kanopai-document` section 4, "The 'to review' section", replaces the hand-made table:
> The hub computes it. Run `view:to_review` on `functional/<app>` and on `process/<app>`. Each row is a rule or a step
> whose code changed since the reading `since_version` of the technical graph while its key stayed the same. Write one
> table: element, its key, the code key and citation, "changed in technical version N". Each listed element goes back to
> `skills/kanopai-rules` for a targeted re-read before the document states it as current; until then the document marks
> it "to review". What the hub does not flag: new behaviour in new code (see the coverage) and an element that cites the
> code only by evidence. The header names the technical graph's version read.

`skills/kanopai-rules` gains: after a re-read, start from `view:to_review`; re-read each flagged method; if the rule still
holds, re-submit its `code_implements` link with fresh code evidence (`path:line`), which clears the flag; otherwise
correct the rule's condition and effect, or retire it. Never re-submit a flagged link without re-reading its code.

`skills/kanopai-coverage` (or `docs/METHOD.md` section 8 until it exists) gains two lines in the coverage statement: the
number of elements to review (`view:to_review`, the oldest `since_version`) as a weakness whose next action is the
targeted re-read; and, per reader graph, the contributions kept at its last run (`kept_contributions` of its last
submission) with a reminder to remove a contribution that the reader now reads itself.

`skills/kanopai-operate`, the re-read on a newer code version: copy, measure, index, submit each reader (contributions are
kept by the readers themselves), read each diff (`kept_contributions`, `to_review_elsewhere`, `breaks_elsewhere`), approve
on the consultant's go, then `view:to_review` and the rules skill, then regenerate the documents. No replay step.

`docs/METHOD.md` section 11 becomes "Corrections in a reader's graph":
> A correction in a reader's graph is a contribution: a pure delta submitted by the agent, adding what the reader missed
> (a node, a link). The reader's next run keeps it (`kept_contributions` in its diff), and the links of other graphs to it
> stay intact. A contribution on code that disappears is retired with it (`retired_cause: endpoint_removed`). A wrong
> element of the reader is contradicted by evidence, not removed or re-submitted: evidence survives a re-run, a removal
> does not (the reader revives it). To know why something was retired, read `retired_cause`: `replace_scope` (no longer
> read), `removed` (a decision), `endpoint_removed` (followed its endpoint). Keep the scripts that wrote the
> contributions, for another hub; they are not replayed after a re-run.

Its "follow the code" paragraph becomes: after a re-read, `view:to_review` lists the rules and steps whose code body
changed; the git comparison by hand is no longer needed. The cost card drops "Replaying the on-site corrections after a
re-read: about 40 minutes". The limits paragraph keeps: comments count as body, the overload shift, new code not
flagged, evidence-only citations not flagged.

`docs/GUIDE-AGENT.md` step 5.7 says the same in two sentences and points to `docs/METHOD.md` section 11.

## Out of this lot

A registry that replays attribute edits or removals of reader elements; flags on elements that cite code only by
evidence; a status of its own for "to review"; frontend changes (the frontend shows the server's sentences and the
`to_confirm` status it already knows); notifications for `to_review_elsewhere`.

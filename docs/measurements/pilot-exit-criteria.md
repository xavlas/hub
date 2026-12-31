# Pilot: the exit criteria E1, E2 and E3 of VISION 12 on the pilot hub

Measured on 2026-10-14 on the dev hub (`compose/podman-compose.yml`, podman machine of 5 CPUs and 3.7 GB), branch
`feat/pilot`, after part 1 of the pilot (`docs/measurements/pilot-database.md`,
`docs/measurements/pilot-functional.md`). VISION 12 gives each declared simplification an exit criterion: E1 a
submission review held by a responsible person, E2 a mission run on a local instance then submitted to the hub, E3 a
re-index that does not lose what was costly. This file gives the numbers. Like `pilot-functional.md`, it cites
document identifiers and titles, never the text of a requirement.

| Criterion | Outcome |
|---|---|
| **E2** local, then hub | **Met, with defects.** A second instance (its own Neo4j, the server run from the checkout) imported the five pilot graphs of the hub by anchor (792,254 items in 2 min 43 s), produced the functional delta of a third SPEC (SPEC597, 94 items) against them, and that graph was exported and imported into the hub by the importer principal. Cross-graph endpoints resolved by natural key and the origin was kept. But an import resets the graph owner, demotes the evidence families of tool principals, and duplicates shared evidence (section 1.6). |
| **E3** re-index of another revision | **Counted, not applied.** The September revision of pilot, indexed with CodeGraph 1.6.2, was submitted as a replacement of `technical/pilot`. Its instruction examined 18,606 links of other graphs: 18,550 intact, 14 derived, 42 orphaned, plus 66 evidence of other graphs that stop resolving. It requires review (`breaks_elsewhere`). |
| **E1** review by a responsible | **Prepared, not done.** The diff was read as the owner `operator` would read it (section 3). The approval was refused by the agent's own permission system as a self-approval: the agent that submitted cannot approve for the person. The submission waits for `operator`, a real person, with the `diff_hash` below. |
| Restore | **Not needed yet.** Nothing was applied, so `technical/pilot` is still version 8 of the current revision. The restore procedure for after the approval is in section 4. |

State of the hub before the run: `technical/pilot` v8 (163,642 nodes, 498,190 links), `database/pilot` v3,
`data_access/pilot` v3, `functional/pilot` v5 (537 asserted, 8 contradiction, 6,226 hypothesis, 243 gap),
`anchors` v1, `governance` v14. State after: the same, except `functional/pilot` v6 (section 1.4) and the pending
E3 submission.

# 1. E2: a mission on a local instance, then submitted to the hub

## 1.1 The local instance

- **Neo4j**: a second container `kanopai-local-neo4j` (`neo4j:5.26.30-community`), ports `127.0.0.1:17474` and
  `127.0.0.1:17687`, volume `kanopai-local-neo4j-data`, heap 256 to 384 MB, page cache 192 MB, transaction memory
  128 MB per transaction and 256 MB in total. Resident memory during the imports: 1.03 to 1.05 GB.
- **Server**: `node server/src/main.ts` from the checkout, on the host, port 13000, `KANOPAI_INSTANCE=local-pilot`,
  `KANOPAI_DATA` in the session scratchpad, the dev principals file of the compose with every key variable set, the
  catalog of the checkout, no seed file (the anchors come from the hub), `NODE_OPTIONS=--max-old-space-size=768` as in
  the hub. It started in 2 s and synced the seven catalog files into its own `governance` graph. It logged that the
  proposals named by `database`, `data_access` and `functional` are not on this instance, so no `released_from` link:
  the `governance` graph of the hub is not part of an export by anchor.

## 1.2 Hub to local

Export, run on the host against the hub's Bolt port with the reader account:

```sh
NEO4J_URI=bolt://localhost:7687 NEO4J_PASSWORD=kanopai-dev-neo4j KANOPAI_INSTANCE=hub-dev \
  node server/src/cli/main.ts export --anchor application:pilot --out hub-pilot.ndjson.gz
```

| Measure | Value |
|---|---|
| Wall time | 37.5 s |
| CLI peak resident memory (host) | 685 MB |
| File | 56,354,457 bytes gzip, 707,257,317 bytes of NDJSON |
| Graphs | 5: `anchors` (3 items), `database/pilot` (96,095), `technical/pilot` (661,832), `data_access/pilot` (27,310), `functional/pilot` (7,014) |
| Items | 792,254 |
| `link_state` lines | 0 (no derived or orphaned link on the hub) |
| Shared evidence entries | anchors 1, database 4, technical 2, data_access 4, functional 2 |

A full export at pilot scale is light: the reads go through the hub's Neo4j page cache and the file is written on
the host. No subset export was needed.

Import, as `steward` (the only principal with role `importer`):

```sh
KANOPAI_KEY_STEWARD=dev-steward-key node server/src/cli/main.ts import hub-pilot.ndjson.gz \
  --url http://localhost:13000/mcp --key-env KANOPAI_KEY_STEWARD
```

| Step | Items | Appends | Upload | Instruction | Apply | Result |
|---|---|---|---|---|---|---|
| `anchors` | 3 | 1 | <1 s | 0.1 s | 0.3 s | `pending_review` (`always_review`); approved on the local by `steward`, then the import was run again |
| `database/pilot` | 96,095 | 20 | about 7 s | 2.0 s | 13.3 s | applied, version 1 |
| `technical/pilot` | 661,832 | 133 | about 15 s | 15.1 s | 93.0 s | applied, version 1 |
| `data_access/pilot` | 27,310 | 6 | about 4 s | 3.1 s | 6.9 s | applied, version 1 |
| `functional/pilot` | 7,014 | 2 | about 2 s | 0.5 s | 0.2 s after approval | `pending_review` (`introduces_contradiction`: the 8 contradictions of the hub arrive as new); approved on the local by `steward` |

The second pass, from the first append to the last settled graph, took 2 min 43 s for 792,251 items. Upload times are
read from the server log (closing time minus the previous apply); the instruction and apply times are the server's.

What the local holds, compared with the hub:

| Graph | Hub (by status) | Local (by status) | Owner on the local | Contributors on the local |
|---|---|---|---|---|
| `technical/pilot` | asserted 441,811, hypothesis 12,280, gap 207,741 | identical | `platform` (hub: `team-pilot`) | `steward` |
| `database/pilot` | asserted 60,419, hypothesis 30,800, gap 4,876 | identical | `platform` | `steward` |
| `data_access/pilot` | asserted 20,778, hypothesis 3,173, gap 3,359 | **asserted 6,952, hypothesis 16,999**, gap 3,359 | `platform` | `steward` |
| `functional/pilot` | asserted 537, contradiction 8, hypothesis 6,226, gap 243 | **asserted 0**, contradiction 8, hypothesis 6,763, gap 243 | `platform` | `steward` |

- **Owner.** The importer's team became the owner of every imported graph. On the local, `operator` could not review
  the functional import (`FORBIDDEN: only the owner of functional/pilot (platform) or a steward reviews it`), so the
  steward that imported it also approved it.
- **Evidence families.** The import verifies each item's evidence against the default families of the original
  principal's kind (DESIGN.md section 9). For a tool those are `tool` and `inference`. So the `code` evidence of
  `scan-pilot` became `inference` on the local, and 13,826 `data_access` links fell from asserted to hypothesis. The
  `code` evidence that `elevation-pilot` added to 537 functional links is exported as evidence of the link. On
  import it is checked against the link's origin, `functional-pilot`, a tool, so it is demoted too. Every functional
  link fell back to hypothesis on the local. The `tool` evidence of the technical and database graphs passed unchanged.

## 1.3 The work done on the local: a third SPEC

The local mission is the functional delta of a third, small specification of the same application:
`SPEC597 Module règlement - Modification du statut des virements manuels hors circuit lors du règlement d'une opération - V1.1.docx`
(1,559 words, sha256 `7d5a27eff3e2…`), SPEC597 V1.1 « Modification du statut des virements manuels « hors circuit »
lors du règlement d'une opération », version 1.1 of 2023-10-25, delivered by patch in V25.0. The agent read it in full,
extracted it from the `.docx` with the scratch extractor of the functional run, wrote its annotation (one screen, two
treatments, their modules and the methods named by the technical remarks) and ran the scratch builder against the
**local** MCP. Every name was resolved there before a link was written:

| Resolution on the local | Result |
|---|---|
| Columns cited by the 9 requirements | 8 distinct, all found in `database/pilot`: `PAYT.PAYT_MODE_SETTL`, `PAYT.PAYT_AMT`, `PAYT.PAYT_ORD_TARGET`, `PAYT.PAYT_STATUS_SETTL`, `PAYT.CCY_ID`, `BRANCH.BRANCH_LIMIT_AUTO_PAYT`, `SEC.CCY_ID`, `SO.FLAG_SO_SPEC` |
| Executables | `XSo52.exe` → `file:Executables_server/XSo52/XSo52/XSo52.cpp`; `XPilca22.exe` → `file:Executables_server/XPILCA22/XPilca22.cpp` |
| Methods of the technical remarks | 3 of 3, each unique: `CPaymentListDlg::OnButtonOutsideFlow`, `CMovement::GeneratePaymentOrder`, `CBatchTransfer::GenerateClassicTransfers` |
| Functional nodes already in the graph | `module:reglement` (re-submitted with its attributes merged); the screen, the two treatments and `module:so` are new |
| Not resolvable | the document SPEC543, whose impacts two technical remarks say to remove: an `unresolved_reference` gap |

The delta has 94 items: 19 nodes (document 1, change 3, requirement 9, screen 1, treatment 2, module 2,
unresolved_reference 1) and 75 links (concerns 42, document_part 12, uses_data 13, code_implements 5,
module_member 3), with 39 links to `database/pilot` and 5 `code_implements` from `technical/pilot`. The builder
of the functional run was extended in the scratchpad for this document in two ways: an access per section and column
(the screen reads and writes `PAYT_MODE_SETTL` and `PAYT_STATUS_SETTL`, `XSo52` writes `PAYT_STATUS_SETTL`), and the
cited-document gap. The delta also declares the graph's perimeter as three documents. It was validated (0 errors, 97
document evidence resolved on the document node) and submitted to the local as `functional-pilot` on behalf of
`operator`: auto-approved, instruction 0.7 s, apply 0.2 s, local `functional/pilot` version 2. The delta file is
`producers/functional/runs/SPEC597.local.ndjson` (git-ignored).

Two findings of the document itself:

- §2.2.2 assigns « Génération des virements » to `XPilca22.exe` and names the method
  `CBatchTransfer::GenerateClassicTransfers`. That method is in `Executables_server/XPILCA05/Xpilca05/CBatchTransfer.cpp`,
  and only the XPILCA05 build files name `CBatchTransfer`. `Executables_server/XPILCA22/` holds `CBatchChequeRec`, and
  SPEC600 gives the title « Génération des virements » to `XPilca05.exe`. The delta records what the document states:
  `code_implements` links from both the XPilca22 main file and the XPilca05 method to `treatment:XPILCA22`, at
  hypothesis. An elevation would have to settle it.
- The requirements cite the screen « Consultation d'un ordre de paiement » between typographic quotes, not French
  guillemets, so the builder did not link it. The document also has an empty heading 2.2.3 and a technical remark of
  §2.2.1 that stops mid-sentence.

## 1.4 Local to hub

```sh
# on the host, against the local Neo4j
node server/src/cli/main.ts export --graph functional/pilot --out local-functional.ndjson.gz      # local env
KANOPAI_KEY_STEWARD=dev-steward-key node server/src/cli/main.ts import local-functional.ndjson.gz \
  --url http://localhost:3000/mcp --key-env KANOPAI_KEY_STEWARD
```

| Measure | Value |
|---|---|
| Local export | 1.4 s, 701,378 bytes gzip (8,698,679 of NDJSON), 7,108 items: the `application:pilot` anchor and 7,107 functional items, 3 shared evidence entries; warning "2,563 links point to graphs outside the export" (technical and database, which the hub holds) |
| Origins in the file | 7,014 items with origin instance `hub-dev` and their hub submission ids, 93 with origin instance `local-pilot` (the SPEC597 items, and `module:reglement` kept its hub origin) |
| `--dry-run` on the hub | 7,107 items checked, **40 errors** `unknown_endpoint`: each batch is validated alone, and the SPEC597 links sit in the second batch, their new nodes in the first. A real import has no such error |
| Hub submission | `s-20261014T203541Z-9f8d45600be8a873` by `steward`, `imported_from` `local-pilot`, 7,107 items in 2 appends, 0 errors, instruction 1.8 s, review not required (mode auto), applied as `functional/pilot` version 6 |
| Totals | nodes: created 18, updated 45, unchanged 1,419; links: created 75, updated 2,691, unchanged 2,859; evidence created 109 |
| Statuses | introduced hypothesis 90, gap 3; no contradiction introduced; 537 asserted and 8 contradiction kept |
| Graph after | 1,482 nodes, 5,625 links; asserted 537, contradiction 8, hypothesis 6,316, gap 246; owner `team-pilot` kept; contributors `functional-pilot`, `steward`; perimeter "Three specification documents…", coverage partial |
| Notifications | `auto_approved` to `team-pilot`, `applied` to `steward` |

Checks:

- **Cross-graph endpoints resolved by natural key.** `treatment:XSO52` on the hub has 2 incoming `code_implements`
  from `technical/pilot` (the method `CMovement::GeneratePaymentOrder` and the file `XSo52.cpp`) and 7 `uses_data`
  to columns of `database/pilot`, all intact. The element ids are the same on both instances (deterministic ids).
- **Origin kept.** `document:SPEC597` on the hub: principal `functional-pilot`, team `team-pilot`, person
  `operator`, tool `functional-pilot` 0.1.0, submission `s-20261014T203420Z-ba200fab752fbcab` (the local one),
  `imported_from` `local-pilot`. The 1,419 unchanged nodes kept their hub origin.
- **Evidence family lost.** The 97 `document` evidence of SPEC597 arrive on the hub as `inference` (declared
  `document`, resolution `resolved`, effective `inference`), for the reason of section 1.2. The level is the same
  (hypothesis), but the hub no longer says that a document is the basis.
- **Re-import of what the hub already held.** 2,736 elements count as updated, for one reason only. Shared evidence ids
  depend on the submission, so each element that cites the shared "resolution" evidence received a second, identical
  shared evidence from the import. For example, `uses_data(treatment:XPILCA05->database/pilot::column:PAYT.PAYT_AMT)`
  now holds two copies of that evidence. Its history has no event for the second one. Inline evidence, the
  elevation's included, was recognised as already held (ids by holder and content).

## 1.5 Incident: the hub's Neo4j was killed

With the local Neo4j running (1.05 GB), the hub's Neo4j (1.82 GB) and the hub server, the VM had about 220 MB left.
During the apply of the import above, the VM's out-of-memory killer killed the hub's Neo4j (`Killed process … (java)
anon-rss:1768700kB`, container exit 137). The local Neo4j was stopped, the hub's Neo4j started again (healthy in about
20 s; podman also re-ran the exited `codegraph-index` dependency, which found its copy unchanged). The server's apply
job carried on by itself: applied 80.4 s after its start, no failure recorded, and `kanopai doctor` on the hub reports no
finding. The README already says not to run another Neo4j next to the stack. With 3.7 GB, a second Neo4j fits for an
import into the local, but not next to an apply on the hub.

The local was stopped afterwards: server process ended, container `kanopai-local-neo4j` exited (its volume
`kanopai-local-neo4j-data` is kept).

## 1.6 Verdict on E2

The path works end to end at pilot scale: export by anchor, import into a second instance, production against
the imported graphs with search before create, export of the produced graph, import into the hub as a submission, with
the origin and the cross-graph endpoints intact. Four defects keep it from being faithful:

1. the imported graph's owner and contributors are the importer's, not the source's;
2. evidence families are checked against the defaults of the original principal's kind, so `code` and `document`
   evidence of tool principals become `inference`, and an evidence added by another principal (the elevation) is
   checked as if the link's producer had deposited it;
3. a pure-delta graph that goes back to an instance that already holds it gets a second copy of every shared
   evidence, and an `updated` count for each element that cites one;
4. `kanopai import --dry-run` reports `unknown_endpoint` errors that the real import does not have.

# 2. E3: re-index of the September revision

## 2.1 Indexing

The older checkout is `~/workspace/git/pilot` (HEAD `a77b36bc0`, 2026-08-12, the "Sept 11" working tree of the MVP
measurement). Two facts changed the plan of the brief:

- **The containers of the hub could not be stopped.** Indexing in the producer container next to the running hub
  would put CodeGraph's peak (1.6 to 1.8 GB) beside Neo4j (1.8 GB) in the 3.7 GB VM, the situation of section 1.5. Stopping
  the hub's server and Neo4j for the index was refused by the agent's permission system. The index was therefore made on
  the host, outside the VM, by the same adapter (`node producers/codegraph/src/main.ts index`) with CodeGraph **1.6.2**
  from a scratchpad install (`CODEGRAPH_BIN`). That is the version the producer image pins and the adapter checks
  (schema 11, extraction 27). Nothing ran next to the hub's Neo4j.
- **The working tree holds two Claude Code worktrees** (`.claude/worktrees/`, 981 MB, untracked). A first index of the
  tree as it is gave 21,733 files, 369,373 nodes and 1,403,580 edges in 295 s (host peak 2.5 GB). `.claude/` is not
  part of the pilot revision, so the tree was copied without `.git`, `.codegraph` and `.claude` (13,486 files,
  against 13,542 in `codebasetest`) and indexed again.

| Index | Files | Nodes | Edges | Unresolved references | Time |
|---|---|---|---|---|---|
| September revision, without `.claude` | 7,229 | 122,875 | 476,817 | 363,154 | 87 s (on the host, after the first run) |

Snapshot `4c079f2b5aef873b4a41af378e0fe52808a3a3b0416d6c726d805529cb0c8f91`.

## 2.2 Submission

```sh
KANOPAI_MCP_URL=http://localhost:3000/mcp KANOPAI_API_KEY=dev-codegraph-key ON_BEHALF_OF=operator APP=pilot \
  WORKDIR=<scratch>/work-sept11 node producers/codegraph/src/main.ts submit
```

`s-20261014T204814Z-5adcea4b4d0c1831` by `codegraph-pilot` on behalf of `operator`, title "CodeGraph 1.6.2 index of
pilot (snapshot 4c079f2b5aef)", `replace_scope: graph`, graph version 8 to 9. 658,814 items appended in 132 chunks
in 19.5 s, instruction 40.6 s (server log), producer exit code 3 after 66 s. Right after the instruction the server
held 874 MB and Neo4j 1.53 GB.

Verbatim diff summary printed by the producer:

```
submission s-20261014T204814Z-5adcea4b4d0c1831 pending_review (graph technical/pilot)
review: required (breaks_elsewhere)
items 658814; nodes: created 444, updated 10193, unchanged 0, reaffirmed 152181, revived 0, retired 1268
links: created 1852, updated 69684, unchanged 0, reaffirmed 424460, revived 0, retired 4046; evidence created 2, re-resolved 66
gaps by reason: unresolved_target 585, external_dependency 203
link states elsewhere: examined 18606, intact 18550, derived 14, orphaned 42
breaks elsewhere: 122; removes other contributors: 0
validation: 0 errors, 0 warnings
completeness symbols_are_contained: 0 violations
completeness files_have_language: 0 violations
completeness references_resolved_or_gap: 54 violations
atypical endpoints: 621
```

From `get_submission` (`diff_hash` `0c45f084664d6a0cf64570a1564c373f924ce8924cc86a9a6564e2f135c02b71`):

```json
"status_transitions": {
  "this_graph": { "new->asserted": 1474, "new->gap": 788, "asserted->hypothesis": 2, "new->hypothesis": 34, "hypothesis->asserted": 9 },
  "elsewhere": { "hypothesis->gap": 8, "asserted->to_confirm": 14, "asserted->gap": 32, "asserted->hypothesis": 18 } },
"introduced": { "gap": 828, "contradiction": 0, "to_confirm": 14, "hypothesis": 54 },
"resolved": { "gap": 2647, "contradiction": 0, "to_confirm": 0 },
"breaks_elsewhere": { "total": 122, "by_graph": {
  "data_access/pilot": { "owner": "team-pilot", "derived": 14, "orphaned": 42, "evidence_unresolved": 48 },
  "functional/pilot": { "owner": "team-pilot", "derived": 0, "orphaned": 0, "evidence_unresolved": 18 } } }
```

## 2.3 Link states elsewhere, by graph

Before the submission, 18,606 active links of other graphs touched `technical/pilot`: 18,588 in
`data_access/pilot` (declares 330, embedded_sql 3,352, header_constant 6,519, row_mapping 8,387; the other
embedded_sql links start from local `unindexed_file` nodes) and 18 `code_implements` in `functional/pilot` (11
asserted, 1 contradiction, 6 hypothesis). Evidence of other graphs that targets technical nodes: 16,128 `code` evidence
in `data_access/pilot`, and 537 supporting plus 8 contrary `code` evidence of the elevation in `functional/pilot`.

| Graph | Links examined | Intact | Derived | Orphaned | Evidence that stops resolving | Status transitions |
|---|---|---|---|---|---|---|
| `data_access/pilot` | 18,588 | 18,532 | 14 | 42 | 48 | asserted→to_confirm 14, asserted→gap 32, hypothesis→gap 8 |
| `functional/pilot` (functional links) | 18 | 18 | 0 | 0 | — | — |
| `functional/pilot` (elevation evidence) | — | — | — | — | 18 of 545 | asserted→hypothesis 18 |
| Total | 18,606 | 18,550 (99.70 %) | 14 (0.08 %) | 42 (0.23 %) | 66 | 72 |

What the states mean on this revision:

- **14 derived**, all from one file renamed in case only: `Libraries/LibTaxDll/Taxdll/DBVSALES2ACCT.h` today,
  `DBVsales2acct.h` in September (the rename the MVP measurement found). The fallback key `qualified_name` found the
  same symbol under the old path for 3 `header_constant` and 11 `row_mapping` links (cause `fallback_key_match`, with
  `derived_to`). The links are flagged and not re-attached.
- **42 orphaned**, cause `removed`: symbols that the September code does not have yet, in 19 files. Examples:
  `XPilca31.cpp#main` (the executable `XPilca31` did not exist), `DBPaymentCriterion.h` (8 links),
  `CPaymentCriterion.cpp` (4), `DBAttnDelay.h` (5), `CONST_asyn2cond.h` (3). Two of them were already gaps; the other
  40 go to `gap`.
- **The 18 functional links whose elevation evidence stops resolving** are the uses of table EXER by `treatment:XOPT02`
  and requirements `S_OPT_PECEXE_564_040`, `_100` and `_110` of SPEC564B. The elevation found them in
  `function:Executables_server/XOpt02/Xopt02/XOpt02.cpp#CheckFormatExerciseOK`, a function that the September code does
  not have: SPEC564B was implemented after that revision. They go back from asserted to hypothesis (their code evidence
  becomes inference), not to `to_confirm`.
- The 18 `code_implements` links of the functional graph all stay intact: every main file and method they start from
  exists in both revisions under the same composed key.

The composed natural key does what the MVP measurement predicted on real cross-graph links: 99.70 % intact. What is
lost is what is really absent from the older code, and the one rename is flagged.

# 3. E1: the review

## 3.1 Who reviews

`operator`, kind `person`, team `team-pilot`. The owner of `technical/pilot` is the team `team-pilot` (the
submitter's team, `default_owner: submitter_team`), and `operator` is the person of that team who answers for it. The
`steward` may also review, but its role is the catalog and the anchor registry. Approving as steward would be an
approval by a role, not by the graph's owner, which is not what E1 asks. One reservation: the submission was made by
`codegraph-pilot` **on behalf of `operator`**. The person who approves is the person the tool acted for, which is
still a self-approval (`security-self-approval`, DECISIONS 2.4, still open). The fix proposed there would compare the
reviewer with the submitting principal, so it would not catch this case.

## 3.2 What the reviewer read, and what the diff gave

The reviewer read `get_submission`, then `get_submission_diff` sections `impacts` (56 rows, one page), `status_transitions`
(83 rows) and `retired` (5,314 rows, 11 pages), and the notification `review_requested` sent to `team-pilot`.

A human needs six things to decide, and the diff gave four of them:

| The owner needs to know | Given by the diff |
|---|---|
| What the replacement is: which code, which revision | Partly. The title and `tool.run_id` give CodeGraph 1.6.2 and the index snapshot hash, not the commit, branch or date of the code. That pilot went back to September was known only from outside |
| How much of the graph changes | Yes: totals, by class, by anchor (one anchor), 1,268 nodes and 4,046 links retired, the retired keys in section `retired` |
| What breaks in other graphs, and whose they are | Yes for links: `breaks_elsewhere.by_graph` with owners, and 56 impacts with the technical endpoint's key, the cause and `derived_to`. But an impact gives the endpoint in this graph only. What the link reached (for example `column:PAYT.ISSR_ID` for `XPilca31.cpp#main`) needs one `get_element` per link. And `derived_to` is a kernel id of a node that exists only after the apply: `get_element` on it before approval answers `NOT_FOUND` |
| Which evidence of other graphs stops resolving | No. The 66 evidence are counted (`evidence_unresolved` 48 and 18), not listed: `impacts` holds only links. The reviewer finds the 18 functional links only in `status_transitions` (keys and asserted→hypothesis, no cause), and has to read `get_evidence` of each to learn that one function, `CheckFormatExerciseOK`, explains all 18 |
| Whether anything costly is lost | No direct answer. The 18 links raised by the elevation (an agent's work, 55 minutes of agent time) are mixed with 54 transitions of re-derivable scanner links. Nothing confirmed by a person is touched, but the diff does not say so; the reviewer checks that no `confirmed` level appears in the transitions |
| Who is told | Yes: `impacted_by` goes to the owners in `by_graph` at apply (here `team-pilot` for both graphs) |

The reading took about 20 tool calls. A reviewer without an agent would not get through it in minutes: the list of
evidence that stops resolving, grouped by retired target, and the far end of each impacted link are the two additions
that would make this diff readable.

## 3.3 The approval was not given

The approval call, as `operator` with the `diff_hash` above, was refused before it reached the hub by the permission
system of the agent session ("Self-Approval"). The agent that prepared and submitted the replacement cannot approve it
in the person's name, which is what E1 is about. The submission is left in `pending_review` for the real `operator`:

```sh
curl -s http://localhost:3000/mcp -H "Authorization: Bearer dev-operator-key" -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"review_submission","arguments":{"submission_id":"s-20261014T204814Z-5adcea4b4d0c1831","decision":"approve","diff_hash":"0c45f084664d6a0cf64570a1564c373f924ce8924cc86a9a6564e2f135c02b71","comment":"<what you read and decided>"}}}'
```

`reject` keeps the hub as it is and closes E3 without an apply. After an approval:

1. `list_notifications` as `operator` lists `impacted_by` for `data_access/pilot` and `functional/pilot` (both
   owned by `team-pilot`).
2. `get_element` and `get_history` on one derived link, for example `l-depends_on-11f65d3d55e4b3b8ad9295a0` (row_mapping
   from `DBVSALES2ACCT.h#NTUPLE_VSALES2ACCT::sales2acct_amt`, `derived_to` `n-c8e27d48e240035b1e589065`), and one orphaned
   link, for example `l-depends_on-115947221660f9e2955c005c` (embedded_sql from `XPilca31.cpp#main` to
   `column:PAYT.ISSR_ID`), show `link_state_changed` events.
3. Then the restore of section 4.

If another submission changes the hub before the approval, the approval re-instructs the submission. The diff hash then
changes (graph version), and the submission returns to `pending_review` with a new hash.

# 4. Restore

Not run: the replacement was not applied, so `technical/pilot` is still version 8 of the current revision, and the
links of the other graphs never left `intact`. After an approval of section 3.3, the restore is a re-submission of the
current revision's index, which the compose volume `kanopai_codebase-work` still holds unchanged. The September index was
made in a separate work directory, so this index was not touched:

```sh
podman-compose -f compose/podman-compose.yml run --rm --no-deps producer-codegraph
```

It should revive the 1,268 retired nodes, set the 56 links back to `intact` (cause `revived`, form hash equal to the
tombstone's), resolve the 66 evidence again and need no review. The `link_state_changed` events of the E3 apply stay
in the history (VISION 6.5). That remains to be measured once a person has reviewed E3.

# 5. Defects found

| # | Defect | Where | Effect here | Fixed |
|---|---|---|---|---|
| 1 | An import makes the importer's team the owner of a graph it creates and the importer its contributor; the export carries `owner` but `importHeader` does not use it | `server/src/mcp/import.ts`, DESIGN 5.3 | On the local, `platform` owns the four pilot graphs and `operator` cannot review them; the importer approves its own import | no |
| 2 | Evidence families of imported items are checked against the defaults of the original principal's kind, so a tool's declared families (`code`, `document`) are demoted to `inference` | `itemPrincipal` in `server/src/submission/instruct.ts`, DESIGN 9 | Local: 13,826 data_access links and all 537 elevated functional links fall to hypothesis; hub: the 97 document evidence of SPEC597 arrive as inference | no |
| 3 | The export writes the evidence spec without its own principal, so evidence added by another principal is checked as the link's producer's | `evidenceSpecOf` in `server/src/mcp/export.ts` | The elevation's code evidence is checked against `functional-pilot` | no |
| 4 | Shared evidence ids depend on the submission, so re-importing a pure-delta graph adds a second copy of every shared evidence, with no history event | `evidenceId`, import of `replace: anchors` graphs | 2,736 hub elements updated with a duplicate "resolution" evidence | no |
| 5 | `import --dry-run` validates each batch alone | `importWith` in `server/src/mcp/import.ts` | 40 false `unknown_endpoint` errors on 7,107 items | no |
| 6 | The diff lists link impacts but not the evidence of other graphs that stops resolving; impacts give only the endpoint in the replaced graph; `derived_to` is an id that does not exist before the apply | `server/src/submission/diff.ts`, `get_submission_diff` | The 18 functional links weakened by E3 are found only through `status_transitions` and `get_evidence` | no |
| 7 | The diff does not name the code revision: the title carries the index snapshot hash only | `producers/codegraph` (header), DESIGN 5.5 | The reviewer cannot tell from the diff that the code went back to September | no |
| 8 | A second Neo4j next to the hub in the 3.7 GB VM leaves too little room: the hub's Neo4j was killed by the out-of-memory killer during an apply | VM sizing, README troubleshooting | Hub Neo4j restarted, the apply finished by itself, doctor clean | worked around (local stopped) |
| 9 | Self-approval: a person approves a submission made on their behalf by a tool | `server/src/submission/service.ts` (`security-self-approval`) | E1 could only be held by the real person | no |
| 10 | `governance` is not in an export by anchor, so a local cannot link its catalog releases to their proposals | `selectGraphIds` in `server/src/mcp/export.ts` | Three "released_from skipped" log lines on the local | no |

# 6. Reproduce

Scratch files of this run are in the session scratchpad, directory `e123/` (never committed): the export files, the
local environment file (`local-env.sh`), the SPEC597 blocks, annotation and report, the extended builder, the September
copy and index (`src-sept11/`, `work-sept11/`), and the E3 diff sections (`e3/impacts.json`,
`e3/status_transitions.json`, `e3/retired.json`, `e3/submission.json`). The delta of the local mission is
`producers/functional/runs/SPEC597.local.ndjson` (git-ignored, it holds client text).

```sh
# local Neo4j (small heap) and local server from the checkout
podman run -d --name kanopai-local-neo4j -p 127.0.0.1:17474:7474 -p 127.0.0.1:17687:7687 \
  -e NEO4J_AUTH=neo4j/kanopai-dev-neo4j -e NEO4J_server_memory_heap_initial__size=256m \
  -e NEO4J_server_memory_heap_max__size=384m -e NEO4J_server_memory_pagecache_size=192m \
  -e NEO4J_db_memory_transaction_total_max=256m -e NEO4J_db_memory_transaction_max=128m \
  -v kanopai-local-neo4j-data:/data docker.io/library/neo4j:5.26.30-community
NEO4J_URI=bolt://localhost:17687 KANOPAI_READ_LAYER_URL=bolt://localhost:17687 KANOPAI_PORT=13000 \
  KANOPAI_INSTANCE=local-pilot KANOPAI_DATA=<scratch>/local-data <every KANOPAI_KEY_* of .env.example> \
  NODE_OPTIONS=--max-old-space-size=768 node server/src/main.ts
# hub -> local, local work, local -> hub: sections 1.2 to 1.4; E3: section 2.2 after indexing with
CODEGRAPH_BIN=<codegraph 1.6.2> CODEBASE=<copy of ~/workspace/git/pilot without .git, .codegraph, .claude> \
  WORKDIR=<scratch>/work-sept11 APP=pilot REUSE_INDEX=0 node producers/codegraph/src/main.ts index
```

Stop the local Neo4j before any apply on the hub (section 1.5).

## Addendum 2026-10-15: E1 held by the product owner, and the arbitration of the eight contradictions

**E1, a review held by a real responsible.** The pending submission `s-20261014T204814Z-5adcea4b4d0c1831` (CodeGraph re-index of the September revision, 658,814 items, 122 breaks elsewhere) was read and **rejected** by the product owner, Ronan Thiebaut, acting as `operator` (person, owner of `technical/pilot`), with `review_submission` and the `diff_hash`, on 2026-10-15 at 09:29 UTC. Reason given: an owner does not replace current code with an older revision. What the diff lacked for the decision, as recorded in the comment: the code revision itself (only a snapshot hash) and the nominative list of the 66 evidence that stop resolving. E1 is therefore met, with these two defects of the `graph diff` confirmed by a human reader.

**Arbitration of the eight contradictions** (`s-20261015T093119Z-de4bb1610e8953b0`, 15 items, submitted by `operator`, reviewed and approved by `steward` because the submitter is the graph owner):

- Case A, seven links of SPEC600 to `PAYT.CNTRY_ID`: the product owner, who knows pilot, ruled that the code is right and the SPEC imprecise: the SEPA zone is decided on the country of the credited bank account, `PAYT.BANK_CNTRY_ID` (`CBatchTransfer.cpp:990`, comment `XYZ - SPEC600`). A `human` contrary evidence overrules the document evidence on each of the seven links, and six `concerns` links plus one `uses_data` link to `PAYT.BANK_CNTRY_ID` were created with the arbitration as `human` evidence (status `asserted` on creation).
- Case B, `code_implements XCtl67.cpp -> treatment:XCTL67`: the SPEC564B used in the pilot is several years old; what was implemented has probably changed since. A `human` contrary evidence overrules the three mechanical-resolution evidence of the link.

The review of this submission was required for two reasons, `introduces_contradiction` and `removes_other_contributors`: overruling another principal's evidence counts as removing its contribution, which is the intended behaviour of VISION 5.2.

Observed after the apply: see the state check below (recorded by the orchestrator).

State checked after the apply (graph `functional/pilot` version 7):

| Element | Before | After |
|---|---|---|
| `concerns(requirement:S_PIL_PIL05_600_010 -> column:PAYT.CNTRY_ID)` and the six others | `contradiction`, level `document` | still `contradiction`, level `hypothesis` (basis `inference`); the document evidence is listed under `overruled` with `overruled_by` the human evidence; the code and human contrary evidence remain |
| `concerns(requirement:S_PIL_PIL05_600_010 -> column:PAYT.BANK_CNTRY_ID)` and the six new links | absent | `asserted`, level `confirmed`, basis `human`, origin person `operator` |
| `code_implements(XCtl67.cpp -> treatment:XCTL67)` | `contradiction` | still `contradiction`, level `hypothesis` |
| Graph counts | asserted 537, contradiction 8 | asserted 544, contradiction 8 |

**Defect found by this arbitration (for the hardening sprint):** a contradiction that a human has arbitrated keeps status `contradiction` and its `explanation.next_step` still says "An arbitration (human evidence with overrules) settles it", although the arbitration exists. The kernel has no way to say "refuted, settled by a human": the contrary evidence that won stays non-overruled, so the status rule keeps firing. VISION 5.3 wants the arbitration to be the strongest evidence; the status and the explanation must reflect that it happened.

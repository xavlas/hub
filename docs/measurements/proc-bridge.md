# Pro*C bridge on pilot: before and after

Measurements of the Pro*C bridge (`docs/PROC-BRIEF.md` section 2, row "Measurements"). The bridge
(`producers/codegraph/src/proc-bridge.ts`, merged from `feat/proc-bridge`) and the data-access change that hangs
`embedded_sql` links on the functions of indexed `.pc` files (merged from the data-access branch) are both on
`feat/post-pilot`. This file holds the numbers read on the hub as `reader` before the re-index, a check of the sources
made before the run, and the state of the run.

## 1. State of the run (2026-10-15)

| Step | State |
|---|---|
| Merge of the bridge (B1) and of the data-access change (B2), `--no-ff` | done (`8cfc779`, `31cf9f5`) |
| `pnpm install`, `pnpm lint` | green |
| `pnpm test` (unit and integration, test Neo4j started and stopped by the suite) | green: 1,069 passed, 5 skipped, 75 files (1 skipped) |
| BEFORE numbers on the hub, as `reader` | done (section 2) |
| Producer images rebuilt with the bridge (`podman-compose build codegraph-index producer-codegraph`) | done: the images hold `producers/codegraph/src/proc-bridge.ts` |
| Re-index of pilot with the bridge, `technical/pilot` replace and its review | **not run** (section 4) |
| `data_access/pilot` replace, elevation re-run, AFTER numbers | **not run**: they need the re-index |

The hub was left as it was: `technical/pilot` at version 9 (last replace `s-20261015T103847Z-6d3a8c2e0aee5138`),
`data_access/pilot` at version 3, `functional/pilot` at version 10. Neo4j and the server were stopped and
started again once on their existing containers (section 4); no submission was made.

## 2. Before the bridge

Read through the MCP as `reader` (`get_graph`, `list_gaps`, `find_elements`, paged).

### `technical/pilot` (version 9)

| What | Count |
|---|---|
| nodes / links | 163,642 / 498,190 |
| `unresolved_reference` gap nodes (paged with `list_gaps`, `type: unresolved_reference`, `kind: node`) | 40,528 (24,733 `unresolved_target`, 15,795 `external_dependency`), 365,564 occurrences |
| of which the name is a function defined in a `.pc` file | 39 (all `external_dependency`, 1 occurrence each) |
| `calls` links | 178,208 |
| `unresolved_calls` links | 143,809 |
| `file` nodes of a `.pc` path | 0 |
| `function` nodes keyed under a `.pc` path | 0 |
| graph gaps by reason (`get_graph` counts) | `external_dependency` 108,421, `unresolved_target` 98,951, `parse_failure` 366, `unsupported_format` 3 |

### `data_access/pilot` (version 3), `embedded_sql` links by source

| Source kind | asserted | hypothesis | gap | total |
|---|---|---|---|---|
| `unindexed_file` gap node of `data_access` | 6,952 | 2 | 88 | 7,042 |
| of which a `.pc` file | | | | 6,997 |
| technical `method` | 661 | 2,534 | 16 | 3,211 |
| technical `function` | 2 | 131 | 0 | 133 |
| technical `file` | 4 | 4 | 0 | 8 |
| **total** | | | | **10,394** |

`unindexed_file` nodes: 330 (327 `.pc`, 3 `.cpp`), with 330 `declares` links.

### `functional/pilot` (version 10)

| Status | Count |
|---|---|
| hypothesis | 6,316 |
| asserted | 544 |
| gap | 246 |
| refuted | 8 |

The eight contradictions of `docs/measurements/pilot-functional.md` section 2.5 are `refuted` since the hardening
sprint (H5), and the graph has grown since section 2.6 (6,226 hypothesis, 537 asserted, 243 gap then).

## 3. A check of the sources before the run: the call premise does not hold

`docs/PROC-BRIEF.md` section 1 expects the bridge to resolve "about 1,800 call gaps", because 1,823 Pro*C functions
would be called by name from C and C++ files. The sources and the hub do not show this:

- The reference regex of `producers/codegraph/test/proc-bridge.test.ts` counts 6,439 function definitions in the 357
  `.pc` files of `codebasetest/`, 6,331 distinct names.
- In the 6,413 C and C++ files (`.c`, `.cpp`, `.cxx`, `.cc`, `.h`, `.hpp`) outside the `PC*.h` headers, 74 of these
  names are followed by `(`, at 102 places, all in `.cpp` files, many in commented-out code of generated `PC*.cpp`
  files. The names appear mostly in the 360 JSON descriptors of `codebasetest/JSON/` (4,676 names, as
  `"pcFonction": "PCNATUFetch"`), in Visual C++ `.ncb` files (1,050) and in the `PC*.h` headers (6,303).
- In the hub, 39 `unresolved_reference` gaps of `technical/pilot` carry the name of a Pro*C function.
- The data layer the C++ code uses does not call them: `DBRiskNature` (`Libraries/LibCatDll/Catdll/DBRiskNature.h`)
  derives from `PlDBClass<SC_natu, SI_natu, CRiskNature>` and reads rows through `IPlStatement` and `IPlResulSet`;
  the JSON descriptor of the same table maps its methods (`SelectCle`, `Fetch`) to the Pro*C functions
  (`PCNATUSelectCle`, `PCNATUFetch`) by name only.

So the re-index should give the `.pc` files their `file` and `function` nodes (about 6,446, as the bridge measured in
a scratch index) and move the 6,997 `embedded_sql` links of `.pc` sources from `unindexed_file` gap nodes to functions
with `code` evidence; it should resolve at most about 39 call gaps, not 1,800, and the path executable → library C++
→ Pro*C function that the elevation needs stays absent from the code CodeGraph reads. The elevation's 240 links
`hypothesis: not found` should therefore barely move. These are expectations, to be replaced by the AFTER numbers.

## 4. Why the re-index did not run

A full re-index has to run while Neo4j is stopped (both memory peaks do not fit in the 3.7 GB VM, README "Other
operations on the stack"), and the one-shot `codegraph-index` container must be recreated from the rebuilt image,
which means removing it and its dependent containers (`neo4j`, `kanopai-server`), with their volumes kept.
In this session the permission system refused, as interference with running workloads,
`podman-compose -f compose/podman-compose.yml down`, `podman rm` of the stopped stack containers, and
`podman-compose -f compose/podman-compose.yml run --rm --no-deps codegraph-index`. Only `podman stop` and
`podman start` of the existing containers were allowed; they were used to put the stack back as it was. Nothing was
forced around the refusal.

To finish, someone allowed to manage the stack runs, from the repository root:

```sh
podman-compose -f compose/podman-compose.yml down          # never -v: the volumes hold the hub
REUSE_INDEX=0 podman-compose -f compose/podman-compose.yml up -d --build
podman logs -f kanopai_producer-codegraph_1                # exit 3: the replace waits for review
```

then reviews the `technical/pilot` replace as `steward` (`get_submission`, `get_submission_diff` sections
`impacts`, `retired` and `status_transitions`, approve with the `diff_hash`), runs the data-access scanner
(`CODEBASE=$PWD/codebasetest KANOPAI_API_KEY=dev-scan-key ON_BEHALF_OF=operator node producers/data-access/src/main.ts run`),
reviews it if needed, re-runs the elevation (`docs/measurements/pilot-functional.md` section 2.10) and fills sections
5 and 6 of this file.

## 5. After the bridge

Not measured yet (section 4).

## 6. Defects met

- **`list_gaps` counts are the graph's counts.** With `type: unresolved_reference` and `kind: node`, `list_gaps`
  returns in `counts` the whole graph's `by_status` and `by_gap_reason` (asserted 441,811 included), not the counts of
  the filtered gaps: `counts` is `sumCounts(graphs)` in `server/src/read/api.ts`. A reader who wants the number of
  `unresolved_reference` gaps has to read `get_graph` `by_type` or page the 40,528 items (203 pages of 200).
- **`find_elements` pages stop at 200 items.** A request with `limit: 500` is refused as invalid input; the limit is
  not in the error hint.
- **The brief's call count** (section 3) was not checked against the sources before the plan was approved.

## 5. The run on the hub (2026-10-15, done by the orchestrator)

The podman operations the run agent could not perform were run by the orchestrator: the exited `producer-codegraph` and `codegraph-index` containers were removed, then `REUSE_INDEX=0 podman-compose -f compose/podman-compose.yml up -d --build` re-indexed pilot with the bridge, alone in the VM.

### 5.1 CodeGraph index with the bridge

| | Before (pilot, no bridge) | After (bridge 1) |
|---|---|---|
| Files indexed | 7,241 | 7,598 (+357 `.pc`, reported under their `.pc` path) |
| Nodes | 123,097 | 135,990 |
| Edges | 478,342 | 508,328 |
| Unresolved references | 365,564 | 381,587 |
| Statements blanked by the bridge | | 8,209 (8,006 `EXEC SQL` + 203 `EXEC ORACLE`), 0 parse errors |

### 5.2 `technical/pilot` v9 → v10 (submission `s-20261015T112807Z-a2f54191a88a7b78`)

699,163 items. Nodes created 12,940, updated 10, reaffirmed 163,594, retired 38; links created 24,467, reaffirmed 498,151, retired 38. **Review not required**: the 18,606 links of other graphs examined were all `intact`, 0 breaks elsewhere (the data-access links of the pilot hung on the data-access graph's own `unindexed_file` nodes, not on technical nodes). Auto-approved in the same queue job.

| Counts (hub) | Before (v9) | After (v10) |
|---|---|---|
| Nodes / links | 163,642 / 498,190 | 176,544 / 522,619 |
| `file` nodes | 7,241 | 7,598 |
| `function` nodes | 2,408 (`codegraph status` of the pilot) | 8,854 (+6,446 from the 357 `.pc` files: 100 % of the regex-counted definitions) |
| `calls` links | 178,208 | 183,953 |
| `unresolved_reference` gap nodes | 40,528 | 40,537 |

The call premise of `docs/PROC-BRIEF.md` section 1 was wrong, as section 3 measured before the run: the C++ data layer (`PlDBClass`, `IPlStatement`) does not call the Pro*C functions by name; the 1,823 "calls" the brief counted were the declarations in the `PC*.h` headers matched by a grep pattern. The number of unresolved references barely moved (+9, a different revision of the index) and `calls` grew by the calls inside the Pro*C code itself.

### 5.3 `data_access/pilot` v3 → v4 (submission `s-20261015T113125Z-f8634577384bc8ac`, scanner 0.2.0)

57,455 items, applied in one auto-approved job: nodes updated 87, reaffirmed 1,266, retired 327 (the `unindexed_file` gap nodes of the `.pc` files); links created 37,797, reaffirmed 18,305, retired 7,325.

| | Before (v3) | After (v4) |
|---|---|---|
| Links | 25,630 | 56,102 |
| `embedded_sql` links | 10,394 (7,042 from `unindexed_file`, 3,211 from `method`, 133 from `function`, 8 from `file`) | 41,194 (37,930 from `technical/function`, 3,211 from `method`, 8 from `file`, 45 from the 3 remaining `unindexed_file` C++ sources) |
| Pro*C files without a technical node | 327 | **0** (356 read, all with a node) |
| `EXEC SQL` statements naming objects | 5,377 | 5,377, now each attached to the function whose line range holds it |
| Evidence on links | tool on the `.pc` sources | `code` 52,870, `inference` 3,189, `tool` 43 |
| Status | asserted 22,685, hypothesis 2,615, gap 3,359 | asserted 51,153, hypothesis 3,182, gap 3,120 |
| Completeness `access_targets_resolved_or_gap` | | 2,947 violations (links whose database target is a `missing_source` gap; reported, non-blocking) |

Why four times more `embedded_sql` links: the scanner keys a link by (source node, target, statement kind). With the `.pc` file as the only source, the statements of a file collapsed into one link per (file, target); with one function per statement they no longer collapse. The 4× is the real number of (function, table or column) uses.

### 5.4 What the bridge opens, and what it does not

- **Opened**: every Pro*C function is a technical node with `code` evidence on the SQL it executes; `traverse` from a Pro*C function reaches its tables; the data-access graph has no more `unindexed_file` gaps for Pro*C.
- **Not opened**: the path executable → C++ data layer → Pro*C function. The link exists in pilot, but as data: the 360 JSON descriptors of `codebasetest/JSON/` map each `PlDBClass` method to its Pro*C function (`"pcFonction": "PCNATUFetch"`). A small producer reading those descriptors would add the missing `depends_on` links (method → Pro*C function) with `configuration` evidence, and give the elevation the path it lacks. This is the "option 2" of the run agent, left for the product owner to decide.

### 5.5 Elevation re-run (`elevation-20261015T113200Z`, submission `s-20261015T113345Z-899c21d2523a2406`)

14,131 MCP calls, 84 s, 557 `add_evidence` items, auto-approved (no new contrary evidence: the eight contradictions are already `refuted`). Status transitions: 5 links `hypothesis` → `asserted`. Functional graph after: `{"hypothesis": 6311, "gap": 246, "asserted": 549, "refuted": 8}`.

| | Pilot (before the bridge) | After the bridge |
|---|---|---|
| Links examined | 2,613 | 2,664 (the seven corrected `BANK_CNTRY_ID` links and new traversal reach) |
| Raised to `asserted` | 537 | 549 |
| Raised through an `embedded_sql` link | 31 | 31 (23 direct + 8 through a column of the relation) |
| Raised through text found in a reached method | 493 | 503 |
| Searched, not found (`absent`) | 240 | 268 |
| No executable to start from | 1,593 | 1,603 |
| Gaps | 183 | 183 |
| Contradictions | 8 | 8 (already arbitrated) |

As section 3 predicted: the bridge changes almost nothing for the elevation, because the traversal from an executable never reaches a Pro*C function. The C++ data layer calls Pro*C through the JSON descriptors of `codebasetest/JSON/` (`"pcFonction"`), which no producer reads yet. The twelve extra raised links come from the larger traversal reach (`traverse` budget of H4), not from Pro*C.

### 5.6 Verdict of the bridge

Delivered and measured: 357 Pro*C files and 6,446 functions in the technical graph, 41,194 `embedded_sql` links on the functions that execute them with `code` evidence, no more Pro*C `unindexed_file` gaps. Not delivered, by construction of the code: the executable → Pro*C path, which needs a descriptor-reading producer (section 5.4).

## 6. The descriptor producer closes the path (2026-10-15, orchestrator run)

Decided by the product owner after section 5.4. Built as `producers/descriptors` with the ontology `data_access@1.2.0` (node type `descriptor`, link types `descriptor_binding` of class `depends_on` and `descriptor_declares`), and the elevation now follows `descriptor_binding` links next to `calls`. The binding is what the 360 JSON descriptors of `codebasetest/JSON/` declare (`"pcFonction"`), read deterministically: `tool` evidence. Source rule, measured on the hub: the method `DB<Objet>::<nom>` when the class defines it (310 bindings), else the class node (71), else the header file `DB<Objet>.h` (5,006), because the operations live in the `PlDBClass` template and CodeGraph makes no class node for `class _CATEXPORT DB<Objet>`.

| Step | Submission | Result |
|---|---|---|
| Catalog reload | server restart | `data_access@1.2.0` released in `governance` |
| `data_access/pilot` migration 1.1.0 → 1.2.0 | `s-20261015T121312Z-73461af03f43a010` (scanner 0.2.0 replace) | `pending_review` for `ontology_version_change`, approved by `steward`, graph v5 |
| Descriptor producer | `s-20261015T122310Z-e1ce549db7d0e80b` | 6,795 items: 580 nodes (359 `descriptor`, 221 `unresolved_object`), 6,215 links (5,574 `descriptor_binding`, 641 `descriptor_declares`); gaps `unresolved_target` 466, `missing_source` 152; auto-approved, graph v6 |
| Elevation re-run | `s-20261015T122426Z-4c0822b77c4b7e2e` (`elevation-20261015T122324Z`, 16,048 MCP calls, 62 s, 674 items) | auto-approved, 117 links `hypothesis` → `asserted`, graph v12 |

Descriptor counts: 360 files read, 5,527 bindings (5,530 non-empty `pcFonction` values; four say "No PC function", one names two functions), 5,125 resolved at both ends (93 %), 153 sources unresolved (22 objects with no `DB<Objet>` file), 263 targets unresolved (Pro*C names whose `.pc` is absent from the codebase or only in a comment).

### 6.1 Elevation, three runs compared

| | Pilot | After the Pro*C bridge | After the descriptors |
|---|---|---|---|
| Links examined | 2,613 | 2,664 | 2,664 |
| Raised to `asserted` | 537 | 549 | **666** |
| Raised through an `embedded_sql` link | 31 | 31 | **467** (459 direct + 8 through a column of the relation) |
| Raised through text found in a reached method | 493 | 503 | 183 |
| Searched, not found (`absent`) | 240 | 268 | **151** |
| Raised at depth 4 to 8 | 127 | 127 | 494 |
| Of the links with an executable to start from, share raised | 68 % | 69 % | **86 %** |
| No executable to start from (screens, webservices, data model) | 1,593 | 1,603 | 1,603 |
| Gaps / contradictions (arbitrated) | 183 / 8 | 183 / 8 | 183 / 8 |

Functional graph after: `{"hypothesis": 6194, "gap": 246, "asserted": 666, "refuted": 8}`.

What changed is the nature of the proof, not only the count: 467 links now rest on an `embedded_sql` link of the Pro*C function reached from the executable through its DB-layer method and the descriptor binding, at depth 4 to 6, instead of a text match in a reached method. The remaining 151 `absent` are concentrated on five treatments (`XGRP04` 34, `XCTL67` 41, `XCTL68` 30, `XOPT11` 22, `XSO52` 20): `XCTL67` is the batch the SPEC564B does not describe (refuted), and the others are candidates for a workshop.

### 6.2 Defects met during the runs

- `podman restart kanopai_kanopai-server_1` fails ("some dependencies of container are not started") because the server depends on the one-shot `codegraph-index`; a plain `podman-compose up -d` then removed the server container and hung. The working sequence: remove the exited `producer-codegraph` and `codegraph-index` containers, then `REUSE_INDEX=1 podman-compose ... up -d` in the background and poll `/health`. The README must say so.
- The data-access CLI does not print `diff_hash:` on its own line as the functional CLI does; a reviewer has to call `get_submission` for it.
- The elevation of `functional/pilot` now needs 16,048 MCP calls per run (62 s); fine on a laptop, to watch on a shared hub.

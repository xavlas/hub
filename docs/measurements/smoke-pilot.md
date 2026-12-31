# Smoke test on pilot

Written by `pnpm smoke` (producers/codegraph/src/smoke.ts, DESIGN.md 12.4) on 2026-10-14T10:07:01.782Z against http://localhost:3000/mcp and bolt://localhost:7687. Result: **passed**.

## Checks

| # | Check | Result | Detail |
|---|---|---|---|
| 1 | connect to the MCP | ok | principal reader (tool) |
| 2 | 1. an applied submission of technical/pilot | ok | s-20261014T072329Z-2974 applied at 2026-10-14T07:34:25.654Z |
| 3 | 2. catalog and contract | ok | ontologies anchors, governance, technical; 10 relation classes |
| 4 | 3. find_anchors and the anchor neighbourhood of application:pilot | ok | find_anchors: application:pilot; graphs in scope technical/pilot; 1 links on the first page |
| 5 | 4. graph counts | ok | 163642 nodes, 498190 links; gaps {"parse_failure":366,"unsupported_format":3,"unresolved_target":98951,"external_dependency":108421} |
| 6 | 5. methods are asserted on tool evidence | ok | 5 methods asserted, level basis tool (e.g. method:Libraries/LibCatDll/Catdll/CAudit.cpp#CAudit::GetOper_id) |
| 7 | 6. traverse depends_on from the most dependent method | ok | method:Executables_client/WSo01/Wso01/SoTypeListDlg.cpp#CSoTypeListDlg::OnBtnCreateSO (397 DEPENDS_ON): 250 nodes, 250 links, truncated true |
| 8 | 7. unresolved_target gaps | ok | 20 gaps on the first page; counts {"parse_failure":366,"unsupported_format":3,"unresolved_target":98951,"external_dependency":108421} |
| 9 | 8. evidence of the method | ok | tool evidence e-74f21a56059d534cc2029666; locator {"file_path":"Executables_client/WSo01/Wso01/SoTypeListDlg.cpp","start_line":454,"end_line":1384} |
| 10 | 9. history of the method | ok | 1 entries, first created by codegraph-pilot |
| 11 | 10. completeness | ok | symbols_are_contained 0, files_have_language 0, references_resolved_or_gap 54 |
| 12 | 11. validate_delta refuses an unknown type | ok | unknown_type: Known node types: file, module, class, struct, interface, trait, protocol, function, method, property, field, variable, ... (25). If none fits, propose an enrichment or a new ontology (propose). (with KANOPAI_SMOKE_WRITER_KEY: the read key is FORBIDDEN) |
| 13 | 12. re-submission of the same index | ok | s-20261014T100545Z-5a6036d67f6a736d applied in 79.0 s, 163642 nodes reaffirmed; link states elsewhere {"examined":0,"intact":0,"derived":0,"orphaned":0} |
| 14 | 13. read layer counts the nodes and links | ok | 163642 active nodes in technical/pilot as kanopai_reader; active links by confidence {"asserted":485910,"hypothesis":12280} |

## Durations of the first applied submission

| Phase | Duration |
|---|---|
| CodeGraph index (producer run facts) | 111.1 s |
| Upload (open to close) | 25.8 s |
| Instruction (close to instructed) | 37.4 s |
| Apply (instructed to applied) | 592.8 s |
| Re-submission of the same index (step 12, end to end) | 79.0 s |

## Applied submissions of technical/pilot

| Submission | Graph version | Items | Upload | Instruction | Apply |
|---|---|---|---|---|---|
| `s-20261014T072329Z-2974` | 1 | 661832 | 25.8 s | 37.4 s | 592.8 s |
| `s-20261014T074325Z-c59c` | 2 | 661832 | 32.3 s | 108.7 s | 3.6 s |
| `s-20261014T074847Z-85df` | 3 | 661832 | 30.9 s | 144.8 s | 4.2 s |
| `s-20261014T075228Z-d286` | 4 | 661832 | 34.9 s | 92.0 s | 2.7 s |
| `s-20261014T075526Z-0b34` | 5 | 661832 | 23.9 s | 66.4 s | 4.4 s |
| `s-20261014T100414Z-4aa99b11088c07d0` | 6 | 661832 | 16.0 s | 50.5 s | 2.2 s |
| `s-20261014T100545Z-5a6036d67f6a736d` | 7 | 661832 | 15.4 s | 54.0 s | 2.9 s |

## Counts of the first applied submission

- Submission `s-20261014T072329Z-2974`, 661832 items, graph version 1.
- Nodes: {"created":163642,"updated":0,"unchanged":0,"reaffirmed":0,"revived":0,"retired":0}.
- Links: {"created":498190,"updated":0,"unchanged":0,"reaffirmed":0,"revived":0,"retired":0}.
- Evidence: {"created":2,"reresolved":0}.
- Gaps by reason: {"parse_failure":366,"unsupported_format":3,"unresolved_target":98951,"external_dependency":108421}.
- By class: {"depends_on":{"created":381563},"contains":{"created":116437},"implements":{"created":190}}.
- Atypical endpoints: 630; probable duplicates: 0.
- Completeness: symbols_are_contained 0, files_have_language 0, references_resolved_or_gap 54.
- Graph node count after the run: 163642.
- Active links by confidence (read layer): {"asserted":485910,"hypothesis":12280}; 12280 links at hypothesis.

Run evidence note: CodeGraph 1.6.2 index of pilot: 7241 files, 123097 nodes, 478342 edges, 365564 unresolved references; built by "codegraph index" in 111.1 s (2026-10-14T07:23:26.587Z). A deterministic read of the code (tree-sitter extraction and resolution).

## Re-submission of the same index (step 12)

- `podman-compose run --rm --no-deps producer-codegraph` exit code 0; submission `s-20261014T100545Z-5a6036d67f6a736d` applied, review mode auto.
- Nodes: {"created":0,"updated":0,"unchanged":0,"reaffirmed":163642,"revived":0,"retired":0}; links: {"created":0,"updated":0,"unchanged":0,"reaffirmed":498190,"revived":0,"retired":0}.
- link_states_elsewhere: {"examined":0,"intact":0,"derived":0,"orphaned":0}; breaks elsewhere: 0.

## Observations

Written by hand after the runs of 2026-10-14 (kept by `pnpm smoke` when it rewrites this file).

### What ran

- `podman-compose -f compose/podman-compose.yml up -d --build` on the podman machine (libkrun, 5 CPUs, 3.7 GB),
  podman 6.0.2, podman-compose 1.6.0, `neo4j:5.26.30-community`, CodeGraph 1.6.2 in the producer image, the dev keys
  of `compose/config`. Three `up` runs on the same volumes, then `pnpm smoke` with `KANOPAI_SMOKE_REINDEX=1`.
- CodeGraph on pilot: 7,241 files, 123,097 nodes, 478,342 edges, 365,564 unresolved references, index complete,
  coverage complete. A full `codegraph index -q` took 119.4 s and peaked at about 1.7 GB, alone in the VM.
- The producer submitted 661,832 items (163,642 nodes, 498,190 links) in 133 appends of 5,000 items, in 24 to 35 s.
  Every submission was auto-approved (no review reason) and applied; the producer exited 0 each time.

### Final verification run

- After the review fixes (head of `feat/mvp-kernel` at 10:03 UTC): `pnpm lint` clean, `pnpm test` 843 passed and
  1 skipped (the full-index test gated on `CODEGRAPH_TEST_DB`) in 62 s, then
  `REUSE_INDEX=1 podman-compose -f compose/podman-compose.yml up -d --build` on the volumes of the earlier runs.
- The build and the start of the four services took 51 s; the producer exited 0 at 10:05:26 UTC, 2 min 4 s after
  the command. `codegraph-index` ran four times (the podman-compose `--requires` restarts above), each time 0 paths copied
  and CodeGraph skipped by `REUSE_INDEX=1`.
- Its submission (graph version 6) appended 661,832 items in 133 chunks in 15.9 s, instructed in 50.5 s and applied in
  2.2 s. `pnpm smoke` with `KANOPAI_SMOKE_REINDEX=1` then passed all 14 checks in 85 s, its re-submission (version 7)
  taking 79.0 s end to end. The upload is about twice as fast as in the morning runs (15 s against 24 to 35 s).
- Counts unchanged: 163,642 nodes, 498,190 links, 485,910 asserted and 12,280 hypothesis links, 54
  `references_resolved_or_gap` violations, 630 atypical endpoints. Memory after the smoke test: Neo4j 1.57 GB, the
  server 849 MB (heap cap 768 MB).

### Timings

| Run | Upload | Instruction | Apply | Notes |
|---|---|---|---|---|
| First load (graph created, version 1) | 25.8 s | 37.4 s | 592.8 s | apply slowed by the VM stall described below |
| Re-submission of the same index (versions 2 to 5) | 24 to 35 s | 66 to 145 s | 2.7 to 4.4 s | every element reaffirmed |
| Final verification, after the review fixes (versions 6 and 7) | 15.4 to 16.0 s | 50.5 to 54.0 s | 2.2 to 2.9 s | every element reaffirmed |

- The first load's apply time is not representative. The fourth CodeGraph run of that `up` (see below) started with
  the producer at 07:23:28 UTC, next to Neo4j and the server's instruction, and stalled the VM until about 07:33
  (podman stopped answering). At 07:33:04 the apply was at
  offset 76,000 of the `CONTAINS` links, after the evidence and the 163,642 nodes; the remaining 422,000 links and the
  events took 81 s once the VM answered again. An undisturbed first apply should therefore take about two minutes; it
  was not re-measured, because the volumes were not deleted (`down -v`) to load the graph again from nothing.
- A re-submission instructs two to four times slower than the first load (66 to 145 s against 37.4 s): the first
  load takes the new-graph fast path, a re-submission looks up all 661,832 existing elements in batches of 5,000.
  The slowest (144.8 s) ran right after a restart of Neo4j, the fastest (66.4 s) on the fourth re-submission in a
  row. Its apply only writes the graph record (2.7 to 4.4 s).
- A restart with the volumes kept (`up -d`, no build) reached the producer 83 s after the command and the producer
  exited 0 4 min 36 s after it.
- Memory, sampled every minute with `podman stats`: Neo4j up to 1.7 GB, the server up to about 800 MB RSS during a
  re-instruction (heap cap 768 MB), the producer under 170 MB.

### Counts

- 163,642 nodes and 498,190 links (DESIGN.md 12.4 measured 163,387 nodes on an earlier index of the same code).
  By class: `depends_on` 381,563, `contains` 116,437, `implements` 190.
- Gaps by reason (nodes and links): `external_dependency` 108,421, `unresolved_target` 98,951, `parse_failure` 366,
  `unsupported_format` 3; 40,528 `unresolved_reference` gap nodes. Statuses: 441,811 asserted, 207,741 gap,
  12,280 hypothesis.
- 12,280 links at `hypothesis`, exactly the number DESIGN.md 8.5 predicts for the `run_weak` evidence (heuristic,
  fuzzy or below confidence 0.6); 485,910 links at `asserted`.
- `link_states_elsewhere` of the re-submission: nothing examined, since no other graph links to technical/pilot.

### Surprises

- **One `up` ran `codegraph-index` four times.** podman-compose 1.6.0 gives every container `--requires` on all its
  transitive dependencies, and `podman start` restarts an exited required container. The starts of `neo4j`,
  `kanopai-server` and `producer-codegraph` each re-ran a full index: the second and third next to Neo4j, the fourth
  at the same time as the producer, while it read the index. The second and third did no visible harm; the fourth
  caused the stall above, and CodeGraph's watchdog killed it after 60 s without a response. Fixed: the index command
  skips CodeGraph when rsync changed nothing since the last complete index (DESIGN.md 8.2 step 2, 10.1). The extra
  runs now cost 6 to 26 s of rsync and an index check each.
- **The killed run blocked every later index.** It left `codegraph.lock`, `rebuild.pid` and `writer.pid` in the
  work copy. CodeGraph tests them by the liveness of the recorded pid (20), which belongs to the PID namespace of the
  dead container; in the next container pid 20 was alive, so `codegraph index` failed at once ("Another index
  rebuild is already in progress") and the producer exited 4 on the half-rebuilt index. Fixed: the index command
  removes these files before it runs CodeGraph.
- `references_resolved_or_gap` reports 54 violations: `imports` links whose target is a file node that is itself a
  gap (headers CodeGraph could not parse, such as `Tab/Tab/CONST_actv.h`). The constraint measures; it does not block.
- 630 atypical endpoints, 509 of them `calls` from a method to a `type_alias`: C++ calls through typedef names.
- `traverse` from the method with the most outgoing `DEPENDS_ON` links (397) stops at the 500-element budget at
  depth 2 (`truncated: true`).
- The run evidence a method cites is the one of the first load: a reaffirmed element keeps its evidence, so the
  CodeGraph duration in the first table (111.1 s) is the one recorded with that evidence.

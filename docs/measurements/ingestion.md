# Ingestion measurement (pnpm test:scale)

Written by `server/test/scale/ingestion.stest.ts` (DESIGN.md 12.5) on 2026-10-14T07:12:50.433Z.

- Synthetic technical graph: 1994 files, 60 methods per file, one `contains` link per method and
  3 `calls` links per method (121634 nodes, 478560 links), all citing one shared `tool`
  evidence, the shape of a CodeGraph run.
- Submitted through `SubmissionService` in appends of 5000 items, in a child process started with
  `node --max-old-space-size=768` (the server's cap, DESIGN.md 5.12); auto-approved, so instruction and
  apply run in the same queue job; apply in transactions of 2000 rows.
- The second run re-submits the same index with `replace_scope: "graph"`: every element is reaffirmed, nothing is
  written but the graph record.
- Neo4j: `docker.io/library/neo4j:5.26.30-community` from the integration harness; Node v24.18.0. The child process
  completed in
  117 s.
- Heap peak: `process.memoryUsage().heapUsed` sampled every 100 ms in the child, garbage included; staying under
  the cap is what the run proves.

| Run | Status | Items | Append (s) | Instruction (s) | Apply (s) | Instruction (items/s) | Apply (items/s) | Heap peak (MB) |
|---|---|---|---|---|---|---|---|---|
| synthetic index | applied | 600194 | 3.6 | 10.4 | 66.4 | 57506 | 9034 | 446 |
| synthetic re-index | applied | 600194 | 2.9 | 31.9 | 1.4 | 18805 | 435554 | 457 |

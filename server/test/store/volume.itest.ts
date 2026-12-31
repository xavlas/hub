// Volume: synthetic technical elements (one node for three links, the pilot ratio) written in 2000-row
// applyBatch transactions, then streamed back. KANOPAI_TEST_STORE_VOLUME sets the element count (default 100,000;
// the acceptance measurement runs it with 600000).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LIMITS, type RelationClass } from "../../src/contract/index.ts";
import {
  applyBatch,
  countForeignLinks,
  type LinkRow,
  type NodeRow,
  recountGraph,
  runRead,
  type Store,
  saveSubmission,
  streamScopeIds,
  writeLinks,
  writeNodes,
} from "../../src/store/index.ts";
import { resetDb, testStore } from "../neo4j/harness.ts";
import { lid, minimalSubmission, nid } from "./fixtures.ts";

const TOTAL = Number(process.env.KANOPAI_TEST_STORE_VOLUME ?? 100_000);
const NODES = Math.round(TOTAL / 4);
const LINKS = TOTAL - NODES;
const G = "technical/volume";
const SID = "s-20261013T000000Z-0000";
const AT = "2026-10-13T00:00:00.000Z";
const BATCH = LIMITS.writeBatch;

function nodeKey(i: number): string {
  return `method:src/mod${i % 500}/file${i % 7000}.cpp#Class${i % 2300}::method${i}`;
}

function node(i: number): NodeRow {
  const key = nodeKey(i);
  const id = nid(G, key);
  return {
    id,
    anchor: false,
    props: {
      id,
      graph_id: G,
      natural_key: key,
      type: "method",
      ontology: "technical",
      ontology_version: "1.0.0",
      label: `Class${i % 2300}::method${i}`,
      confidence: "asserted",
      status: "asserted",
      support_family: "tool",
      contradicted: false,
      fragile: false,
      partial_floor: false,
      contrary_evidence: false,
      was_confirmed: false,
      declared_gap: false,
      evidence_ids: ["e-run", "e-tool"],
      origin_submission: SID,
      origin_principal: "codegraph-pilot",
      origin_team: "team-pilot",
      origin_tool: "codegraph",
      origin_tool_version: "1.6.2",
      origin_graph_version: 1,
      created_at: AT,
      updated_in_submission: SID,
      updated_by: "codegraph-pilot",
      updated_at: AT,
      retired: false,
      qualified_name: `Class${i % 2300}::method${i}`,
      file_path: `src/mod${i % 500}/file${i % 7000}.cpp`,
      language: "cpp",
      start_line: (i % 900) + 1,
      end_line: (i % 900) + 20,
      _content_hash: `c${i}`,
      _form_hash: `f${i % 2300}`,
    },
  };
}

function link(j: number): { cls: RelationClass; row: LinkRow } {
  const cls: RelationClass = j % 5 === 0 ? "contains" : "depends_on";
  const s = j % NODES;
  const t = (j * 7919 + 13) % NODES;
  const key = `${cls === "contains" ? "contains" : "calls"}(${s}->${t}#${j})`;
  const id = lid(G, cls, key);
  return {
    cls,
    row: {
      id,
      source_id: nid(G, nodeKey(s)),
      target_id: nid(G, nodeKey(t)),
      props: {
        id,
        graph_id: G,
        natural_key: key,
        link_type: cls === "contains" ? "contains" : "calls",
        ontology: "technical",
        ontology_version: "1.0.0",
        label: key,
        confidence: "asserted",
        status: "asserted",
        support_family: "tool",
        contradicted: false,
        partial_floor: false,
        contrary_evidence: false,
        was_confirmed: false,
        declared_gap: false,
        link_state: "intact",
        source_state: "intact",
        target_state: "intact",
        source_state_cause: "created",
        target_state_cause: "created",
        evidence_ids: ["e-run"],
        origin_submission: SID,
        origin_principal: "codegraph-pilot",
        origin_team: "team-pilot",
        origin_tool: "codegraph",
        origin_tool_version: "1.6.2",
        origin_graph_version: 1,
        created_at: AT,
        updated_in_submission: SID,
        updated_by: "codegraph-pilot",
        updated_at: AT,
        retired: false,
        line: (j % 900) + 1,
        confidence_score: 0.9,
        _content_hash: `l${j}`,
      },
    },
  };
}

let s: Store;
const timings: Record<string, number> = {};

beforeAll(async () => {
  s = await testStore();
  await resetDb(s);
  await saveSubmission(s, minimalSubmission({ id: SID, graph_id: G, status: "applying" }));
}, 900_000);

afterAll(async () => {
  const line = `[store volume] ${TOTAL} elements: ${JSON.stringify(timings)}`;
  console.log(line);
  // The reporter hides console output of passing files; the measurement is also kept in the ignored test tmp dir.
  const dir = join(import.meta.dirname, "../.tmp");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `store-volume-${TOTAL}.json`), `${JSON.stringify({ total: TOTAL, ...timings })}\n`);
  await s.close();
});

describe(`volume: ${TOTAL} synthetic elements`, () => {
  it("writes nodes then links in 2000-row applyBatch transactions", async () => {
    const t0 = performance.now();
    for (let i = 0; i < NODES; i += BATCH) {
      const rows: NodeRow[] = [];
      for (let k = i; k < Math.min(i + BATCH, NODES); k++) rows.push(node(k));
      await applyBatch(s, { submissionId: SID, step: "nodes", offset: i + rows.length }, (tx) => writeNodes(tx, rows));
    }
    const t1 = performance.now();
    for (let j = 0; j < LINKS; j += BATCH) {
      const byClass = new Map<RelationClass, LinkRow[]>();
      for (let k = j; k < Math.min(j + BATCH, LINKS); k++) {
        const { cls, row } = link(k);
        const list = byClass.get(cls) ?? [];
        list.push(row);
        byClass.set(cls, list);
      }
      const n = Math.min(BATCH, LINKS - j);
      await applyBatch(s, { submissionId: SID, step: "links", offset: j + n }, async (tx) => {
        for (const [cls, rows] of byClass) await writeLinks(tx, cls, rows);
      });
    }
    const t2 = performance.now();
    timings.nodes_s = Math.round((t1 - t0) / 100) / 10;
    timings.links_s = Math.round((t2 - t1) / 100) / 10;
    timings.write_s = Math.round((t2 - t0) / 100) / 10;
    timings.nodes_per_s = Math.round(NODES / ((t1 - t0) / 1000));
    timings.links_per_s = Math.round(LINKS / ((t2 - t1) / 1000));
    expect(t2 - t0).toBeLessThan(10 * 60 * 1000);
    const progress = await runRead(
      s,
      "kernel",
      "MATCH (x:Submission {id: $id}) RETURN x.apply_step AS step, x.apply_offset AS offset",
      {
        id: SID,
      },
    );
    expect(progress).toEqual([{ step: "links", offset: LINKS }]);
  }, 1_200_000);

  it("recounts the graph through the scope indexes", async () => {
    const t0 = performance.now();
    const counts = await recountGraph(s, G);
    timings.recount_s = Math.round((performance.now() - t0) / 100) / 10;
    expect(counts.nodes).toBe(NODES);
    expect(counts.links).toBe(LINKS);
    expect((counts.by_class.depends_on ?? 0) + (counts.by_class.contains ?? 0)).toBe(LINKS);
    expect(await countForeignLinks(s, G)).toBe(0);
  }, 600_000);

  it("streams every scope id with the driver's flow control, in bounded memory", async () => {
    const iterator = streamScopeIds(s, G, "graph", ["application:volume"])[Symbol.asyncIterator]();
    for (let k = 0; k < 10; k++) await iterator.next();
    // The consumer is paused: with flow control the query is still running on the server, holding no more than a
    // fetch batch on the client; a driver that buffered the whole result would have finished it.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const running = await runRead(
      s,
      "kernel",
      "SHOW TRANSACTIONS YIELD currentQuery, status " +
        "WHERE currentQuery CONTAINS 'n.origin_principal AS origin_principal' AND NOT currentQuery STARTS WITH 'SHOW' " +
        "RETURN status",
    );
    expect(running.length).toBe(1);

    const base = process.memoryUsage().heapUsed;
    let peak = base;
    let n = 10;
    const t0 = performance.now();
    for (;;) {
      const r = await iterator.next();
      if (r.done) break;
      n++;
      if (n % 5000 === 0) {
        peak = Math.max(peak, process.memoryUsage().heapUsed);
        await new Promise((resolve) => setImmediate(resolve));
      }
    }
    timings.stream_s = Math.round((performance.now() - t0) / 100) / 10;
    timings.stream_heap_growth_mb = Math.round((peak - base) / 1e6);
    expect(n).toBe(TOTAL);
    expect(peak - base).toBeLessThan(100e6);
  }, 600_000);
});

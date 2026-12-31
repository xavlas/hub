// Every query the store runs is planned with an index seek, never a full node or relationship scan (DESIGN.md 2.3,
// 12.2). The queries are captured with their real parameters while the store functions run on a seeded hub.
import type { ManagedTransaction } from "neo4j-driver";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RELATION_CLASSES } from "../../src/contract/index.ts";
import { setQueryObserver } from "../../src/store/driver.ts";
import {
  applyBatch,
  contradictsFacts,
  countForeignLinks,
  findEvidenceTargeting,
  findProbableDuplicates,
  finishApply,
  fragileFacts,
  getGraph,
  getGraphs,
  getSubmission,
  graphsScopedOn,
  graphsWithScope,
  hubSeq,
  lastReplaceSubmission,
  listSubmissionRecords,
  loadEvidenceFacts,
  lookupElements,
  lookupNodeBriefs,
  patchSubmission,
  recountGraph,
  retireLinks,
  retireNodes,
  type Store,
  saveSubmission,
  setLinkProps,
  setNodeProps,
  startApply,
  streamForeignLinks,
  streamScopeIds,
  submissionsByStatus,
  updateEvidence,
  writeEvents,
  writeEvidence,
  writeLinks,
  writeNodes,
  writeTx,
} from "../../src/store/index.ts";
import { toNeo4jProps } from "../../src/store/plain.ts";
import { graphProps } from "../../src/store/records.ts";
import { resetDb, testStore } from "../neo4j/harness.ts";
import { AT, linkRow, minimalSubmission, nodeRow, sampleGraph } from "./fixtures.ts";

const T = "technical/plan";
const F = "functional/plan";
const SIZE = 1500;

/** Queries that scan the Graph label on purpose: few Graph nodes, list membership not indexable. */
const GRAPH_LABEL_SCANS = ["WHERE $anchor IN g.scope", "WHERE g.ontology = $ontology"];
// IndexScan reads a whole index: as bad as a label scan once the index is large.
const FORBIDDEN = /AllNodesScan|NodeByLabelScan|RelationshipTypeScan|AllRelationshipsScan|LabelsScan|IndexScan/;

let s: Store;
const nodes = Array.from({ length: SIZE }, (_, i) => nodeRow(T, `m${i}`, { label_key: `m${i}` }));
const rules = Array.from({ length: 50 }, (_, i) =>
  nodeRow(F, `R${i}`, {
    type: "rule",
    ontology: "fixture_functional",
    anchor_ref: "application:plan",
    label_key: `rule ${i}`,
  }),
);
const calls = nodes.slice(1).map((n, i) => linkRow(T, "depends_on", nodes[i] ?? n, n));
const impl = rules.map((r, i) =>
  linkRow(F, "implements", { id: nodes[i]?.id ?? "", graph_id: T }, r, {
    link_type: "implements_rule",
    link_state: "derived",
  }),
);
const contra = rules
  .slice(1)
  .map((r, i) => linkRow(F, "contradicts", rules[i] ?? r, r, { link_type: "contradicts_rule" }));
// Cross-graph links between two other graphs, in every class: a hub's cross_graph indexes are not empty, and an
// empty index is planned as a (free) scan instead of a seek.
const otherSrc = Array.from({ length: 100 }, (_, i) => nodeRow("technical/other", `o${i}`));
const otherTgt = Array.from({ length: 100 }, (_, i) => nodeRow("functional/other", `p${i}`, { type: "rule" }));
const otherLinks = RELATION_CLASSES.map((c) =>
  otherSrc.map((o, i) =>
    linkRow(
      "reconcile/other",
      c,
      { id: o.id, graph_id: "technical/other" },
      { id: otherTgt[i]?.id ?? "", graph_id: "functional/other" },
    ),
  ),
);

interface Captured {
  query: string;
  params: Record<string, unknown>;
}
const captured = new Map<string, Captured>();

async function drain<T>(it: AsyncIterable<T>): Promise<void> {
  for await (const _ of it) {
    // consume
  }
}

class Rollback extends Error {}

/** Runs writes for real, then rolls the transaction back, so the fixture stays as seeded. */
async function rolledBack(work: (tx: ManagedTransaction) => Promise<unknown>): Promise<void> {
  await expect(
    writeTx(s, async (tx) => {
      await work(tx);
      throw new Rollback("rollback");
    }),
  ).rejects.toBeInstanceOf(Rollback);
}

beforeAll(async () => {
  s = await testStore();
  await resetDb(s);
  await saveSubmission(s, minimalSubmission({ id: "s-plan", graph_id: T, status: "approved" }));
  for (let i = 0; i < 40; i++) {
    const id = `s-20261013T${String(10 + (i % 10)).padStart(2, "0")}00${String(i).padStart(2, "0")}Z-${i}`;
    await saveSubmission(
      s,
      minimalSubmission({ id, graph_id: i % 2 ? T : F, status: i % 3 ? "applied" : "rejected", replace_mode: "graph" }),
    );
  }
  await writeTx(s, async (tx) => {
    for (let i = 0; i < nodes.length; i += 500) await writeNodes(tx, nodes.slice(i, i + 500));
    await writeNodes(tx, rules);
    for (let i = 0; i < calls.length; i += 500) await writeLinks(tx, "depends_on", calls.slice(i, i + 500));
    await writeLinks(tx, "implements", impl);
    await writeLinks(tx, "contradicts", contra);
    await writeNodes(tx, [...otherSrc, ...otherTgt]);
    for (const [i, c] of RELATION_CLASSES.entries()) await writeLinks(tx, c, otherLinks[i] ?? []);
    await writeEvidence(
      tx,
      rules.map((r, i) => ({
        id: `e-${i}`,
        props: {
          graph_id: F,
          family: "code",
          declared_family: "code",
          polarity: "supports",
          target_element_id: nodes[i]?.id,
          holder_id: r.id,
          resolution: "resolved",
        },
      })),
    );
    for (const g of [
      sampleGraph({ id: T, name: T, scope: ["application:plan"] }),
      sampleGraph({ id: F, name: F, ontology: "fixture_functional", scope: ["application:plan"] }),
    ]) {
      await tx.run("CREATE (g:Graph) SET g = $p", { p: toNeo4jProps(graphProps(g)) });
    }
  });
  await s.writer.executeQuery("CALL db.awaitIndexes(300)", {}, { database: s.database });

  setQueryObserver((query, params) => {
    if (!captured.has(query)) captured.set(query, { query, params });
  });
  try {
    const someIds = [
      nodes[0]?.id ?? "",
      rules[0]?.id ?? "",
      calls[0]?.id ?? "",
      impl[0]?.id ?? "",
      contra[0]?.id ?? "",
    ];
    await lookupElements(s, someIds);
    await lookupNodeBriefs(s, someIds);
    await drain(streamScopeIds(s, T, "graph", ["application:plan"]));
    await drain(streamScopeIds(s, F, ["application:plan"], ["application:plan"]));
    await countForeignLinks(s, T);
    await drain(streamForeignLinks(s, T));
    await findEvidenceTargeting(s, [nodes[0]?.id ?? "", nodes[1]?.id ?? ""]);
    await loadEvidenceFacts(s, ["e-0", "e-1"]);
    await findProbableDuplicates(s, [
      {
        id: "n-x",
        key: "x",
        type: "rule",
        ontology: "fixture_functional",
        label: "Rule 1",
        label_keys: ["rule 1"],
        anchor_ref: null,
        scope_graphs: [F],
      },
    ]);
    await fragileFacts(s, [rules[0]?.id ?? "", nodes[0]?.id ?? ""]);
    await contradictsFacts(s, [rules[1]?.id ?? ""]);
    await graphsScopedOn(s, "application:plan");
    await graphsWithScope(s, "technical", ["application:plan"]);
    await getGraph(s, T);
    await getGraphs(s, [T, F]);
    await recountGraph(s, T);
    await hubSeq(s);
    await getSubmission(s, "s-plan");
    await listSubmissionRecords(s, { limit: 10 });
    await listSubmissionRecords(s, { graph_id: T, limit: 10, after: "s-20261013T150000Z" });
    await listSubmissionRecords(s, { graph_id: T, status: "applied", limit: 10 });
    await listSubmissionRecords(s, {
      status: "applied",
      principal: "steward",
      since: "2026",
      impacting_graph: F,
      limit: 5,
    });
    await submissionsByStatus(s, ["approved", "applying"]);
    await lastReplaceSubmission(s, T, ["application:plan"]);
    await patchSubmission(s, "s-plan", { apply_step: "start" });
    await applyBatch(s, { submissionId: "s-plan", step: "nodes", offset: 0 }, async () => {});
    const a = nodes[0] ?? nodeRow(T, "m0");
    const b = nodes[1] ?? nodeRow(T, "m1");
    await rolledBack(async (tx) => {
      await startApply(tx, sampleGraph({ id: T }), "s-plan");
      await writeEvidence(tx, [{ id: "e-new", props: { graph_id: T } }]);
      await writeNodes(tx, [a]);
      for (const c of RELATION_CLASSES) await writeLinks(tx, c, [linkRow(T, c, a, b)]);
      await retireNodes(tx, [a.id], "s-plan", AT);
      for (const c of RELATION_CLASSES) await retireLinks(tx, c, [linkRow(T, c, a, b).id], "s-plan", AT);
      await setNodeProps(tx, [{ id: a.id, set: { status: "gap" } }]);
      for (const c of RELATION_CLASSES)
        await setLinkProps(tx, c, [{ id: linkRow(T, c, a, b).id, set: { status: "gap" } }]);
      await updateEvidence(tx, [{ id: "e-0", family: "inference", resolution: "unresolved" }]);
      await writeEvents(tx, [{ id: "v-1", props: { element_id: a.id } }]);
      await finishApply(tx, {
        graphId: T,
        graphSet: {},
        counts: await recountGraph(s, T),
        submissionId: "s-plan",
        at: AT,
      });
    });
  } finally {
    setQueryObserver(null);
  }
}, 300_000);

afterAll(async () => {
  await s.close();
});

function operators(plan: { operatorType: string; children: unknown[] }): string[] {
  const ops = [plan.operatorType.replace(/@.*$/, "")];
  for (const c of plan.children) ops.push(...operators(c as { operatorType: string; children: unknown[] }));
  return ops;
}

describe("query plans", () => {
  it("captured every store query, with one static query per relation class", () => {
    expect(captured.size).toBeGreaterThan(80);
    for (const { query } of captured.values()) expect(query).not.toMatch(/\$\(/);
  });

  it("every query uses an index seek and no full scan (Graph label queries excepted)", async () => {
    const failures: string[] = [];
    const session = s.writer.session({ database: s.database });
    try {
      for (const { query, params } of captured.values()) {
        const result = await session.run(`EXPLAIN ${query}`, params);
        const plan = result.summary.plan;
        if (plan === false) {
          failures.push(`no plan: ${query}`);
          continue;
        }
        const ops = operators(plan as unknown as { operatorType: string; children: unknown[] });
        const exempt = GRAPH_LABEL_SCANS.some((m) => query.includes(m));
        if (exempt) {
          if (ops.some((o) => /AllNodesScan|RelationshipTypeScan|AllRelationshipsScan/.test(o))) {
            failures.push(`${ops.join(" < ")} :: ${query}`);
          }
          continue;
        }
        if (!ops.some((o) => /Seek/.test(o)) || ops.some((o) => FORBIDDEN.test(o))) {
          failures.push(`${ops.join(" < ")} :: ${query}`);
        }
      }
    } finally {
      await session.close();
    }
    expect(failures).toEqual([]);
  });
});

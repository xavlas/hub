// view:to_review (KERNEL-FRESHNESS-BRIEF point 1) on a real Neo4j: read from compose/config/seed-views.ndjson,
// explained, checked by the plan check of run_view and run on stored link states.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LIMITS } from "../../src/contract/index.ts";
import { linkId, nodeId } from "../../src/core/index.ts";
import { checkPlan, planViolations, storeViewExecutor } from "../../src/read/run-view.ts";
import type { LayerValue, NodeRow, Store } from "../../src/store/index.ts";
import * as store from "../../src/store/index.ts";
import { resetDb, testStore } from "../neo4j/harness.ts";

const T = "technical/toy";
const F = "functional/toy";

const CYPHER = readFileSync(new URL("../../../compose/config/seed-views.ndjson", import.meta.url), "utf8")
  .split("\n")
  .filter((l) => l.trim() !== "")
  .slice(1)
  .map((l) => JSON.parse(l) as { key: string; attributes: { cypher: string } })
  .find((v) => v.key === "view:to_review")?.attributes.cypher as string;

function node(graph: string, key: string, type: string, extra: Record<string, unknown> = {}): NodeRow {
  return {
    id: nodeId(graph, key),
    anchor: false,
    props: { graph_id: graph, natural_key: key, type, label: key, status: "asserted", retired: false, ...extra },
  };
}

const AMOUNT = "method:Checks.java#Checks::amount";
const CREDIT = "method:Checks.java#Checks::credit";
const FILE = "file:Checks.java";

function implementsLink(code: string, rule: string, state: Record<string, unknown>) {
  const key = `code_implements(${T}::${code}->${rule})`;
  return {
    id: linkId(F, "implements", key),
    source_id: nodeId(T, code),
    target_id: nodeId(F, rule),
    props: {
      graph_id: F,
      natural_key: key,
      link_type: "code_implements",
      status: "asserted",
      retired: false,
      link_state: "intact",
      source_state: "intact",
      target_state: "intact",
      source_state_cause: "created",
      target_state_cause: "created",
      ...state,
    },
  };
}

const CHANGED = {
  link_state: "derived",
  source_state: "derived",
  source_state_cause: "code_changed",
  status: "to_confirm",
};

let s: Store;

async function run(params: Record<string, unknown>): Promise<Record<string, LayerValue>[]> {
  const executor = storeViewExecutor(s);
  const plan = await executor.explain(CYPHER, params);
  expect(plan).not.toBeNull();
  expect(planViolations(plan as NonNullable<typeof plan>)).toEqual([]);
  checkPlan(plan);
  const out = await executor.run(CYPHER, params, { timeoutMs: LIMITS.viewTimeoutMs, skip: 0, take: 1000 });
  return out.rows.map((r) => Object.fromEntries(out.columns.map((c, i) => [c, r[i] as LayerValue])));
}

beforeAll(async () => {
  s = await testStore();
  await resetDb(s);
  await store.writeTx(s, async (tx) => {
    for (const [id, ontology] of [
      [T, "technical"],
      [F, "functional"],
    ])
      await tx.run("CREATE (g:Graph) SET g = $props", {
        props: { id, name: id, ontology, scope: ["application:toy"] },
      });
  });
  const nodes = [
    node(T, AMOUNT, "method", { file_path: "Checks.java", start_line: 12 }),
    node(T, CREDIT, "method", { file_path: "Checks.java", start_line: 30 }),
    node(T, FILE, "file", { path: "Checks.java" }),
    node(F, "rule:toy:amount", "business_rule", { label: "Amount positive", status: "to_confirm" }),
    node(F, "rule:toy:credit", "business_rule", { label: "Credit limit" }),
    node(F, "rule:toy:whole", "business_rule", { label: "Whole file" }),
    node(F, "rule:toy:old", "business_rule", { label: "Old", retired: true }),
  ];
  await store.writeTx(s, (tx) => store.writeNodes(tx, nodes));
  const rows = [
    implementsLink(AMOUNT, "rule:toy:amount", { ...CHANGED, link_state_since: "s-2", link_state_since_version: 2 }),
    implementsLink(CREDIT, "rule:toy:credit", {}),
    implementsLink(FILE, "rule:toy:whole", { ...CHANGED, link_state_since: "s-1", link_state_since_version: 1 }),
    implementsLink(CREDIT, "rule:toy:old", { ...CHANGED, link_state_since: "s-1", link_state_since_version: 1 }),
  ];
  await store.writeTx(s, (tx) => store.writeLinks(tx, "implements", rows));
});

afterAll(async () => {
  await s?.close();
});

describe("view:to_review", () => {
  it("lists the active elements whose code changed under them, oldest change first, with the code's citation", async () => {
    const rows = await run({ graph: F });
    expect(rows.map((r) => [r.element_label, r.code_key, r.citation, r.since_submission, r.since_version])).toEqual([
      ["Whole file", FILE, "Checks.java", "s-1", 1],
      ["Amount positive", AMOUNT, "Checks.java:12", "s-2", 2],
    ]);
    expect(rows[1]).toMatchObject({ element_type: "business_rule", element_status: "to_confirm" });
  });

  it("gives no row for a graph without flagged links", async () => {
    expect(await run({ graph: T })).toEqual([]);
  });
});

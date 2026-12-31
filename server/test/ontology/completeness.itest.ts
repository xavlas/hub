// Plans of the completeness queries (DESIGN.md 2.3): an index seek on the graph's partition, never a scan, and the
// node_has_link_of_class check expands from each node instead of seeking a relationship index per node. The plans
// are taken on an empty hub and again right after a bulk write, the two moments when statistics mislead the planner.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { catalogFromFiles, completenessCypher } from "../../src/ontology/index.ts";
import type { ConstraintDef } from "../../src/ontology/types.ts";
import type { Store } from "../../src/store/index.ts";
import { resetDb, testStore } from "../neo4j/harness.ts";
import { CATALOG_DIR } from "./helpers.ts";

const G = "technical/plan";
const SCAN = /AllNodesScan|NodeByLabelScan|RelationshipTypeScan|AllRelationshipsScan|IndexScan/;

const technical = catalogFromFiles(
  ["anchors", "governance", "technical"].map((name) => {
    const file = join(CATALOG_DIR, name, "1.0.0.yaml");
    return { file, text: readFileSync(file, "utf8") };
  }),
).get("technical");
const contained = technical.constraints.find((c) => c.kind === "node_has_link_of_class") as ConstraintDef;
const constraints: ConstraintDef[] = [
  ...technical.constraints,
  { ...contained, id: "out", direction: "out" },
  { ...contained, id: "any", direction: "any" },
  { ...contained, id: "anchored", kind: "node_has_anchor_ref", anchor_type: "application" },
];

let s: Store;

beforeAll(async () => {
  s = await testStore();
  await resetDb(s);
});

afterAll(async () => {
  await resetDb(s);
  await s.close();
});

function operators(plan: unknown): string[] {
  if (!plan || typeof plan !== "object") return [];
  const p = plan as { operatorType?: string; children?: unknown[] };
  return [(p.operatorType ?? "").replace(/@.*$/, ""), ...(p.children ?? []).flatMap(operators)];
}

async function badPlans(): Promise<string[]> {
  const session = s.reader.session({ database: s.database });
  const bad: string[] = [];
  try {
    for (const c of constraints) {
      const q = completenessCypher(c, G, 20);
      for (const text of [q.count, q.sample]) {
        const ops = operators((await session.run(`EXPLAIN ${text}`, q.params)).summary.plan);
        const perNodeSeek = c.kind === "node_has_link_of_class" && ops.some((o) => /Relationship.*Index/.test(o));
        if (ops.some((o) => SCAN.test(o)) || !ops.some((o) => /Seek/.test(o)) || perNodeSeek)
          bad.push(`${c.id}: ${ops.join(" < ")}`);
      }
    }
  } finally {
    await session.close();
  }
  return bad;
}

describe("completenessCypher plans", () => {
  it("seek the partition and expand from the node, on an empty hub and right after a bulk write", async () => {
    expect(await badPlans()).toEqual([]);
    const w = s.writer.session({ database: s.database });
    try {
      await w.run(
        "UNWIND range(0, 9999) AS i CREATE (:Node {id: 'n' + i, graph_id: $g, type: 'method', retired: false, natural_key: 'k' + i})",
        { g: G },
      );
      await w.run(
        "MATCH (a:Node {id: 'n0'}) UNWIND range(1, 7999) AS i MATCH (b:Node {id: 'n' + i}) " +
          "CREATE (a)-[:CONTAINS {id: 'l' + i, graph_id: $g, link_type: 'contains', retired: false}]->(b)",
        { g: G },
      );
    } finally {
      await w.close();
    }
    expect(await badPlans()).toEqual([]);
  });
});

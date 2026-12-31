// The plan check of run_view on every seed view (compose/config/seed-views.ndjson), in the states a hub goes through:
// empty, the views graph alone, a small application loaded, and the statistics a large load leaves behind once it is
// gone. The planner chooses from the statistics, so a view whose plan holds only on some of them would pass on one hub
// and be refused with PARTITION_REQUIRED on another (DECISIONS 30.16): every state is planned afresh (query caches
// cleared, index samples refreshed or left stale on purpose) and every view must pass in every state.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RelationClass } from "../../src/contract/index.ts";
import { anchorNodeId, linkId, nodeId } from "../../src/core/index.ts";
import {
  checkDraftPlan,
  type PlanViolation,
  parseParameters,
  planViolations,
  storeViewExecutor,
} from "../../src/read/run-view.ts";
import type { LinkRow, NodeRow, Store } from "../../src/store/index.ts";
import * as store from "../../src/store/index.ts";
import { resetDb, testStore } from "../neo4j/harness.ts";

interface SeedView {
  key: string;
  attributes: { cypher: string; parameters: string[] };
}

const SEED: SeedView[] = readFileSync(new URL("../../../compose/config/seed-views.ndjson", import.meta.url), "utf8")
  .split("\n")
  .filter((l) => l.trim() !== "")
  .map((l) => JSON.parse(l) as SeedView & { op?: string })
  .filter((v) => v.op === "upsert_node");

const APP = "application:toy";
const FRONT = "application:toyfront";
const PLATFORM = "application:platform";
const GRAPHS: [string, string, string][] = [
  ["technical/toy", "technical", APP],
  ["web_ui/toy", "web_ui", APP],
  ["transaction_engine/toy", "transaction_engine", APP],
  ["process/toy", "process", APP],
  ["functional/toy", "functional", APP],
  ["data_access/toy", "data_access", APP],
  ["database/toy", "database", APP],
  ["technical/toyfront", "technical", FRONT],
  ["initiative/toy", "initiative", APP],
  ["chain/toy", "chain", APP],
];

/** A value of each declared type; an optional parameter is planned both given and absent. */
function sampleParams(view: SeedView): Record<string, unknown>[] {
  const given: Record<string, unknown> = {};
  const absent: Record<string, unknown> = {};
  let optional = false;
  for (const p of view.attributes.parameters) {
    const [name = "", type = ""] = p.split(":");
    const value = type.startsWith("anchor")
      ? APP
      : type.startsWith("graph")
        ? name === "graph" && view.key.startsWith("view:initiative")
          ? "initiative/toy"
          : "process/toy"
        : name === "prefixes"
          ? "src/main/"
          : name === "task"
            ? "task:order-cancel:confirm"
            : "x";
    given[name] = value;
    if (type.endsWith("?")) {
      optional = true;
      absent[name] = null;
    } else absent[name] = value;
  }
  return optional ? [given, absent] : [given];
}

function node(graph: string, key: string, type: string, extra: Record<string, unknown> = {}): NodeRow {
  return {
    id: graph === "anchors" ? anchorNodeId(key) : nodeId(graph, key),
    anchor: graph === "anchors",
    props: { graph_id: graph, natural_key: key, type, label: key, status: "asserted", retired: false, ...extra },
  };
}

function link(graph: string, cls: RelationClass, type: string, from: [string, string], to: [string, string]) {
  const key = `${type}(${from[1]}->${to[1]})`;
  const row: LinkRow = {
    id: linkId(graph, cls, key),
    source_id: from[0] === "anchors" ? anchorNodeId(from[1]) : nodeId(from[0], from[1]),
    target_id: to[0] === "anchors" ? anchorNodeId(to[1]) : nodeId(to[0], to[1]),
    props: { graph_id: graph, natural_key: key, link_type: type, status: "asserted", retired: false },
  };
  return { cls, row };
}

async function writeGraphs(s: Store, graphs: [string, string, string][]): Promise<void> {
  await store.writeTx(s, async (tx) => {
    for (const [id, ontology, scope] of graphs)
      await tx.run("MERGE (g:Graph {id: $id}) SET g += $props", { id, props: { name: id, ontology, scope: [scope] } });
  });
}

async function writeAll(s: Store, nodes: NodeRow[], links: { cls: RelationClass; row: LinkRow }[]): Promise<void> {
  for (let i = 0; i < nodes.length; i += 500)
    await store.writeTx(s, (tx) => store.writeNodes(tx, nodes.slice(i, i + 500)));
  const byClass = new Map<RelationClass, LinkRow[]>();
  for (const l of links) byClass.set(l.cls, [...(byClass.get(l.cls) ?? []), l.row]);
  for (const [cls, rows] of byClass)
    for (let i = 0; i < rows.length; i += 500)
      await store.writeTx(s, (tx) => store.writeLinks(tx, cls, rows.slice(i, i + 500)));
}

/** The views graph as the seed loads it: one Graph node and one view node per seed view. */
async function loadViews(s: Store): Promise<void> {
  await writeGraphs(s, [["views", "view", "hub"]]);
  await writeAll(
    s,
    SEED.map((v) => node("views", v.key, "view", { cypher: v.attributes.cypher })),
    [],
  );
}

/** A small application: a few nodes of each layer and the links the views follow. */
async function loadSmall(s: Store): Promise<void> {
  await writeGraphs(s, GRAPHS);
  const T = "technical/toy";
  const W = "web_ui/toy";
  const E = "transaction_engine/toy";
  const P = "process/toy";
  const F = "functional/toy";
  const DA = "data_access/toy";
  const DB = "database/toy";
  const I = "initiative/toy";
  const nodes = [
    node("anchors", APP, "application", { anchor_type: "application" }),
    node("anchors", FRONT, "application", { anchor_type: "application" }),
    node("anchors", PLATFORM, "application", { anchor_type: "application" }),
    node(T, "method:Dao#cancel", "method", { file_path: "src/main/java/Dao.java" }),
    node(T, "method:Service#cancel", "method", { file_path: "src/main/java/Service.java" }),
    node(T, "class:Service", "class", { file_path: "src/main/java/Service.java" }),
    node(W, "entry_point:POST:/cancel", "entry_point", {
      declared_in: "src/main/webapp/controller.xml",
      handler: "service:cancelOrder",
    }),
    node(W, "template:detail.ftl", "template", { path: "src/main/webapp/detail.ftl" }),
    node(E, "transaction:cancelOrder", "transaction", { declared_in: "src/main/services.xml" }),
    node(E, "check:cancelOrder/Open", "check", { declared_in: "src/main/services.xml" }),
    node(P, "task:order-cancel:confirm", "task", { process: "order-cancel" }),
    node(P, "process:order-cancel", "process", { process: "order-cancel" }),
    node(F, "rule:toy:cancel-open", "business_rule"),
    node(DB, "table:ORDERS", "table", { name: "ORDERS" }),
    node(DA, "unresolved:LOG", "unresolved_object", { name: "LOG", status: "gap", expected_kind: "relation" }),
    node(I, "impact:cancel", "impact"),
    node(I, "anchoring_point:cancel", "anchoring_point"),
    node(I, "epic:cancel", "epic"),
    node("technical/toyfront", "method:front#click", "method", { file_path: "src/app/order.ts" }),
  ];
  const links = [
    link("anchors", "contains", "application_contains", ["anchors", PLATFORM], ["anchors", APP]),
    link("anchors", "contains", "application_contains", ["anchors", APP], ["anchors", FRONT]),
    link(T, "depends_on", "calls", [T, "method:Service#cancel"], [T, "method:Dao#cancel"]),
    link(T, "contains", "contains", [T, "class:Service"], [T, "method:Service#cancel"]),
    link(W, "implements", "code_implements", [T, "method:Service#cancel"], [W, "entry_point:POST:/cancel"]),
    link(W, "depends_on", "submits_to", [W, "template:detail.ftl"], [W, "entry_point:POST:/cancel"]),
    link(E, "contains", "has_check", [E, "transaction:cancelOrder"], [E, "check:cancelOrder/Open"]),
    link(P, "implements", "ui_realizes", [W, "entry_point:POST:/cancel"], [P, "task:order-cancel:confirm"]),
    link(P, "implements", "implemented_by", [T, "method:Service#cancel"], [P, "task:order-cancel:confirm"]),
    link(F, "implements", "code_implements", [T, "method:Service#cancel"], [F, "rule:toy:cancel-open"]),
    link(DA, "depends_on", "embedded_sql", [T, "method:Dao#cancel"], [DB, "table:ORDERS"]),
    link(DA, "depends_on", "embedded_sql", [T, "method:Dao#cancel"], [DA, "unresolved:LOG"]),
    link("chain/toy", "depends_on", "reaches_data", [W, "entry_point:POST:/cancel"], [DB, "table:ORDERS"]),
    link(
      "technical/toyfront",
      "depends_on",
      "calls_remote",
      ["technical/toyfront", "method:front#click"],
      [W, "entry_point:POST:/cancel"],
    ),
    link(I, "concerns", "impact_on", [I, "impact:cancel"], [W, "entry_point:POST:/cancel"]),
  ];
  await writeAll(s, nodes, links);
}

/** A large technical graph and its call links: the index statistics of a loaded hub. */
async function loadLarge(s: Store, graph: string, size: number): Promise<void> {
  await writeGraphs(s, [[graph, "technical", "application:other"]]);
  const nodes = Array.from({ length: size }, (_, i) => node(graph, `method:M${i}#run`, "method"));
  const links = nodes
    .slice(1)
    .map((_, i) => link(graph, "depends_on", "calls", [graph, `method:M${i}#run`], [graph, `method:M${i + 1}#run`]));
  await writeAll(s, nodes, links);
}

/** Refreshes the samples of every index (what Neo4j does on its own once enough of an index has changed). */
async function resample(s: Store): Promise<void> {
  const session = s.writer.session({ database: s.database });
  try {
    const names = await session.run("SHOW INDEXES YIELD name, type WHERE type IN ['RANGE'] RETURN name");
    for (const r of names.records) await session.run("CALL db.resampleIndex($n)", { n: r.get("name") as string });
    await session.run("CALL db.awaitIndexes(300)");
  } finally {
    await session.close();
  }
}

async function clearPlans(s: Store): Promise<void> {
  const session = s.writer.session({ database: s.database });
  try {
    await session.run("CALL db.clearQueryCaches()");
  } finally {
    await session.close();
  }
}

/** Every refused leaf of every seed view, planned afresh. */
async function violations(s: Store): Promise<Record<string, PlanViolation[]>> {
  await clearPlans(s);
  const executor = storeViewExecutor(s);
  const out: Record<string, PlanViolation[]> = {};
  for (const view of SEED) {
    const found: PlanViolation[] = [];
    for (const params of sampleParams(view)) {
      const plan = await executor.explain(view.attributes.cypher, params);
      if (plan === null) found.push({ refusal: "partition_scan", operator: "none", details: "no plan" });
      else {
        found.push(...planViolations(plan));
        // a view the hub ships can be tried as a draft first
        expect(() => checkDraftPlan(plan), view.key).not.toThrow();
      }
    }
    if (found.length > 0) out[view.key] = found;
  }
  return out;
}

let s: Store;

beforeAll(async () => {
  s = await testStore();
});

afterAll(async () => {
  if (s) await resetDb(s);
  await s?.close();
});

describe("the plan of every seed view starts from the partition whatever the statistics", () => {
  it("declares the views the tests read", () => {
    expect(SEED.length).toBeGreaterThanOrEqual(21);
    for (const v of SEED) expect(() => parseParameters(v.attributes.parameters), v.key).not.toThrow();
  });

  it("on the hub the files before this one left, as it is", async () => {
    expect(await violations(s)).toEqual({});
  });

  it("on an empty hub, index samples refreshed", async () => {
    await resetDb(s);
    await resample(s);
    expect(await violations(s)).toEqual({});
  });

  it("with the views graph alone", async () => {
    await loadViews(s);
    await resample(s);
    expect(await violations(s)).toEqual({});
  });

  it("with a small application, index samples left from the empty hub", async () => {
    await loadSmall(s);
    expect(await violations(s)).toEqual({});
  });

  it("with a small application, index samples refreshed", async () => {
    await resample(s);
    expect(await violations(s)).toEqual({});
  });

  it("with a large graph beside the small application", async () => {
    await loadLarge(s, "technical/other", 3000);
    await resample(s);
    expect(await violations(s)).toEqual({});
  });

  it("after a reset, with the samples of the large load left behind", async () => {
    await resetDb(s);
    expect(await violations(s)).toEqual({});
    await loadSmall(s);
    expect(await violations(s)).toEqual({});
  });
});

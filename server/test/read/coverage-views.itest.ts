// The three views of the solo consultant chantier (SOLO-BRIEF lot L4) on a real Neo4j: view:code_reach_up,
// view:chain_coverage and view:rules_coverage, read from compose/config/seed-views.ndjson, explained, checked by the
// plan check of run_view and run on the reader account against a small toy application.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RelationClass } from "../../src/contract/index.ts";
import { LIMITS } from "../../src/contract/index.ts";
import { anchorNodeId, linkId, nodeId } from "../../src/core/index.ts";
import { checkPlan, planViolations, storeViewExecutor } from "../../src/read/run-view.ts";
import type { LayerValue, LinkRow, NodeRow, Store } from "../../src/store/index.ts";
import * as store from "../../src/store/index.ts";
import { resetDb, testStore } from "../neo4j/harness.ts";

const APP = "application:toy";
const FRONT = "application:toyfront";
const T = "technical/toy";
const W = "web_ui/toy";
const E = "transaction_engine/toy";
const P = "process/toy";
const F = "functional/toy";
const DA = "data_access/toy";
const DB = "database/toy";
const TF = "technical/toyfront";
const B = "batch/toy";
const EDGE = "web_ui/toyedge";

const VIEWS = Object.fromEntries(
  readFileSync(new URL("../../../compose/config/seed-views.ndjson", import.meta.url), "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .slice(1)
    .map((l) => JSON.parse(l) as { key: string; attributes: { cypher: string } })
    .map((v) => [v.key, v.attributes.cypher]),
);

function node(graph: string, key: string, type: string, extra: Record<string, unknown> = {}): NodeRow {
  return {
    id: graph === "anchors" ? anchorNodeId(key) : nodeId(graph, key),
    anchor: graph === "anchors",
    props: { graph_id: graph, natural_key: key, type, label: key, status: "asserted", retired: false, ...extra },
  };
}

const links: { cls: RelationClass; row: LinkRow }[] = [];
function link(graph: string, cls: RelationClass, type: string, from: [string, string], to: [string, string]) {
  const key = `${type}(${from[1]}->${to[1]})`;
  const id = linkId(graph, cls, key);
  links.push({
    cls,
    row: {
      id,
      source_id: nodeId(from[0], from[1]),
      target_id: nodeId(to[0], to[1]),
      props: { graph_id: graph, natural_key: key, link_type: type, status: "asserted", retired: false },
    },
  });
}

const DAO = "method:Dao#cancel";
const SERVICE = "method:Service#cancel";
const CONTROLLER = "method:Controller#cancel";
const BATCH = "method:Batch#run";
const HELPER = "method:Other#helper";
const CLASS = "class:Service";
const RUNNER = "method:Runner#start";
const CANCEL = "entry_point:POST:/order/cancel";
const LIST = "entry_point:GET:/order/list";
const DETAIL_FTL = "template:order/detail.ftl";
const LIST_FTL = "template:order/list.ftl";
const HEADER_FTL = "template:includes/header.ftl";
const TX = "transaction:cancelOrder";
const CHECK = "check:cancelOrder/OpenCheck";
const CONFIRM = "task:order-cancel:confirm";
const NOTIFY = "task:order-cancel:notify";
const RULE = "rule:toy:cancel-open";
const RULE_NO_CODE = "rule:toy:refund-limit";
const ORDERS = "table:ORDERS";
const ORDER_LOG = "unresolved:ORDER_LOG";
const CLICK = "method:front#cancelClick";
const JAVA = "src/main/java/toy/order/";
// Another service of the same repository calls the cancel entry point; a gateway forwards to both services.
const PRESERVE = "method:Preserve#create";
const PRESERVE_CTRL = "method:PreserveController#preserve";
const PRESERVE_EP = "entry_point:POST:/preserve";
const GATEWAY = "entry_point:ANY:/order/**";
const GATEWAY_PRESERVE = "entry_point:ANY:/preserve/**";
// Start points of the batch graph: a main that listens to a queue, and an engine job that runs the transaction.
const MAIN = "start_point:main:Batch.main";
const JOB = "start_point:job:cancelOrders";
const QUEUE = "channel:rabbitmq:orders";
const SENDER = "method:Sender#send";
const XML = "src/main/webapp/WEB-INF/controller.xml";

function fixture(): NodeRow[] {
  const nodes = [
    node("anchors", APP, "application", { anchor_type: "application" }),
    node("anchors", FRONT, "application", { anchor_type: "application" }),
    node(T, DAO, "method", { file_path: `${JAVA}Dao.java` }),
    node(T, SERVICE, "method", { file_path: `${JAVA}Service.java` }),
    node(T, CONTROLLER, "method", { file_path: `${JAVA}Controller.java` }),
    node(T, BATCH, "method", { file_path: "src/main/java/toy/batch/Batch.java" }),
    node(T, HELPER, "method", { file_path: `${JAVA}Other.java` }),
    node(T, CLASS, "class", { file_path: `${JAVA}Service.java` }),
    node(T, RUNNER, "method", { file_path: `${JAVA}Runner.java` }),
    node(W, CANCEL, "entry_point", { declared_in: XML }),
    node(W, LIST, "entry_point", { declared_in: XML }),
    node(W, DETAIL_FTL, "template", { path: "src/main/webapp/order/detail.ftl" }),
    node(W, LIST_FTL, "template", { path: "src/main/webapp/order/list.ftl" }),
    node(W, HEADER_FTL, "template", { path: "src/main/webapp/includes/header.ftl" }),
    node(E, TX, "transaction", { declared_in: "src/main/resources/services.xml" }),
    node(E, CHECK, "check", { declared_in: "src/main/resources/services.xml" }),
    node(P, CONFIRM, "task", { process: "order-cancel" }),
    node(P, NOTIFY, "task", { process: "order-cancel" }),
    node(F, RULE, "business_rule"),
    node(F, RULE_NO_CODE, "business_rule"),
    node(DB, ORDERS, "table", { name: "ORDERS" }),
    node(DA, ORDER_LOG, "unresolved_object", { name: "ORDER_LOG", status: "gap" }),
    node(TF, CLICK, "method", { file_path: "src/app/order.ts" }),
    node(T, PRESERVE, "method", { file_path: "src/main/java/toy/preserve/Preserve.java" }),
    node(T, PRESERVE_CTRL, "method", { file_path: "src/main/java/toy/preserve/PreserveController.java" }),
    node(T, SENDER, "method", { file_path: "src/main/java/toy/preserve/Sender.java" }),
    node(EDGE, PRESERVE_EP, "entry_point", { declared_in: "src/main/java/toy/preserve/PreserveController.java" }),
    node(EDGE, GATEWAY, "entry_point", { declared_in: "gateway/application.yml" }),
    node(EDGE, GATEWAY_PRESERVE, "entry_point", { declared_in: "gateway/application.yml" }),
    node(B, MAIN, "start_point", { path: "src/main/java/toy/batch/Batch.java" }),
    node(B, JOB, "start_point", { path: "src/main/resources/jobs.xml" }),
    node(B, QUEUE, "channel"),
  ];
  link(T, "depends_on", "calls", [T, SERVICE], [T, DAO]);
  link(T, "depends_on", "calls", [T, CONTROLLER], [T, SERVICE]);
  link(T, "depends_on", "calls", [T, BATCH], [T, SERVICE]);
  link(T, "contains", "contains", [T, CLASS], [T, SERVICE]);
  link(W, "implements", "code_implements", [T, CONTROLLER], [W, CANCEL]);
  link(W, "depends_on", "submits_to", [W, DETAIL_FTL], [W, CANCEL]);
  link(W, "depends_on", "calls_code", [W, LIST_FTL], [T, HELPER]);
  link(E, "contains", "has_check", [E, TX], [E, CHECK]);
  link(E, "implements", "code_implements", [T, CLASS], [E, CHECK]);
  link(E, "depends_on", "runs_transaction", [T, RUNNER], [E, TX]);
  link(P, "implements", "ui_realizes", [W, CANCEL], [P, CONFIRM]);
  link(P, "implements", "implemented_by", [T, SERVICE], [P, CONFIRM]);
  link(P, "implements", "implemented_by", [T, HELPER], [P, CONFIRM]);
  link(P, "implements", "engine_realizes", [E, CHECK], [P, CONFIRM]);
  link(F, "implements", "code_implements", [T, SERVICE], [F, RULE]);
  link(DA, "depends_on", "embedded_sql", [T, DAO], [DB, ORDERS]);
  link(DA, "depends_on", "embedded_sql", [T, DAO], [DA, ORDER_LOG]);
  link("chain/toy", "depends_on", "reaches_data", [W, CANCEL], [DB, ORDERS]);
  link(TF, "depends_on", "calls_remote", [TF, CLICK], [W, CANCEL]);
  link(W, "depends_on", "calls_remote", [T, PRESERVE], [W, CANCEL]);
  link(T, "depends_on", "calls", [T, PRESERVE_CTRL], [T, PRESERVE]);
  link(EDGE, "implements", "code_implements", [T, PRESERVE_CTRL], [EDGE, PRESERVE_EP]);
  link(EDGE, "depends_on", "routes_to", [EDGE, GATEWAY], [W, CANCEL]);
  link(EDGE, "depends_on", "routes_to", [EDGE, GATEWAY_PRESERVE], [EDGE, PRESERVE_EP]);
  link(B, "implements", "code_implements", [T, BATCH], [B, MAIN]);
  link(B, "implements", "code_implements", [E, TX], [B, JOB]);
  link(B, "depends_on", "listens_to", [B, MAIN], [B, QUEUE]);
  link(B, "depends_on", "publishes_to", [T, SENDER], [B, QUEUE]);
  link("chain/toy", "depends_on", "reaches_data", [B, MAIN], [DA, ORDER_LOG]);
  return nodes;
}

let s: Store;

async function run(view: string, params: Record<string, unknown>): Promise<Record<string, LayerValue>[]> {
  const cypher = VIEWS[view];
  expect(cypher, view).toBeDefined();
  const executor = storeViewExecutor(s);
  const plan = await executor.explain(cypher as string, params);
  expect(plan, view).not.toBeNull();
  expect(planViolations(plan as NonNullable<typeof plan>), view).toEqual([]);
  checkPlan(plan);
  const out = await executor.run(cypher as string, params, { timeoutMs: LIMITS.viewTimeoutMs, skip: 0, take: 1000 });
  return out.rows.map((r) => Object.fromEntries(out.columns.map((c, i) => [c, r[i] as LayerValue])));
}

beforeAll(async () => {
  s = await testStore();
  await resetDb(s);
  const graphs: [string, string, string][] = [
    [T, "technical", APP],
    [W, "web_ui", APP],
    [E, "transaction_engine", APP],
    [P, "process", APP],
    [F, "functional", APP],
    [DA, "data_access", APP],
    [DB, "database", APP],
    [TF, "technical", FRONT],
    [B, "batch", APP],
    [EDGE, "web_ui", FRONT],
  ];
  await store.writeTx(s, async (tx) => {
    for (const [id, ontology, scope] of graphs)
      await tx.run("CREATE (g:Graph) SET g = $props", { props: { id, name: id, ontology, scope: [scope] } });
  });
  const nodes = fixture();
  await store.writeTx(s, (tx) => store.writeNodes(tx, nodes));
  for (const { cls, row } of links) await store.writeTx(s, (tx) => store.writeLinks(tx, cls, [row]));
});

afterAll(async () => {
  await s?.close();
});

describe("view:code_reach_up", () => {
  it("climbs from a data access method along the calls to the entry point, its screen, its remote caller, the task and the rule", async () => {
    const rows = await run("view:code_reach_up", { application: APP, element: DAO });
    const by = Object.fromEntries(rows.map((r) => [r.key as string, r]));
    expect(by[DAO]).toMatchObject({ layer: "code", hops: 0, via: "start" });
    expect(by[SERVICE]).toMatchObject({ layer: "code", hops: 1, via: "calls", below: DAO });
    expect(by[CONTROLLER]).toMatchObject({ layer: "code", hops: 2, via: "calls", below: SERVICE });
    expect(by[BATCH]).toMatchObject({ layer: "code", hops: 2, via: "calls", below: SERVICE });
    expect(by[CANCEL]).toMatchObject({ layer: "entry_point", hops: 3, via: "code_implements", below: CONTROLLER });
    expect(by[DETAIL_FTL]).toMatchObject({ layer: "screen", hops: 4, via: "submits_to", below: CANCEL });
    expect(by[CLICK]).toMatchObject({ layer: "code", hops: 4, via: "calls_remote", graph: TF });
    // Up through the gateway, and one remote hop climbed whole: the caller's callers, its entry point, its gateway.
    expect(by[GATEWAY]).toMatchObject({ layer: "entry_point", hops: 4, via: "routes_to", below: CANCEL });
    expect(by[PRESERVE]).toMatchObject({ layer: "code", hops: 4, via: "calls_remote", below: CANCEL });
    expect(by[PRESERVE_CTRL]).toMatchObject({ layer: "code", hops: 5, via: "calls", below: PRESERVE });
    expect(by[PRESERVE_EP]).toMatchObject({ layer: "entry_point", hops: 6, via: "code_implements" });
    expect(by[GATEWAY_PRESERVE]).toMatchObject({ layer: "entry_point", hops: 7, via: "routes_to", below: PRESERVE_EP });
    // The start point the batch code implements, and the code that sends to the queue it listens to.
    expect(by[MAIN]).toMatchObject({ layer: "start_point", hops: 3, via: "code_implements", below: BATCH });
    expect(by[SENDER]).toMatchObject({ layer: "code", hops: 5, via: "publishes_to", below: MAIN });
    expect(by[CONFIRM]).toMatchObject({ layer: "task", hops: 2, via: "implemented_by", below: SERVICE });
    expect(by[RULE]).toMatchObject({ layer: "functional", hops: 2, via: "code_implements" });
    // Neither what the code calls nor what is beside it: the helper and the other screens are not above the method.
    expect(by[HELPER]).toBeUndefined();
    expect(by[LIST_FTL]).toBeUndefined();
    expect(rows[0]?.layer).toBe("task");
  });

  it("starts from a business rule through the code that implements it, the rule itself left out", async () => {
    const rows = await run("view:code_reach_up", { application: APP, element: RULE });
    const by = Object.fromEntries(rows.map((r) => [r.key as string, r]));
    expect(by[SERVICE]).toMatchObject({ hops: 1, via: "code_implements", below: RULE });
    expect(by[CONTROLLER]).toMatchObject({ hops: 2, via: "calls" });
    expect(by[CANCEL]).toMatchObject({ hops: 3 });
    expect(by[DETAIL_FTL]).toMatchObject({ hops: 4 });
    expect(by[RULE]).toBeUndefined();
    expect(by[DAO]).toBeUndefined();
  });

  it("reaches from a method the engine check its class implements, the transaction, and the code that runs it", async () => {
    const rows = await run("view:code_reach_up", { application: APP, element: RULE });
    const by = Object.fromEntries(rows.map((r) => [r.key as string, r]));
    expect(by[CHECK]).toMatchObject({ layer: "engine", hops: 3, via: "code_implements", below: CLASS });
    expect(by[TX]).toMatchObject({ layer: "engine", hops: 4, via: "has_check", below: CHECK });
    expect(by[RUNNER]).toMatchObject({ layer: "code", hops: 5, via: "runs_transaction", below: TX });
    // An engine job is a start point the transaction implements.
    expect(by[JOB]).toMatchObject({ layer: "start_point", hops: 5, via: "code_implements", below: TX });
  });

  it("reads the class of the element's own method only, never the classes of its callers", async () => {
    // DAO is called by SERVICE, whose class implements CHECK: a caller's class is not a holder of the element.
    const rows = await run("view:code_reach_up", { application: APP, element: DAO });
    expect(rows.map((r) => r.key)).not.toContain(CHECK);
  });

  it("starts from a class through its methods, and reaches the engine check it implements and its transaction", async () => {
    const rows = await run("view:code_reach_up", { application: APP, element: CLASS });
    const by = Object.fromEntries(rows.map((r) => [r.key as string, r]));
    expect(by[SERVICE]).toMatchObject({ hops: 1, via: "contains" });
    expect(by[CHECK]).toMatchObject({ layer: "engine", hops: 1, via: "code_implements" });
    expect(by[TX]).toMatchObject({ layer: "engine", hops: 2, via: "has_check", below: CHECK });
    expect(by[CANCEL]).toMatchObject({ hops: 3 });
  });

  it("gives no row for an element the hub holds nowhere, nor for a rule no code implements", async () => {
    expect(await run("view:code_reach_up", { application: APP, element: "method:Nowhere#x" })).toEqual([]);
    expect(await run("view:code_reach_up", { application: APP, element: RULE_NO_CODE })).toEqual([]);
  });
});

describe("view:chain_coverage", () => {
  it("counts each link of the chain, reaches_data and calls_remote included, so the weakest link shows", async () => {
    const rows = await run("view:chain_coverage", { application: APP, prefixes: null });
    expect(rows.map((r) => [r.link, r.total, r.linked, r.missing, r.ratio])).toEqual([
      ["screen_to_entry_point", 3, 2, 1, 0.67],
      ["entry_point_called", 2, 1, 1, 0.5],
      ["entry_point_to_code", 2, 1, 1, 0.5],
      ["entry_point_to_data", 2, 1, 1, 0.5],
      ["code_to_table", 2, 1, 0, 0.5],
      ["rule_to_code", 2, 1, 1, 0.5],
      ["task_realised", 2, 1, 1, 0.5],
      ["start_point_to_code", 2, 2, 0, 1],
      ["start_point_to_data", 2, 0, 1, 0],
    ]);
    // A table known by its name only (no DDL) is counted apart: neither linked nor missing.
    expect(rows.map((r) => r.by_name_only)).toEqual([null, null, null, 0, 1, null, null, null, 1]);
    expect(rows[0]?.missing_examples).toEqual([HEADER_FTL]);
    expect(rows[4]?.missing_examples).toEqual([]);
    expect(rows[8]?.missing_examples).toEqual([JOB]);
    expect(rows[5]?.missing_examples).toEqual([RULE_NO_CODE]);
  });

  it("restricts to a perimeter by path prefixes; a link with nothing in the perimeter has a null ratio", async () => {
    const rows = await run("view:chain_coverage", {
      application: APP,
      prefixes: "src/main/webapp/order/, src/main/java/toy/",
    });
    const by = Object.fromEntries(rows.map((r) => [r.link as string, r]));
    expect(by.screen_to_entry_point).toMatchObject({ total: 2, linked: 2, ratio: 1 });
    expect(by.entry_point_to_code).toMatchObject({ total: 0, linked: 0, ratio: null });
    expect(by.code_to_table).toMatchObject({ total: 2, linked: 1 });
    // Rules and tasks have no path: the prefixes do not apply to them.
    expect(by.rule_to_code).toMatchObject({ total: 2 });
  });

  it("still gives every row for an application that holds nothing", async () => {
    const rows = await run("view:chain_coverage", { application: "application:empty", prefixes: null });
    expect(rows.map((r) => [r.link, r.total, r.ratio])).toHaveLength(9);
    expect(rows.every((r) => r.total === 0 && r.ratio === null)).toBe(true);
  });
});

describe("view:rules_coverage", () => {
  it("lists the rules without code, the methods of a task without a rule, and what belongs to no journey", async () => {
    const rows = await run("view:rules_coverage", { application: APP, prefixes: null });
    expect(rows.map((r) => [r.finding, r.key, r.count])).toEqual([
      ["rule_without_code", RULE_NO_CODE, 1],
      ["method_without_rule", HELPER, 1],
      ["outside_journey", LIST, 3],
      ["outside_journey", HEADER_FTL, 3],
      ["outside_journey", LIST_FTL, 3],
    ]);
    expect(rows[1]?.journeys).toEqual(["order-cancel"]);
  });

  it("restricts the code, templates and entry points to the perimeter, never the rules", async () => {
    const rows = await run("view:rules_coverage", { application: APP, prefixes: "src/main/webapp/includes/" });
    expect(rows.map((r) => [r.finding, r.key])).toEqual([
      ["rule_without_code", RULE_NO_CODE],
      ["outside_journey", HEADER_FTL],
    ]);
  });
});

describe("view:task_code_paths", () => {
  const keyOf = (v: LayerValue | undefined) =>
    v !== null && typeof v === "object" && "$node" in v
      ? String((v as { $node: { props: Record<string, unknown> } }).$node.props.natural_key)
      : "-";
  it("gives what realises a task, with an empty access for a realiser that reaches no table", async () => {
    const rows = await run("view:task_code_paths", { graph: P, task: CONFIRM });
    expect(rows.map((r) => `${keyOf(r.realiser)} ${keyOf(r.data)}`).sort()).toEqual(
      [`${CANCEL} -`, `${SERVICE} -`, `${HELPER} -`, `${CHECK} -`].sort(),
    );
    expect(rows.every((r) => keyOf(r.task) === CONFIRM)).toBe(true);
  });
});

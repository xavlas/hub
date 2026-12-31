// run_view on the fake store (as api.test.ts) with a fake ViewExecutor: the plan check on canned EXPLAIN plans, the
// order of the refusals, parameter binding, row conversion into element references, presentations, paging, and the
// seed views of compose/config/seed-views.ndjson against the plans their indexes give.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/core/index.ts", () => import("./fakes/core.ts"));
vi.mock("../../src/ontology/index.ts", () => import("./fakes/ontology.ts"));
vi.mock("../../src/store/index.ts", () => import("./fakes/store.ts"));

const { createReadApi } = await import("../../src/read/index.ts");
const { checkDraftPlan, checkPlan, parseParameters, planViolations, PROCEDURE_ALLOWLIST } = await import(
  "../../src/read/run-view.ts"
);
const { nodeId, linkId } = await import("./fakes/core.ts");
const { fakeCatalog } = await import("./fakes/ontology.ts");
const { calls, fakeStore, onQuery, resetFakeStore, explainLayer, runLayerBounded } = await import("./fakes/store.ts");
const { emptyData, fakeDb } = await import("./fakes/db.ts");
const { expectCode, graphProps, nodeProps } = await import("./helpers.ts");

import type { DeltaItem, RelationClass } from "../../src/contract/index.ts";
import { LIMITS } from "../../src/contract/index.ts";
import type { ViewExecutor } from "../../src/read/run-view.ts";
import type { BoundedRows, LayerValue, PlanOperator } from "../../src/store/index.ts";
import { CHAIN_PLANS } from "./chain-plans.ts";
import type { FakeData } from "./fakes/db.ts";
import { SHOWCASE_PLANS } from "./showcase-plans.ts";

// ---------------------------------------------------------------------------------------------------------------
// Canned plans (operator types as Neo4j 5 names them, with the "@neo4j" runtime suffix it adds)

function op(operatorType: string, details = "", ...children: PlanOperator[]): PlanOperator {
  return { operatorType: `${operatorType}@neo4j`, details, children };
}

const SEEK_GRAPH_TYPE = op(
  "NodeIndexSeek",
  "RANGE INDEX p:Node(graph_id, type, retired) WHERE graph_id = $graph AND type = $autostring_0 AND retired = $autobool_1",
);
const CLEAN = op("ProduceResults", "process_id, label", op("Projection", "p.process AS process_id", SEEK_GRAPH_TYPE));
const ALL_NODES = op("ProduceResults", "n", op("Filter", "n.label = $x", op("AllNodesScan", "n")));
const CREATE = op("ProduceResults", "", op("EmptyResult", "", op("Create", "(n:Node)", op("Argument"))));
const LOAD_CSV = op("ProduceResults", "row", op("LoadCSV", "row", op("Argument")));
const PROCEDURE = op(
  "ProduceResults",
  "node",
  op("ProcedureCall", "db.index.fulltext.queryNodes($autostring_0, $q) :: (node :: NODE, score :: FLOAT)"),
);
const LABEL_SCAN = op("ProduceResults", "n", op("Filter", "n.retired = false", op("NodeByLabelScan", "n:Node")));
const LABEL_SCAN_ON_GRAPH_ID = op(
  "ProduceResults",
  "n",
  op("Filter", "n.graph_id = $graph AND n.retired = false", op("NodeByLabelScan", "n:Node")),
);
const INDEX_SCAN_WITHOUT_GRAPH_ID = op(
  "ProduceResults",
  "n",
  op("NodeIndexScan", "TEXT INDEX n:Node(label) WHERE label IS NOT NULL"),
);
const INDEX_SCAN_ON_GRAPH_ID = op(
  "ProduceResults",
  "n",
  op("NodeIndexScan", "RANGE INDEX n:Node(graph_id, retired) WHERE graph_id IS NOT NULL AND retired IS NOT NULL"),
);

describe("plan check", () => {
  it("accepts a plan whose leaves are index seeks", () => {
    expect(planViolations(CLEAN)).toEqual([]);
    expect(() => checkPlan(CLEAN)).not.toThrow();
  });

  it.each([
    ["AllNodesScan", ALL_NODES, "partition_scan", "PARTITION_REQUIRED"],
    ["a Create operator", CREATE, "writing_operator", "FORBIDDEN"],
    ["LoadCSV", LOAD_CSV, "load_csv", "FORBIDDEN"],
    ["a procedure call outside the allow list", PROCEDURE, "procedure_call", "FORBIDDEN"],
    ["a NodeByLabelScan not filtered on graph_id", LABEL_SCAN, "partition_scan", "PARTITION_REQUIRED"],
    ["an index scan without graph_id", INDEX_SCAN_WITHOUT_GRAPH_ID, "partition_scan", "PARTITION_REQUIRED"],
  ])("refuses %s", (_name, plan, refusal, code) => {
    expect(planViolations(plan)[0]?.refusal).toBe(refusal);
    try {
      checkPlan(plan);
      expect.unreachable();
    } catch (e) {
      expect((e as { code: string }).code).toBe(code);
      expect((e as { details: { refusal: string } }).details.refusal).toBe(refusal);
    }
  });

  it("accepts the Graph label alone, an id seek and a seek with an equality on anchor_ref or id", () => {
    for (const leaf of [
      op("NodeByLabelScan", "g:Graph"),
      op("NodeUniqueIndexSeekByRange", "UNIQUE g:Graph(id) WHERE id >= $autostring_0"),
      op("NodeByElementIdSeek", "n WHERE elementId(n) = $x"),
      op("NodeIndexSeek", "RANGE INDEX n:Node(anchor_ref, retired) WHERE anchor_ref = $a AND retired = false"),
      op("NodeUniqueIndexSeek", "UNIQUE n:Node(id) WHERE id IN $ids"),
      op(
        "DirectedRelationshipIndexSeek",
        "RANGE INDEX (s)-[r:DEPENDS_ON(cross_graph_target)]->(t) WHERE cross_graph_target = $g",
      ),
    ]) {
      expect(planViolations(op("ProduceResults", "", leaf)), leaf.operatorType).toEqual([]);
    }
  });

  it.each([
    ["a label scan of Node under a filter on graph_id", LABEL_SCAN_ON_GRAPH_ID],
    ["an index scan of an index on graph_id", INDEX_SCAN_ON_GRAPH_ID],
    [
      "a prefix seek that reads the whole graph_id index",
      op(
        "ProduceResults",
        "n",
        op(
          "NodeIndexSeekByRange",
          "RANGE INDEX n:Node(graph_id, retired) WHERE graph_id STARTS WITH $autostring_0 AND retired = false",
        ),
      ),
    ],
    [
      "a range seek on id",
      op("ProduceResults", "n", op("NodeUniqueIndexSeekByRange", "UNIQUE n:Node(id) WHERE id > $autostring_0")),
    ],
    [
      "a seek on a property outside the partition",
      op("ProduceResults", "n", op("NodeIndexSeek", "RANGE INDEX n:Node(label_key) WHERE label_key = $k")),
    ],
    ["a union label scan that names Graph", op("ProduceResults", "n", op("UnionNodeByLabelsScan", "n:Graph|Node"))],
    [
      "a relationship type scan",
      op("ProduceResults", "r", op("DirectedRelationshipTypeScan", "(a)-[r:IMPLEMENTS]->(b)")),
    ],
    ["a count store read", op("ProduceResults", "c", op("NodeCountFromCountStore", "count( (:Node) ) AS c"))],
    [
      "a UNION whose second branch scans",
      op("ProduceResults", "n", op("Distinct", "n", op("Union", "", SEEK_GRAPH_TYPE, op("AllNodesScan", "n")))),
    ],
    [
      "a nested plan, whose leaves the plan does not show",
      op(
        "ProduceResults",
        "n",
        op("Filter", "NestedPlanExistsExpression(AllNodesScan(m)) AND n.retired = false", SEEK_GRAPH_TYPE),
      ),
    ],
  ])("refuses %s as partition_scan", (_name, plan) => {
    expect(planViolations(plan).map((v) => v.refusal)).toContain("partition_scan");
    expect(() => checkPlan(plan)).toThrow(expect.objectContaining({ code: "PARTITION_REQUIRED" }));
  });

  it("does not let a graph_id filter reach a scan below another operator", () => {
    const plan = op(
      "ProduceResults",
      "",
      op("Filter", "n.graph_id = $g", op("Expand(All)", "(m)-[r]->(n)", op("NodeByLabelScan", "m:Node"))),
    );
    expect(planViolations(plan).map((v) => v.refusal)).toEqual(["partition_scan"]);
  });

  it.each([
    [
      "a CALL subquery that writes (SubqueryForeach)",
      op("ProduceResults", "", op("SubqueryForeach", "", SEEK_GRAPH_TYPE, op("Create", "(m)", op("Argument", "")))),
      "writing_operator",
    ],
    ["a FOREACH", op("ProduceResults", "", op("Foreach", "x IN $l", SEEK_GRAPH_TYPE)), "writing_operator"],
    [
      "a procedure called inside a CALL subquery",
      op(
        "ProduceResults",
        "",
        op("Apply", "", SEEK_GRAPH_TYPE, op("ProcedureCall", "db.labels() :: (label :: STRING)")),
      ),
      "procedure_call",
    ],
    [
      "a procedure under UNION",
      op(
        "ProduceResults",
        "",
        op("Union", "", SEEK_GRAPH_TYPE, op("ProcedureCall", "dbms.listConfig() :: (name :: STRING)")),
      ),
      "procedure_call",
    ],
    [
      "load csv written in lower case (the plan names it LoadCSV)",
      op("ProduceResults", "", op("LoadCSV", "line", op("Argument"))),
      "load_csv",
    ],
    [
      "a LoadCsv operator spelled another way",
      op("ProduceResults", "", op("LoadCsv", "line", op("Argument"))),
      "load_csv",
    ],
  ])("refuses %s", (_name, plan, refusal) => {
    expect(planViolations(plan)[0]?.refusal).toBe(refusal);
    expect(() => checkPlan(plan)).toThrow(expect.objectContaining({ code: "FORBIDDEN" }));
  });

  it("allows no procedure at all: the allow list is empty", () => {
    expect(PROCEDURE_ALLOWLIST).toEqual([]);
  });

  it("walks every branch and reports the most severe violation first", () => {
    const plan = op(
      "ProduceResults",
      "",
      op("Apply", "", op("AllNodesScan", "a"), op("SetProperty", "a.x = 1", op("Argument", "a"))),
    );
    expect(planViolations(plan).map((v) => v.refusal)).toEqual(["writing_operator", "partition_scan"]);
  });

  it("refuses every writing operator family by name", () => {
    for (const t of [
      "Merge",
      "Delete",
      "DetachDelete",
      "SetLabels",
      "SetNodePropertiesFromMap",
      "RemoveLabels",
      "Foreach",
      "TransactionForeach",
      "CreateIndex",
      "DropConstraint",
    ]) {
      expect(planViolations(op("ProduceResults", "", op(t, "", SEEK_GRAPH_TYPE)))[0]?.refusal, t).toBe(
        "writing_operator",
      );
    }
    expect(planViolations(op("ProduceResults", "", op("Sort", "", op("Skip", "", SEEK_GRAPH_TYPE))))).toEqual([]);
  });

  it("refuses a missing plan", () => {
    expect(() => checkPlan(null)).toThrow(/no plan/);
  });
});

describe("parameter declarations", () => {
  it("parses name:type and name:type?", () => {
    expect(parseParameters(["graph:graph", "task:string?", "n:integer"])).toEqual([
      { name: "graph", type: "graph", optional: false },
      { name: "task", type: "string", optional: true },
      { name: "n", type: "integer", optional: false },
    ]);
    expect(parseParameters(undefined)).toEqual([]);
  });

  it.each([["graph"], ["graph:map"], ["1x:string"], ["a:string", "a:integer"]])("refuses %s", (...declared) => {
    expect(() => parseParameters(declared)).toThrow(/invalid parameter/);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The operation, on the fake store

const VIEWS = "views";
const PROC = "process/reg";
const KEY = "view:task_code_paths";
const VIEW_ID = nodeId(VIEWS, KEY);

function viewNode(attributes: Record<string, unknown> = {}, overrides: Record<string, unknown> = {}) {
  return nodeProps({
    id: VIEW_ID,
    graph_id: VIEWS,
    natural_key: KEY,
    type: "view",
    ontology: "view",
    label: "Task to code to table paths",
    name: "Task to code to table paths",
    description: "paths",
    cypher: "MATCH (t:Node) WHERE t.graph_id = $graph RETURN t",
    parameters: ["graph:graph", "task:string?"],
    presentation: "paths",
    scope: "graph",
    language: "en",
    ...attributes,
    ...overrides,
  });
}

let data: FakeData;
function load(view: Record<string, unknown>, graphState = "active") {
  data = emptyData();
  data.graphs.push(graphProps({ id: VIEWS, name: VIEWS, ontology: "view", scope: [], state: graphState }));
  data.graphs.push(graphProps({ id: PROC, name: PROC, ontology: "process", scope: ["application:reg"] }));
  data.nodes.push(view);
  onQuery(fakeDb(data));
}

interface Executor extends ViewExecutor {
  explained: { cypher: string; params: Record<string, unknown> }[];
  ran: { params: Record<string, unknown>; bounds: { timeoutMs: number; skip: number; take: number } }[];
}

function executor(plan: PlanOperator | null, result: BoundedRows | (() => never)): Executor {
  const ex: Executor = {
    explained: [],
    ran: [],
    explain: async (cypher, params) => {
      ex.explained.push({ cypher, params });
      return plan;
    },
    run: async (_cypher, params, bounds) => {
      ex.ran.push({ params, bounds });
      return typeof result === "function" ? result() : result;
    },
  };
  return ex;
}

const node = (elementId: string, props: Record<string, unknown>): LayerValue => ({
  $node: { element_id: elementId, props },
});
const rel = (elementId: string, start: string, end: string, props: Record<string, unknown>): LayerValue => ({
  $rel: { element_id: elementId, type: "IMPLEMENTS", start, end, props },
});

const TASK = nodeProps({
  id: nodeId(PROC, "task:s/book"),
  graph_id: PROC,
  natural_key: "task:s/book",
  type: "task",
  label: "Book",
});
const CODE = nodeProps({
  id: "n-00000000000000000000c0de",
  graph_id: "technical/reg",
  natural_key: "method:a#f",
  type: "method",
  label: "f",
});
const IMPL_ID = linkId(PROC, "implements", "implemented_by(method:a#f->task:s/book)");
const IMPL = {
  id: IMPL_ID,
  graph_id: PROC,
  natural_key: "implemented_by(method:a#f->task:s/book)",
  link_type: "implemented_by",
  status: "hypothesis",
  retired: false,
};

beforeEach(() => {
  resetFakeStore();
  explainLayer.mockClear();
  runLayerBounded.mockClear();
});

function api(ex: ViewExecutor) {
  return createReadApi({ store: fakeStore, catalog: fakeCatalog, views: ex });
}

describe("run_view", () => {
  it("runs a view by natural key: binds the parameters, checks the plan, converts rows into element references", async () => {
    load(viewNode());
    const ex = executor(CLEAN, {
      columns: ["task", "implemented_by", "code", "count"],
      rows: [[node("4:t", TASK), rel("5:i", "4:c", "4:t", IMPL), node("4:c", CODE), 3]],
      more: false,
    });
    const out = await api(ex).runView({ view: KEY, parameters: { graph: PROC } });
    expect(ex.explained).toEqual([
      { cypher: "MATCH (t:Node) WHERE t.graph_id = $graph RETURN t", params: { graph: PROC, task: null } },
    ]);
    expect(ex.ran[0]?.bounds).toEqual({ timeoutMs: LIMITS.viewTimeoutMs, skip: 0, take: LIMITS.viewRows });
    expect(out.view).toEqual({
      id: VIEW_ID,
      natural_key: KEY,
      name: "Task to code to table paths",
      presentation: "paths",
      scope: "graph",
      parameters: [
        { name: "graph", type: "graph", optional: false },
        { name: "task", type: "string", optional: true },
      ],
    });
    expect(out.columns).toEqual(["task", "implemented_by", "code", "count"]);
    expect(out.rows[0]?.[0]).toEqual({
      id: TASK.id,
      kind: "node",
      graph_id: PROC,
      type: "task",
      natural_key: "task:s/book",
      label: "Book",
      status: "asserted",
      source_id: null,
      target_id: null,
    });
    expect(out.rows[0]?.[1]).toMatchObject({
      id: IMPL_ID,
      kind: "link",
      type: "implemented_by",
      source_id: CODE.id,
      target_id: TASK.id,
    });
    expect(out.rows[0]?.[3]).toBe(3);
    expect(out.elements?.nodes.map((n) => n.id)).toEqual([TASK.id, CODE.id]);
    expect(out.elements?.links.map((l) => l.id)).toEqual([IMPL_ID]);
    expect(out.process_ids).toBeUndefined();
    expect(out.truncated).toBe(false);
    expect(out.next_cursor).toBeNull();
    expect(out.elapsed_ms).toBeGreaterThanOrEqual(0);
    expect(out.applying_graphs).toEqual([]);
    expect(calls.every((c) => c.mode === "layer")).toBe(true);
  });

  it("reads the endpoints of a link returned without its nodes with one id seek per class", async () => {
    load(viewNode({ presentation: "table" }));
    onQuery((q, params) =>
      q.startsWith("UNWIND $ids AS lid MATCH (s)-[r:IMPLEMENTS {id: lid}]->(t)")
        ? (params.ids as string[]).map((id) => ({ id, source_id: CODE.id, target_id: TASK.id }))
        : undefined,
    );
    const ex = executor(CLEAN, { columns: ["l"], rows: [[rel("5:i", "4:c", "4:t", IMPL)]], more: false });
    const out = await api(ex).runView({ view: VIEW_ID, parameters: { graph: PROC } });
    expect(out.rows[0]?.[0]).toMatchObject({ id: IMPL_ID, source_id: CODE.id, target_id: TASK.id });
    expect(out.elements).toBeUndefined();
  });

  it("returns the process ids of a bpmn view and pages with a cursor", async () => {
    load(viewNode({ presentation: "bpmn" }));
    const ex = executor(CLEAN, {
      columns: ["label", "process_id"],
      rows: [
        ["Settlement", "settlement"],
        ["Settlement again", "settlement"],
        ["Payment", "payment"],
      ],
      more: true,
    });
    const out = await api(ex).runView({ view: KEY, parameters: { graph: PROC }, limit: 3 });
    expect(out.process_ids).toEqual(["settlement", "payment"]);
    expect(out.truncated).toBe(true);
    expect(out.next_cursor).not.toBeNull();
    await api(ex).runView({ view: KEY, parameters: { graph: PROC }, limit: 3, cursor: out.next_cursor as string });
    expect(ex.ran[1]?.bounds).toEqual({ timeoutMs: LIMITS.viewTimeoutMs, skip: 3, take: 3 });
    const otherView = Buffer.from(JSON.stringify({ k: "view", v: "n-other", o: 3 })).toString("base64url");
    await expectCode(
      () => api(ex).runView({ view: KEY, parameters: { graph: PROC }, cursor: otherView }),
      "INVALID_ARGUMENT",
    );
    const far = Buffer.from(JSON.stringify({ k: "view", v: VIEW_ID, o: LIMITS.viewOffsetMax + 1 })).toString(
      "base64url",
    );
    await expectCode(() => api(ex).runView({ view: KEY, parameters: { graph: PROC }, cursor: far }), "LIMIT_EXCEEDED");
  });

  it("caps the elements of a map at viewNodes nodes and flags truncated", async () => {
    load(viewNode({ presentation: "map" }));
    const rows: LayerValue[][] = [];
    for (let k = 0; k <= LIMITS.viewNodes; k++) {
      rows.push([node(`4:${k}`, nodeProps({ id: `n-${String(k).padStart(24, "0")}`, graph_id: PROC }))]);
    }
    const out = await api(executor(CLEAN, { columns: ["n"], rows, more: false })).runView({
      view: KEY,
      parameters: { graph: PROC },
    });
    expect(out.rows).toHaveLength(LIMITS.viewNodes + 1);
    expect(out.elements?.nodes).toHaveLength(LIMITS.viewNodes);
    expect(out.truncated).toBe(true);
  });

  it("refuses in order: unknown view, retired view, views being applied", async () => {
    load(viewNode());
    const ex = executor(CLEAN, { columns: [], rows: [], more: false });
    await expectCode(() => api(ex).runView({ view: "view:nothing", parameters: { graph: PROC } }), "NOT_FOUND");
    await expectCode(() => api(ex).runView({ view: "nothing", parameters: {} }), "INVALID_ARGUMENT");
    resetFakeStore();
    load(viewNode({}, { retired: true }));
    await expect(api(ex).runView({ view: KEY, parameters: { graph: PROC } })).rejects.toMatchObject({
      code: "NOT_FOUND",
      details: { refusal: "view_retired" },
    });
    resetFakeStore();
    load(viewNode(), "applying");
    await expect(api(ex).runView({ view: KEY, parameters: { graph: PROC } })).rejects.toMatchObject({
      code: "CONFLICT",
      details: { refusal: "views_applying" },
    });
    expect(ex.explained).toEqual([]);
  });

  it("refuses a node of graph views that is not a view, and a node of another graph", async () => {
    load(viewNode({}, { type: "other" }));
    const ex = executor(CLEAN, { columns: [], rows: [], more: false });
    await expect(api(ex).runView({ view: KEY, parameters: { graph: PROC } })).rejects.toMatchObject({
      details: { refusal: "view_not_found" },
    });
  });

  it.each([
    [{}, "missing_parameter"],
    [{ graph: PROC, other: 1 }, "undeclared_parameter"],
    [{ graph: 3 }, "parameter_type"],
    [{ graph: PROC, task: true }, "parameter_type"],
  ])("refuses parameters %j with %s before any plan", async (parameters, refusal) => {
    load(viewNode());
    const ex = executor(CLEAN, { columns: [], rows: [], more: false });
    await expect(api(ex).runView({ view: KEY, parameters })).rejects.toMatchObject({
      code: "INVALID_ARGUMENT",
      details: { refusal },
    });
    expect(ex.explained).toEqual([]);
  });

  it("checks the types integer, boolean and anchor", async () => {
    load(viewNode({ parameters: ["n:integer", "b:boolean", "a:anchor"] }));
    const ex = executor(CLEAN, { columns: [], rows: [], more: false });
    const run = (parameters: Record<string, string | number | boolean>) => api(ex).runView({ view: KEY, parameters });
    await run({ n: 2, b: false, a: "application:reg" });
    expect(ex.explained[0]?.params).toEqual({ n: 2, b: false, a: "application:reg" });
    await expect(run({ n: 2.5, b: false, a: "application:reg" })).rejects.toMatchObject({
      details: { parameter: "n" },
    });
    await expect(run({ n: 2, b: "no", a: "application:reg" })).rejects.toMatchObject({ details: { parameter: "b" } });
    await expect(run({ n: 2, b: true, a: "pilot" })).rejects.toMatchObject({ details: { parameter: "a" } });
  });

  it("never runs a view whose plan is refused", async () => {
    load(viewNode());
    for (const plan of [ALL_NODES, CREATE, LOAD_CSV, PROCEDURE, LABEL_SCAN]) {
      const ex = executor(plan, { columns: [], rows: [], more: false });
      await expect(api(ex).runView({ view: KEY, parameters: { graph: PROC } })).rejects.toHaveProperty(
        "details.refusal",
      );
      expect(ex.ran).toEqual([]);
    }
  });

  it("binds a parameter holding Cypher as a value: the text explained and run is the stored text", async () => {
    load(viewNode());
    const ex = executor(CLEAN, { columns: [], rows: [], more: false });
    const injected = "x' OR true WITH 1 AS x MATCH (n) DETACH DELETE n //";
    await api(ex).runView({ view: KEY, parameters: { graph: PROC, task: injected } });
    expect(ex.explained).toEqual([
      { cypher: "MATCH (t:Node) WHERE t.graph_id = $graph RETURN t", params: { graph: PROC, task: injected } },
    ]);
    expect(ex.ran[0]?.params).toEqual({ graph: PROC, task: injected });
  });

  describe("a draft (views, lot 2)", () => {
    const CYPHER = "MATCH (t:Node) WHERE t.graph_id = $graph RETURN t";
    const draft = { cypher: CYPHER, parameters: ["graph:graph", "task:string?"] };
    const empty = { columns: ["t"], rows: [], more: false };

    it("runs the text given, with the checks and bounds of a stored view, and stores nothing", async () => {
      const before = structuredClone(data.nodes);
      const ex = executor(CLEAN, { columns: ["n"], rows: [[1]], more: true });
      const out = await api(ex).runView({ draft, parameters: { graph: PROC }, limit: 1 });
      expect(ex.explained).toEqual([{ cypher: CYPHER, params: { graph: PROC, task: null } }]);
      expect(ex.ran[0]?.bounds).toEqual({ timeoutMs: LIMITS.viewTimeoutMs, skip: 0, take: 1 });
      expect(out).toMatchObject({ columns: ["n"], rows: [[1]], truncated: true, view: { presentation: "table" } });
      // the next page is that of the same text, not of an edited one
      const next = { parameters: { graph: PROC }, cursor: out.next_cursor as string, limit: 1 };
      await api(ex).runView({ draft, ...next });
      expect(ex.ran[1]?.bounds.skip).toBe(1);
      await expectCode(
        () => api(ex).runView({ draft: { ...draft, cypher: `${CYPHER} LIMIT 5` }, ...next }),
        "INVALID_ARGUMENT",
      );
      expect(data.nodes).toEqual(before);
    });

    it("refuses both a view and a draft, or neither", async () => {
      const ex = executor(CLEAN, empty);
      await expectCode(() => api(ex).runView({}), "INVALID_ARGUMENT");
      await expectCode(() => api(ex).runView({ view: KEY, draft }), "INVALID_ARGUMENT");
      expect(ex.explained).toEqual([]);
    });

    it("never runs a refused plan, nor one that reads outside the read layer", async () => {
      const seek = (type: string, details: string) => op("ProduceResults", "s", op(type, details));
      const outside = [
        seek("NodeIndexSeek", "RANGE INDEX s:Submission(graph_id, status) WHERE graph_id = $graph"),
        seek("NodeUniqueIndexSeek", "UNIQUE h:_Hub(id) WHERE id = $graph"),
        seek("NodeByElementIdSeek", "s WHERE elementId(s) = $graph"),
      ];
      for (const [plans, refusal] of [
        [[ALL_NODES, LABEL_SCAN], "partition_scan"],
        [[CREATE], "writing_operator"],
        [outside, "beyond_read_layer"],
      ] as const)
        for (const plan of plans) {
          const ex = executor(plan, empty);
          await expect(api(ex).runView({ draft, parameters: { graph: PROC } })).rejects.toMatchObject({
            details: { refusal },
          });
          expect(ex.ran).toEqual([]);
        }
      // every view the hub ships could have been tried as a draft
      for (const it of SEED.items)
        expect(() => checkDraftPlan(SEED_PLANS[it.key] as PlanOperator), it.key).not.toThrow();
    });

    it("says what to correct in the draft, never to submit the view again", async () => {
      const fail = (code: string, phase: "explain" | "run"): ViewExecutor => {
        const thrown = () => {
          throw Object.assign(new Error("near line 1"), { code });
        };
        return { ...executor(CLEAN, empty), [phase]: thrown };
      };
      for (const [code, phase, refusal] of [
        ["Neo.ClientError.Statement.SyntaxError", "explain", "plan_unavailable"],
        ["Neo.ClientError.Statement.ParameterMissing", "explain", "invalid_declaration"],
        ["Neo.ClientError.Statement.TypeError", "run", "invalid_declaration"],
        ["Neo.TransientError.General.MemoryPoolOutOfMemoryError", "run", "memory"],
      ] as const) {
        const said = await api(fail(code, phase))
          .runView({ draft, parameters: { graph: PROC } })
          .then(
            () => null,
            (e: unknown) => e as { hint: string; details: unknown },
          );
        expect(said?.details, code).toMatchObject({ refusal });
        expect(said?.hint, code).toContain("Correct the draft and try it again; nothing was stored.");
        expect(said?.hint, code).not.toContain("submission");
      }
    });
  });

  it("maps Neo4j errors: timeout, write in read mode, a plan error, an undeclared $parameter", async () => {
    load(viewNode());
    const failing = (code: string) => () => {
      throw Object.assign(new Error(code), { code });
    };
    await expect(
      api(executor(CLEAN, failing("Neo.ClientError.Transaction.TransactionTimedOutClientConfiguration"))).runView({
        view: KEY,
        parameters: { graph: PROC },
      }),
    ).rejects.toMatchObject({ code: "LIMIT_EXCEEDED", details: { refusal: "timeout" } });
    await expect(
      api(executor(CLEAN, failing("Neo.ClientError.Statement.AccessMode"))).runView({
        view: KEY,
        parameters: { graph: PROC },
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN", details: { refusal: "write_refused" } });
    const badPlan: ViewExecutor = {
      explain: failing("Neo.ClientError.Statement.SyntaxError"),
      run: failing("never"),
    };
    await expect(api(badPlan).runView({ view: KEY, parameters: { graph: PROC } })).rejects.toMatchObject({
      code: "INVALID_STATE",
      details: { refusal: "plan_unavailable" },
    });
    const missing: ViewExecutor = {
      explain: failing("Neo.ClientError.Statement.ParameterMissing"),
      run: failing("never"),
    };
    await expect(api(missing).runView({ view: KEY, parameters: { graph: PROC } })).rejects.toMatchObject({
      details: { refusal: "invalid_declaration" },
    });
  });

  it("refuses a stored view without Cypher or with a malformed declaration", async () => {
    const ex = executor(CLEAN, { columns: [], rows: [], more: false });
    load(viewNode({ cypher: " " }));
    await expect(api(ex).runView({ view: KEY, parameters: { graph: PROC } })).rejects.toMatchObject({
      code: "INVALID_STATE",
      details: { refusal: "invalid_declaration" },
    });
    resetFakeStore();
    load(viewNode({ parameters: ["graph"] }));
    await expect(api(ex).runView({ view: KEY, parameters: { graph: PROC } })).rejects.toMatchObject({
      details: { refusal: "invalid_declaration" },
    });
  });

  it("lists the graph parameters being applied", async () => {
    load(viewNode());
    data.graphs[1] = { ...data.graphs[1], state: "applying" };
    const out = await api(executor(CLEAN, { columns: [], rows: [], more: false })).runView({
      view: KEY,
      parameters: { graph: PROC },
    });
    expect(out.applying_graphs).toEqual([PROC]);
  });

  it("goes to Neo4j through the store's reader-driver functions by default", async () => {
    load(viewNode());
    const read = createReadApi({ store: fakeStore, catalog: fakeCatalog });
    await expect(read.runView({ view: KEY, parameters: { graph: PROC } })).rejects.toMatchObject({
      details: { refusal: "plan_unavailable" },
    });
    expect(explainLayer).toHaveBeenCalledWith(fakeStore, "MATCH (t:Node) WHERE t.graph_id = $graph RETURN t", {
      graph: PROC,
      task: null,
    });
    expect(runLayerBounded).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Seed views

const SEED_LINES = readFileSync(new URL("../../../compose/config/seed-views.ndjson", import.meta.url), "utf8")
  .split("\n")
  .filter((l) => l.trim() !== "")
  .map((l) => JSON.parse(l) as Record<string, unknown>);
const SEED = {
  header: (SEED_LINES[0] as { header: { graph: string; ontology: string } }).header,
  items: SEED_LINES.slice(1) as unknown as (DeltaItem & { op: "upsert_node" })[],
};

/**
 * The first part of the six anchor-scoped views (anchors@1.1.0): the application and the applications it contains
 * (one level, application_contains, at most 200), read from the anchors graph by the unique index
 * Node(graph_id, natural_key) with the equalities graph_id = 'anchors' and natural_key = $application, then one
 * expansion along the containment link. The graphs of the Graph label are then ranged by id and filtered on the scope.
 */
const ANCHORS_OF = (): PlanOperator =>
  op(
    "EagerAggregation",
    "collect(b.natural_key) + [$application] AS anchors",
    op(
      "Top",
      "b.natural_key ASC LIMIT 200",
      op(
        "Filter",
        "c.link_type = $autostring_1 AND NOT c.retired AND b.retired = false",
        op(
          "OptionalExpand(All)",
          "(a)-[c:CONTAINS]->(b)",
          op(
            "NodeUniqueIndexSeek",
            "UNIQUE a:Node(graph_id, natural_key) WHERE graph_id = $autostring_0 AND natural_key = $application",
          ),
        ),
      ),
    ),
  );

/**
 * The plans the seed views get from the indexes of docs/READ-LAYER.md (to be confirmed by EXPLAIN on the local hub):
 * - process_bpmn: an equality on graph_id, type and retired, with the hint, seeks Node(graph_id, type, retired).
 * - task_code_paths: the same seek for the tasks, then expands from them (Expand, OptionalExpand under Apply with an
 *   Argument leaf): the links that realise a task (ui_realizes, engine_realizes, implemented_by, 500 at most), then
 *   from each realiser the accesses of a data_access graph.
 * - tables_without_ddl: the Graph(id) unique index ranged by id >= '' (as db.ts graphsScopedOn), then, under Apply,
 *   a seek of Node(graph_id, status, retired) with graph_id = g.id; the access links are expanded from the objects.
 */
const SEED_PLANS: Record<string, PlanOperator> = {
  "view:process_bpmn": op(
    "ProduceResults",
    "",
    op("Top", "process_id ASC LIMIT 100", op("Projection", "", SEEK_GRAPH_TYPE)),
  ),
  "view:task_code_paths": op(
    "ProduceResults",
    "",
    op(
      "Top",
      "LIMIT 1000",
      op(
        "Apply",
        "",
        op(
          "Top",
          "t.natural_key ASC, i.link_type ASC, c.natural_key ASC LIMIT 500",
          op(
            "Filter",
            "i.graph_id = $graph AND i.link_type IN $autolist_1 AND i.retired = false",
            op(
              "Expand(All)",
              "(t)<-[i:IMPLEMENTS]-(c)",
              op(
                "Top",
                "t.natural_key ASC LIMIT 100",
                op(
                  "Filter",
                  "$task IS NULL OR t.natural_key = $task",
                  op(
                    "NodeIndexSeek",
                    "RANGE INDEX t:Node(graph_id, type, retired) WHERE graph_id = $graph AND type = $autostring_0 AND retired = $autobool_0",
                  ),
                ),
              ),
            ),
          ),
        ),
        op(
          "Optional",
          "",
          op(
            "Filter",
            "a.retired = false AND a.graph_id STARTS WITH $autostring_2 AND d.type IN $autolist_2",
            op("Expand(All)", "(c)-[a:DEPENDS_ON]->(d)", op("Argument", "c")),
          ),
        ),
      ),
    ),
  ),
  "view:tables_without_ddl": op(
    "ProduceResults",
    "",
    op(
      "Top",
      "users DESC, name ASC LIMIT 1000",
      op(
        "EagerAggregation",
        "o, count(DISTINCT s) AS users",
        op(
          "Filter",
          "r.retired = false AND r.graph_id STARTS WITH $autostring_3",
          op(
            "Expand(All)",
            "(o)<-[r:DEPENDS_ON]-(s)",
            op(
              "Apply",
              "",
              op(
                "Top",
                "g.id ASC LIMIT 20",
                op(
                  "Filter",
                  "any(s IN anchors WHERE s IN g.scope) AND g.ontology IN $autolist_0",
                  op(
                    "Apply",
                    "",
                    ANCHORS_OF(),
                    op("NodeUniqueIndexSeekByRange", "UNIQUE g:Graph(id) WHERE id >= $autostring_0"),
                  ),
                ),
              ),
              op(
                "Filter",
                "o.type IN $autolist_1 OR ...",
                op(
                  "NodeIndexSeek",
                  "RANGE INDEX o:Node(graph_id, status, retired) WHERE graph_id = g.id AND status = $autostring_2 AND retired = $autobool_0",
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  ),
  ...FIELD_PLANS(),
  ...PLATFORM_PLANS(),
  ...COVERAGE_PLANS(),
  ...CHAIN_PLANS(),
  // KERNEL-FRESHNESS point 1: the elements of the graph by Node(graph_id, retired), their links expanded in a pattern comprehension (no join possible).
  "view:to_review": op(
    "ProduceResults",
    "",
    op(
      "Top",
      "since_version ASC, element_label ASC LIMIT 500",
      op(
        "Projection",
        "",
        op(
          "Unwind",
          "lc",
          op(
            "RollUpApply",
            "",
            op(
              "NodeIndexSeek",
              "RANGE INDEX e:Node(graph_id, retired) WHERE graph_id = $graph AND retired = $autobool_0",
            ),
            op("Filter", "NOT l.retired AND NOT c.retired", op("Expand(All)", "(e)-[l]-(c)", op("Argument", "e"))),
          ),
        ),
      ),
    ),
  ), // Lot 2 (AGENTIC-SETUP-DESIGN section 5): the parts of the landscape by Node(graph_id, type, retired), the graphs of
  // their repositories by the Graph(id) range, then two aggregations over those graphs by Node(graph_id, retired) and
  // DEPENDS_ON(graph_id, link_type, retired), each collected into one row.
  "view:parts_status": op(
    "ProduceResults",
    "",
    op(
      "Top",
      "part ASC LIMIT 1000",
      op(
        "Projection",
        "",
        op(
          "Unwind",
          "parts AS p",
          op(
            "Apply",
            "",
            op(
              "Apply",
              "",
              op(
                "EagerAggregation",
                "parts, collect(g.id) AS gids",
                op(
                  "Apply",
                  "",
                  op(
                    "Projection",
                    "[x IN parts | $autostring_3 + x.repository] AS repos",
                    op(
                      "EagerAggregation",
                      "collect(p) AS parts",
                      op(
                        "NodeIndexSeek",
                        "RANGE INDEX p:Node(graph_id, type, retired) WHERE graph_id = $autostring_0 + substring($application, $autoint_1) AND type = $autostring_2 AND retired = $autobool_0",
                      ),
                    ),
                  ),
                  op(
                    "Optional",
                    "parts, repos",
                    op(
                      "Filter",
                      "any(s IN repos WHERE s IN g.scope) AND g.ontology IN $autolist_0",
                      op("NodeUniqueIndexSeekByRange", "UNIQUE g:Graph(id) WHERE id >= $autostring_4"),
                    ),
                  ),
                ),
              ),
              op(
                "EagerAggregation",
                "collect({part: part, files: files}) AS counts",
                op(
                  "EagerAggregation",
                  "coalesce(n.application, n.library) AS part, sum(...) AS files",
                  op(
                    "Optional",
                    "gids",
                    op(
                      "Filter",
                      "n.application IS NOT NULL OR n.library IS NOT NULL",
                      op(
                        "NodeIndexSeek",
                        "RANGE INDEX n:Node(graph_id, retired) WHERE graph_id IN gids AND retired = $autobool_0",
                      ),
                    ),
                  ),
                ),
              ),
            ),
            op(
              "EagerAggregation",
              "collect({part: part, data_links: data_links}) AS data",
              op(
                "EagerAggregation",
                "coalesce(m.application, m.library) AS part, count(r) AS data_links",
                op(
                  "Optional",
                  "gids",
                  op(
                    "DirectedRelationshipIndexSeek",
                    "RANGE INDEX (m)-[r:DEPENDS_ON(graph_id, link_type, retired)]->(anon_0) WHERE graph_id IN gids AND link_type IN $autolist_1 AND retired = $autobool_0",
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  ),
  // The map of the parts: the parts by Node(graph_id, type, retired), the graphs by the Graph(id) range, then under Apply a
  // UNION of DEPENDS_ON(graph_id, link_type, retired) seeks with graph_id IN gids; the consumer of a channel is expanded
  // from the channel. Everything after is list arithmetic on one row.
  "view:parts_map": op(
    "ProduceResults",
    "",
    op(
      "Top",
      "row.target IS NOT NULL ASC, row.count DESC LIMIT 1000",
      op(
        "Unwind",
        "row",
        op(
          "EagerAggregation",
          "parts, parts_out, collect(...) AS links",
          op(
            "Apply",
            "",
            op(
              "EagerAggregation",
              "parts, parts_out, collect(g.id) AS gids, collect({...}) AS owners",
              op(
                "Apply",
                "",
                op(
                  "EagerAggregation",
                  "collect(p) AS every_part",
                  op(
                    "NodeIndexSeek",
                    "RANGE INDEX p:Node(graph_id, type, retired) WHERE graph_id = $autostring_0 + substring($application, $autoint_1) AND type = $autostring_2 AND retired = $autobool_0",
                  ),
                ),
                op(
                  "Optional",
                  "parts, parts_out, repos",
                  op(
                    "Filter",
                    "g.id = $autostring_0 + substring($application, $autoint_1) OR any(s IN repos WHERE s IN g.scope) AND g.ontology IN $autolist_0",
                    op("NodeUniqueIndexSeekByRange", "UNIQUE g:Graph(id) WHERE id >= $autostring_3"),
                  ),
                ),
              ),
            ),
            op(
              "Union",
              "",
              op(
                "Union",
                "",
                op(
                  "EagerAggregation",
                  "source, target, link_type, level, count(r) AS n",
                  op(
                    "DirectedRelationshipIndexSeek",
                    "RANGE INDEX (a)-[r:DEPENDS_ON(graph_id, link_type, retired)]->(b) WHERE graph_id IN gids AND link_type IN $autolist_1 AND retired = $autobool_0",
                  ),
                ),
                op(
                  "EagerAggregation",
                  "source, target, link_type, level, count(DISTINCT ch) AS n",
                  op(
                    "Filter",
                    "y.link_type = $autostring_5 AND y.retired = false",
                    op(
                      "Expand(All)",
                      "(ch)<-[y:DEPENDS_ON]-(s)",
                      op(
                        "Filter",
                        "ch.type = $autostring_4",
                        op(
                          "DirectedRelationshipIndexSeek",
                          "RANGE INDEX (m)-[x:DEPENDS_ON(graph_id, link_type, retired)]->(ch) WHERE graph_id IN gids AND link_type = $autostring_6 AND retired = $autobool_0",
                        ),
                      ),
                    ),
                  ),
                ),
              ),
              op("Projection", "null AS source", op("Argument", "gids")),
            ),
          ),
        ),
      ),
    ),
  ),
  // The components of one part (EXPLAIN on the OFBiz hub, 2026-12-21): the part by the unique key, its components
  // split into prefixes under Apply from an Argument, the graphs by the Graph(id) range, then under Apply a UNION of
  // DEPENDS_ON and IMPLEMENTS(graph_id, link_type, retired) seeks with graph_id IN gids, aggregated by component pair.
  "view:part_components": op(
    "ProduceResults",
    "",
    op(
      "Top",
      "target IS NOT NULL ASC, count DESC, source ASC, target ASC, label ASC LIMIT 1000",
      op(
        "Unwind",
        "row",
        op(
          "EagerAggregation",
          "comps, collect(...) AS edges, sum(...) AS outside",
          op(
            "EagerAggregation",
            "comps, y.ca AS ca, cb, y.level AS level, sum(y.n) AS n",
            op(
              "Unwind",
              "incoming AS y",
              op(
                "Projection",
                "head([x IN prefixes WHERE fb STARTS WITH x.prefix OR x.path = fb | x.name]) AS cb",
                op(
                  "Apply",
                  "",
                  op(
                    "EagerAggregation",
                    "comps, prefixes, collect({ca: head([x IN prefixes WHERE fa STARTS WITH x.prefix OR x.path = fa | x.name]), outgoing: outgoing}) AS files",
                    op(
                      "Apply",
                      "",
                      op(
                        "Apply",
                        "",
                        op(
                          "EagerAggregation",
                          "comps, prefixes, collect(g.id) AS gids",
                          op(
                            "Apply",
                            "",
                            op(
                              "Apply",
                              "",
                              op(
                                "Projection",
                                "[c IN [e IN coalesce(p.components, $autolist_12) | split(e, $autostring_11)] ...] AS comps",
                                op(
                                  "NodeUniqueIndexSeek",
                                  "UNIQUE p:Node(graph_id, natural_key) WHERE graph_id = $autostring_0 + substring($application, $autoint_1) AND natural_key = $autostring_2 + $part",
                                ),
                              ),
                              op(
                                "EagerAggregation",
                                "collect({...}) AS prefixes",
                                op(
                                  "Sort",
                                  "size(x) DESC",
                                  op("Unwind", "c.paths AS x", op("Unwind", "comps AS c", op("Argument", "comps"))),
                                ),
                              ),
                            ),
                            op(
                              "Optional",
                              "p, comps, prefixes",
                              op(
                                "Filter",
                                "g.ontology = $autostring_18 AND ($autostring_17 + p.repository) IN g.scope",
                                op("NodeUniqueIndexSeekByRange", "UNIQUE g:Graph(id) WHERE id >= $autostring_16"),
                              ),
                            ),
                          ),
                        ),
                        op(
                          "EagerAggregation",
                          "collect({fa: fa, fb: fb, level: level, n: n}) AS pairs",
                          op(
                            "Apply",
                            "",
                            op("Argument", "gids"),
                            op(
                              "Union",
                              "",
                              op(
                                "EagerAggregation",
                                "a.file_path AS fa, b.file_path AS fb, level, count(r) AS n",
                                op(
                                  "DirectedRelationshipIndexSeek",
                                  "RANGE INDEX (a)-[r:DEPENDS_ON(graph_id, link_type, retired)]->(b) WHERE graph_id IN gids AND link_type IN $autolist_19 AND retired = false",
                                ),
                              ),
                              op(
                                "EagerAggregation",
                                "a.file_path AS fa, b.file_path AS fb, level, count(r) AS n",
                                op(
                                  "DirectedRelationshipIndexSeek",
                                  "RANGE INDEX (a)-[r:IMPLEMENTS(graph_id, link_type, retired)]->(b) WHERE graph_id IN gids AND link_type = $autostring_22 AND retired = false",
                                ),
                              ),
                            ),
                          ),
                        ),
                        op(
                          "EagerAggregation",
                          "y.fa AS fa, collect(y) AS outgoing",
                          op("Unwind", "pairs AS y", op("Argument", "pairs")),
                        ),
                      ),
                    ),
                    op(
                      "EagerAggregation",
                      "fb, collect({ca: ca, level: level, n: n}) AS incoming",
                      op(
                        "EagerAggregation",
                        "y.fb AS fb, f.ca AS ca, y.level AS level, sum(y.n) AS n",
                        op("Unwind", "f.outgoing AS y", op("Unwind", "files AS f", op("Argument", "files"))),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  ),
  // The types of one part: its landscape node by the unique key, its components split into prefixes under Apply from an
  // Argument (for the optional component), the technical graphs of its repository by the Graph(id) range, then a seek
  // of Node(graph_id, type, retired) with graph_id IN gids and type IN the type kinds.
  "view:part_types": op(
    "ProduceResults",
    "graph, key, name, kind, file, line, members, used_by",
    op(
      "Projection",
      "cache[n.file_path] AS file, cache[n.name] AS name, cache[n.start_line] AS line, cache[n.graph_id] AS graph",
      op(
        "CacheProperties",
        "cache[n.file_path], cache[n.name], cache[n.start_line], cache[n.graph_id]",
        op(
          "Top",
          "`kind = $autostring_22` ASC, `members + used_by` DESC, key ASC LIMIT 500",
          op(
            "Projection",
            "kind = $autostring_22 AS `kind = $autostring_22`, members + used_by AS `members + used_by`",
            op(
              "Projection",
              "cache[n.natural_key] AS key, cache[n.type] AS kind",
              op(
                "CacheProperties",
                "cache[n.natural_key], cache[n.type]",
                op(
                  "Apply",
                  "",
                  op(
                    "Apply",
                    "",
                    op(
                      "Filter",
                      "(coalesce(n.application, n.library, head([o IN owners WHERE o.id = cache[n.graph_id]]).app) = $part AND ($component IS NULL OR head([x IN prefixes WHERE cache[n.file_path] = x.path OR cache[n.file_path] STARTS WITH x.prefix | x.name]) = $component))",
                      op(
                        "Apply",
                        "",
                        op(
                          "EagerAggregation",
                          "prefixes, collect(cache[g.id]) AS gids, collect({id: cache[g.id], app: substring(head([s IN cache[g.scope] WHERE s STARTS WITH $autostring_16]), $autoint_17)}) AS owners",
                          op(
                            "Filter",
                            "g.ontology = $autostring_15 AND ($autostring_14 + p.repository) IN cache[g.scope]",
                            op(
                              "Apply",
                              "",
                              op(
                                "Apply",
                                "",
                                op(
                                  "Filter",
                                  "p.retired = false",
                                  op(
                                    "NodeUniqueIndexSeek",
                                    "UNIQUE p:Node(graph_id, natural_key) WHERE graph_id = $autostring_0 + substring($application, $autoint_1) AND natural_key = $autostring_2 + $part",
                                  ),
                                ),
                                op(
                                  "EagerAggregation",
                                  "collect({name: name, path: x, prefix: CASE\n  WHEN x = $autostring_10 THEN $autostring_11\n  ELSE x + $autostring_12\nEND}) AS prefixes",
                                  op(
                                    "Projection",
                                    "c[$autoint_9] AS name",
                                    op(
                                      "Sort",
                                      "`size(x)` DESC",
                                      op(
                                        "Projection",
                                        "size(x) AS `size(x)`",
                                        op(
                                          "Unwind",
                                          "c[$autoint_8..] AS x",
                                          op(
                                            "Unwind",
                                            "[c IN [e IN coalesce(p.components, $autolist_7) | split(e, $autostring_6)] WHERE size(c) >= $autoint_3 AND NOT c[$autoint_4] = $autostring_5] AS c",
                                            op("Argument", "p"),
                                          ),
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                              op(
                                "NodeUniqueIndexSeekByRange",
                                "UNIQUE g:Graph(id) WHERE id >= $autostring_13, cache[g.id]",
                              ),
                            ),
                          ),
                        ),
                        op(
                          "NodeIndexSeek",
                          "RANGE INDEX n:Node(graph_id, type, retired) WHERE graph_id IN gids AND type IN $autolist_18 AND retired = false, cache[n.graph_id], cache[n.type]",
                        ),
                      ),
                    ),
                    op(
                      "EagerAggregation",
                      "count(*) AS members",
                      op(
                        "Filter",
                        "(c.retired = false AND m.retired = false) AND m.type IN $autolist_19 AND m:Node",
                        op("Expand(All)", "(n)-[c:CONTAINS]->(m)", op("Argument", "n")),
                      ),
                    ),
                  ),
                  op(
                    "EagerAggregation",
                    "count(*) AS used_by",
                    op(
                      "Filter",
                      "d.retired = false AND anon_2:Node",
                      op("Expand(All)", "(n)<-[d:DEPENDS_ON]-(anon_2)", op("Argument", "n")),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  ),
  // The methods of one type: the type by the unique key of its graph, then one expansion along contains.
  "view:type_methods": op(
    "ProduceResults",
    "",
    op(
      "Top",
      "calls + called_by DESC, key ASC LIMIT 500",
      op(
        "Projection",
        "size(...) AS calls, size(...) AS called_by",
        op(
          "Filter",
          "c.retired = false AND m.retired = false AND m.type IN $autolist_0",
          op(
            "Expand(All)",
            "(t)-[c:CONTAINS]->(m)",
            op(
              "NodeUniqueIndexSeek",
              "UNIQUE t:Node(graph_id, natural_key) WHERE graph_id = $graph AND natural_key = $type",
            ),
          ),
        ),
      ),
    ),
  ),
  ...SHOWCASE_PLANS(),
};

/**
 * The plans of the five views of the brief assessment (FIELD-BRIEF decision 6) and the two of the Fast Design View
 * (FDV-BRIEF decision 2), from the same indexes, to be confirmed by EXPLAIN on the local hub:
 * - initiative_impact_perimeter: the unique index Node(graph_id, natural_key) with two equalities, then expands;
 * - initiative_impacts, initiative_anchoring, initiative_epics and process_target_coverage: Node(graph_id, type, retired)
 *   (the hint), type IN for the last;
 * - datum_whereabouts and perimeter_resources: Graph(id) ranged by id >= '' and aggregated into gids, then under Apply
 *   a seek of Node(graph_id, natural_key) or Node(graph_id, type, retired) with graph_id IN gids.
 */
function FIELD_PLANS(): Record<string, PlanOperator> {
  const graphsOf = (filter: string) =>
    op(
      "EagerAggregation",
      "collect(g.id) AS gids",
      op(
        "Filter",
        filter,
        op("Apply", "", ANCHORS_OF(), op("NodeUniqueIndexSeekByRange", "UNIQUE g:Graph(id) WHERE id >= $autostring_0")),
      ),
    );
  /**
   * The graphs of a component's platform (DECISIONS 25.10): the parent anchor by the unique key of the component's
   * anchor and one incoming CONTAINS, at most 5, then the Graph(id) range filtered on the scope and the ontology.
   */
  const platformGraphs = (gids: PlanOperator) =>
    op(
      "EagerAggregation",
      "gids, gids + collect(h.id) AS reach",
      op(
        "Apply",
        "",
        op(
          "EagerAggregation",
          "gids, collect(p.natural_key)[0..5] AS platforms",
          op(
            "Apply",
            "",
            gids,
            op(
              "Filter",
              "pc.link_type = $autostring_4 AND pc.retired = false AND p.retired = false",
              op(
                "OptionalExpand(All)",
                "(m)<-[pc:CONTAINS]-(p)",
                op(
                  "NodeUniqueIndexSeek",
                  "UNIQUE m:Node(graph_id, natural_key) WHERE graph_id = $autostring_3 AND natural_key = $application",
                ),
              ),
            ),
          ),
        ),
        op(
          "Filter",
          "any(s IN platforms WHERE s IN h.scope) AND h.ontology IN $autolist_5",
          op("NodeUniqueIndexSeekByRange", "UNIQUE h:Graph(id) WHERE id >= $autostring_0"),
        ),
      ),
    );
  /**
   * The neighbourhood of a rule as Neo4j plans it: the graphs of the application and those of its platform, the rule by
   * its unique key in the application's, hop 1, hop 2 in both.
   */
  const ruleHops = (hop1Limit: number) =>
    op(
      "Filter",
      "b.retired = false AND b.graph_id IN reach AND b.link_type IN $autolist_2 AND n2.retired = false AND n2.graph_id IN reach AND NOT n2 = r AND NOT n2 = n1",
      op(
        "OptionalExpand(All)",
        "(n1)-[b:IMPLEMENTS|DEPENDS_ON|CONTAINS|CONCERNS]-(n2)",
        op(
          "Top",
          `n1.graph_id ASC, n1.natural_key ASC LIMIT ${hop1Limit}`,
          op(
            "Filter",
            "a.retired = false AND a.graph_id IN reach AND a.link_type IN $autolist_2 AND n1.retired = false AND n1.graph_id IN reach AND NOT n1 = r",
            op(
              "Expand(All)",
              "(r)-[a:IMPLEMENTS|DEPENDS_ON|CONTAINS|CONCERNS]-(n1)",
              op(
                "Top",
                "r.graph_id ASC LIMIT 5",
                op(
                  "Apply",
                  "",
                  platformGraphs(graphsOf("any(s IN anchors WHERE s IN g.scope) AND g.ontology IN $autolist_1")),
                  op(
                    "Filter",
                    "r.retired = false",
                    op(
                      "NodeUniqueIndexSeek",
                      "UNIQUE r:Node(graph_id, natural_key) WHERE graph_id IN gids AND natural_key = $rule",
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  return {
    "view:initiative_impact_perimeter": op(
      "ProduceResults",
      "",
      op(
        "Limit",
        "200",
        op(
          "OptionalExpand(All)",
          "(t)-[r:CONTAINS|DEPENDS_ON|IMPLEMENTS]-(n) WHERE r.retired = false AND n.retired = false",
          op(
            "Top",
            "t.graph_id ASC, t.natural_key ASC LIMIT 50",
            op(
              "Filter",
              "c.graph_id = $graph AND c.link_type = $autostring_1 AND c.retired = false AND t.retired = false",
              op(
                "Expand(All)",
                "(i)-[c:CONCERNS]->(t)",
                op(
                  "Filter",
                  "i.type = $autostring_0 AND i.retired = false",
                  op(
                    "NodeUniqueIndexSeek",
                    "UNIQUE i:Node(graph_id, natural_key) WHERE graph_id = $graph AND natural_key = $impact",
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    "view:initiative_impacts": op(
      "ProduceResults",
      "",
      op(
        "Top",
        "status ASC, impact ASC LIMIT 1000",
        op(
          "Projection",
          "",
          op(
            "EagerAggregation",
            "i, needs, count(c) AS elements",
            op(
              "OptionalExpand(All)",
              "(i)-[c:CONCERNS]->(t) WHERE c.graph_id = $graph AND c.link_type = $autostring_2 AND c.retired = false",
              op(
                "EagerAggregation",
                "i, collect(DISTINCT need.label) AS needs",
                op(
                  "OptionalExpand(All)",
                  "(i)-[s:IMPLEMENTS]->(need) WHERE s.graph_id = $graph AND s.link_type = $autostring_1",
                  op(
                    "NodeIndexSeek",
                    "RANGE INDEX i:Node(graph_id, type, retired) WHERE graph_id = $graph AND type = $autostring_0 AND retired = $autobool_0",
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    "view:initiative_anchoring": op(
      "ProduceResults",
      "",
      op(
        "Top",
        "steps ASC, anchoring_point ASC LIMIT 1000",
        op(
          "EagerAggregation",
          "a, steps, legacy_elements, legacy_gaps, collect(DISTINCT eq.label + ...) AS equivalents",
          op(
            "OptionalExpand(All)",
            "(a)-[e:CONCERNS]->(eq) WHERE e.graph_id = $graph AND e.link_type = $autostring_3 AND e.retired = false",
            op(
              "EagerAggregation",
              "a, steps, sum(CASE WHEN o.status = $autostring_5 THEN $autoint_0 ELSE $autoint_1 END) AS legacy_gaps",
              op(
                "OptionalExpand(All)",
                "(a)-[o:CONCERNS]->(legacy) WHERE o.graph_id = $graph AND o.link_type = $autostring_2 AND o.retired = false",
                op(
                  "EagerAggregation",
                  "a, collect(DISTINCT step.label) AS steps",
                  op(
                    "OptionalExpand(All)",
                    "(a)-[s:CONCERNS]->(step) WHERE s.graph_id = $graph AND s.link_type = $autostring_1 AND s.retired = false",
                    op(
                      "NodeIndexSeek",
                      "RANGE INDEX a:Node(graph_id, type, retired) WHERE graph_id = $graph AND type = $autostring_0 AND retired = $autobool_0",
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    "view:initiative_epics": op(
      "ProduceResults",
      "",
      op(
        "Top",
        "epic_order ASC, epic ASC, user_story ASC LIMIT 1000",
        op(
          "OptionalExpand(All)",
          "(e)-[b:CONTAINS]->(u) WHERE b.graph_id = $graph AND b.link_type = $autostring_2 AND b.retired = false",
          op(
            "EagerAggregation",
            "e, collect(DISTINCT t.label)[0..10] AS steps",
            op(
              "OptionalExpand(All)",
              "(e)-[g:CONTAINS]->(t) WHERE g.graph_id = $graph AND g.link_type = $autostring_1 AND g.retired = false",
              op(
                "NodeIndexSeek",
                "RANGE INDEX e:Node(graph_id, type, retired) WHERE graph_id = $graph AND type = $autostring_0 AND retired = $autobool_0",
              ),
            ),
          ),
        ),
      ),
    ),
    "view:datum_whereabouts": op(
      "ProduceResults",
      "",
      op(
        "Top",
        "user_graph ASC, used_by ASC LIMIT 1000",
        op(
          "EagerAggregation",
          "d, u, r, collect(DISTINCT e.label + ...) AS serves",
          op(
            "OptionalExpand(All)",
            "(u)-[x]->(e) WHERE x.retired = false AND e.retired = false",
            op(
              "Top",
              "u.graph_id ASC, u.natural_key ASC LIMIT 500",
              op(
                "Filter",
                "r.retired = false AND u.retired = false",
                op(
                  "Expand(All)",
                  "(d)<-[r:DEPENDS_ON]-(u)",
                  op(
                    "Apply",
                    "",
                    graphsOf("any(s IN anchors WHERE s IN g.scope) AND g.ontology = $autostring_1"),
                    op(
                      "Filter",
                      "d.retired = false",
                      op(
                        "NodeUniqueIndexSeek",
                        "UNIQUE d:Node(graph_id, natural_key) WHERE graph_id IN gids AND natural_key IN $autolist_2",
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    "view:process_target_coverage": op(
      "ProduceResults",
      "",
      op(
        "Top",
        "flow_node ASC LIMIT 1000",
        op(
          "EagerAggregation",
          "t, d, a, as_is_realized, count(DISTINCT tr) AS target_realized",
          op(
            "OptionalExpand(All)",
            "(t)<-[ti:IMPLEMENTS]-(tr) WHERE ti.retired = false",
            op(
              "EagerAggregation",
              "t, d, a, count(DISTINCT ar) AS as_is_realized",
              op(
                "OptionalExpand(All)",
                "(a)<-[ai:IMPLEMENTS]-(ar) WHERE ai.retired = false",
                op(
                  "OptionalExpand(All)",
                  "(t)-[d:DERIVES_FROM]->(a) WHERE d.graph_id = $graph AND d.link_type = $autostring_1",
                  op(
                    "Filter",
                    "t.process = $process",
                    op(
                      "NodeIndexSeek",
                      "RANGE INDEX t:Node(graph_id, type, retired) WHERE graph_id = $graph AND type IN $autolist_0 AND retired = $autobool_0",
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    "view:perimeter_resources": op(
      "ProduceResults",
      "",
      op(
        "Top",
        "path ASC, graph ASC, key ASC LIMIT 1000",
        op(
          "Filter",
          "path IS NOT NULL AND any(p IN prefixes WHERE p <> $autostring_3 AND path STARTS WITH p)",
          op(
            "Projection",
            "coalesce(n.path, n.declared_in) AS path",
            op(
              "Apply",
              "",
              graphsOf("any(s IN anchors WHERE s IN g.scope) AND g.ontology IN $autolist_1"),
              op(
                "NodeIndexSeek",
                "RANGE INDEX n:Node(graph_id, type, retired) WHERE graph_id IN gids AND type IN $autolist_2 AND retired = $autobool_0",
              ),
            ),
          ),
        ),
      ),
    ),
    "view:unread_material": op(
      "ProduceResults",
      "",
      op(
        "Top",
        "gap_nodes DESC, gap_links DESC, graph ASC, kind ASC, reason ASC, extension ASC LIMIT 500",
        op(
          "Projection",
          "head([x IN graphs WHERE x.id = graph]) AS meta",
          op(
            "EagerAggregation",
            "n.graph_id AS graph, n.type AS kind, n.gap_reason AS reason, count(DISTINCT n) AS gap_nodes, count(DISTINCT r) AS gap_links",
            op(
              "OptionalExpand(All)",
              "(n)-[r]-(anon) WHERE r.retired = false AND r.status = $autostring_3",
              op(
                "Apply",
                "",
                graphsOf("any(s IN anchors WHERE s IN g.scope) AND g.ontology IN $autolist_1"),
                op(
                  "NodeIndexSeek",
                  "RANGE INDEX n:Node(graph_id, status, retired) WHERE graph_id IN gids AND status = $autostring_2 AND retired = $autobool_0",
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    "view:rule_perimeter": op(
      "ProduceResults",
      "",
      op(
        "Top",
        "hops ASC, graph ASC, key ASC LIMIT 500",
        op(
          "Projection",
          "head([y IN xs WHERE y.hops = hops | y.via]) AS via",
          op(
            "EagerAggregation",
            "x.e AS e, min(x.hops) AS hops, collect(x) AS xs",
            op(
              "Filter",
              "x.e IS NOT NULL",
              op(
                "Unwind",
                "[{hops: $autoint_3, via: a.link_type, e: n1}, ...] AS x",
                op(
                  "Top",
                  "n1.graph_id ASC, n1.natural_key ASC, n2.graph_id ASC, n2.natural_key ASC LIMIT 3000",
                  ruleHops(200),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    "view:rule_map": op(
      "ProduceResults",
      "",
      op(
        "Top",
        "element.graph_id ASC, element.natural_key ASC, neighbour.graph_id ASC, neighbour.natural_key ASC LIMIT 200",
        ruleHops(60),
      ),
    ),
  };
}

/**
 * The plans of the three platform maps (TRIAGE-MAPS-BRIEF decision 4), from the same indexes, to be confirmed by
 * EXPLAIN on the local hub:
 * - the first part is the one of the anchor-scoped views: the anchors read by the unique index, then the Graph label
 *   ranged by id >= '' and filtered on the scope, aggregated into lists of graph ids;
 * - system_map: under Apply, a UNION of relationship index seeks on cross_graph_source and cross_graph_target with
 *   graph ids IN gids, one pair per relation class, and a last branch that holds no read (its leaf is an Argument);
 * - application_layers: the reached methods first (a distinct UNION of two seeks of Rel(graph_id, link_type, retired)
 *   with IN on the link graphs, collected once), then under Apply a UNION of one seek of Node(graph_id, type, retired)
 *   with IN on both properties, three seeks of Rel(graph_id, link_type, retired) with IN on the graphs and on the link
 *   types, the join of the URLs to the services (a seek of the entry points, then the unique key of the transaction per
 *   URL), and three branches that start from the reached methods (an Unwind of the imported list) and expand;
 * - component_map: under Apply, a UNION of four seeks of Rel(graph_id, retired) with IN on the graphs, the degrees
 *   aggregated, the 200 most connected kept, then one expansion from them (OptionalExpand under an Unwind).
 */
/**
 * The plans of the three coverage views of the solo consultant chantier (SOLO-BRIEF lot L4), abridged from EXPLAIN on
 * Neo4j 5.26 (server/test/read/coverage-views.itest.ts runs them for real): the graphs of the application as every
 * anchor-scoped view, then
 * - code_reach_up: the unique key (graph_id, natural_key) of the element with graph_id IN gids, then expansions from
 *   it under Apply (Argument leaves), the calls followed by a StatefulShortestPath expanding from each target;
 * - chain_coverage: one seek of Node(graph_id, type, retired) per link, the data access links by the relationship
 *   index (graph_id, link_type, retired), each under a branch of a Union;
 * - rules_coverage: the same node seeks, the journeys found by optional expansions from each element.
 */
function COVERAGE_PLANS(): Record<string, PlanOperator> {
  const gids = (aggregate: string) =>
    op(
      "EagerAggregation",
      aggregate,
      op(
        "Filter",
        "g.ontology IN $autolist_3 AND any(s IN anchors WHERE s IN g.scope)",
        op("Apply", "", ANCHORS_OF(), op("NodeUniqueIndexSeekByRange", "UNIQUE g:Graph(id) WHERE id >= $autostring_2")),
      ),
    );
  const typeSeek = (type: string) =>
    op(
      "NodeIndexSeek",
      `RANGE INDEX n:Node(graph_id, type, retired) WHERE graph_id IN gids AND type ${type} AND retired = false`,
    );
  const counted = (expand: string, leaf: PlanOperator) =>
    op(
      "EagerAggregation",
      "count(n) AS total, sum(CASE WHEN ok THEN 1 ELSE 0 END) AS linked, collect(CASE WHEN NOT ok THEN n.natural_key END) AS missing_examples",
      op(
        "Projection",
        "anon_1 > $autoint_13 AS ok",
        op("EagerAggregation", "n, count(r) AS anon_1", op("OptionalExpand(All)", expand, leaf)),
      ),
    );
  const fromArgument = (expand: string, args: string) =>
    op("Filter", "r.retired = false", op("Expand(All)", expand, op("Argument", args)));
  return {
    "view:code_reach_up": op(
      "ProduceResults",
      "layer, hops, via, graph, type, key, label, status, below",
      op(
        "Top",
        "rank ASC, hops ASC, graph ASC, key ASC LIMIT 1000",
        op(
          "Unwind",
          "code + realised + screens + requests + engine + tasks AS x",
          op(
            "Apply",
            "",
            op(
              "Apply",
              "",
              op(
                "Apply",
                "",
                op(
                  "EagerAggregation",
                  "gids, collect({e: seed, hops: depth, via: via, below: below}) AS seeds",
                  op(
                    "Apply",
                    "",
                    op(
                      "Apply",
                      "",
                      gids("collect(g.id) AS gids"),
                      op(
                        "NodeUniqueIndexSeek",
                        "UNIQUE s:Node(graph_id, natural_key) WHERE graph_id IN gids AND natural_key = $element",
                      ),
                    ),
                    op(
                      "Union",
                      "",
                      op("Filter", "s.graph_id STARTS WITH $autostring_4", op("Argument", "s")),
                      fromArgument("(s)<-[i:IMPLEMENTS]-(c)", "s, gids"),
                    ),
                  ),
                ),
                fromArgument("(k)-[r:CONTAINS|IMPLEMENTS]->(m)", "seeds"),
              ),
              op(
                "StatefulShortestPath(All)",
                "SHORTEST 1 (`k`) ((`anon_29`)-[`r`]->(`anon_31`)){1, 6} (`t`)\n        expanding from: t",
                op("Argument", "gids, targets"),
              ),
            ),
            op(
              "Apply",
              "",
              fromArgument("(k)-[i:IMPLEMENTS]->(e)", "gids, code"),
              op(
                "Apply",
                "",
                fromArgument("(k)<-[d:DEPENDS_ON]-(u)", "gids, code"),
                op(
                  "Apply",
                  "",
                  fromArgument("(p)<-[d]-(u)", "realised"),
                  op(
                    "Apply",
                    "",
                    op("VarLengthExpand(All)", "p = (b)<-[hs:CONTAINS*..2]-(t)", op("Argument", "realised")),
                    fromArgument("(r)-[i:IMPLEMENTS]->(t)", "realised, screens, requests, engine"),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    "view:chain_coverage": op(
      "ProduceResults",
      "step, link, unit, counted, total, linked, missing, ratio, missing_examples",
      op(
        "Top",
        "step ASC LIMIT 20",
        op(
          "Apply",
          "",
          op("Projection", "[p IN split(coalesce($prefixes, ...)) ...] AS prefixes", gids("collect(g.id) AS gids")),
          op(
            "Union",
            "",
            op(
              "Union",
              "",
              counted("(n)-[r:DEPENDS_ON]->(t)", typeSeek("= $autostring_9")),
              counted("(n)<-[r]-(u)", typeSeek("= $autostring_22")),
            ),
            op(
              "Union",
              "",
              op(
                "EagerAggregation",
                "count(r) AS total",
                op(
                  "DirectedRelationshipIndexSeek",
                  "RANGE INDEX (m)-[r:DEPENDS_ON(graph_id, link_type, retired)]->(t) WHERE graph_id IN gids AND link_type IN $autolist_62 AND retired = false",
                ),
              ),
              counted("(n)<-[r:IMPLEMENTS]-(m)", typeSeek("= $autostring_85")),
            ),
          ),
        ),
      ),
    ),
    "view:rules_coverage": op(
      "ProduceResults",
      "finding, count, graph, type, key, label, status, path, journeys",
      op(
        "Top",
        "finding rank ASC, type ASC, path ASC, key ASC LIMIT 1200",
        op(
          "Apply",
          "",
          op("Projection", "[p IN split(coalesce($prefixes, ...)) ...] AS prefixes", gids("collect(g.id) AS gids")),
          op(
            "Union",
            "",
            op(
              "Union",
              "",
              op("Unwind", "found[0..400] AS e", counted("(n)<-[r:IMPLEMENTS]-(m)", typeSeek("= $autostring_9"))),
              op(
                "Unwind",
                "found[0..400] AS f",
                op(
                  "OptionalExpand(All)",
                  "(m)-[r:IMPLEMENTS]->(x)",
                  op("Expand(All)", "(t)<-[i:IMPLEMENTS]-(m)", typeSeek("= $autostring_16")),
                ),
              ),
            ),
            op(
              "Unwind",
              "found[0..400] AS e",
              op(
                "Apply",
                "",
                op("OptionalExpand(All)", "(n)-[u:IMPLEMENTS]->(t)", typeSeek("IN $autolist_28")),
                op("Optional", "n, direct", fromArgument("(n)<-[ci:IMPLEMENTS]-(m)", "n, direct")),
              ),
            ),
          ),
        ),
      ),
    ),
  };
}

function PLATFORM_PLANS(): Record<string, PlanOperator> {
  const graphsOf = (filter: string, aggregate: string) =>
    op(
      "EagerAggregation",
      aggregate,
      op(
        "Filter",
        filter,
        op("Apply", "", ANCHORS_OF(), op("NodeUniqueIndexSeekByRange", "UNIQUE g:Graph(id) WHERE id >= $autostring_0")),
      ),
    );
  const crossSeek = (rel: string, property: "cross_graph_source" | "cross_graph_target") =>
    op(
      "EagerAggregation",
      "from_graph, to_graph, count(r) AS n",
      op(
        "Projection",
        "coalesce(r.cross_graph_source, r.graph_id) AS from_graph, r.cross_graph_target AS to_graph",
        op(
          "Filter",
          property === "cross_graph_source"
            ? "r.retired = false"
            : "r.retired = false AND NOT coalesce(r.cross_graph_source, $autostring_1) IN gids",
          op("DirectedRelationshipIndexSeek", `RANGE INDEX (a)-[r:${rel}(${property})]->(b) WHERE ${property} IN gids`),
        ),
      ),
    );
  const classes = ["DEPENDS_ON", "IMPLEMENTS", "CONTAINS", "CONCERNS", "DERIVES_FROM", "SAME_AS"];
  const layerSeek = (rel: string) =>
    op(
      "EagerAggregation",
      "a.type AS source, b.type AS target, r.link_type AS label, count(r) AS count",
      op(
        "Filter",
        "a.type IN $autolist_2 AND b.type IN $autolist_2",
        op(
          "DirectedRelationshipIndexSeek",
          `RANGE INDEX (a)-[r:${rel}(graph_id, link_type, retired)]->(b) WHERE graph_id IN link_graphs AND link_type IN $autolist_1 AND retired = $autobool_0`,
        ),
      ),
    );
  /** One of the two seeks of the methods that the application's own graphs reach and do not hold. */
  const reachedSeek = (rel: string) =>
    op(
      "Filter",
      "m.type = $autostring_5 AND m.retired = false AND NOT m.graph_id IN node_graphs",
      op(
        "DirectedRelationshipIndexSeek",
        `RANGE INDEX (m)-[i:${rel}(graph_id, link_type, retired)]->(e) WHERE graph_id IN link_graphs AND link_type IN $autolist_3 AND retired = $autobool_0`,
      ),
    );
  /** The tables the reached methods access: an Unwind of the imported list, an expansion, a filter on the data_access graphs. */
  const reachedTables = (aggregate: string) =>
    op(
      "EagerAggregation",
      aggregate,
      op(
        "Filter",
        "x.retired = false AND x.graph_id STARTS WITH $autostring_8 AND x.link_type IN $autolist_4 AND t.type = $autostring_9 AND t.retired = false",
        op("Expand(All)", "(m)-[x:DEPENDS_ON]->(t)", op("Unwind", "reached AS m", op("Argument", "reached"))),
      ),
    );
  const degreeSeek = (rel: string) =>
    op(
      "EagerAggregation",
      "n, count(*) AS degree",
      op(
        "Unwind",
        "[a, b] AS n",
        op(
          "Filter",
          "a.retired = false AND b.retired = false AND NOT a.status = $autostring_1 AND NOT b.status = $autostring_1",
          op(
            "DirectedRelationshipIndexSeek",
            `RANGE INDEX (a)-[r:${rel}(graph_id, retired)]->(b) WHERE graph_id IN gids AND retired = $autobool_0`,
          ),
        ),
      ),
    );
  return {
    "view:system_map": op(
      "ProduceResults",
      "",
      op(
        "Top",
        "row.kind <> $autostring_2 ASC, row.count DESC, row.source ASC, row.target ASC, row.label ASC LIMIT 1000",
        op(
          "Unwind",
          "edges + [k IN anchors WHERE ... | {source: k, ...}] AS row",
          op(
            "EagerAggregation",
            "collect(CASE WHEN source IS NOT NULL THEN {...} END) AS edges",
            op(
              "EagerAggregation",
              "x.source AS source, x.target AS target, x.kind AS kind, sum(x.n) AS count",
              op(
                "Unwind",
                "CASE WHEN size(flows) = $autoint_0 THEN [NULL] ELSE flows END AS x",
                op(
                  "EagerAggregation",
                  "collect(CASE WHEN f IS NOT NULL AND t IS NOT NULL AND f.app <> t.app THEN {...} END) AS flows",
                  op(
                    "Projection",
                    "head([o IN owners WHERE o.id = from_graph]) AS f, head([o IN owners WHERE o.id = to_graph]) AS t",
                    op(
                      "Apply",
                      "",
                      graphsOf(
                        "any(s IN anchors WHERE s IN g.scope)",
                        "anchors, collect(g.id) AS gids, collect({id: g.id, app: ..., nodes: ...}) AS owners",
                      ),
                      op(
                        "Union",
                        "",
                        ...classes.flatMap((rel) => [
                          crossSeek(rel, "cross_graph_source"),
                          crossSeek(rel, "cross_graph_target"),
                        ]),
                        op(
                          "Projection",
                          "NULL AS kind, NULL AS from_graph, NULL AS to_graph, 0 AS n",
                          op("Argument", "gids"),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    "view:application_layers": op(
      "ProduceResults",
      "",
      op(
        "Top",
        "target IS NOT NULL ASC, source ASC, target ASC, label ASC LIMIT 200",
        op(
          "Apply",
          "",
          op(
            "Apply",
            "",
            graphsOf(
              "any(s IN anchors WHERE s IN g.scope) AND g.ontology IN $autolist_0",
              "collect(CASE WHEN ... END) AS node_graphs, collect(CASE WHEN ... END) AS link_graphs",
            ),
            op(
              "EagerAggregation",
              "collect(m)[0..5000] AS reached",
              op(
                "Apply",
                "",
                op("Argument", "node_graphs, link_graphs"),
                op("Distinct", "m", op("Union", "", reachedSeek("IMPLEMENTS"), reachedSeek("DEPENDS_ON"))),
              ),
            ),
          ),
          op(
            "Union",
            "",
            op(
              "EagerAggregation",
              "n.type AS source, n.ontology AS kind, count(n) AS count",
              op(
                "NodeIndexSeek",
                "RANGE INDEX n:Node(graph_id, type, retired) WHERE graph_id IN node_graphs AND type IN $autolist_1 AND retired = $autobool_0",
              ),
            ),
            layerSeek("DEPENDS_ON"),
            layerSeek("IMPLEMENTS"),
            layerSeek("CONTAINS"),
            op(
              "EagerAggregation",
              "s.type AS target, count(*) AS count",
              op(
                "Apply",
                "",
                op(
                  "Projection",
                  "CASE WHEN e.handler STARTS WITH $autostring_3 THEN substring(e.handler, $autoint_0) ELSE substring(e.handler, $autoint_1) END AS service",
                  op(
                    "Filter",
                    "e.handler STARTS WITH $autostring_2 OR e.handler STARTS WITH $autostring_3",
                    op(
                      "NodeIndexSeek",
                      "RANGE INDEX e:Node(graph_id, type, retired) WHERE graph_id IN node_graphs AND type = $autostring_4 AND retired = $autobool_0",
                    ),
                  ),
                ),
                op(
                  "Filter",
                  "s.retired = false",
                  op(
                    "NodeUniqueIndexSeek",
                    "UNIQUE s:Node(graph_id, natural_key) WHERE graph_id IN node_graphs AND natural_key = ($autostring_5 + service)",
                  ),
                ),
              ),
            ),
            op(
              "Projection",
              "$autostring_6 AS source, NULL AS target, $autostring_6 AS label, reached_methods AS count, $autostring_7 AS kind",
              op("Unwind", "[x IN [size(reached)] WHERE x > $autoint_2] AS reached_methods", op("Argument", "reached")),
            ),
            reachedTables("t.type AS source, count(DISTINCT t) AS count"),
            reachedTables("x.link_type AS label, count(x) AS count"),
          ),
        ),
      ),
    ),
    "view:component_map": op(
      "ProduceResults",
      "",
      op(
        "Top",
        "a.graph_id ASC, a.natural_key ASC, b.graph_id ASC, b.natural_key ASC LIMIT 1000",
        op(
          "Filter",
          "r.retired = false AND r.graph_id IN gids AND b IN top",
          op(
            "OptionalExpand(All)",
            "(a)-[r:DEPENDS_ON|IMPLEMENTS|CONTAINS|CONCERNS]->(b)",
            op(
              "Unwind",
              "top AS a",
              op(
                "EagerAggregation",
                "gids, collect(n) AS top",
                op(
                  "Top",
                  "connections DESC, n.graph_id ASC, n.natural_key ASC LIMIT 200",
                  op(
                    "EagerAggregation",
                    "gids, n, sum(degree) AS connections",
                    op(
                      "Apply",
                      "",
                      graphsOf(
                        "any(s IN anchors WHERE s IN g.scope) AND g.ontology IN $autolist_0",
                        "collect(g.id) AS gids",
                      ),
                      op(
                        "Union",
                        "",
                        degreeSeek("DEPENDS_ON"),
                        degreeSeek("IMPLEMENTS"),
                        degreeSeek("CONTAINS"),
                        degreeSeek("CONCERNS"),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  };
}

const PLATFORM_MAPS = ["view:system_map", "view:application_layers", "view:component_map"];

describe("seed views", () => {
  it("are forty-one English views of graph views, submitted as one delta", () => {
    expect(SEED.items).toHaveLength(41);
    expect(SEED.header).toMatchObject({ graph: "views", ontology: "view@1.1.0" });
    expect(SEED.items.map((i) => i.key)).toEqual(Object.keys(SEED_PLANS));
    for (const it of SEED.items) {
      expect(it).toMatchObject({ op: "upsert_node", type: "view", attributes: { language: "en" } });
      expect(it.key).toMatch(/^view:[a-z0-9][a-z0-9_-]{0,62}$/);
    }
  });

  it("declare every $parameter their Cypher uses, and nothing else", () => {
    for (const it of SEED.items) {
      const declared = parseParameters(it.attributes?.parameters).map((p) => p.name);
      const used = [
        ...new Set([...String(it.attributes?.cypher).matchAll(/\$([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1])),
      ];
      expect(used.sort(), it.key).toEqual([...declared].sort());
    }
  });

  it("start from a partition seek and bound their result", () => {
    for (const it of SEED.items) {
      const cypher = String(it.attributes?.cypher);
      expect(cypher, it.key).toMatch(
        /(graph_id (= (\$graph|g\.id|gid)|IN (gids|node_graphs|link_graphs))|cross_graph_(source|target) IN gids)/,
      );
      expect(cypher, it.key).toMatch(/LIMIT \d+\s*$/);
      // A CALL { } subquery, or its scoped form CALL (x, y) { }, is a plain read (view@1.1.0); the call of a
      // procedure is refused by the plan check.
      expect(cypher, it.key).not.toMatch(/\b(CREATE|MERGE|DELETE|SET|REMOVE|DROP|LOAD CSV|FOREACH)\b/i);
      expect(cypher, it.key).not.toMatch(/\bCALL\b(?!\s*(\(\s*(\w+(\s*,\s*\w+)*)?\s*\)\s*)?\{)/i);
    }
  });

  it("pass the plan check with the plans their indexes give", () => {
    for (const it of SEED.items) {
      const plan = SEED_PLANS[it.key];
      expect(plan, it.key).toBeDefined();
      expect(planViolations(plan as PlanOperator), it.key).toEqual([]);
    }
  });

  it.each([
    ["view:initiative_anchoring", ["anchoring_point", "title", "coverage", "scenario", "steps", "equivalents"]],
    ["view:initiative_epics", ["epic_order", "epic", "user_story", "kind", "change_kind", "complexity"]],
  ])("run %s on an initiative graph: the stored text is explained, checked and run", async (key, columns) => {
    const INITIATIVE = "initiative/order-cancel";
    const seed = SEED.items.find((i) => i.key === key);
    load(
      viewNode({ ...seed?.attributes }, { id: nodeId(VIEWS, key), natural_key: key, label: seed?.attributes?.name }),
    );
    data.graphs.push(
      graphProps({ id: INITIATIVE, name: INITIATIVE, ontology: "initiative", scope: ["project:order-cancel"] }),
    );
    const ex = executor(SEED_PLANS[key] as PlanOperator, {
      columns,
      rows: [["x:1", "Title", "partial", "extend_service", ["Cancel order"], []]],
      more: false,
    });
    const out = await api(ex).runView({ view: key, parameters: { graph: INITIATIVE } });
    expect(ex.explained).toEqual([{ cypher: seed?.attributes?.cypher, params: { graph: INITIATIVE } }]);
    expect(out.view).toMatchObject({
      natural_key: key,
      presentation: "table",
      scope: "graph",
      parameters: [{ name: "graph", type: "graph", optional: false }],
    });
    expect(out.columns).toEqual(columns);
    expect(out.rows).toHaveLength(1);
    expect(out.truncated).toBe(false);
  });

  it("read what realises a task: the three realising link types of the process graph, bounded, then the accesses to the tables", () => {
    const seed = SEED.items.find((i) => i.key === "view:task_code_paths");
    const cypher = String(seed?.attributes?.cypher);
    expect(cypher).toContain(
      "i.graph_id = $graph AND i.link_type IN ['ui_realizes', 'engine_realizes', 'implemented_by']",
    );
    expect(cypher).toContain("WITH t ORDER BY t.natural_key LIMIT 100");
    // the realisers are expanded from each task (a pattern comprehension): a relationship index scan, which the planner
    // may choose on a small database and run_view refuses, is never possible
    expect(cypher).toContain("UNWIND [(c:Node)-[i:IMPLEMENTS]->(t) WHERE i.graph_id = $graph");
    expect(cypher).toContain("WITH t, r.i AS i, r.c AS c ORDER BY t.natural_key, i.link_type, c.natural_key LIMIT 500");
    // the accesses are the links of a data_access graph, from any realiser; a task or a realiser without one still shows
    expect(cypher).toContain("OPTIONAL MATCH (c)-[a:DEPENDS_ON]->(d:Node)");
    expect(cypher).toContain(
      "left(a.graph_id, 12) = 'data_access/' AND d.type IN ['table', 'view', 'materialized_view']",
    );
    // never STARTS WITH on graph_id: the planner would seek the relationship index by prefix, which run_view refuses
    expect(cypher).not.toContain("STARTS WITH");
    expect(cypher).toContain("RETURN t AS task, i AS realised_by, c AS realiser, a AS access, d AS data");
    expect(cypher).toMatch(/LIMIT 1000\s*$/);
    expect(String(seed?.attributes?.description)).toMatch(/screens and URLs \(ui_realizes links\), the services/);
  });

  it("run view:task_code_paths on a task realised by a screen, a service and code: each realiser is an element of the result", async () => {
    const seed = SEED.items.find((i) => i.key === "view:task_code_paths");
    load(viewNode({ ...seed?.attributes }, { label: seed?.attributes?.name }));
    const screen = nodeProps({
      id: nodeId("web_ui/reg", "template:a#Screen"),
      graph_id: "web_ui/reg",
      natural_key: "template:a#Screen",
      type: "template",
      label: "Screen",
    });
    const service = nodeProps({
      id: nodeId("transaction_engine/reg", "transaction:book"),
      graph_id: "transaction_engine/reg",
      natural_key: "transaction:book",
      type: "transaction",
      label: "book",
    });
    const link = (linkType: string, from: string, key: string) => ({
      id: linkId(PROC, "implements", `${linkType}(${key}->task:s/book)`),
      graph_id: PROC,
      natural_key: `${linkType}(${key}->task:s/book)`,
      link_type: linkType,
      status: "hypothesis",
      retired: false,
      from,
    });
    const ui = link("ui_realizes", "4:screen", "template:a#Screen");
    const engine = link("engine_realizes", "4:service", "transaction:book");
    const columns = ["task", "realised_by", "realiser", "access", "data"];
    const rows: LayerValue[][] = [
      [node("4:t", TASK), rel("5:ui", "4:screen", "4:t", ui), node("4:screen", screen), null, null],
      [node("4:t", TASK), rel("5:engine", "4:service", "4:t", engine), node("4:service", service), null, null],
      [node("4:t", TASK), rel("5:i", "4:c", "4:t", IMPL), node("4:c", CODE), null, null],
    ];
    const ex = executor(SEED_PLANS["view:task_code_paths"] as PlanOperator, { columns, rows, more: false });
    const out = await api(ex).runView({ view: KEY, parameters: { graph: PROC } });
    expect(out.columns).toEqual(columns);
    expect(out.view).toMatchObject({ presentation: "paths", scope: "graph" });
    expect(out.elements?.nodes.map((n) => n.type).sort()).toEqual(["method", "task", "template", "transaction"]);
    expect(out.elements?.links.map((l) => l.type).sort()).toEqual(["engine_realizes", "implemented_by", "ui_realizes"]);
    expect(out.rows).toHaveLength(3);
  });

  it("have the presentation and the parameters the frontend expects", () => {
    const byKey = Object.fromEntries(SEED.items.map((i) => [i.key, i.attributes]));
    expect(byKey["view:process_bpmn"]).toMatchObject({
      presentation: "bpmn",
      scope: "graph",
      parameters: ["graph:graph"],
    });
    expect(byKey["view:task_code_paths"]).toMatchObject({
      presentation: "paths",
      scope: "graph",
      parameters: ["graph:graph", "task:string?"],
    });
    expect(byKey["view:tables_without_ddl"]).toMatchObject({
      presentation: "table",
      scope: "anchor",
      parameters: ["application:anchor"],
    });
    // The brief assessment (FIELD-BRIEF decision 6): the perimeter is a map whose rows are its table.
    expect(byKey["view:initiative_impact_perimeter"]).toMatchObject({
      presentation: "map",
      scope: "graph",
      parameters: ["graph:graph", "impact:string"],
    });
    expect(byKey["view:initiative_impacts"]).toMatchObject({
      presentation: "table",
      scope: "graph",
      parameters: ["graph:graph"],
    });
    expect(byKey["view:initiative_anchoring"]).toMatchObject({
      presentation: "table",
      scope: "graph",
      parameters: ["graph:graph"],
    });
    expect(byKey["view:initiative_epics"]).toMatchObject({
      presentation: "table",
      scope: "graph",
      parameters: ["graph:graph"],
    });
    expect(byKey["view:datum_whereabouts"]).toMatchObject({
      presentation: "table",
      scope: "anchor",
      parameters: ["application:anchor", "datum:string"],
    });
    expect(byKey["view:process_target_coverage"]).toMatchObject({
      presentation: "table",
      scope: "graph",
      parameters: ["graph:graph", "process:string"],
    });
    expect(byKey["view:perimeter_resources"]).toMatchObject({
      presentation: "table",
      scope: "anchor",
      parameters: ["application:anchor", "prefixes:string"],
    });
    // The first-load coverage (FDV-BRIEF decision 8): what the graphs hold as gaps, per application anchor.
    expect(byKey["view:unread_material"]).toMatchObject({
      presentation: "table",
      scope: "anchor",
      parameters: ["application:anchor"],
    });
    // The platform maps (TRIAGE-MAPS-BRIEF decision 4) are checked in their own block below.
    // The EIL demonstrator (EIL-DEMO-BRIEF decision 1): the perimeter of a business rule, as a table and as a map.
    expect(byKey["view:rule_perimeter"]).toMatchObject({
      presentation: "table",
      scope: "anchor",
      parameters: ["application:anchor", "rule:string"],
    });
    expect(byKey["view:rule_map"]).toMatchObject({
      presentation: "map",
      scope: "anchor",
      parameters: ["application:anchor", "rule:string"],
    });
  });

  it("read the link types of the field ontologies by their relation class", () => {
    const cypher = Object.fromEntries(SEED.items.map((i) => [i.key, String(i.attributes?.cypher)]));
    expect(cypher["view:initiative_impact_perimeter"]).toMatch(/\[c:CONCERNS\][\s\S]*c\.link_type = 'impact_on'/);
    expect(cypher["view:initiative_impacts"]).toMatch(/\[s:IMPLEMENTS\][\s\S]*s\.link_type = 'serves'/);
    expect(cypher["view:initiative_anchoring"]).toMatch(/\[s:CONCERNS\][\s\S]*s\.link_type = 'concerns_step'/);
    expect(cypher["view:initiative_anchoring"]).toMatch(/\[o:CONCERNS\][\s\S]*o\.link_type = 'anchors_on'/);
    expect(cypher["view:initiative_anchoring"]).toMatch(/\[e:CONCERNS\][\s\S]*e\.link_type = 'equivalent_to'/);
    expect(cypher["view:initiative_epics"]).toMatch(/\[g:CONTAINS\][\s\S]*g\.link_type = 'groups'/);
    expect(cypher["view:initiative_epics"]).toMatch(/\[b:CONTAINS\][\s\S]*b\.link_type = 'breaks_down'/);
    expect(cypher["view:process_target_coverage"]).toMatch(/\[d:DERIVES_FROM\][\s\S]*d\.link_type = 'derives_from'/);
    expect(cypher["view:datum_whereabouts"]).toMatch(/x\.link_type = 'runs_transaction'/);
    expect(cypher["view:perimeter_resources"]).toMatch(/split\(\$prefixes, ','\)/);
    expect(cypher["view:unread_material"]).toMatch(/n\.status = 'gap'/);
    expect(cypher["view:unread_material"]).toMatch(/r\.status = 'gap'/);
    expect(cypher["view:unread_material"]).toMatch(/ORDER BY gap_nodes DESC[\s\S]*LIMIT 500\s*$/);
    // The batch graphs count, and the routes the code index found that no entry point holds are listed by extension.
    expect(cypher["view:unread_material"]).toContain("'data_access', 'database', 'batch']");
    expect(cypher["view:unread_material"]).toContain("'no_entry_point' AS reason");
    // parts_status counts the gap links of each part's code, the external dependencies apart.
    expect(cypher["view:parts_status"]).toContain("USING INDEX SEEK r:DEPENDS_ON(graph_id, status, retired)");
    expect(cypher["view:parts_status"]).toContain("coalesce(c.gaps, 0) + gap_links AS gaps");
    expect(cypher["view:parts_status"]).toContain("AS external_dependencies");
    // parts_map says so when the landscape declares no part.
    expect(cypher["view:parts_map"]).toContain("kind: 'no_parts'");
    for (const key of ["view:rule_perimeter", "view:rule_map"]) {
      const text = cypher[key] as string;
      // The store names a relationship by its class; the link types are filtered on the property.
      expect(text, key).toMatch(/\[a:IMPLEMENTS\|DEPENDS_ON\|CONTAINS\|CONCERNS\]-\(n1:Node\)/);
      expect(text, key).toMatch(/\[b:IMPLEMENTS\|DEPENDS_ON\|CONTAINS\|CONCERNS\]-\(n2:Node\)/);
      for (const linkType of [
        "realizes_rule",
        "code_implements",
        "uses_data",
        "concerns",
        "implemented_by",
        "ui_realizes",
        "engine_realizes",
        "contains",
        "has_check",
        "depends_on",
        "calls_code",
        "renders",
        "navigates",
        "submits_to",
      ]) {
        expect(text, `${key} ${linkType}`).toContain(`'${linkType}'`);
      }
      // The rule key is resolved in the graphs of the application, by the unique index (graph_id, natural_key).
      expect(text, key).toMatch(/g\.ontology IN \['functional', 'process', 'web_ui', 'transaction_engine'/);
      expect(text, key).toMatch(/r\.graph_id IN gids AND r\.natural_key = \$rule AND r\.retired = false/);
      // Method calls are not followed: the neighbourhood is about the rule.
      expect(text, key).not.toContain("'calls'");
      // Nor the columns of a table at the second hop: the table is the element, its columns would fill the result.
      expect(text, key).toContain(
        "AND NOT (b.link_type = 'contains' AND n1.type IN ['table', 'view', 'materialized_view'])",
      );
    }
    expect(cypher["view:rule_perimeter"]).toMatch(/ORDER BY hops, graph, key\s+LIMIT 500\s*$/);
    expect(cypher["view:rule_perimeter"]).toMatch(
      /RETURN hops, via, e\.graph_id AS graph, e\.type AS type, e\.natural_key AS key, e\.label AS label, e\.status AS status, e\.confidence AS confidence/,
    );
    expect(cypher["view:rule_map"]).toMatch(/RETURN r AS rule, a AS link, n1 AS element, b AS link_2, n2 AS neighbour/);
    expect(cypher["view:rule_map"]).toMatch(/LIMIT 200\s*$/);
  });

  describe("rule perimeter and rule map (EIL-DEMO-BRIEF decision 1)", () => {
    const APP = "application:toyapp";
    const RULE = "rule:toyapp:order-cancel";
    const FUNCTIONAL = "functional/toyapp";
    const ENGINE = "transaction_engine/toyapp";
    const TECHNICAL = "technical/toyapp";
    const DATABASE = "database/toyapp";
    const props = (graph: string, type: string, key: string, label: string, extra: Record<string, unknown> = {}) =>
      nodeProps({ id: nodeId(graph, key), graph_id: graph, natural_key: key, type, label, ...extra });
    const link = (graph: string, cls: RelationClass, linkType: string, from: string, to: string) => {
      const key = `${linkType}(${from}->${to})`;
      return {
        id: linkId(graph, cls, key),
        graph_id: graph,
        natural_key: key,
        link_type: linkType,
        status: "asserted",
        retired: false,
      };
    };
    const RULE_NODE = props(FUNCTIONAL, "business_rule", RULE, "Cancel only an open, not invoiced order");
    const SCREEN = props(FUNCTIONAL, "screen", "screen:order-detail", "Order detail");
    const CHECK = props(ENGINE, "check", "check:cancel-order/order-is-open", "order is open");
    const METHOD = props(TECHNICAL, "method", "method:OrderService#cancel", "cancel");
    const COLUMN = props(DATABASE, "column", "column:ORDERS.STATUS", "ORDERS.STATUS");
    const REALIZES = link(FUNCTIONAL, "implements", "realizes_rule", "screen:order-detail", RULE);
    const CODE_IMPLEMENTS = link(FUNCTIONAL, "implements", "code_implements", "method:OrderService#cancel", RULE);
    const USES = link(FUNCTIONAL, "depends_on", "uses_data", RULE, "column:ORDERS.STATUS");
    const CHECK_CODE = link(
      ENGINE,
      "implements",
      "code_implements",
      "method:OrderService#cancel",
      "check:cancel-order/order-is-open",
    );

    const TABLE_COLUMNS = ["hops", "via", "graph", "type", "key", "label", "status", "confidence"];
    const TABLE_ROWS: LayerValue[][] = [
      [1, "realizes_rule", FUNCTIONAL, "screen", "screen:order-detail", "Order detail", "asserted", "asserted"],
      [1, "code_implements", TECHNICAL, "method", "method:OrderService#cancel", "cancel", "asserted", "asserted"],
      [1, "uses_data", DATABASE, "column", "column:ORDERS.STATUS", "ORDERS.STATUS", "asserted", "asserted"],
      [
        2,
        "code_implements",
        ENGINE,
        "check",
        "check:cancel-order/order-is-open",
        "order is open",
        "asserted",
        "asserted",
      ],
      [
        2,
        "concerns",
        FUNCTIONAL,
        "unresolved_reference",
        "unresolved:invoice-batch",
        "invoice batch",
        "gap",
        "hypothesis",
      ],
    ];
    const MAP_COLUMNS = ["rule", "link", "element", "link_2", "neighbour"];

    function loadToy(key: string) {
      const seed = SEED.items.find((i) => i.key === key);
      load(
        viewNode({ ...seed?.attributes }, { id: nodeId(VIEWS, key), natural_key: key, label: seed?.attributes?.name }),
      );
      for (const [id, ontology] of [
        [FUNCTIONAL, "functional"],
        [ENGINE, "transaction_engine"],
        [TECHNICAL, "technical"],
        [DATABASE, "database"],
      ] as const) {
        data.graphs.push(graphProps({ id, name: id, ontology, scope: [APP] }));
      }
      return seed;
    }

    it("run view:rule_perimeter: the stored text is explained with both parameters, checked and run, one row per element", async () => {
      const seed = loadToy("view:rule_perimeter");
      const ex = executor(SEED_PLANS["view:rule_perimeter"] as PlanOperator, {
        columns: TABLE_COLUMNS,
        rows: TABLE_ROWS,
        more: false,
      });
      const out = await api(ex).runView({ view: "view:rule_perimeter", parameters: { application: APP, rule: RULE } });
      expect(ex.explained).toEqual([{ cypher: seed?.attributes?.cypher, params: { application: APP, rule: RULE } }]);
      expect(ex.ran[0]?.bounds).toEqual({ timeoutMs: LIMITS.viewTimeoutMs, skip: 0, take: LIMITS.viewRows });
      expect(out.view).toMatchObject({
        natural_key: "view:rule_perimeter",
        presentation: "table",
        scope: "anchor",
        parameters: [
          { name: "application", type: "anchor", optional: false },
          { name: "rule", type: "string", optional: false },
        ],
      });
      expect(out.columns).toEqual(TABLE_COLUMNS);
      expect(out.rows).toEqual(TABLE_ROWS);
      expect(out.rows.map((r) => r[0])).toEqual([1, 1, 1, 2, 2]);
      expect(out.rows.map((r) => r[3])).toEqual(["screen", "method", "column", "check", "unresolved_reference"]);
      expect(out.elements).toBeUndefined();
      expect(out.truncated).toBe(false);
    });

    it("refuses view:rule_perimeter without a rule, with an anchor that is not one, and with an undeclared parameter", async () => {
      loadToy("view:rule_perimeter");
      const ex = executor(SEED_PLANS["view:rule_perimeter"] as PlanOperator, { columns: [], rows: [], more: false });
      const refusal = async (parameters: Record<string, string | number>) => {
        try {
          await api(ex).runView({ view: "view:rule_perimeter", parameters });
        } catch (e) {
          return (e as { details: { refusal: string } }).details.refusal;
        }
        return "accepted";
      };
      expect(await refusal({ application: APP })).toBe("missing_parameter");
      expect(await refusal({ application: "toyapp", rule: RULE })).toBe("parameter_type");
      expect(await refusal({ application: APP, rule: 3 })).toBe("parameter_type");
      expect(await refusal({ application: APP, rule: RULE, graph: FUNCTIONAL })).toBe("undeclared_parameter");
      expect(ex.explained).toEqual([]);
    });

    it("run view:rule_map: the rule, a screen, a check, a method and a column come back as nodes and links", async () => {
      const seed = loadToy("view:rule_map");
      const rows: LayerValue[][] = [
        // hop 1: the screen that applies the rule, with nothing beyond it
        [
          node("4:rule", RULE_NODE),
          rel("5:realizes", "4:screen", "4:rule", REALIZES),
          node("4:screen", SCREEN),
          null,
          null,
        ],
        // hop 1: the method that implements the rule; hop 2 from it: the engine check it implements
        [
          node("4:rule", RULE_NODE),
          rel("5:impl", "4:method", "4:rule", CODE_IMPLEMENTS),
          node("4:method", METHOD),
          rel("5:check-code", "4:method", "4:check", CHECK_CODE),
          node("4:check", CHECK),
        ],
        // hop 1: the status column the rule reads
        [node("4:rule", RULE_NODE), rel("5:uses", "4:rule", "4:column", USES), node("4:column", COLUMN), null, null],
      ];
      const ex = executor(SEED_PLANS["view:rule_map"] as PlanOperator, { columns: MAP_COLUMNS, rows, more: false });
      const out = await api(ex).runView({ view: "view:rule_map", parameters: { application: APP, rule: RULE } });
      expect(ex.explained).toEqual([{ cypher: seed?.attributes?.cypher, params: { application: APP, rule: RULE } }]);
      expect(out.view).toMatchObject({
        natural_key: "view:rule_map",
        presentation: "map",
        scope: "anchor",
        parameters: [
          { name: "application", type: "anchor", optional: false },
          { name: "rule", type: "string", optional: false },
        ],
      });
      expect(out.columns).toEqual(MAP_COLUMNS);
      expect(out.rows[0]?.[3]).toBeNull();
      expect(out.rows[1]?.[2]).toMatchObject({ kind: "node", graph_id: TECHNICAL, type: "method" });
      expect(out.elements?.nodes.map((n) => n.type)).toEqual(["business_rule", "screen", "method", "check", "column"]);
      expect(out.elements?.nodes.map((n) => n.graph_id)).toEqual([FUNCTIONAL, FUNCTIONAL, TECHNICAL, ENGINE, DATABASE]);
      expect(out.elements?.links.map((l) => l.type)).toEqual([
        "realizes_rule",
        "code_implements",
        "code_implements",
        "uses_data",
      ]);
      expect(out.elements?.links.find((l) => l.type === "realizes_rule")).toMatchObject({
        source_id: SCREEN.id,
        target_id: RULE_NODE.id,
      });
      expect(out.elements?.links.find((l) => l.id === CHECK_CODE.id)).toMatchObject({
        source_id: METHOD.id,
        target_id: CHECK.id,
      });
      expect(out.truncated).toBe(false);
    });

    it("flags a rule map that reaches more than viewNodes nodes as truncated", async () => {
      loadToy("view:rule_map");
      const rows: LayerValue[][] = [];
      for (let k = 0; k <= LIMITS.viewNodes; k++) {
        rows.push([null, null, node(`4:${k}`, props(TECHNICAL, "method", `method:m${k}`, `m${k}`)), null, null]);
      }
      const out = await api(
        executor(SEED_PLANS["view:rule_map"] as PlanOperator, { columns: MAP_COLUMNS, rows, more: false }),
      ).runView({
        view: "view:rule_map",
        parameters: { application: APP, rule: RULE },
      });
      expect(out.elements?.nodes).toHaveLength(LIMITS.viewNodes);
      expect(out.truncated).toBe(true);
    });

    it("run on a rule the hub holds nowhere: an empty result, not an error", async () => {
      loadToy("view:rule_perimeter");
      const ex = executor(SEED_PLANS["view:rule_perimeter"] as PlanOperator, {
        columns: TABLE_COLUMNS,
        rows: [],
        more: false,
      });
      const out = await api(ex).runView({
        view: "view:rule_perimeter",
        parameters: { application: APP, rule: "rule:toyapp:nothing" },
      });
      expect(out.rows).toEqual([]);
      expect(out.truncated).toBe(false);
    });
  });

  // DECISIONS 25.10 (FRONTEND-ROUND4-BRIEF decision 6c): on a component of a platform, the rule views also read the
  // graphs scoped on its platform that hold the code, the data accesses and the database, as the layers do (25.4), so
  // that « Store the order » on application:ofbiz-order reaches its Java methods and its tables.
  describe("the rule views on a component of a platform (DECISIONS 25.10)", () => {
    const PLATFORM = "application:ofbiz";
    const ORDER = "application:ofbiz-order";
    const PROCESS = "process/ofbiz-order";
    const CODE = "technical/ofbiz";
    const ACCESS = "data_access/ofbiz";
    const TABLES = "database/ofbiz";
    const TASK_KEY = "task:order-to-cash/store-order";
    const RULE_VIEWS = ["view:rule_perimeter", "view:rule_map"];
    const MAP_COLUMNS_OF_RULES = ["rule", "link", "element", "link_2", "neighbour"];
    const text = (key: string) => String(SEED.items.find((i) => i.key === key)?.attributes?.cypher);
    const description = (key: string) => String(SEED.items.find((i) => i.key === key)?.attributes?.description);

    function loadComponent(key: string) {
      const seed = SEED.items.find((i) => i.key === key);
      load(
        viewNode({ ...seed?.attributes }, { id: nodeId(VIEWS, key), natural_key: key, label: seed?.attributes?.name }),
      );
      data.graphs.push(
        graphProps({ id: "anchors", name: "anchors", ontology: "anchors", scope: [] }),
        graphProps({ id: PROCESS, name: PROCESS, ontology: "process", scope: [ORDER] }),
        graphProps({ id: CODE, name: CODE, ontology: "technical", scope: [PLATFORM] }),
        graphProps({ id: ACCESS, name: ACCESS, ontology: "data_access", scope: [PLATFORM] }),
        graphProps({ id: TABLES, name: TABLES, ontology: "database", scope: [PLATFORM] }),
      );
      return seed;
    }

    it.each(RULE_VIEWS)(
      "%s looks up the platform of the application and reads its code, accesses and tables, bounded",
      (key) => {
        const cypher = text(key);
        // the parent anchor: one incoming application_contains from the application's own anchor, 5 platforms at most
        expect(cypher).toContain("OPTIONAL MATCH (p:Node)-[pc:CONTAINS]->(m:Node)");
        expect(cypher).toContain(
          "WHERE m.graph_id = 'anchors' AND m.natural_key = $application AND pc.link_type = 'application_contains' AND NOT pc.retired AND p.retired = false",
        );
        expect(cypher).toContain("collect(p.natural_key)[0..5] AS platforms");
        // the platform's graphs of the three ontologies only, added to the application's for the hops
        expect(cypher).toContain(
          "WHERE h.id >= '' AND any(s IN platforms WHERE s IN h.scope) AND h.ontology IN ['technical', 'data_access', 'database']",
        );
        expect(cypher).toContain("WITH gids, gids + collect(h.id) AS reach");
        // the rule is looked up in the application's own graphs; both hops read the reach
        expect(cypher).toMatch(/r\.graph_id IN gids AND r\.natural_key = \$rule AND r\.retired = false/);
        for (const v of ["a", "n1", "b", "n2"]) expect(cypher).toContain(`${v}.graph_id IN reach`);
        expect(cypher).not.toMatch(/(a|n1|b|n2)\.graph_id IN gids/);
        // the bounds are those of before
        expect(cypher).toContain(`ORDER BY n1.graph_id, n1.natural_key LIMIT ${key === "view:rule_map" ? 60 : 200}`);
        expect(cypher).toMatch(key === "view:rule_map" ? /LIMIT 200\s*$/ : /LIMIT 3000[\s\S]*LIMIT 500\s*$/);
        expect(description(key)).toMatch(/On a component of a platform/);
      },
    );

    it("would be refused if the platform were found by a scan of the anchors instead of the unique key", () => {
      expect(planViolations(SEED_PLANS["view:rule_perimeter"] as PlanOperator)).toEqual([]);
      const scanning = op(
        "ProduceResults",
        "",
        op(
          "OptionalExpand(All)",
          "(m)<-[pc:CONTAINS]-(p)",
          op("Filter", "m.natural_key = $application", op("NodeByLabelScan", "m:Node")),
        ),
      );
      expect(planViolations(scanning).map((v) => v.refusal)).toEqual(["partition_scan"]);
    });

    it("run view:rule_perimeter on a component: the task reaches the platform's methods and tables", async () => {
      const seed = loadComponent("view:rule_perimeter");
      const columns = ["hops", "via", "graph", "type", "key", "label", "status", "confidence"];
      const rows: LayerValue[][] = [
        [1, "implemented_by", CODE, "method", "method:OrderServices#storeOrder", "storeOrder", "asserted", "asserted"],
        [2, "embedded_sql", TABLES, "table", "table:OrderHeader", "OrderHeader", "asserted", "asserted"],
      ];
      const ex = executor(SEED_PLANS["view:rule_perimeter"] as PlanOperator, { columns, rows, more: false });
      const out = await api(ex).runView({
        view: "view:rule_perimeter",
        parameters: { application: ORDER, rule: TASK_KEY },
      });
      expect(ex.explained).toEqual([
        { cypher: seed?.attributes?.cypher, params: { application: ORDER, rule: TASK_KEY } },
      ]);
      expect(out.rows).toEqual(rows);
      // the graphs of the rows are the platform's, not the component's
      for (const row of out.rows) expect(data.graphs.find((g) => g.id === row[2])?.scope).toEqual([PLATFORM]);
      expect(out.truncated).toBe(false);
    });

    it("run view:rule_map on a component: the task, a method of the platform's code and a table of its database", async () => {
      loadComponent("view:rule_map");
      const task = nodeProps({
        id: nodeId(PROCESS, TASK_KEY),
        graph_id: PROCESS,
        type: "task",
        natural_key: TASK_KEY,
        label: "Store the order",
      });
      const method = nodeProps({
        id: nodeId(CODE, "method:OrderServices#storeOrder"),
        graph_id: CODE,
        type: "method",
        natural_key: "method:OrderServices#storeOrder",
        label: "storeOrder",
      });
      const table = nodeProps({
        id: nodeId(TABLES, "table:OrderHeader"),
        graph_id: TABLES,
        type: "table",
        natural_key: "table:OrderHeader",
        label: "OrderHeader",
      });
      const linkProps = (graph: string, cls: RelationClass, linkType: string, key: string) => ({
        id: linkId(graph, cls, key),
        graph_id: graph,
        natural_key: key,
        link_type: linkType,
        status: "hypothesis",
        retired: false,
      });
      const rows: LayerValue[][] = [
        [
          node("4:task", task),
          rel(
            "5:impl",
            "4:method",
            "4:task",
            linkProps(PROCESS, "implements", "implemented_by", "implemented_by(m->t)"),
          ),
          node("4:method", method),
          rel("5:sql", "4:method", "4:table", linkProps(ACCESS, "depends_on", "embedded_sql", "embedded_sql(m->t)")),
          node("4:table", table),
        ],
      ];
      const ex = executor(SEED_PLANS["view:rule_map"] as PlanOperator, {
        columns: MAP_COLUMNS_OF_RULES,
        rows,
        more: false,
      });
      const out = await api(ex).runView({ view: "view:rule_map", parameters: { application: ORDER, rule: TASK_KEY } });
      expect(new Set(out.elements?.nodes.map((n) => n.graph_id))).toEqual(new Set([PROCESS, CODE, TABLES]));
      expect(new Set(out.elements?.links.map((l) => l.graph_id))).toEqual(new Set([PROCESS, ACCESS]));
      expect(out.truncated).toBe(false);
    });
  });

  // anchors@1.1.0 (OFBIZ-PLATFORM-BRIEF decision 2): given a platform, the six anchor-scoped views read the graphs
  // scoped on it and on each application it contains, one level, at most 200.
  describe("the anchor-scoped views on a platform (OFBIZ-PLATFORM-BRIEF decision 2)", () => {
    const PLATFORM = "application:plat";
    const SUB = "application:plat-b";
    const OTHER = "application:other";
    const WEB = "web_ui/plat-b";
    const DB = "database/plat-b";
    const ENGINE = "transaction_engine/plat-b";
    const ANCHOR_VIEWS = [
      "view:tables_without_ddl",
      "view:datum_whereabouts",
      "view:perimeter_resources",
      "view:unread_material",
      "view:rule_perimeter",
      "view:rule_map",
      "view:code_reach_up",
      "view:chain_coverage",
      "view:rules_coverage",
      "view:remote_sequence",
      "view:code_sequence",
      "view:sequence_entries",
      "view:tables_reached",
      "view:table_reach",
      "view:table_use",
      "view:screen_reach",
    ];
    const CONTAINMENT_BLOCK = [
      "OPTIONAL MATCH (a:Node)-[c:CONTAINS]->(b:Node) USING INDEX SEEK a:Node(graph_id, natural_key)",
      "WHERE a.graph_id = 'anchors' AND a.natural_key = $application AND c.link_type = 'application_contains' AND NOT c.retired AND b.retired = false",
      "WITH b ORDER BY b.natural_key LIMIT 200",
      "WITH collect(b.natural_key) + [$application] AS anchors",
      "MATCH (g:Graph)",
      "WHERE g.id >= '' AND any(s IN anchors WHERE s IN g.scope) AND ",
    ].join("\n");

    /** An element of a graph scoped on the sub-application, as a node cell of a canned row. */
    const element = (graph: string, type: string, key: string) =>
      node(`4:${key}`, nodeProps({ id: nodeId(graph, key), graph_id: graph, type, natural_key: key }));
    const SEQUENCE_COLUMNS = [
      "order_key",
      "depth",
      "caller",
      "callee",
      "link",
      "caller_part",
      "callee_part",
      "caller_file",
      "callee_file",
      "callee_handler",
      "line",
      "sites",
      "services",
      "level",
    ];

    /** One canned row per view: a row of a graph scoped on the sub-application, reached through the platform. */
    const RUNS: Record<
      string,
      {
        parameters: Record<string, string>;
        columns: string[];
        rows: LayerValue[][];
        graphColumn: number;
        /** A table whose rows carry element references: the column of the one whose graph is checked. */
        refColumn?: number;
      }
    > = {
      "view:tables_without_ddl": {
        parameters: { application: PLATFORM },
        columns: ["name", "type", "graph", "gap_reason", "users", "used_by"],
        rows: [["ORDERS", "table", DB, "missing_source", 3, ["OrderService#cancel"]]],
        graphColumn: 2,
      },
      "view:datum_whereabouts": {
        parameters: { application: PLATFORM, datum: "ORDERS" },
        columns: ["datum", "datum_graph", "used_by", "user_type", "user_graph", "via", "status", "serves"],
        rows: [["table:ORDERS", DB, "cancel", "method", "data_access/plat-b", "embedded_sql", "asserted", []]],
        graphColumn: 1,
      },
      "view:perimeter_resources": {
        parameters: { application: PLATFORM, prefixes: "applications/order/" },
        columns: ["path", "graph", "type", "key", "label", "status"],
        rows: [["applications/order/widget/OrderScreens.xml", WEB, "template", "template:x#Main", "Main", "asserted"]],
        graphColumn: 1,
      },
      "view:unread_material": {
        parameters: { application: PLATFORM },
        columns: [
          "graph",
          "kind",
          "reason",
          "extension",
          "gap_nodes",
          "gap_links",
          "examples",
          "coverage",
          "perimeter_covers",
          "perimeter_excludes",
        ],
        rows: [[ENGINE, "file", "unsupported_format", "groovy", 473, 0, ["Foo.groovy"], "complete", null, null]],
        graphColumn: 0,
      },
      "view:code_reach_up": {
        parameters: { application: PLATFORM, element: "rule:plat:cancel" },
        columns: ["layer", "hops", "via", "graph", "type", "key", "label", "status", "below"],
        rows: [["engine", 2, "code_implements", ENGINE, "check", "check:cancel/open", "open", "asserted", "class:X"]],
        graphColumn: 3,
      },
      "view:chain_coverage": {
        parameters: { application: PLATFORM, prefixes: "applications/order/" },
        columns: ["step", "link", "unit", "counted", "total", "linked", "missing", "ratio", "missing_examples"],
        rows: [[1, "screen_to_entry_point", "template", "submits_to", 4, 3, 1, 0.75, ["template:x#Main"]]],
        graphColumn: -2,
      },
      "view:rules_coverage": {
        parameters: { application: PLATFORM, prefixes: "applications/order/" },
        columns: ["finding", "count", "graph", "type", "key", "label", "status", "path", "journeys"],
        rows: [
          [
            "outside_journey",
            1,
            WEB,
            "template",
            "template:x#Main",
            "Main",
            "asserted",
            "applications/order/a.xml",
            null,
          ],
        ],
        graphColumn: 2,
      },
      "view:rule_perimeter": {
        parameters: { application: PLATFORM, rule: "rule:plat:cancel" },
        columns: ["hops", "via", "graph", "type", "key", "label", "status", "confidence"],
        rows: [[1, "code_implements", ENGINE, "check", "check:cancel/open", "open", "asserted", "asserted"]],
        graphColumn: 2,
      },
      "view:rule_map": {
        parameters: { application: PLATFORM, rule: "rule:plat:cancel" },
        columns: ["rule", "link", "element", "link_2", "neighbour"],
        rows: [
          [
            node(
              "4:rule",
              nodeProps({
                id: nodeId(ENGINE, "rule:plat:cancel"),
                graph_id: ENGINE,
                type: "check",
                natural_key: "rule:plat:cancel",
              }),
            ),
            rel("5:ui", "4:screen", "4:rule", {
              id: linkId(WEB, "implements", "ui_realizes(a->b)"),
              graph_id: WEB,
              natural_key: "ui_realizes(a->b)",
              link_type: "ui_realizes",
              status: "asserted",
              retired: false,
            }),
            node(
              "4:screen",
              nodeProps({
                id: nodeId(WEB, "template:x#Main"),
                graph_id: WEB,
                type: "template",
                natural_key: "template:x#Main",
              }),
            ),
            null,
            null,
          ],
        ],
        graphColumn: -1,
      },
      "view:remote_sequence": {
        parameters: { application: PLATFORM, entry: "entry_point:POST:/b" },
        columns: SEQUENCE_COLUMNS,
        rows: [
          [
            [],
            0,
            element(WEB, "entry_point", "entry_point:ANY:/b/**"),
            element(WEB, "entry_point", "entry_point:POST:/b"),
            "routes_to",
            "plat-gw",
            "plat-b",
            "gw/application.yml",
            "b/BController.java",
            "b.BController::post",
            12,
            ["gw/application.yml:12"],
            null,
            "asserted",
          ],
        ],
        graphColumn: -3,
        refColumn: 3,
      },
      "view:code_sequence": {
        parameters: { application: PLATFORM, entry: "entry_point:POST:/b" },
        columns: SEQUENCE_COLUMNS,
        rows: [
          [
            [],
            0,
            element(WEB, "entry_point", "entry_point:POST:/b"),
            element(WEB, "entry_point", "entry_point:ANY:/b/next"),
            "code_implements",
            null,
            null,
            "b/controller.xml",
            null,
            null,
            null,
            null,
            null,
            "asserted",
          ],
        ],
        graphColumn: -3,
        refColumn: 3,
      },
      "view:sequence_entries": {
        parameters: { application: PLATFORM },
        columns: ["entry", "part", "remote", "methods", "areas", "screen"],
        rows: [[element(WEB, "entry_point", "entry_point:POST:/b"), "plat-b", 2, 14, ["b/src/"], null]],
        graphColumn: -3,
        refColumn: 0,
      },
      "view:tables_reached": {
        parameters: { application: PLATFORM },
        columns: ["data", "name", "entries", "code"],
        rows: [[element(DB, "table", "table:ORDERS"), "ORDERS", 3, 4]],
        graphColumn: -3,
        refColumn: 0,
      },
      "view:table_reach": {
        parameters: { application: PLATFORM, table: "ORDERS" },
        columns: [
          "layer",
          "element",
          "file",
          "part",
          "below",
          "hops",
          "operations",
          "writes",
          "level",
          "total",
          "kind",
        ],
        rows: [
          [
            "table",
            element(DB, "table", "table:ORDER_LINES"),
            null,
            null,
            "referenced_by",
            1,
            null,
            false,
            "asserted",
            1,
            null,
          ],
        ],
        graphColumn: -3,
        refColumn: 1,
      },
      "view:table_use": {
        parameters: { application: PLATFORM, table: "ORDERS" },
        columns: [
          "layer",
          "element",
          "kind",
          "button",
          "screen",
          "screen_title",
          "screen_class",
          "screen_kind",
          "screen_file",
          "file",
          "part",
          "program",
          "place",
          "code",
          "confirmed",
          "operations",
          "writes",
          "may_write",
          "level",
          "total",
        ],
        rows: [
          [
            "action",
            element(WEB, "entry_point", "entry_point:Save"),
            "windows_command",
            "Save",
            element(WEB, "template", "template:order.rc#Order"),
            "Order",
            "OrderDlg",
            "screen",
            "order.rc",
            "order.cpp",
            "plat-b",
            null,
            null,
            "method:order.cpp#OrderDlg::OnSave",
            true,
            ["update"],
            true,
            true,
            "asserted",
            1,
          ],
        ],
        graphColumn: -3,
        refColumn: 1,
      },
      "view:screen_reach": {
        parameters: { application: PLATFORM, subject: "n-order" },
        columns: ["layer", "element", "title", "count", "data", "confirmed", "writes", "path"],
        rows: [["choice", element(WEB, "template", "template:order.rc#Order"), "Order", 3, null, null, null, null]],
        graphColumn: -3,
        refColumn: 1,
      },
    };

    function loadPlatform(key: string) {
      const seed = SEED.items.find((i) => i.key === key);
      load(
        viewNode({ ...seed?.attributes }, { id: nodeId(VIEWS, key), natural_key: key, label: seed?.attributes?.name }),
      );
      const anchor = (k: string) =>
        nodeProps({
          id: nodeId("anchors", k),
          graph_id: "anchors",
          ontology: "anchors",
          type: "application",
          natural_key: k,
          label: k,
        });
      data.nodes.push(anchor(PLATFORM), anchor(SUB), anchor(OTHER));
      data.graphs.push(
        graphProps({ id: "anchors", name: "anchors", ontology: "anchors", scope: [] }),
        graphProps({ id: WEB, name: WEB, ontology: "web_ui", scope: [SUB] }),
        graphProps({ id: DB, name: DB, ontology: "database", scope: [SUB] }),
        graphProps({ id: ENGINE, name: ENGINE, ontology: "transaction_engine", scope: [SUB] }),
      );
      return seed;
    }

    it("have a Cypher that reads the platform and its contained applications through one OPTIONAL MATCH, and no longer asks the scope for the anchor alone", () => {
      for (const key of ANCHOR_VIEWS) {
        const cypher = String(SEED.items.find((i) => i.key === key)?.attributes?.cypher);
        expect(cypher, key).toContain(CONTAINMENT_BLOCK);
        expect(cypher, key).not.toContain("$application IN g.scope");
        // The application is still the only parameter, and the hop is bounded; the rule views also look up the
        // platform of a component (DECISIONS 25.10), one incoming hop.
        expect(cypher.match(/application_contains/g), key).toHaveLength(key.startsWith("view:rule_") ? 2 : 1);
        expect(cypher.match(/OPTIONAL MATCH \(a:Node\)-\[c:CONTAINS\]->\(b:Node\)/g), key).toHaveLength(1);
      }
      // The views of one graph do not know about containment.
      for (const it of SEED.items) {
        if (!ANCHOR_VIEWS.includes(it.key) && !PLATFORM_MAPS.includes(it.key) && !(it.key in CHAIN_PLANS()))
          expect(String(it.attributes?.cypher), it.key).not.toContain("application_contains");
      }
    });

    it("say in their description that a platform covers its sub-applications' graphs too", () => {
      for (const key of ANCHOR_VIEWS) {
        const description = String(SEED.items.find((i) => i.key === key)?.attributes?.description);
        expect(description, key).toMatch(
          /On a platform \(an application that contains applications, anchors@1\.1\.0\)/,
        );
      }
    });

    it("pass the plan check with the plan of the anchors read: the unique seek on (graph_id, natural_key) of the anchors graph", () => {
      expect(planViolations(ANCHORS_OF())).toEqual([]);
      const unseeked = op(
        "ProduceResults",
        "",
        op("Filter", "a.natural_key = $application", op("NodeByLabelScan", "a:Node")),
      );
      expect(planViolations(unseeked).map((v) => v.refusal)).toEqual(["partition_scan"]);
    });

    it.each(ANCHOR_VIEWS)(
      "run %s on a platform: the graphs of a sub-application come back, through the stored text",
      async (key) => {
        const seed = loadPlatform(key);
        const run = RUNS[key] as (typeof RUNS)[string];
        const ex = executor(SEED_PLANS[key] as PlanOperator, { columns: run.columns, rows: run.rows, more: false });
        const out = await api(ex).runView({ view: key, parameters: run.parameters });
        expect(ex.explained).toEqual([{ cypher: seed?.attributes?.cypher, params: run.parameters }]);
        expect(ex.explained[0]?.cypher).toContain("application_contains");
        expect(ex.explained[0]?.params.application).toBe(PLATFORM);
        expect(ex.ran[0]?.bounds).toEqual({ timeoutMs: LIMITS.viewTimeoutMs, skip: 0, take: LIMITS.viewRows });
        expect(out.view).toMatchObject({ natural_key: key, scope: "anchor" });
        expect(out.columns).toEqual(run.columns);
        expect(out.rows).toHaveLength(1);
        if (run.refColumn !== undefined) {
          // A table view returns element references: the element's graph is scoped on the sub-application.
          const ref = out.rows[0]?.[run.refColumn] as { graph_id?: string } | undefined;
          expect(data.graphs.find((g) => g.id === ref?.graph_id)?.scope).toEqual([SUB]);
        } else if (run.graphColumn === -2) {
          // A coverage count names no graph: the stored text reads the sub-application's graphs, as checked above.
          expect(out.rows[0]?.[4]).toBe(4);
        } else if (run.graphColumn >= 0) {
          // The graph of the row is scoped on the sub-application, not on the platform the view was given.
          const graph = String(out.rows[0]?.[run.graphColumn]);
          expect(data.graphs.find((g) => g.id === graph)?.scope).toEqual([SUB]);
        } else {
          const graphs = new Set(out.elements?.nodes.map((n) => n.graph_id));
          expect(graphs).toEqual(new Set([ENGINE, WEB]));
          for (const g of graphs) expect(data.graphs.find((x) => x.id === g)?.scope).toEqual([SUB]);
        }
        expect(out.truncated).toBe(false);
      },
    );

    it("still accept an application that contains nothing: the platform block then reads the application alone", async () => {
      const key = "view:unread_material";
      loadPlatform(key);
      const run = RUNS[key] as (typeof RUNS)[string];
      const ex = executor(SEED_PLANS[key] as PlanOperator, { columns: run.columns, rows: [], more: false });
      const out = await api(ex).runView({ view: key, parameters: { application: OTHER } });
      expect(out.rows).toEqual([]);
      expect(ex.explained[0]?.params).toEqual({ application: OTHER });
    });
  });

  // view@1.1.0 (TRIAGE-MAPS-BRIEF decision 4): the system drawn, then an application, then its elements.
  describe("the platform maps (TRIAGE-MAPS-BRIEF decision 4)", () => {
    const PLATFORM = "application:plat";
    const ORDER = "application:plat-order";
    const ACCOUNTING = "application:plat-accounting";
    const DIAGRAM_COLUMNS = ["source", "target", "label", "count", "kind"];
    const CONTAINMENT_BLOCK_PREFIX = [
      "OPTIONAL MATCH (a:Node)-[c:CONTAINS]->(b:Node) USING INDEX SEEK a:Node(graph_id, natural_key)",
      "WHERE a.graph_id = 'anchors' AND a.natural_key = $application AND c.link_type = 'application_contains' AND NOT c.retired AND b.retired = false",
      "WITH b ORDER BY b.natural_key LIMIT 200",
      "WITH collect(b.natural_key) + [$application] AS anchors",
      "MATCH (g:Graph)",
      "WHERE g.id >= '' AND any(s IN anchors WHERE s IN g.scope)",
    ].join("\n");
    const text = (key: string) => String(SEED.items.find((i) => i.key === key)?.attributes?.cypher);
    const description = (key: string) => String(SEED.items.find((i) => i.key === key)?.attributes?.description);

    function loadMap(key: string) {
      const seed = SEED.items.find((i) => i.key === key);
      load(
        viewNode({ ...seed?.attributes }, { id: nodeId(VIEWS, key), natural_key: key, label: seed?.attributes?.name }),
      );
      data.graphs.push(
        graphProps({ id: "anchors", name: "anchors", ontology: "anchors", scope: [] }),
        graphProps({ id: "web_ui/plat-order", name: "web_ui/plat-order", ontology: "web_ui", scope: [ORDER] }),
        graphProps({ id: "technical/plat-order", name: "technical/plat-order", ontology: "technical", scope: [ORDER] }),
        graphProps({
          id: "database/plat-accounting",
          name: "database/plat-accounting",
          ontology: "database",
          scope: [ACCOUNTING],
        }),
      );
      return seed;
    }

    it("are three views of an application anchor: two diagrams and a map, the application the only parameter", () => {
      const byKey = Object.fromEntries(SEED.items.map((i) => [i.key, i.attributes]));
      expect(byKey["view:system_map"]).toMatchObject({
        presentation: "diagram",
        scope: "anchor",
        parameters: ["application:anchor"],
        language: "en",
      });
      expect(byKey["view:application_layers"]).toMatchObject({
        presentation: "diagram",
        scope: "anchor",
        parameters: ["application:anchor"],
      });
      expect(byKey["view:component_map"]).toMatchObject({
        presentation: "map",
        scope: "anchor",
        parameters: ["application:anchor"],
      });
      for (const key of PLATFORM_MAPS) {
        expect(text(key), key).toContain(CONTAINMENT_BLOCK_PREFIX);
        expect(text(key).match(/application_contains/g), key).toHaveLength(1);
        expect(text(key), key).not.toContain("$application IN g.scope");
        expect(description(key), key).toMatch(/\bplatform\b|\bapplications\b/);
      }
    });

    it("read the system map from the cross-graph indexes: both ends, six classes, never the links of a graph", () => {
      const cypher = text("view:system_map");
      for (const rel of ["DEPENDS_ON", "IMPLEMENTS", "CONTAINS", "CONCERNS", "DERIVES_FROM", "SAME_AS"]) {
        expect(cypher, rel).toContain(`USING INDEX SEEK r:${rel}(cross_graph_source)`);
        expect(cypher, rel).toContain(`USING INDEX SEEK r:${rel}(cross_graph_target)`);
      }
      // twelve on the cross-graph indexes, one on the anchor of the application, one on the parts of its landscape
      expect(cypher.match(/USING INDEX SEEK/g)).toHaveLength(14);
      // A platform whose parts share the graphs of one repository says so in one more node row.
      expect(cypher).toContain("source: 'view:parts_map', target: null");
      // A link with both ends outside its own graph is counted once: the target pass skips what the source pass read.
      expect(cypher.match(/NOT \(coalesce\(r\.cross_graph_source, ''\) IN gids\)/g)).toHaveLength(6);
      // Only links between two different applications of the system count; the nodes come from the graph sizes.
      expect(cypher).toContain("f.app <> t.app");
      expect(cypher).toContain("coalesce(g.node_count, 0)");
      // A system with no link between its applications still returns its nodes.
      expect(cypher).toContain("RETURN null AS kind, null AS from_graph, null AS to_graph, 0 AS n");
      expect(cypher).toContain("CASE WHEN size(flows) = 0 THEN [null] ELSE flows END");
      expect(cypher).toMatch(/LIMIT 1000\s*$/);
      expect(cypher).not.toMatch(/\[\w*\]-|\)-\[\w*\]-\(/);
    });

    it("read the layers of an application from the eight node types and the link types that join them, never from the technical links", () => {
      const cypher = text("view:application_layers");
      expect(cypher).toContain(
        "g.ontology IN ['web_ui', 'transaction_engine', 'data_access', 'database', 'technical']",
      );
      expect(cypher).toContain("collect(CASE WHEN g.ontology <> 'data_access' THEN g.id END) AS node_graphs");
      expect(cypher).toContain("collect(CASE WHEN g.ontology <> 'technical' THEN g.id END) AS link_graphs");
      expect(cypher).toContain("USING INDEX SEEK n:Node(graph_id, type, retired)");
      for (const layer of ["template", "entry_point", "transaction", "step", "check", "method", "table", "column"]) {
        expect(cypher, layer).toContain(`'${layer}'`);
      }
      // The links are sought on the link graphs only (node_graphs holds the technical ones), by graph and link type.
      expect(cypher.match(/r\.graph_id IN link_graphs AND r\.link_type IN \[/g)).toHaveLength(3);
      expect(cypher).not.toMatch(/r\.graph_id IN node_graphs/);
      for (const linkType of [
        "submits_to",
        "calls_ajax",
        "navigates",
        "renders",
        "calls_code",
        "runs_transaction",
        "embedded_sql",
        "row_mapping",
        "code_implements",
        "has_step",
        "has_check",
      ]) {
        expect(cypher, linkType).toContain(`'${linkType}'`);
      }
      expect(cypher).toMatch(/ORDER BY target IS NOT NULL, source, target, label\s+LIMIT 200\s*$/);
    });

    it("join a URL to the service it runs: the handler of the controller request, the key of the transaction, one seek of each", () => {
      const cypher = text("view:application_layers");
      // the entry points that name a service, by the seek of their type, in the application's own node graphs
      expect(cypher).toContain(
        "MATCH (e:Node) USING INDEX SEEK e:Node(graph_id, type, retired)\n  WHERE e.graph_id IN node_graphs AND e.type = 'entry_point' AND e.retired = false AND (e.handler STARTS WITH 'service:' OR e.handler STARTS WITH 'service-multi:')",
      );
      // the service by the unique key (graph_id, natural_key), named by the hint, never found by a scan
      expect(cypher).toContain(
        "MATCH (s:Node) USING INDEX SEEK s:Node(graph_id, natural_key)\n  WHERE s.graph_id IN node_graphs AND s.natural_key = 'transaction:' + service AND s.retired = false",
      );
      expect(cypher).toContain("substring(e.handler, 14)");
      expect(cypher).toContain("substring(e.handler, 8)");
      expect(cypher).toContain(
        "RETURN 'entry_point' AS source, s.type AS target, 'runs_service' AS label, count(*) AS count, 'depends_on' AS kind",
      );
      expect(description("view:application_layers")).toMatch(/entry_point whose handler attribute names a service/);
    });

    it("reach, from a component, the platform's methods and tables: collected once, bounded, expanded from the list", () => {
      const cypher = text("view:application_layers");
      // the methods the component's links reach that none of its own graphs holds: implemented URLs and called code
      expect(cypher.match(/collect\(m\)\[0\.\.5000\] AS reached/g)).toHaveLength(1);
      expect(cypher.match(/NOT \(m\.graph_id IN node_graphs\)/g)).toHaveLength(2);
      expect(cypher).toContain("k.link_type IN ['calls_code']");
      expect(cypher).toMatch(/i\.link_type IN \['code_implements'\][^\n]*m\.type = 'method'/);
      // a UNION (distinct) inside the subquery, so that a method both implemented and called counts once
      expect(cypher).toMatch(/RETURN m\n {4}UNION\n {4}WITH node_graphs, link_graphs/);
      // the tables by expansion from the list, in the data_access graphs only, twice: the node row and the edge rows
      expect(cypher.match(/UNWIND reached AS m\n {2}MATCH \(m\)-\[x:DEPENDS_ON\]->\(t:Node\)/g)).toHaveLength(2);
      expect(cypher.match(/x\.graph_id STARTS WITH 'data_access\/'/g)).toHaveLength(2);
      // the node row of the reached methods is emitted only when there are some: the platform adds no second row
      expect(cypher).toContain("UNWIND [x IN [size(reached)] WHERE x > 0] AS reached_methods");
      // no second containment lookup: the reach follows the links, not the parent anchor
      expect(cypher.match(/application_contains/g)).toHaveLength(1);
      expect(description("view:application_layers")).toMatch(/On a component of a platform/);
    });

    it("would be refused if the service were found by a scan of the transaction nodes instead of the unique key", () => {
      const scanning = op(
        "ProduceResults",
        "",
        op(
          "Apply",
          "",
          op("Argument", "service"),
          op("Filter", "s.natural_key = ('transaction:' + service)", op("NodeByLabelScan", "s:Node")),
        ),
      );
      expect(planViolations(scanning).map((v) => v.refusal)).toEqual(["partition_scan"]);
    });

    it("run view:application_layers on a component: its own layers, the methods and tables it reaches, the URLs and their services", async () => {
      const seed = loadMap("view:application_layers");
      const rows: LayerValue[][] = [
        ["template", null, "template", 497, "web_ui"],
        ["entry_point", null, "entry_point", 772, "web_ui"],
        ["transaction", null, "transaction", 467, "transaction_engine"],
        ["step", null, "step", 467, "transaction_engine"],
        ["check", null, "check", 90, "transaction_engine"],
        ["method", null, "method", 301, "technical"],
        ["table", null, "table", 64, "database"],
        ["entry_point", "template", "renders", 329, "depends_on"],
        ["entry_point", "transaction", "runs_service", 206, "depends_on"],
        ["method", "entry_point", "code_implements", 112, "implements"],
        ["method", "table", "embedded_sql", 188, "depends_on"],
        ["template", "method", "calls_code", 18, "depends_on"],
      ];
      const ex = executor(SEED_PLANS["view:application_layers"] as PlanOperator, {
        columns: DIAGRAM_COLUMNS,
        rows,
        more: false,
      });
      const out = await api(ex).runView({ view: "view:application_layers", parameters: { application: ORDER } });
      expect(ex.explained).toEqual([{ cypher: seed?.attributes?.cypher, params: { application: ORDER } }]);
      expect(out.view).toMatchObject({ presentation: "diagram", scope: "anchor" });
      expect(out.rows).toEqual(rows);
      // the reached layers are node rows like the others: the diagram and the stack read them without a new column
      expect(out.rows.filter((r) => r[1] === null).map((r) => r[0])).toEqual([
        "template",
        "entry_point",
        "transaction",
        "step",
        "check",
        "method",
        "table",
      ]);
      expect(out.rows.find((r) => r[2] === "runs_service")).toEqual([
        "entry_point",
        "transaction",
        "runs_service",
        206,
        "depends_on",
      ]);
      expect(out.elements).toBeUndefined();
      expect(out.truncated).toBe(false);
    });

    it("read the component map from the degrees of the graphs that are not the technical one, gaps left out, 200 elements", () => {
      const cypher = text("view:component_map");
      expect(cypher).toContain(
        "g.ontology IN ['web_ui', 'transaction_engine', 'data_access', 'process', 'functional']",
      );
      expect(cypher.match(/USING INDEX SEEK r:\w+\(graph_id, retired\)/g)).toHaveLength(4);
      expect(cypher.match(/a\.status <> 'gap' AND b\.status <> 'gap'/g)).toHaveLength(4);
      expect(cypher).toContain("LIMIT 200\nWITH gids, collect(n) AS top");
      expect(cypher).toContain("b IN top");
      expect(cypher).toContain("RETURN a AS source, r AS link, b AS target");
      expect(cypher).toMatch(/LIMIT 1000\s*$/);
      expect(description("view:component_map")).toMatch(/200 most connected elements/);
    });

    it("would be refused if the cross-graph seek became a scan of the relationship type", () => {
      for (const [key, rel] of [
        ["view:system_map", "DEPENDS_ON"],
        ["view:application_layers", "DEPENDS_ON"],
        ["view:component_map", "IMPLEMENTS"],
      ] as const) {
        const scanning = op(
          "ProduceResults",
          "",
          op("Filter", "r.graph_id IN gids", op("DirectedRelationshipTypeScan", `(a)-[r:${rel}]->(b)`)),
        );
        expect(
          planViolations(scanning).map((v) => v.refusal),
          key,
        ).toEqual(["partition_scan"]);
        const unfiltered = op(
          "ProduceResults",
          "",
          op("DirectedRelationshipIndexSeek", `RANGE INDEX (a)-[r:${rel}(label)]->(b) WHERE label = $x`),
        );
        expect(
          planViolations(unfiltered).map((v) => v.refusal),
          key,
        ).toEqual(["partition_scan"]);
      }
    });

    it("run view:system_map as a diagram: nodes first, one edge per pair and class, run as a table", async () => {
      const seed = loadMap("view:system_map");
      const rows: LayerValue[][] = [
        [ORDER, null, ORDER, 5200, "application"],
        [ACCOUNTING, null, ACCOUNTING, 3100, "application"],
        [ORDER, ACCOUNTING, "depends_on", 42, "depends_on"],
        [ORDER, ACCOUNTING, "implements", 3, "implements"],
        [ACCOUNTING, ORDER, "depends_on", 7, "depends_on"],
      ];
      const ex = executor(SEED_PLANS["view:system_map"] as PlanOperator, {
        columns: DIAGRAM_COLUMNS,
        rows,
        more: false,
      });
      const out = await api(ex).runView({ view: "view:system_map", parameters: { application: PLATFORM } });
      expect(ex.explained).toEqual([{ cypher: seed?.attributes?.cypher, params: { application: PLATFORM } }]);
      expect(ex.ran[0]?.bounds).toEqual({ timeoutMs: LIMITS.viewTimeoutMs, skip: 0, take: LIMITS.viewRows });
      expect(out.view).toMatchObject({
        natural_key: "view:system_map",
        presentation: "diagram",
        scope: "anchor",
        parameters: [{ name: "application", type: "anchor", optional: false }],
      });
      expect(out.columns).toEqual(DIAGRAM_COLUMNS);
      expect(out.rows).toEqual(rows);
      // A table: no element references, no process ids; the frontend draws the columns.
      expect(out.elements).toBeUndefined();
      expect(out.process_ids).toBeUndefined();
      expect(out.truncated).toBe(false);
      expect(out.next_cursor).toBeNull();
      const nodes = out.rows.filter((r) => r[1] === null);
      const edges = out.rows.filter((r) => r[1] !== null);
      expect(nodes.map((r) => r[0])).toEqual([ORDER, ACCOUNTING]);
      expect(out.rows.indexOf(nodes[nodes.length - 1] as (typeof out.rows)[number])).toBeLessThan(
        out.rows.indexOf(edges[0] as (typeof out.rows)[number]),
      );
      for (const e of edges) {
        expect(e[0]).not.toBe(e[1]);
        expect([ORDER, ACCOUNTING]).toContain(e[0]);
        expect([ORDER, ACCOUNTING]).toContain(e[1]);
        expect(e[2]).toBe(e[4]);
      }
    });

    it("run view:system_map on an application that contains nothing: its node alone, no edge", async () => {
      loadMap("view:system_map");
      const rows: LayerValue[][] = [[ORDER, null, ORDER, 5200, "application"]];
      const ex = executor(SEED_PLANS["view:system_map"] as PlanOperator, {
        columns: DIAGRAM_COLUMNS,
        rows,
        more: false,
      });
      const out = await api(ex).runView({ view: "view:system_map", parameters: { application: ORDER } });
      expect(out.rows).toEqual(rows);
      expect(ex.explained[0]?.params).toEqual({ application: ORDER });
    });

    it("run view:application_layers as a diagram: the layers with their counts, the links between consecutive layers", async () => {
      const seed = loadMap("view:application_layers");
      const rows: LayerValue[][] = [
        ["template", null, "template", 1200, "web_ui"],
        ["entry_point", null, "entry_point", 800, "web_ui"],
        ["transaction", null, "transaction", 90, "transaction_engine"],
        ["step", null, "step", 300, "transaction_engine"],
        ["check", null, "check", 120, "transaction_engine"],
        ["method", null, "method", 41000, "technical"],
        ["table", null, "table", 700, "database"],
        ["column", null, "column", 9000, "database"],
        ["template", "entry_point", "navigates", 600, "depends_on"],
        ["entry_point", "template", "renders", 400, "depends_on"],
        ["method", "entry_point", "code_implements", 350, "implements"],
        ["method", "transaction", "runs_transaction", 80, "depends_on"],
        ["transaction", "step", "has_step", 300, "contains"],
        ["step", "check", "has_check", 120, "contains"],
        ["method", "table", "embedded_sql", 500, "depends_on"],
        ["table", "column", "contains", 9000, "contains"],
      ];
      const ex = executor(SEED_PLANS["view:application_layers"] as PlanOperator, {
        columns: DIAGRAM_COLUMNS,
        rows,
        more: false,
      });
      const out = await api(ex).runView({ view: "view:application_layers", parameters: { application: PLATFORM } });
      expect(ex.explained).toEqual([{ cypher: seed?.attributes?.cypher, params: { application: PLATFORM } }]);
      expect(out.view).toMatchObject({ presentation: "diagram", scope: "anchor" });
      expect(out.rows).toHaveLength(16);
      expect(out.rows.filter((r) => r[1] === null).map((r) => r[0])).toEqual([
        "template",
        "entry_point",
        "transaction",
        "step",
        "check",
        "method",
        "table",
        "column",
      ]);
      expect(out.elements).toBeUndefined();
      expect(out.truncated).toBe(false);
    });

    it("run view:component_map as a map: the connected elements and the links among them, one element alone", async () => {
      const seed = loadMap("view:component_map");
      const WEB = "web_ui/plat-order";
      const ENGINE = "transaction_engine/plat-order";
      const props = (graph: string, type: string, key: string) =>
        nodeProps({ id: nodeId(graph, key), graph_id: graph, natural_key: key, type, label: key });
      const ENTRY = props(WEB, "entry_point", "entry_point:ANY:/order/control/main");
      const SCREEN = props(WEB, "template", "template:order/OrderScreens.xml#main");
      const TX = props(ENGINE, "transaction", "transaction:cancel");
      const METHOD = props("technical/plat-order", "method", "method:CancelService#run");
      const ALONE = props(WEB, "template", "template:order/Alone.xml#x");
      const RENDERS = {
        id: linkId(WEB, "depends_on", "renders(a->b)"),
        graph_id: WEB,
        natural_key: "renders(a->b)",
        link_type: "renders",
        status: "asserted",
        retired: false,
      };
      const RUNS = {
        id: linkId(ENGINE, "depends_on", "runs_transaction(a->b)"),
        graph_id: ENGINE,
        natural_key: "runs_transaction(a->b)",
        link_type: "runs_transaction",
        status: "hypothesis",
        retired: false,
      };
      const columns = ["source", "link", "target"];
      const rows: LayerValue[][] = [
        [node("4:entry", ENTRY), rel("5:renders", "4:entry", "4:screen", RENDERS), node("4:screen", SCREEN)],
        [node("4:method", METHOD), rel("5:runs", "4:method", "4:tx", RUNS), node("4:tx", TX)],
        [node("4:alone", ALONE), null, null],
      ];
      const ex = executor(SEED_PLANS["view:component_map"] as PlanOperator, { columns, rows, more: false });
      const out = await api(ex).runView({ view: "view:component_map", parameters: { application: PLATFORM } });
      expect(ex.explained).toEqual([{ cypher: seed?.attributes?.cypher, params: { application: PLATFORM } }]);
      expect(out.view).toMatchObject({ natural_key: "view:component_map", presentation: "map", scope: "anchor" });
      expect(out.elements?.nodes.map((n) => n.type).sort()).toEqual([
        "entry_point",
        "method",
        "template",
        "template",
        "transaction",
      ]);
      expect(out.elements?.links.map((l) => l.type).sort()).toEqual(["renders", "runs_transaction"]);
      expect(out.elements?.links.find((l) => l.id === RENDERS.id)).toMatchObject({
        source_id: ENTRY.id,
        target_id: SCREEN.id,
      });
      expect(out.rows[2]).toMatchObject([{ kind: "node", natural_key: ALONE.natural_key }, null, null]);
      expect(out.truncated).toBe(false);
    });

    it("flags a component map of more than viewNodes elements as truncated, as every map", async () => {
      loadMap("view:component_map");
      const rows: LayerValue[][] = [];
      for (let k = 0; k <= LIMITS.viewNodes; k++) {
        rows.push([
          node(
            `4:${k}`,
            nodeProps({
              id: nodeId("web_ui/plat-order", `template:t${k}`),
              graph_id: "web_ui/plat-order",
              type: "template",
              natural_key: `template:t${k}`,
              label: `t${k}`,
            }),
          ),
          null,
          null,
        ]);
      }
      const out = await api(
        executor(SEED_PLANS["view:component_map"] as PlanOperator, {
          columns: ["source", "link", "target"],
          rows,
          more: false,
        }),
      ).runView({ view: "view:component_map", parameters: { application: PLATFORM } });
      expect(out.elements?.nodes).toHaveLength(LIMITS.viewNodes);
      expect(out.truncated).toBe(true);
    });

    it("refuse an application that is not an anchor id, as every anchor-scoped view", async () => {
      loadMap("view:system_map");
      const ex = executor(SEED_PLANS["view:system_map"] as PlanOperator, {
        columns: DIAGRAM_COLUMNS,
        rows: [],
        more: false,
      });
      await expectCode(
        () => api(ex).runView({ view: "view:system_map", parameters: { application: "plat" } }),
        "INVALID_ARGUMENT",
      );
      await expectCode(() => api(ex).runView({ view: "view:system_map", parameters: {} }), "INVALID_ARGUMENT");
      expect(ex.explained).toEqual([]);
    });
  });

  // Lot 2 (AGENTIC-SETUP-DESIGN section 3): the map of the parts, whatever the repositories.
  describe("the map of the parts of a platform (view:parts_map)", () => {
    const PLATFORM = "application:shop";
    const COLUMNS = ["source", "target", "label", "count", "kind", "link", "level"];
    const seed = () => SEED.items.find((i) => i.key === "view:parts_map");
    const cypher = () => String(seed()?.attributes?.cypher);

    // Three parts share the repository shop (one graph per family, the application on each element), the front has
    // its own repository and its own graphs.
    function loadParts() {
      const s = seed();
      load(
        viewNode(
          { ...s?.attributes },
          { id: nodeId(VIEWS, "view:parts_map"), natural_key: "view:parts_map", label: s?.attributes?.name },
        ),
      );
      data.graphs.push(
        graphProps({ id: "landscape/shop", name: "landscape/shop", ontology: "landscape", scope: [PLATFORM] }),
        graphProps({
          id: "technical/shop",
          name: "technical/shop",
          ontology: "technical",
          scope: [PLATFORM, "repository:shop"],
        }),
        graphProps({
          id: "web_ui/shop",
          name: "web_ui/shop",
          ontology: "web_ui",
          scope: [PLATFORM, "repository:shop"],
        }),
        graphProps({ id: "batch/shop", name: "batch/shop", ontology: "batch", scope: [PLATFORM, "repository:shop"] }),
        graphProps({
          id: "web_ui/front",
          name: "web_ui/front",
          ontology: "web_ui",
          scope: ["application:front", "repository:front"],
        }),
      );
    }

    it("is a diagram of the platform anchor, read from the landscape and the repositories of its parts, never the containment", () => {
      expect(seed()?.attributes).toMatchObject({
        presentation: "diagram",
        scope: "anchor",
        parameters: ["application:anchor"],
        language: "en",
      });
      const c = cypher();
      expect(c).toContain("p.graph_id = 'landscape/' + substring($application, 12) AND p.type = 'part'");
      expect(c).toContain("any(s IN repos WHERE s IN g.scope) AND g.ontology IN ['technical', 'web_ui', 'batch']");
      expect(c).not.toContain("application_contains");
      expect(c).toMatch(/LIMIT 1000\s*$/);
    });

    it("counts each kind of link between two parts, placed by the attribute application, else by the graph's scope", () => {
      const c = cypher();
      expect(c).toContain("r.link_type IN ['calls_remote', 'calls_ajax', 'routes_to', 'uses_library', 'talks_to']");
      expect(c).toContain("x.link_type = 'publishes_to'");
      expect(c).toContain("y.link_type = 'listens_to'");
      expect(c).toContain("count(DISTINCT ch) AS n");
      expect(c).toContain("coalesce(a.application, a.library, head([o IN owners WHERE o.id = a.graph_id]).app)");
      expect(c).toContain("CASE WHEN l.level = 'hypothesis' THEN ' (hypothesis)' ELSE '' END");
      // Each edge carries its link type and its confidence level; a queue takes the lower level of its two ends.
      expect(c).toContain("coalesce(r.confidence, 'asserted') AS level");
      expect(c).toContain("WHEN x.confidence = 'confirmed' AND y.confidence = 'confirmed' THEN 'confirmed'");
      expect(c).toContain("kind: 'depends_on', link: l.type, level: l.level}");
      expect(c).toContain("row.link AS link, row.level AS level");
      expect(c).toContain("r.status <> 'gap'");
      expect(c).toContain("source <> target");
    });

    it("draws 200 nodes at most and says what it leaves out", () => {
      const c = cypher();
      expect(c).toContain("every_part[0..200] AS parts");
      expect(c).toContain("externals[0..(200 - size(parts))]");
      expect(c).toContain("kind: 'not_drawn'");
      expect(String(seed()?.attributes?.description)).toMatch(/never dropped silently/);
    });

    it("runs on three parts in one graph and one in its own: nodes first, then one edge per pair and kind", async () => {
      loadParts();
      const rows: LayerValue[][] = [
        ["order-service", null, "Order service", 9, "service", null, null],
        ["user-service", null, "User service", 4, "service", null, null],
        ["front", null, "Front", 6, "front", null, null],
        ["shop-common", null, "Common model", 2, "library", null, null],
        [
          "not_drawn",
          null,
          "0 parts and 0 external systems beyond the 200 nodes of a map, 3 links with an end outside the drawn parts (code under no part, or a part not drawn)",
          0,
          "not_drawn",
          null,
          null,
        ],
        ["front", "order-service", "calls_ajax", 4, "depends_on", "calls_ajax", "asserted"],
        ["order-service", "user-service", "queue", 2, "depends_on", "queue", "asserted"],
        ["front", "user-service", "calls_remote (hypothesis)", 2, "depends_on", "calls_remote", "hypothesis"],
        ["order-service", "shop-common", "uses_library", 1, "depends_on", "uses_library", "confirmed"],
        ["user-service", "shop-common", "uses_library", 1, "depends_on", "uses_library", "asserted"],
      ];
      const ex = executor(SEED_PLANS["view:parts_map"] as PlanOperator, { columns: COLUMNS, rows, more: false });
      const out = await api(ex).runView({ view: "view:parts_map", parameters: { application: PLATFORM } });
      expect(ex.explained).toEqual([{ cypher: cypher(), params: { application: PLATFORM } }]);
      expect(out.view).toMatchObject({ natural_key: "view:parts_map", presentation: "diagram", scope: "anchor" });
      expect(out.rows).toEqual(rows);
      expect(out.elements).toBeUndefined();
      expect(out.truncated).toBe(false);
    });
  });

  describe("the components of one application (view:part_components) and their types (view:part_types)", () => {
    const PLATFORM = "application:erp";
    const COLUMNS = ["source", "target", "label", "count", "kind", "link", "level", "paths", "document"];
    const seed = (key = "view:part_components") => SEED.items.find((i) => i.key === key);
    const cypher = (key = "view:part_components") => String(seed(key)?.attributes?.cypher);

    it("is a diagram of the platform anchor and one part, after view:parts_map; part_types takes an optional component", () => {
      const keys = SEED.items.map((i) => i.key);
      expect(keys.slice(keys.indexOf("view:parts_map"))).toEqual([
        "view:parts_map",
        "view:part_components",
        "view:part_types",
        "view:type_methods",
        "view:remote_sequence",
        "view:code_sequence",
        "view:sequence_entries",
        "view:process_flow",
        "view:tables_reached",
        "view:table_reach",
        "view:table_use",
        "view:screen_reach",
        "view:map_elements",
        "view:map_links",
        "view:map_members",
        "view:map_search",
        "view:map_thread",
        "view:map_points",
      ]);
      expect(seed()?.attributes).toMatchObject({
        presentation: "diagram",
        scope: "anchor",
        parameters: ["application:anchor", "part:string"],
        language: "en",
      });
      expect(seed("view:part_types")?.attributes).toMatchObject({
        presentation: "table",
        parameters: ["application:anchor", "part:string", "component:string?"],
      });
    });

    it("reads the components from the part (landscape@1.1.0) and gives a file to the longest path", () => {
      for (const key of ["view:part_components", "view:part_types"]) {
        const c = cypher(key);
        expect(c, key).toContain("p.natural_key = 'part:' + $part");
        expect(c, key).toContain("coalesce(p.components, [])");
        expect(c, key).toContain("split(e, '|')");
        expect(c, key).toContain("ORDER BY size(x) DESC");
        expect(c, key).toContain("STARTS WITH x.prefix");
      }
      expect(cypher("view:part_types")).toContain("$component IS NULL OR head(");
    });

    it("counts the resolved links of the technical graph between two components, never a gap nor a retired link", () => {
      const c = cypher();
      expect(c).toContain("r.link_type IN ['calls', 'references', 'imports', 'extends', 'instantiates']");
      expect(c).toContain("r:IMPLEMENTS(graph_id, link_type, retired)");
      expect(c).toContain("r.link_type = 'implements'");
      expect(c).not.toContain("unresolved_");
      expect(c.match(/r\.retired = false AND r\.status <> 'gap'/g)).toHaveLength(2);
      expect(c).toContain("g.ontology = 'technical'");
      expect(c).toContain("ca <> cb");
      expect(c).toContain("kind: 'not_drawn'");
      expect(c).toContain("kind: 'no_components'");
      expect(c).toMatch(/LIMIT 1000\s*$/);
    });

    it("places each file once, whatever the number of links between two files", () => {
      const c = cypher();
      expect(c.match(/RETURN a\.file_path AS fa, b\.file_path AS fb/g)).toHaveLength(2);
      // a prefix search in the reading of the links would run once per link: a large application would time out
      const reading = c.slice(c.indexOf("RETURN collect({name: name"), c.indexOf("AS pairs"));
      expect(reading.slice(reading.indexOf("OPTIONAL MATCH"))).not.toContain("prefixes WHERE");
      // no link at all still leaves the declared components on the map
      expect(c).toContain("+ [{fa: null, fb: null, level: null, n: 0}] AS pairs");
    });

    it("runs as a diagram: the components with their paths and document, then one edge per pair and level", async () => {
      const s = seed();
      load(
        viewNode(
          { ...s?.attributes },
          {
            id: nodeId(VIEWS, "view:part_components"),
            natural_key: "view:part_components",
            label: s?.attributes?.name,
          },
        ),
      );
      data.graphs.push(
        graphProps({ id: "landscape/erp", name: "landscape/erp", ontology: "landscape", scope: [PLATFORM] }),
        graphProps({
          id: "technical/erp",
          name: "technical/erp",
          ontology: "technical",
          scope: [PLATFORM, "repository:erp"],
        }),
      );
      const rows: LayerValue[][] = [
        ["base", null, "base", 12, "framework", null, null, ["framework/base"], null],
        [
          "accounting",
          null,
          "accounting",
          7,
          "applications",
          null,
          null,
          ["applications/accounting"],
          "Architecture v3, p. 12",
        ],
        ["bluelight", null, "bluelight", 0, "themes", null, null, ["themes/bluelight"], null],
        ["not_drawn", null, "3 code links with an end under no component", 3, "not_drawn", null, null, null, null],
        ["accounting", "base", "code", 7, "depends_on", "code", "asserted", null, null],
        ["base", "accounting", "code (hypothesis)", 5, "depends_on", "code", "hypothesis", null, null],
      ];
      const ex = executor(SEED_PLANS["view:part_components"] as PlanOperator, { columns: COLUMNS, rows, more: false });
      const out = await api(ex).runView({
        view: "view:part_components",
        parameters: { application: PLATFORM, part: "erp" },
      });
      expect(ex.explained).toEqual([{ cypher: cypher(), params: { application: PLATFORM, part: "erp" } }]);
      expect(out.view).toMatchObject({ natural_key: "view:part_components", presentation: "diagram", scope: "anchor" });
      expect(out.columns).toEqual(COLUMNS);
      expect(out.rows).toEqual(rows);
      expect(out.truncated).toBe(false);
    });
  });

  describe("the coverage views (SOLO-BRIEF lot L4)", () => {
    const APP = "application:toyapp";
    const cypher = (key: string) => String(SEED.items.find((i) => i.key === key)?.attributes?.cypher);

    it("are three tables of an application anchor, after the platform maps", () => {
      const keys = SEED.items.map((i) => i.key);
      expect(keys.slice(16, 19)).toEqual(["view:code_reach_up", "view:chain_coverage", "view:rules_coverage"]);
      const byKey = Object.fromEntries(SEED.items.map((i) => [i.key, i.attributes]));
      expect(byKey["view:code_reach_up"]).toMatchObject({
        presentation: "table",
        scope: "anchor",
        parameters: ["application:anchor", "element:string"],
      });
      for (const key of ["view:chain_coverage", "view:rules_coverage"])
        expect(byKey[key], key).toMatchObject({
          presentation: "table",
          scope: "anchor",
          parameters: ["application:anchor", "prefixes:string?"],
        });
    });

    it("climb from the element along the calls by the shortest path, bounded, then to the entry points, screens and tasks", () => {
      const text = cypher("view:code_reach_up");
      expect(text).toMatch(/s\.graph_id IN gids AND s\.natural_key = \$element AND s\.retired = false/);
      // A rule, a check or a screen is reached through the code that implements it.
      expect(text).toMatch(/\(c:Node\)-\[i:IMPLEMENTS\]->\(s\)[\s\S]*'code_implements', 'implemented_by'/);
      // One breadth-first search per target: never every path of a call graph.
      expect(text).toContain(
        "ANY SHORTEST (k:Node)(()-[r:DEPENDS_ON WHERE r.link_type = 'calls' AND NOT r.retired]->()){1,6}(t)",
      );
      expect(text).toMatch(/LIMIT 2000\s+RETURN collect\(\{e: k, hops: best\.hops, via: 'calls'/);
      expect(text).not.toContain("'unresolved_calls'");
      for (const linkType of [
        "calls_code",
        "submits_to",
        "navigates",
        "calls_ajax",
        "calls_remote",
        "has_step",
        "has_check",
        "has_action",
        "ui_realizes",
        "engine_realizes",
        "realizes",
        "overrides",
      ])
        expect(text, linkType).toContain(`'${linkType}'`);
      // calls_remote is matched on its link type whatever its class: the relationship of the requests is untyped.
      expect(text).toContain("MATCH (u:Node)-[d]->(p)");
      // An engine bean implemented by the class of a reached method, and the code that runs a reached transaction.
      expect(text).toContain("[(o:Node)-[oc:CONTAINS]->(m) WHERE seed AND");
      expect(text).toContain("u.link_type = 'runs_transaction'");
      // Up through a gateway route, one remote hop climbed whole, and the start points of the batch graphs.
      expect(text).toContain("d.link_type IN ['routes_to', 'submits_to', 'navigates', 'calls_ajax', 'calls_remote']");
      expect(text).toContain("WITH gids, x WHERE x.via = 'calls_remote'");
      expect(text).toContain(
        "ANY SHORTEST (k:Node)(()-[r:DEPENDS_ON WHERE r.link_type = 'calls' AND NOT r.retired]->()){1,6}(u)",
      );
      expect(text).toContain("'process', 'functional', 'batch']");
      expect(text).toContain("sp.type = 'start_point'");
      expect(text).toContain("q.link_type = 'publishes_to'");
      expect(text).toContain("WHEN 5 THEN 'start_point'");
      expect(text).toMatch(
        /RETURN CASE rank [\s\S]* AS layer,\s+best\.hops AS hops, best\.via AS via, e\.graph_id AS graph, e\.type AS type, e\.natural_key AS key, e\.label AS label, e\.status AS status, best\.below AS below\s+ORDER BY rank, hops, graph, key\s+LIMIT 1000\s*$/,
      );
    });

    it("count the nine links of the chain in order, a gap never counting, reaches_data and calls_remote by their link type", () => {
      const text = cypher("view:chain_coverage");
      const links = [...text.matchAll(/RETURN (\d) AS step, '(\w+)' AS link/g)].map((m) => [Number(m[1]), m[2]]);
      expect(links).toEqual([
        [1, "screen_to_entry_point"],
        [2, "entry_point_called"],
        [3, "entry_point_to_code"],
        [4, "entry_point_to_data"],
        [5, "code_to_table"],
        [6, "rule_to_code"],
        [7, "task_realised"],
        [8, "start_point_to_code"],
        [9, "start_point_to_data"],
      ]);
      // A branch aggregates before it names its row: a link with no element still gives its row, total 0.
      expect(text.match(/WITH count\(\w\) AS total, sum\(CASE WHEN ok THEN 1 ELSE 0 END\) AS linked/g)).toHaveLength(9);
      // A table known by its name only (no DDL read) is counted apart, never as a linked table.
      expect(text.match(/AS by_name_only/g)).toHaveLength(9);
      expect(text).toContain("total - linked - coalesce(by_name_only, 0) AS missing");
      expect(text).toContain(
        "OPTIONAL MATCH (n)-[r]->(t:Node)\n  WHERE r.retired = false AND r.link_type = 'reaches_data'",
      );
      expect(text).toContain("OPTIONAL MATCH (u:Node)-[r]->(n)");
      expect(text).toMatch(/'calls_remote'\]/);
      expect(text).toContain("t.status <> 'gap' AND t.type <> 'unresolved_object' AS ok");
      expect(text).toContain("[p IN split(coalesce($prefixes, ''), ',') WHERE trim(p) <> '' | trim(p)] AS prefixes");
      expect(text).toMatch(/ORDER BY step\s+LIMIT 20\s*$/);
    });

    it("list three findings, each cut at 400 with its count, the prefixes never applied to the rules", () => {
      const text = cypher("view:rules_coverage");
      for (const finding of ["rule_without_code", "method_without_rule", "outside_journey"])
        expect(text, finding).toContain(`'${finding}' AS finding, size(found) AS count`);
      expect(text.match(/UNWIND found\[0\.\.400\] AS/g)).toHaveLength(3);
      const rules = text.slice(text.indexOf("'business_rule'"), text.indexOf("'rule_without_code'"));
      expect(rules).not.toContain("prefixes");
      expect(text).toContain("n.type IN ['entry_point', 'template', 'transaction']");
      expect(text).toMatch(/LIMIT 1200\s*$/);
    });

    it("run view:chain_coverage without prefixes: the optional parameter is bound as null", async () => {
      const seed = SEED.items.find((i) => i.key === "view:chain_coverage");
      load(
        viewNode(
          { ...seed?.attributes },
          {
            id: nodeId(VIEWS, "view:chain_coverage"),
            natural_key: "view:chain_coverage",
            label: seed?.attributes?.name,
          },
        ),
      );
      const columns = ["step", "link", "unit", "counted", "total", "linked", "missing", "ratio", "missing_examples"];
      const ex = executor(SEED_PLANS["view:chain_coverage"] as PlanOperator, {
        columns,
        rows: [[3, "entry_point_to_code", "entry_point", "code_implements (incoming)", 40, 30, 10, 0.75, ["x"]]],
        more: false,
      });
      const out = await api(ex).runView({ view: "view:chain_coverage", parameters: { application: APP } });
      expect(ex.explained).toEqual([
        { cypher: seed?.attributes?.cypher, params: { application: APP, prefixes: null } },
      ]);
      expect(out.columns).toEqual(columns);
      expect(out.elements).toBeUndefined();
    });

    it("would be refused if the element were found by a scan instead of the unique key of the application's graphs", () => {
      const scanning = op(
        "ProduceResults",
        "",
        op("Filter", "s.natural_key = $element AND s.graph_id IN gids", op("NodeByLabelScan", "s:Node")),
      );
      expect(planViolations(scanning).map((v) => v.refusal)).toEqual(["partition_scan"]);
      const prefixSeek = op(
        "ProduceResults",
        "",
        op(
          "NodeIndexSeek",
          "RANGE INDEX c:Node(graph_id, retired) WHERE graph_id STARTS WITH $autostring_8 AND retired IS NOT NULL",
        ),
      );
      expect(planViolations(prefixSeek).map((v) => v.refusal)).toEqual(["partition_scan"]);
    });
  });

  it("would be refused if a field view scanned the hub instead of seeking its partition", () => {
    const scanning = op(
      "ProduceResults",
      "",
      op(
        "Top",
        "LIMIT 1000",
        op("Filter", "n.graph_id IN gids AND n.type IN $autolist_2", op("NodeByLabelScan", "n:Node")),
      ),
    );
    expect(planViolations(scanning).map((v) => v.refusal)).toEqual(["partition_scan"]);
    const unindexed = op("ProduceResults", "", op("Filter", "i.natural_key = $impact", op("AllNodesScan", "i")));
    expect(() => checkPlan(unindexed)).toThrow(expect.objectContaining({ code: "PARTITION_REQUIRED" }));
  });
});

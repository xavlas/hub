// list_pending_decisions on the fake store (as api.test.ts): partition and bounds, lots from the counters for the
// seven ontologies, per-element items, governance, the audience rules, the score, pagination, the reader driver.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/core/index.ts", () => import("./fakes/core.ts"));
vi.mock("../../src/ontology/index.ts", () => import("./fakes/ontology.ts"));
vi.mock("../../src/store/index.ts", () => import("./fakes/store.ts"));

const { createReadApi } = await import("../../src/read/index.ts");
const { anchorNodeId, nodeId, linkId } = await import("./fakes/core.ts");
const { fakeCatalog } = await import("./fakes/ontology.ts");
const { calls, fakeStore, onQuery, resetFakeStore } = await import("./fakes/store.ts");
const { emptyData, fakeDb } = await import("./fakes/db.ts");
const { expectCode, graphProps, linkProps, nodeProps } = await import("./helpers.ts");

import type { PendingDecision, RelationClass } from "../../src/contract/index.ts";
import { LIMITS } from "../../src/contract/index.ts";
import type { Catalog, Ontology } from "../../src/ontology/index.ts";
import type { FakeData } from "./fakes/db.ts";

const APP = "application:reg";
const TECH = "technical/reg";
const DB = "database/reg";
const DA = "data_access/reg";
const FUNC = "functional/reg";
const PROC = "process/reg";
const WS = "workshop/reg";
const GOV = "governance";

/** The default table of compose/config/audiences.yaml. */
const AUDIENCES = {
  technical: ["technical"],
  database: ["technical"],
  data_access: ["technical"],
  functional: ["business"],
  process: ["business"],
  web_ui: ["technical"],
  transaction_engine: ["technical"],
  governance: ["governance"],
  anchors: ["governance"],
} as const;

// A workshop ontology with the attributes find_elements filters on (the real one is catalog/workshop/1.0.0.yaml).
const attr = { type: "string", required: false, volatile: false };
const WORKSHOP_ONTOLOGY = {
  ...fakeCatalog.get("anchors"),
  name: "workshop",
  version: "1.0.0",
  ref: "workshop@1.0.0",
  audience: ["business", "governance"],
  node_types: {
    question: { name: "question", attributes: { state: attr, text: attr }, locator: [] },
    note: { name: "note", attributes: { state: attr, reason: attr, text: attr }, locator: [] },
  },
  link_types: {},
} as unknown as Ontology;
const catalog: Catalog = {
  ...fakeCatalog,
  list: () => [...fakeCatalog.list(), WORKSHOP_ONTOLOGY],
  get: (name, version) => (name === "workshop" ? WORKSHOP_ONTOLOGY : fakeCatalog.get(name, version)),
  has: (name, version) => name === "workshop" || fakeCatalog.has(name, version),
};

const api = createReadApi({ store: fakeStore, catalog, audiences: AUDIENCES });

function counts(c: {
  by_status?: Record<string, number>;
  by_class?: Record<string, number>;
  by_gap_reason?: Record<string, number>;
}): string {
  return JSON.stringify({
    nodes: 0,
    links: 0,
    by_status: c.by_status ?? {},
    by_type: {},
    by_class: c.by_class ?? {},
    by_gap_reason: c.by_gap_reason ?? {},
  });
}

function graph(id: string, ontology: string, c: Parameters<typeof counts>[0], scope: string[] = [APP]) {
  return graphProps({ id, name: id, ontology, scope, counts_json: counts(c) });
}

function node(g: string, ontology: string, type: string, key: string, extra: Record<string, unknown> = {}) {
  return nodeProps({
    id: nodeId(g, key),
    graph_id: g,
    ontology,
    type,
    natural_key: key,
    label: key,
    file_path: undefined,
    start_line: undefined,
    end_line: undefined,
    ...extra,
  });
}

function link(
  g: string,
  ontology: string,
  cls: RelationClass,
  linkType: string,
  source: string,
  target: string,
  extra: Record<string, unknown> = {},
) {
  const key = `${linkType}(${source}->${target})`;
  return {
    props: linkProps({
      id: linkId(g, cls, key),
      graph_id: g,
      ontology,
      link_type: linkType,
      natural_key: key,
      label: key,
      ...extra,
    }),
    rel: cls.toUpperCase(),
    source,
    target,
  };
}

// Process: T1 is the only weak element of the path C -implemented_by-> T1 -uses_data-> D; T1 -> T2 -> T3 by
// sequence flows at hypothesis. C calls M (asserted).
const T1 = nodeId(PROC, "task:p/t1");
const T2 = nodeId(PROC, "task:p/t2");
const T3 = nodeId(PROC, "task:p/t3");
const C = nodeId(TECH, "method:c");
const M = nodeId(TECH, "method:m");
const D = nodeId(DB, "table:d");
const R2 = nodeId(FUNC, "rule:r2");
const R3 = nodeId(FUNC, "rule:r3");
const ANSWER = nodeId(WS, "answer:reg-2026-10-15-1/q3");
const Q1 = nodeId(WS, "question:reg-2026-10-15-1/q1");
const Q2 = nodeId(WS, "question:reg-2026-10-15-1/q2");
const N1 = nodeId(WS, "note:reg-2026-10-15-1/n1");
const N2 = nodeId(WS, "note:reg-2026-10-15-1/n2");
const P1 = nodeId(GOV, "proposal:1");
const P2 = nodeId(GOV, "proposal:2");
const P3 = nodeId(GOV, "proposal:3");

function fixture(): FakeData {
  const data = emptyData();
  data.graphs.push(
    graph(TECH, "technical", {
      by_status: { asserted: 3, gap: 5 },
      by_class: { depends_on: 1 },
      by_gap_reason: { unresolved_target: 4, external_dependency: 1 },
    }),
    graph(DB, "database", {
      by_status: { asserted: 1, gap: 3 },
      by_gap_reason: { missing_source: 2, unresolved_target: 1 },
    }),
    graph(DA, "data_access", { by_status: { gap: 2, to_confirm: 1 }, by_gap_reason: { parse_failure: 2 } }),
    graph(FUNC, "functional", { by_status: { hypothesis: 240, contradiction: 2, refuted: 8 } }),
    graph(PROC, "process", {
      by_status: { hypothesis: 5, asserted: 2, gap: 27 },
      by_class: { precedes: 2, implements: 1, depends_on: 1 },
      by_gap_reason: { unresolved_target: 27 },
    }),
    graph(WS, "workshop", { by_status: { confirmed: 6 } as Record<string, number> }),
    graph(GOV, "governance", { by_status: { asserted: 3 } }, []),
    graph("anchors", "anchors", { by_status: { asserted: 1, gap: 1 }, by_gap_reason: { unresolved_anchor: 1 } }, []),
  );
  data.nodes.push(
    nodeProps({
      id: anchorNodeId(APP),
      graph_id: "anchors",
      ontology: "anchors",
      type: "application",
      natural_key: APP,
      label: "Pilot",
    }),
    node(TECH, "technical", "method", "method:c"),
    node(TECH, "technical", "method", "method:m"),
    node(TECH, "technical", "method", "unresolved:strcmp", { status: "gap", gap_reason: "unresolved_target" }),
    node(DB, "database", "table", "table:d"),
    node(DB, "database", "table", "table:x", { status: "gap", gap_reason: "missing_source" }),
    node(PROC, "process", "task", "task:p/t1", { status: "hypothesis" }),
    node(PROC, "process", "task", "task:p/t2", { status: "hypothesis" }),
    node(PROC, "process", "task", "task:p/t3", { status: "hypothesis" }),
    node(FUNC, "functional", "business_rule", "rule:r2", {
      status: "contradiction",
      support_family: "code",
      evidence_ids: ["e-code"],
    }),
    node(FUNC, "functional", "business_rule", "rule:r3", {
      status: "contradiction",
      support_family: "document",
      evidence_ids: ["e-doc", "e-inf"],
    }),
    node(WS, "workshop", "answer", "answer:reg-2026-10-15-1/q3", { status: "asserted" }),
    node(WS, "workshop", "question", "question:reg-2026-10-15-1/q1", {
      state: "to_do",
      text: "La tâche t1 rapproche-t-elle les instructions ?",
      element_graph: PROC,
      element_key: "task:p/t1",
    }),
    node(WS, "workshop", "question", "question:reg-2026-10-15-1/q2", { state: "expert_to_find", text: "Qui ?" }),
    node(WS, "workshop", "question", "question:reg-2026-10-15-1/q4", { state: "answered", text: "Done" }),
    node(WS, "workshop", "note", "note:reg-2026-10-15-1/n1", {
      state: "open",
      reason: "free_answer",
      text: "Voir aussi\nle lot B",
    }),
    node(WS, "workshop", "note", "note:reg-2026-10-15-1/n2", { state: "open", reason: "expert_to_find", text: "x" }),
    node(GOV, "governance", "proposal", "proposal:1", { state: "open", title: "Workshop", proposed_name: "workshop" }),
    node(GOV, "governance", "proposal", "proposal:2", { state: "instructed", title: "View", proposed_name: "view" }),
    node(GOV, "governance", "proposal", "proposal:3", {
      state: "approved",
      title: "Process",
      proposed_name: "process",
    }),
  );
  data.links.push(
    link(PROC, "process", "implements", "implemented_by", C, T1),
    link(PROC, "process", "depends_on", "uses_data", T1, D),
    link(PROC, "process", "precedes", "sequence_flow", T1, T2, { status: "hypothesis" }),
    link(PROC, "process", "precedes", "sequence_flow", T2, T3, { status: "hypothesis" }),
    link(TECH, "technical", "depends_on", "calls", C, M),
    link(WS, "workshop", "contradicts", "contradicts", ANSWER, R2),
  );
  data.evidence.push(
    { id: "e-code", family: "code", polarity: "supports" },
    { id: "e-doc", family: "document", polarity: "supports" },
    { id: "e-inf", family: "inference", polarity: "contradicts" },
  );
  data.submissions.push(
    {
      id: "s-20261015T100000Z-0001",
      graph_id: FUNC,
      status: "pending_review",
      title: "Arbitration of PAYT",
      principal: "operator",
      on_behalf_of_person: "ronan",
      review_reasons: ["introduces_contradiction"],
      item_count: 12,
      created_at: "2026-10-15T10:00:00Z",
    },
    {
      id: "s-20261015T110000Z-0002",
      graph_id: GOV,
      status: "pending_review",
      title: "Proposal: view",
      principal: "steward",
      review_reasons: ["always_review"],
      item_count: 2,
      created_at: "2026-10-15T11:00:00Z",
    },
    { id: "s-20261015T120000Z-0003", graph_id: FUNC, status: "applied", title: "old", principal: "operator" },
  );
  return data;
}

beforeEach(() => {
  resetFakeStore();
  onQuery(fakeDb(fixture()));
});

async function queue(args: Parameters<typeof api.listPendingDecisions>[0] = { anchor_id: APP }) {
  return api.listPendingDecisions({ limit: LIMITS.pendingPageMax, ...args });
}

const byId = (items: PendingDecision[], id: string) => {
  const found = items.find((i) => i.id === id);
  expect(found, id).toBeDefined();
  return found as PendingDecision;
};

describe("partition and bounds", () => {
  const cases: [string, () => Promise<unknown>, string][] = [
    ["no partition", () => api.listPendingDecisions({}), "PARTITION_REQUIRED"],
    ["graph and anchor", () => api.listPendingDecisions({ graph_id: FUNC, anchor_id: APP }), "INVALID_ARGUMENT"],
    ["limit", () => api.listPendingDecisions({ anchor_id: APP, limit: LIMITS.pendingPageMax + 1 }), "LIMIT_EXCEEDED"],
    ["nature", () => api.listPendingDecisions({ anchor_id: APP, natures: ["gossip" as never] }), "INVALID_ARGUMENT"],
    ["audience", () => api.listPendingDecisions({ anchor_id: APP, audiences: ["sales" as never] }), "INVALID_ARGUMENT"],
    ["cursor", () => api.listPendingDecisions({ anchor_id: APP, cursor: "eyJrIjoieCJ9" }), "INVALID_ARGUMENT"],
    ["malformed anchor", () => api.listPendingDecisions({ anchor_id: "pilot" }), "INVALID_ARGUMENT"],
  ];
  for (const [name, run, code] of cases) {
    it(`${name}: ${code}`, async () => {
      await expectCode(run, code as never);
      expect(calls).toHaveLength(0);
    });
  }

  it("answers NOT_FOUND for an unknown anchor or graph", async () => {
    await expectCode(() => api.listPendingDecisions({ anchor_id: "application:nope" }), "NOT_FOUND");
    await expectCode(() => api.listPendingDecisions({ graph_id: "functional/nope" }), "NOT_FOUND");
  });
});

describe("lots from the graph counters", () => {
  it("builds one lot per graph x gap reason or status, with its nature and audience, for the seven ontologies", async () => {
    const { items } = await queue();
    const lots = items.filter((i) => i.lot).map((i) => [i.id, i.nature, i.audience, i.score.total]);
    expect(lots).toEqual(
      expect.arrayContaining([
        [`lot:${TECH}:agent_work:unresolved_target`, "agent_work", ["technical"], 4],
        [`lot:${DB}:material_to_provide:missing_source`, "material_to_provide", ["technical"], 2],
        [`lot:${DB}:material_to_provide:unresolved_target`, "material_to_provide", ["technical"], 1],
        [`lot:${DA}:agent_work:parse_failure`, "agent_work", ["technical"], 2],
        [`lot:${DA}:agent_work:to_confirm`, "agent_work", ["technical"], 1],
        [`lot:${FUNC}:agent_work:hypothesis`, "agent_work", ["technical"], 240],
        [`lot:${PROC}:material_to_provide:unresolved_target`, "material_to_provide", ["business"], 27],
      ]),
    );
    // The external dependency of the technical graph is out of the perimeter: hidden unless the triage filter names it.
    expect(lots).toHaveLength(7);
    expect(items.some((i) => i.id === `lot:${TECH}:agent_work:external_dependency`)).toBe(false);
    // Refuted elements are settled; workshop and governance graphs give no lots.
    expect(items.some((i) => i.lot?.status === "refuted")).toBe(false);
    expect(items.some((i) => i.lot && [WS, GOV].includes(i.lot.graph_id))).toBe(false);

    const anchors = await queue({ graph_id: "anchors" });
    expect(anchors.items.map((i) => [i.id, i.nature, i.audience])).toEqual([
      ["lot:anchors:agent_work:unresolved_anchor", "agent_work", ["governance"]],
    ]);
  });

  it("missing_source is technical whatever the ontology", async () => {
    resetFakeStore();
    const data = fixture();
    data.graphs.push(graph("functional/other", "functional", { by_gap_reason: { missing_source: 3 } }));
    onQuery(fakeDb(data));
    const { items } = await queue({ graph_id: "functional/other" });
    expect(items.map((i) => [i.nature, i.audience])).toEqual([["material_to_provide", ["technical"]]]);
  });

  it("gives each lot of the page up to 20 samples and the cursor to unfold it", async () => {
    const { items } = await queue({ graph_id: TECH });
    const lot = byId(items, `lot:${TECH}:agent_work:unresolved_target`).lot;
    expect(lot?.unfold).toEqual({
      operation: "list_gaps",
      arguments: { graph_id: TECH, statuses: ["gap"], gap_reasons: ["unresolved_target"] },
      cursor: null,
    });
    expect(lot?.samples.map((s) => s.natural_key)).toEqual(["unresolved:strcmp"]);
    expect(lot?.samples[0]).toMatchObject({ kind: "node", graph_id: TECH, type: "method", status: "gap" });
    const listGaps = calls.filter((c) => c.query.includes("n.gap_reason IN $reasons"));
    expect(listGaps.every((c) => Number(c.params.limit) <= LIMITS.pendingSamples + 1)).toBe(true);
  });
});

describe("per-element items", () => {
  it("lists workshop questions to ask, scored on the element they concern, and open notes for agents", async () => {
    const { items } = await queue();
    const q1 = byId(items, Q1);
    expect(q1).toMatchObject({
      nature: "question_to_ask",
      audience: ["business"],
      element: { id: Q1, graph_id: WS, type: "question" },
      concerns: { id: T1, graph_id: PROC, type: "task", status: "hypothesis" },
    });
    expect(q1.reason).toContain("La tâche t1");
    const q2 = byId(items, Q2);
    expect(q2.reason.startsWith("Expert to find:")).toBe(true);
    expect(q2.concerns).toBeNull();
    expect(q2.audience).toEqual(["business", "governance"]);
    expect(q2.score.total).toBe(0);
    const n1 = byId(items, N1);
    expect(n1).toMatchObject({ nature: "agent_work", element: { id: N1 } });
    expect(n1.reason).toBe("Open note (free answer): Voir aussi le lot B");
    // Answered questions and expert_to_find notes (their question is the item) are not listed.
    expect(items.some((i) => i.id === N2 || i.element?.natural_key.endsWith("/q4"))).toBe(false);
  });

  it("lists process elements at hypothesis as agent work, except those a workshop question already asks about", async () => {
    const { items } = await queue({ graph_id: PROC });
    // DECISIONS 25.10: the nature follows the triage. On the process graph alone no workshop graph is read: the tasks
    // T1, T2, T3 and the two sequence flows at hypothesis are agent work (code evidence first), technical, and none is
    // a question.
    expect(items.filter((i) => i.element && i.nature === "question_to_ask")).toEqual([]);
    const tasks = items.filter((i) => i.element?.type === "task").map((i) => i.element?.id);
    expect(tasks).toEqual(expect.arrayContaining([T1, T2, T3]));
    expect(tasks).toHaveLength(3);
    const flows = items.filter((i) => i.element?.type === "sequence_flow");
    expect(flows).toHaveLength(2);
    for (const f of [...flows, byId(items, T2)])
      expect(f).toMatchObject({ nature: "agent_work", audience: ["technical"], triage: "agent_resolvable" });
    // Under the anchor, the workshop question q1 asks about T1.
    const all = await queue();
    expect(all.items.some((i) => i.id === T1)).toBe(false);
    expect(byId(all.items, T2).audience).toEqual(["technical"]);
  });

  it("makes implemented_by and uses_data links at hypothesis technical agent work, not expert questions", async () => {
    resetFakeStore();
    const data = fixture();
    data.links.push(link(PROC, "process", "depends_on", "uses_data", T2, D, { status: "hypothesis" }));
    data.graphs[4] = graph(PROC, "process", {
      by_status: { hypothesis: 6 },
      by_class: { precedes: 2, implements: 1, depends_on: 2 },
    });
    onQuery(fakeDb(data));
    const { items } = await queue({ graph_id: PROC });
    const uses = items.find((i) => i.element?.type === "uses_data");
    expect(uses).toMatchObject({ nature: "agent_work", audience: ["technical"] });
    expect(uses?.reason).toBe(`Data use link still hypothetical in "${PROC}". No evidence in the code establishes it.`);
  });

  it("lists contradictions; a code / human contradiction is business and technical", async () => {
    const { items } = await queue({ graph_id: FUNC });
    expect(byId(items, R2)).toMatchObject({ nature: "question_to_ask", audience: ["business", "technical"] });
    expect(byId(items, R3)).toMatchObject({ nature: "question_to_ask", audience: ["business"] });
  });

  it("an element contradicted by human evidence against code evidence is business and technical too", async () => {
    resetFakeStore();
    const data = fixture();
    data.links.pop(); // no contradicts link
    data.nodes.push(
      node(FUNC, "functional", "business_rule", "rule:r5", {
        status: "contradiction",
        support_family: "inference",
        evidence_ids: ["e-code2", "e-human", "e-old"],
      }),
    );
    data.evidence.push(
      { id: "e-code2", family: "code", polarity: "contradicts" },
      { id: "e-human", family: "human", polarity: "supports" },
      { id: "e-old", family: "human", polarity: "supports", overruled_by: "e-x" },
    );
    data.graphs[3] = graph(FUNC, "functional", { by_status: { contradiction: 3 } });
    onQuery(fakeDb(data));
    const { items } = await queue({ graph_id: FUNC });
    expect(byId(items, nodeId(FUNC, "rule:r5")).audience).toEqual(["business", "technical"]);
    expect(byId(items, R2).audience).toEqual(["business"]);
  });

  it("turns a source above the per-source cap into a lot unfolded by list_gaps or find_elements", async () => {
    resetFakeStore();
    const data = fixture();
    const many = LIMITS.pendingElementsPerSource + 1;
    for (let k = 0; k < many; k++) {
      data.nodes.push(node("functional/big", "functional", "rule", `rule:b${k}`, { status: "contradiction" }));
      data.nodes.push(
        node(WS, "workshop", "question", `question:reg-2026-10-16-1/q${k + 1}`, { state: "to_do", text: `q${k}` }),
      );
    }
    data.graphs.push(graph("functional/big", "functional", { by_status: { contradiction: many } }));
    onQuery(fakeDb(data));
    const big = await queue({ graph_id: "functional/big" });
    expect(big.items.map((i) => [i.id, i.nature, i.score.total, i.lot?.kind, i.lot?.samples.length])).toEqual([
      ["lot:functional/big:question_to_ask:contradiction", "question_to_ask", many, "both", LIMITS.pendingSamples],
    ]);
    expect(big.items[0]?.lot?.unfold.cursor).not.toBeNull();
    const ws = await queue({ graph_id: WS });
    const lot = byId(ws.items, `lot:${WS}:question_to_ask:question:to_do`);
    expect(lot.lot).toMatchObject({
      kind: "node",
      type: "question",
      state: "to_do",
      count: many + 1,
      unfold: {
        operation: "find_elements",
        arguments: { graph_id: WS, kind: "node", type: "question", attributes: { state: "to_do" } },
      },
    });
    expect(lot.lot?.samples).toHaveLength(LIMITS.pendingSamples);
    expect(lot.audience).toEqual(["business", "governance"]);
  });
});

// An initiative graph is scoped on its project: impacts (questions for the business) and gates (governance
// decisions) are per-element items; under an application anchor, the impacts anchored on it come from outside the
// partition.
const PROJECT = "project:tracking";
const INI = "initiative/tracking";
const I1 = nodeId(INI, "impact:list-shows-status");
const I2 = nodeId(INI, "impact:status-filter");
const I3 = nodeId(INI, "impact:other-app-report");
const G1 = nodeId(INI, "gate:feasibility");
const NEED = nodeId(INI, "need:follow-orders");

function initiativeFixture(extra: (d: FakeData) => void = () => undefined): FakeData {
  const data = fixture();
  data.graphs.push(graph(INI, "initiative", { by_status: { hypothesis: 4, to_confirm: 1 } }, [PROJECT]));
  data.nodes.push(
    nodeProps({
      id: anchorNodeId(PROJECT),
      graph_id: "anchors",
      ontology: "anchors",
      type: "project",
      natural_key: PROJECT,
      label: "Tracking",
    }),
    node(INI, "initiative", "impact", "impact:list-shows-status", { status: "hypothesis", anchor_ref: APP }),
    node(INI, "initiative", "impact", "impact:status-filter", { status: "to_confirm", anchor_ref: APP }),
    node(INI, "initiative", "impact", "impact:other-app-report", {
      status: "hypothesis",
      anchor_ref: "application:other",
    }),
    node(INI, "initiative", "gate", "gate:feasibility", { status: "hypothesis" }),
    node(INI, "initiative", "need", "need:follow-orders", { status: "hypothesis" }),
  );
  extra(data);
  return data;
}

function useData(data: FakeData) {
  resetFakeStore();
  onQuery(fakeDb(data));
}

describe("initiative impacts and gates", () => {
  it("lists impacts at hypothesis or to_confirm as business questions and gates as governance decisions", async () => {
    useData(initiativeFixture());
    const { items } = await queue({ graph_id: INI });
    const ids = (f: (i: PendingDecision) => boolean) =>
      items
        .filter(f)
        .map((i) => i.id)
        .sort();
    expect(ids((i) => i.nature === "question_to_ask" && i.element !== null)).toEqual([I1, I2, I3].sort());
    for (const id of [I1, I2, I3]) expect(byId(items, id).audience).toEqual(["business"]);
    expect(byId(items, I1).reason).toBe(
      `Impact of the initiative still hypothetical in "${INI}". The business confirms or refutes it.`,
    );
    expect(byId(items, I2).reason).toContain("still to confirm");
    expect(byId(items, G1)).toMatchObject({ nature: "governance_decision", audience: ["governance"] });
    expect(byId(items, G1).reason).toBe(
      `Decision gate of the initiative still hypothetical in "${INI}". It awaits its decision.`,
    );
    // The need stays in the lot of agent work, counted without the impacts and the gate; no to_confirm lot is left.
    expect(items.some((i) => i.id === NEED)).toBe(false);
    const lot = byId(items, `lot:${INI}:agent_work:hypothesis`);
    expect(lot.lot?.count).toBe(1);
    expect(lot.reason).toBe(
      `1 other element of the initiative still hypothetical in "${INI}": needs, briefs and links.`,
    );
    expect(lot.triage_text).toBe("An agent's second pass can probably settle it from the code and the documents.");
    expect(items.some((i) => i.id === `lot:${INI}:agent_work:to_confirm`)).toBe(false);
  });

  it("lists the same items under the project anchor", async () => {
    useData(initiativeFixture());
    const { items } = await queue({ anchor_id: PROJECT });
    for (const id of [I1, I2, I3, G1]) byId(items, id);
  });

  it("under an application anchor, lists the impacts anchored on it, not the gates nor the other lots", async () => {
    useData(initiativeFixture());
    const { items } = await queue();
    expect(byId(items, I1)).toMatchObject({
      nature: "question_to_ask",
      audience: ["business"],
      element: { graph_id: INI, type: "impact", status: "hypothesis" },
    });
    byId(items, I2);
    expect(items.some((i) => i.id === I3 || i.id === G1 || i.lot?.graph_id === INI)).toBe(false);
  });

  it("drops an impact a workshop question already asks about", async () => {
    useData(
      initiativeFixture((d) =>
        d.nodes.push(
          node(WS, "workshop", "question", "question:reg-2026-10-20-1/q1", {
            state: "to_do",
            text: "La liste doit-elle montrer le statut ?",
            element_graph: INI,
            element_key: "impact:list-shows-status",
          }),
        ),
      ),
    );
    const { items } = await queue();
    expect(items.some((i) => i.id === I1)).toBe(false);
    const q = items.find((i) => i.concerns?.id === I1);
    expect(q).toMatchObject({ nature: "question_to_ask", audience: ["business", "governance"] });
  });

  it("turns more impacts than the cap into a lot unfolded by list_gaps with the type", async () => {
    const many = LIMITS.pendingElementsPerSource + 1;
    useData(
      initiativeFixture((d) => {
        for (let k = 0; k < many; k++)
          d.nodes.push(
            node(INI, "initiative", "impact", `impact:more-${k}`, { status: "hypothesis", anchor_ref: APP }),
          );
        d.graphs[d.graphs.length - 1] = graph(INI, "initiative", { by_status: { hypothesis: many + 4 } }, [PROJECT]);
      }),
    );
    const { items } = await queue({ graph_id: INI });
    const lot = byId(items, `lot:${INI}:question_to_ask:hypothesis:node:impact`);
    expect(lot).toMatchObject({
      audience: ["business"],
      lot: {
        type: "impact",
        count: many + 2,
        unfold: {
          operation: "list_gaps",
          arguments: { graph_id: INI, statuses: ["hypothesis"], kind: "node", type: "impact" },
        },
      },
    });
    expect(lot.lot?.samples.every((x) => x.type === "impact")).toBe(true);
    const anchored = await queue();
    expect(byId(anchored.items, `lot:${APP}:question_to_ask:hypothesis:node:impact`)).toMatchObject({
      lot: {
        graph_id: INI,
        count: many + 1,
        unfold: { arguments: { anchor_id: APP, statuses: ["hypothesis"], type: "impact", kind: "node" } },
      },
    });
  });

  it("answers in French when the server is set to fr", async () => {
    useData(initiativeFixture());
    const fr = createReadApi({ store: fakeStore, catalog, audiences: AUDIENCES, language: "fr" });
    const { items } = await fr.listPendingDecisions({ graph_id: INI, limit: LIMITS.pendingPageMax });
    expect(byId(items, I1).reason).toBe(
      `Impact de l'initiative encore en hypothèse dans « ${INI} ». Le métier le confirme ou le réfute.`,
    );
    expect(byId(items, I1).suggested_action).toMatch(/^Le soumettre à l'expert métier en séance d'atelier/);
    expect(byId(items, G1).reason).toBe(
      `Porte de décision de l'initiative encore en hypothèse dans « ${INI} ». Elle attend d'être prononcée.`,
    );
    expect(byId(items, `lot:${INI}:agent_work:hypothesis`).suggested_action).toMatch(
      /^Dans le bloc « Seconde passe d'agent », cocher les familles à traiter, puis cliquer sur « Lancer la seconde passe »\./,
    );
  });
});

// FDV-BRIEF decision 4: an anchoring point at hypothesis is a question for the architect (technical), an epic at
// hypothesis a question for the business, listed like the impacts.
const A1 = nodeId(INI, "anchoring_point:cancel-service");
const A2 = nodeId(INI, "anchoring_point:other-app-table");
const E1 = nodeId(INI, "epic:cancel-order");

/** The initiative fixture plus two anchoring points and one epic (the graph counter follows). */
function fdvFixture(extra: (d: FakeData) => void = () => undefined): FakeData {
  return initiativeFixture((d) => {
    d.nodes.push(
      node(INI, "initiative", "anchoring_point", "anchoring_point:cancel-service", {
        status: "hypothesis",
        anchor_ref: APP,
      }),
      node(INI, "initiative", "anchoring_point", "anchoring_point:other-app-table", {
        status: "hypothesis",
        anchor_ref: "application:other",
      }),
      node(INI, "initiative", "epic", "epic:cancel-order", { status: "hypothesis", anchor_ref: APP }),
    );
    d.graphs[d.graphs.length - 1] = graph(INI, "initiative", { by_status: { hypothesis: 7, to_confirm: 1 } }, [
      PROJECT,
    ]);
    extra(d);
  });
}

describe("initiative anchoring points and epics", () => {
  it("lists an anchoring point for the architect and an epic for the business, out of the agent lot", async () => {
    useData(fdvFixture());
    const { items } = await queue({ graph_id: INI });
    for (const id of [A1, A2]) {
      expect(byId(items, id)).toMatchObject({ nature: "question_to_ask", audience: ["technical"] });
    }
    expect(byId(items, A1).element).toMatchObject({ graph_id: INI, type: "anchoring_point", status: "hypothesis" });
    expect(byId(items, A1).reason).toBe(
      `Anchoring point of the initiative still hypothetical in "${INI}". The architect qualifies it.`,
    );
    expect(byId(items, A1).suggested_action).toMatch(/^Put it to the architect in a workshop session/);
    expect(byId(items, E1)).toMatchObject({ nature: "question_to_ask", audience: ["business"] });
    expect(byId(items, E1).reason).toBe(
      `Epic of the initiative still hypothetical in "${INI}". The business confirms what it groups.`,
    );
    // Only the need is left in the lot of agent work: the three new elements are listed, not counted twice.
    expect(byId(items, `lot:${INI}:agent_work:hypothesis`).lot?.count).toBe(1);
  });

  it("lists the same items under the project anchor", async () => {
    useData(fdvFixture());
    const { items } = await queue({ anchor_id: PROJECT });
    for (const id of [A1, A2, E1]) byId(items, id);
  });

  it("under an application anchor, lists those anchored on it", async () => {
    useData(fdvFixture());
    const { items } = await queue();
    expect(byId(items, A1)).toMatchObject({
      nature: "question_to_ask",
      audience: ["technical"],
      element: { graph_id: INI, type: "anchoring_point", status: "hypothesis" },
    });
    expect(byId(items, E1)).toMatchObject({ audience: ["business"], element: { type: "epic" } });
    expect(items.some((i) => i.id === A2)).toBe(false);
  });

  it("drops an anchoring point or an epic a workshop question already asks about", async () => {
    useData(
      fdvFixture((d) => {
        d.nodes.push(
          node(WS, "workshop", "question", "question:reg-2026-10-20-1/q1", {
            state: "to_do",
            text: "Le service d'annulation existe-t-il côté cible ?",
            element_graph: INI,
            element_key: "anchoring_point:cancel-service",
          }),
          node(WS, "workshop", "question", "question:reg-2026-10-20-1/q2", {
            state: "to_do",
            text: "Cet epic regroupe-t-il les bonnes étapes ?",
            element_graph: INI,
            element_key: "epic:cancel-order",
          }),
        );
      }),
    );
    const { items } = await queue();
    expect(items.some((i) => i.id === A1 || i.id === E1)).toBe(false);
    expect(items.find((i) => i.concerns?.id === A1)).toMatchObject({ nature: "question_to_ask" });
    expect(items.find((i) => i.concerns?.id === E1)).toMatchObject({ nature: "question_to_ask" });
  });

  it.each([
    ["anchoring_point", "technical", "anchoring points"],
    ["epic", "business", "epics"],
  ])("turns more %s than the cap into a lot unfolded by list_gaps with the type", async (type, audience, plural) => {
    const many = LIMITS.pendingElementsPerSource + 1;
    useData(
      initiativeFixture((d) => {
        for (let k = 0; k < many; k++)
          d.nodes.push(node(INI, "initiative", type, `${type}:more-${k}`, { status: "hypothesis", anchor_ref: APP }));
        d.graphs[d.graphs.length - 1] = graph(INI, "initiative", { by_status: { hypothesis: many + 4 } }, [PROJECT]);
      }),
    );
    const { items } = await queue({ graph_id: INI });
    const lot = byId(items, `lot:${INI}:question_to_ask:hypothesis:node:${type}`);
    expect(lot).toMatchObject({
      audience: [audience],
      lot: {
        type,
        count: many,
        unfold: {
          operation: "list_gaps",
          arguments: { graph_id: INI, statuses: ["hypothesis"], kind: "node", type },
        },
      },
    });
    expect(lot.lot?.samples.every((x) => x.type === type)).toBe(true);
    expect(lot.reason).toBe(`${many} ${plural} of the initiative still hypothetical in "${INI}".`);
    const anchored = await queue();
    expect(byId(anchored.items, `lot:${APP}:question_to_ask:hypothesis:node:${type}`)).toMatchObject({
      audience: [audience],
      lot: {
        graph_id: INI,
        count: many,
        unfold: { arguments: { anchor_id: APP, statuses: ["hypothesis"], type, kind: "node" } },
      },
    });
  });

  it("answers in French when the server is set to fr", async () => {
    useData(fdvFixture());
    const fr = createReadApi({ store: fakeStore, catalog, audiences: AUDIENCES, language: "fr" });
    const { items } = await fr.listPendingDecisions({ graph_id: INI, limit: LIMITS.pendingPageMax });
    expect(byId(items, A1).reason).toBe(
      `Point d'ancrage de l'initiative encore en hypothèse dans « ${INI} ». L'architecte le qualifie.`,
    );
    expect(byId(items, E1).reason).toBe(
      `Epic de l'initiative encore en hypothèse dans « ${INI} ». Le métier confirme ce qu'il regroupe.`,
    );
    expect(byId(items, A1).suggested_action).toMatch(/^Le soumettre à l'architecte en séance d'atelier/);
  });
});

describe("governance", () => {
  it("lists submissions under review and proposals awaiting instruction or decision", async () => {
    const { items } = await queue({ anchor_id: APP, natures: ["governance_decision"] });
    expect(items.map((i) => i.id)).toEqual(["s-20261015T100000Z-0001", "s-20261015T110000Z-0002", P1, P2]);
    for (const i of items) expect(i.audience).toEqual(["governance"]);
    expect(items[0]).toMatchObject({
      submission: {
        graph_id: FUNC,
        title: "Arbitration of PAYT",
        author: "operator",
        on_behalf_of: "ronan",
        review_reasons: ["introduces_contradiction"],
        item_count: 12,
      },
      score: { total: 12 },
    });
    expect(items[0]?.suggested_action).toBe(
      "Read its changes, then approve or reject it. A person other than its author reviews it.",
    );
    expect(items[0]?.reason).toBe(
      'Submission "Arbitration of PAYT" by operator for ronan awaits review: introduces a contradiction.',
    );
    expect(byId(items, P1).proposal).toEqual({
      state: "open",
      awaiting: "instruction",
      title: "Workshop",
      proposed_name: "workshop",
    });
    expect(byId(items, P2).suggested_action).toBe("A person in charge of the models decides on it.");
    expect(items.some((i) => i.id === P3)).toBe(false);
  });

  it("on a graph, lists only that graph's submissions; proposals on graph governance only", async () => {
    const func = await queue({ graph_id: FUNC, natures: ["governance_decision"] });
    expect(func.items.map((i) => i.id)).toEqual(["s-20261015T100000Z-0001"]);
    const gov = await queue({ graph_id: GOV });
    expect(gov.items.map((i) => i.id)).toEqual(["s-20261015T110000Z-0002", P1, P2]);
  });
});

describe("score", () => {
  it("counts dependants below asserted at one and two hops, plus the path bonus", async () => {
    const { items } = await queue();
    // T1: one hop reaches T2 and its sequence flow (weak) and C, D, the implemented_by and uses_data links (asserted);
    // two hops reach T3 and its sequence flow (weak) and M and calls (asserted). T1 is the only weak element of
    // C -> T1 -> D: bonus.
    expect(byId(items, Q1).score).toMatchObject({
      direct_dependants: 2,
      chain_dependants: 2,
      path_bonus: 10,
      total: 14,
      truncated: false,
    });
    // T3: one hop T2 and the flow; two hops T1 and its flow T1 -> T2.
    expect(byId(items, T3).score).toMatchObject({ direct_dependants: 2, chain_dependants: 2, path_bonus: 0 });
    // A link scores its endpoints (one hop) and their neighbours (two hops).
    const flow = items.find((i) => i.element?.natural_key === `sequence_flow(${T2}->${T3})`);
    expect(flow?.score).toMatchObject({ direct_dependants: 2, chain_dependants: 2, path_bonus: 0 });
    expect(byId(items, Q1).score.explanation).toContain("not a prediction");
  });

  it("gives no bonus when another element of the path is weak", async () => {
    resetFakeStore();
    const data = fixture();
    const d = data.nodes.find((n) => n.id === D) as Record<string, unknown>;
    d.status = "gap";
    onQuery(fakeDb(data));
    const { items } = await queue();
    expect(byId(items, Q1).score.path_bonus).toBe(0);
  });

  it("flags truncated when a score read hits its budget", async () => {
    resetFakeStore();
    const data = fixture();
    for (let k = 0; k <= LIMITS.pendingScoreLinks; k++) {
      const m = nodeId(TECH, `method:h${k}`);
      data.nodes.push(node(TECH, "technical", "method", `method:h${k}`, { status: "hypothesis" }));
      data.links.push(link(FUNC, "functional", "implements", "implemented_by", m, R3));
    }
    onQuery(fakeDb(data));
    const { items } = await queue({ graph_id: FUNC });
    expect(byId(items, R3).score.truncated).toBe(true);
    expect(byId(items, R3).score.direct_dependants).toBeLessThanOrEqual(2 * LIMITS.pendingScoreLinks);
  });

  it("scores a lot by its count and documents it", async () => {
    const { items } = await queue();
    const lot = byId(items, `lot:${FUNC}:agent_work:hypothesis`);
    expect(lot.score).toMatchObject({ total: 240, direct_dependants: 0, chain_dependants: 0, path_bonus: 0 });
    expect(lot.score.explanation).toContain("a count, not a prediction");
  });
});

describe("order, filters, counts, pagination", () => {
  it("sorts by nature, then elements before lots, then score descending, then id; counts the whole queue", async () => {
    const { items, counts, next_cursor } = await queue();
    const rank = ["question_to_ask", "material_to_provide", "agent_work", "governance_decision"];
    const key = (i: PendingDecision) => [rank.indexOf(i.nature), i.lot === null ? 0 : 1] as const;
    for (let k = 1; k < items.length; k++) {
      const a = items[k - 1] as PendingDecision;
      const b = items[k] as PendingDecision;
      const [na, la] = key(a);
      const [nb, lb] = key(b);
      expect(na < nb || (na === nb && (la < lb || (la === lb && a.score.total >= b.score.total)))).toBe(true);
    }
    // The open workshop note (agent work, per element) comes before the technical lots, whatever their counts.
    const agentWork = items.filter((i) => i.nature === "agent_work");
    expect(agentWork[0]?.lot).toBeNull();
    expect(agentWork.findIndex((i) => i.lot !== null)).toBeGreaterThan(0);
    expect(items[0]?.id).toBe(Q1);
    expect(next_cursor).toBeNull();
    // The total counts the whole queue, the out_of_perimeter item (the technical graph's external dependency) the page hides.
    expect(counts.total).toBe(items.length + 1);
    expect(counts.by_triage?.out_of_perimeter).toBe(1);
    // The two sequence flows at hypothesis are agent work since the product owner's decision of 2026-10-16, and the
    // tasks T2 and T3 since DECISIONS 25.10 (the nature follows the triage agent_resolvable).
    expect(counts.by_nature).toEqual({
      question_to_ask: 4,
      material_to_provide: 3,
      agent_work: 10,
      governance_decision: 4,
    });
    // Four governance items, plus q2 and n1 which concern no element: the workshop audience, business and governance.
    expect(counts.by_audience.governance).toBe(6);
  });

  it("filters by nature and audience without changing the counts", async () => {
    const all = await queue();
    const technical = await queue({ anchor_id: APP, audiences: ["technical"] });
    expect(technical.items.length).toBeGreaterThan(0);
    for (const i of technical.items) expect(i.audience).toContain("technical");
    expect(technical.counts).toEqual(all.counts);
    const material = await queue({ anchor_id: APP, natures: ["material_to_provide"] });
    expect(material.items.map((i) => i.nature)).toEqual(Array(3).fill("material_to_provide"));
  });

  it("pages completely and without duplicates, in the order of a single page", async () => {
    const whole = (await queue()).items.map((i) => i.id);
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await api.listPendingDecisions({ anchor_id: APP, limit: 4, ...(cursor ? { cursor } : {}) });
      expect(page.items.length).toBeLessThanOrEqual(4);
      seen.push(...page.items.map((i) => i.id));
      cursor = page.next_cursor ?? undefined;
    } while (cursor);
    expect(seen).toEqual(whole);
  });

  it("fetches samples for the lots of the returned page only", async () => {
    await api.listPendingDecisions({ anchor_id: APP, limit: 1 });
    expect(calls.some((c) => c.query.includes("n.gap_reason IN $reasons"))).toBe(false);
  });
});

describe("language (KANOPAI_LANGUAGE)", () => {
  const fr = createReadApi({ store: fakeStore, catalog, audiences: AUDIENCES, language: "fr" });
  const en = createReadApi({ store: fakeStore, catalog, audiences: AUDIENCES, language: "en" });
  const queueIn = (a: typeof fr) => a.listPendingDecisions({ anchor_id: APP, limit: LIMITS.pendingPageMax });
  const lotOf = (items: PendingDecision[], id: string) => byId(items, id);
  const FR_RESOLVE = "Une seconde passe d'agent peut probablement le trancher à partir du code et des documents.";

  it("answers in English by default and when asked", async () => {
    const english = await queueIn(en);
    expect(english.items.map((i) => [i.reason, i.suggested_action, i.triage_text, i.score.explanation])).toEqual(
      (await queue()).items.map((i) => [i.reason, i.suggested_action, i.triage_text, i.score.explanation]),
    );
    expect(lotOf(english.items, `lot:${DB}:material_to_provide:missing_source`)).toMatchObject({
      reason: `2 gaps in "${DB}": missing source.`,
      suggested_action: `Provide the missing source (table definitions, code or document), then replay the reading that produced "${DB}".`,
      triage_text: null,
    });
    expect(byId(english.items, Q2).reason).toBe("Expert to find: Qui ?");
  });

  it("answers in French when the server is set to fr: reasons, actions, triage sentences and score explanations", async () => {
    const { items, counts } = await queueIn(fr);
    const english = await queueIn(en);
    // Same items, same order, same counts: only the texts change.
    expect(items.map((i) => i.id)).toEqual(english.items.map((i) => i.id));
    expect(counts).toEqual(english.counts);

    expect(lotOf(items, `lot:${DB}:material_to_provide:missing_source`)).toMatchObject({
      reason: `2 trous dans « ${DB} » : source manquante.`,
      suggested_action: `Fournir la source manquante (définitions des tables, code ou document), puis rejouer la lecture qui a produit « ${DB} ».`,
      score: {
        explanation:
          "Le nombre d'éléments du lot, lu dans les compteurs du graphe. C'est un décompte, pas une prédiction.",
      },
    });
    expect(lotOf(items, `lot:${TECH}:agent_work:unresolved_target`)).toMatchObject({
      reason: `4 trous dans « ${TECH} » : cible non résolue.`,
      triage_text:
        "Le lecteur du code devine ces appels ou ne sait pas les résoudre. La règle qui lui manque : connaître le type de l'objet sur lequel porte l'appel. La plupart de ces appels vont vers des bibliothèques ou vers des méthodes qu'un type déclaré désigne.",
      suggested_action: `Ajouter cette règle au lecteur, puis relire la source pour « ${TECH} » : tout le lot se résout d'un coup. Une passe d'agent trancherait les éléments un par un.`,
    });
    // The triage sentence is a field of its own: the reason no longer ends with it (DECISIONS 25.7).
    expect(lotOf(items, `lot:${FUNC}:agent_work:hypothesis`)).toMatchObject({
      reason: `240 éléments encore en hypothèse dans « ${FUNC} ». Pas encore de preuve dans le code.`,
      triage_text: FR_RESOLVE,
    });
    expect(lotOf(items, `lot:${DA}:agent_work:to_confirm`).reason).toBe(
      `1 élément à confirmer dans « ${DA} ». La cause : des liens dérivés ou orphelins.`,
    );

    // Workshop items: the question's own text is the client's, untouched; the frame is French.
    expect(byId(items, Q1).reason).toBe("La tâche t1 rapproche-t-elle les instructions ?");
    expect(byId(items, Q1).suggested_action).toBe("La poser à la prochaine séance d'atelier.");
    expect(byId(items, Q2).reason).toBe("Sachant à trouver : Qui ?");
    expect(byId(items, N1).reason).toBe("Note ouverte (réponse libre) : Voir aussi le lot B");

    // Contradictions, process hypotheses (expert questions and agent work), scored elements.
    const r3 = byId(items, R3);
    expect(r3.reason).toBe(
      `Contradiction dans « ${FUNC} ». Une preuve contraire ou une réponse d'atelier s'y oppose, et aucune personne n'a tranché.`,
    );
    expect(r3.triage_text).toBeNull();
    expect(r3.score.explanation).toMatch(/^Éléments dépendants pas encore affirmés, à un saut/);
    expect(r3.score.explanation).toContain("plus 10 quand");
    const flow = items.find((i) => i.element?.type === "sequence_flow");
    expect(flow?.reason).toBe(
      `Lien d'enchaînement encore en hypothèse dans « ${PROC} ». Aucune preuve dans le code ne l'établit.`,
    );
    expect(flow?.triage_text).toBe(FR_RESOLVE);
    const procOnly = await fr.listPendingDecisions({ graph_id: PROC, limit: LIMITS.pendingPageMax });
    expect(byId(procOnly.items, T2).reason).toBe(
      `Tâche encore en hypothèse dans « ${PROC} ». Sa preuve se cherche d'abord dans le code, avant toute question à un expert.`,
    );

    // Governance: submissions and proposals.
    const submission = byId(items, "s-20261015T100000Z-0001");
    expect(submission.reason).toBe(
      "Soumission « Arbitration of PAYT » de operator pour ronan en attente de revue : introduit une contradiction.",
    );
    expect(submission.suggested_action).toBe(
      "Lire ses changements, puis l'approuver ou la rejeter. Une personne autre que son auteur la relit.",
    );
    expect(submission.score.explanation).toMatch(/^Le nombre de changements de la soumission/);
    expect(byId(items, P1).reason).toBe("Proposition « Workshop » en attente de son instruction.");
    expect(byId(items, P2).suggested_action).toBe("Une personne responsable des modèles prend la décision.");
  });

  it("leaves no system term and no English inside the French queue (quoted ids and the client's own texts aside)", async () => {
    const { items, groups } = await fr.listPendingDecisions({
      anchor_id: APP,
      limit: LIMITS.pendingPageMax,
      triage: ["human", "agent_resolvable", "reader_to_improve", "reader_to_add", "out_of_perimeter"],
    });
    const system =
      /\b(hypothesis|asserted|to_confirm|gaps?|lane|gateway|task|sequence_flow|inference|steward|skill|resolve|triage|list_gaps|find_elements|get_\w+|review_submission|decide_proposal|producers?|kanopai\S*|delta|DDL|in|the|still|awaits)\b|_/;
    const texts = [
      ...items.flatMap((i) =>
        // the client's own question and note texts and the submission titles are not the kernel's
        i.element?.type === "question" || i.element?.type === "note" || i.submission
          ? [i.suggested_action, i.score.explanation]
          : [i.reason, i.suggested_action, i.triage_text ?? "", i.score.explanation],
      ),
      ...(groups ?? []).map((g) => g.text),
    ];
    for (const text of texts) expect(text.replace(/«[^»]*»/g, "« »"), text).not.toMatch(system);
  });

  it("names a graph by its readable name when the anchors give one (DECISIONS 25.7)", async () => {
    resetFakeStore();
    const data = fixture();
    const anchor = data.nodes.find((n) => n.id === anchorNodeId(APP));
    if (anchor) anchor.name = "Order";
    onQuery(fakeDb(data));
    const { items } = await fr.listPendingDecisions({ anchor_id: APP, limit: LIMITS.pendingPageMax });
    expect(lotOf(items, `lot:${DB}:material_to_provide:missing_source`).reason).toBe(
      "2 trous dans la base de données d'Order : source manquante.",
    );
    expect(byId(items, T2).reason).toBe(
      "Tâche encore en hypothèse dans le processus d'Order. Sa preuve se cherche d'abord dans le code, avant toute question à un expert.",
    );
    const english = await en.listPendingDecisions({ anchor_id: APP, limit: LIMITS.pendingPageMax });
    expect(lotOf(english.items, `lot:${FUNC}:agent_work:hypothesis`).reason).toBe(
      "240 elements still hypothetical in the functional model of Order. No evidence in the code yet.",
    );
    // the graph keeps its id in the item: only the sentence names it
    expect(lotOf(english.items, `lot:${FUNC}:agent_work:hypothesis`).lot?.graph_id).toBe(FUNC);
  });

  it("keeps the ids of two graphs of one ontology on the same anchor: their names would be the same", async () => {
    resetFakeStore();
    const data = fixture();
    const anchor = data.nodes.find((n) => n.id === anchorNodeId(APP));
    if (anchor) anchor.name = "Order";
    data.graphs.push(graph("database/reg-2", "database", { by_gap_reason: { missing_source: 1 } }));
    onQuery(fakeDb(data));
    const { items } = await fr.listPendingDecisions({ anchor_id: APP, limit: LIMITS.pendingPageMax });
    expect(lotOf(items, `lot:${DB}:material_to_provide:missing_source`).reason).toBe(
      `2 trous dans « ${DB} » : source manquante.`,
    );
    expect(byId(items, T2).reason).toContain("dans le processus d'Order.");
  });
});
// anchors@1.1.0: a platform application contains applications (application_contains, one level). The queue of the
// platform is that of the graphs scoped on it and on each application it contains.
describe("a platform and its sub-applications", () => {
  const PLATFORM = "application:plat";
  const SUB_A = "application:plat-a";
  const SUB_B = "application:plat-b";
  const OTHER = "application:other";
  const TECH_PLAT = "technical/plat";
  const TECH_A = "technical/plat-a";
  const WEB_B = "web_ui/plat-b";
  const ENGINE_B = "transaction_engine/plat-b";
  const FUNC_B = "functional/plat-b";
  const TECH_OTHER = "technical/other";
  const SHARED = "database/plat-shared";

  function anchor(key: string) {
    return nodeProps({
      id: anchorNodeId(key),
      graph_id: "anchors",
      ontology: "anchors",
      type: "application",
      natural_key: key,
      label: key,
    });
  }
  function contains(from: string, to: string, extra: Record<string, unknown> = {}) {
    return link("anchors", "anchors", "contains", "application_contains", anchorNodeId(from), anchorNodeId(to), extra);
  }

  function platformData(): FakeData {
    const data = emptyData();
    data.graphs.push(
      graph(TECH_PLAT, "technical", { by_status: { gap: 2 }, by_gap_reason: { unresolved_target: 2 } }, [PLATFORM]),
      graph(TECH_A, "technical", { by_status: { gap: 4 }, by_gap_reason: { unsupported_format: 4 } }, [SUB_A]),
      graph(
        WEB_B,
        "web_ui",
        { by_status: { gap: 9 }, by_gap_reason: { unsupported_format: 6, unresolved_target: 3 } },
        [SUB_B],
      ),
      graph(ENGINE_B, "transaction_engine", { by_status: { gap: 5 }, by_gap_reason: { external_dependency: 5 } }, [
        SUB_B,
      ]),
      graph(FUNC_B, "functional", { by_status: { gap: 3 }, by_gap_reason: { unresolved_target: 3 } }, [SUB_B]),
      graph(TECH_OTHER, "technical", { by_status: { gap: 7 }, by_gap_reason: { parse_failure: 7 } }, [OTHER]),
      // A graph whose scope holds the platform and a sub-application is read once.
      graph(SHARED, "database", { by_status: { gap: 1 }, by_gap_reason: { missing_source: 1 } }, [PLATFORM, SUB_A]),
      graph(GOV, "governance", { by_status: { asserted: 1 } }, []),
      graph("anchors", "anchors", { by_status: { asserted: 5 } }, []),
    );
    data.nodes.push(...[PLATFORM, SUB_A, SUB_B, OTHER].map(anchor));
    data.links.push(contains(PLATFORM, SUB_A), contains(PLATFORM, SUB_B));
    return data;
  }

  const lotIds = (items: PendingDecision[]) => items.filter((i) => i.lot).map((i) => i.id);
  const graphsOf = (items: PendingDecision[]) => new Set(items.filter((i) => i.lot).map((i) => i.lot?.graph_id));

  beforeEach(() => {
    resetFakeStore();
    onQuery(fakeDb(platformData()));
  });

  it("reads the graphs scoped on the platform and on each contained application, once each, and names the graph of every lot", async () => {
    const { items } = await queue({ anchor_id: PLATFORM });
    expect(lotIds(items).sort()).toEqual(
      [
        `lot:${TECH_PLAT}:agent_work:unresolved_target`,
        `lot:${TECH_A}:agent_work:unsupported_format`,
        `lot:${WEB_B}:agent_work:unsupported_format`,
        `lot:${WEB_B}:agent_work:unresolved_target`,
        `lot:${FUNC_B}:material_to_provide:unresolved_target`,
        `lot:${SHARED}:material_to_provide:missing_source`,
      ].sort(),
    );
    expect(byId(items, `lot:${WEB_B}:agent_work:unsupported_format`).lot).toMatchObject({ graph_id: WEB_B, count: 6 });
    // The graph of an unrelated application is not part of it.
    expect(graphsOf(items).has(TECH_OTHER)).toBe(false);
  });

  it("answers a sub-application with its own graphs only", async () => {
    const a = await queue({ anchor_id: SUB_A });
    expect(lotIds(a.items).sort()).toEqual(
      [`lot:${TECH_A}:agent_work:unsupported_format`, `lot:${SHARED}:material_to_provide:missing_source`].sort(),
    );
    const b = await queue({ anchor_id: SUB_B });
    // The engine's only gaps are external dependencies: out of the perimeter, hidden.
    expect(graphsOf(b.items)).toEqual(new Set([WEB_B, FUNC_B]));
    const named = await queue({ anchor_id: SUB_B, triage: ["out_of_perimeter"] });
    expect(graphsOf(named.items)).toEqual(new Set([ENGINE_B]));
  });

  it("is the union of the queues of the platform alone and of each sub-application", async () => {
    const platform = await queue({ anchor_id: PLATFORM });
    const parts = await Promise.all([PLATFORM, SUB_A, SUB_B].map((a) => queue({ anchor_id: a })));
    const union = new Set(parts.flatMap((p) => p.items.map((i) => i.id)));
    expect(new Set(platform.items.map((i) => i.id))).toEqual(union);
  });

  it("reads one level: an application contained in a sub-application is not part of the platform", async () => {
    resetFakeStore();
    const data = platformData();
    data.nodes.push(anchor("application:plat-a-deep"));
    data.graphs.push(
      graph("technical/plat-a-deep", "technical", { by_status: { gap: 1 }, by_gap_reason: { parse_failure: 1 } }, [
        "application:plat-a-deep",
      ]),
    );
    data.links.push(contains(SUB_A, "application:plat-a-deep"));
    onQuery(fakeDb(data));
    expect(graphsOf((await queue({ anchor_id: PLATFORM })).items).has("technical/plat-a-deep")).toBe(false);
    expect(graphsOf((await queue({ anchor_id: SUB_A })).items).has("technical/plat-a-deep")).toBe(true);
  });

  it("ignores a retired containment link and an application that contains itself", async () => {
    resetFakeStore();
    const data = platformData();
    data.links.length = 0;
    data.links.push(
      contains(PLATFORM, SUB_A, { retired: true }),
      contains(PLATFORM, PLATFORM),
      contains(PLATFORM, SUB_B),
    );
    onQuery(fakeDb(data));
    const graphsRead = graphsOf((await queue({ anchor_id: PLATFORM })).items);
    expect(graphsRead.has(TECH_A)).toBe(false);
    expect(graphsRead.has(WEB_B)).toBe(true);
    expect(graphsRead.has(TECH_PLAT)).toBe(true);
  });

  it("looks at one level of containment with one indexed hop from the anchor node, capped at 200 applications", async () => {
    await queue({ anchor_id: PLATFORM });
    const hops = calls.filter((c) => c.query.startsWith("UNWIND $frontier AS fid") && c.query.includes("[r:CONTAINS]"));
    expect(hops).toHaveLength(1);
    expect(hops[0]?.params).toMatchObject({ frontier: [anchorNodeId(PLATFORM)], include: ["application_contains"] });
    // The hop reads up to the link budget so that the applications left out can be counted.
    expect(Number(String(hops[0]?.params.budget))).toBe(LIMITS.traverseLinks);
  });

  function manyApplications(n: number): FakeData {
    const data = emptyData();
    data.graphs.push(graph("governance", "governance", { by_status: { asserted: 1 } }, []));
    data.nodes.push(anchor(PLATFORM));
    for (let k = 0; k < n; k++) {
      const key = `application:app-${String(k).padStart(3, "0")}`;
      data.nodes.push(anchor(key));
      data.links.push(contains(PLATFORM, key));
      data.graphs.push(
        graph(
          `technical/app-${String(k).padStart(3, "0")}`,
          "technical",
          { by_status: { gap: 1 }, by_gap_reason: { parse_failure: 1 } },
          [key],
        ),
      );
    }
    return data;
  }
  const lotGraphs = (items: PendingDecision[]) => new Set(items.filter((i) => i.lot).map((i) => i.lot?.graph_id));

  it("reads the 80 applications a platform contains, and says nothing was left out", async () => {
    resetFakeStore();
    onQuery(fakeDb(manyApplications(80)));
    const r = await queue({ anchor_id: PLATFORM, limit: LIMITS.pendingPageMax });
    expect(r.counts.total).toBe(80);
    expect(r.truncated).toBeUndefined();
    expect(r.contained_left_out).toBeUndefined();
    expect(lotGraphs(r.items).size).toBeGreaterThan(0);
  });

  it("reads 200 applications and announces the rest when a platform holds more", async () => {
    resetFakeStore();
    onQuery(fakeDb(manyApplications(230)));
    const r = await queue({ anchor_id: PLATFORM, limit: LIMITS.pendingPageMax });
    expect(r.counts.total).toBe(200);
    expect(r.truncated).toBe(true);
    expect(r.contained_left_out).toBe(30);
  });

  it("holds exactly 200 applications without announcing anything", async () => {
    resetFakeStore();
    onQuery(fakeDb(manyApplications(200)));
    const r = await queue({ anchor_id: PLATFORM, limit: LIMITS.pendingPageMax });
    expect(r.counts.total).toBe(200);
    expect(r.truncated).toBeUndefined();
  });

  it("asks nothing about containment when the partition is a graph", async () => {
    await queue({ graph_id: WEB_B });
    expect(calls.some((c) => c.query.startsWith("UNWIND $frontier AS fid") && c.query.includes("[r:CONTAINS]"))).toBe(
      false,
    );
  });
});

// Decision 3 of docs/OFBIZ-PLATFORM-BRIEF.md: what a reader of the code does not read is a reader to add, never material
// to provide, on every graph written by a reader of the code.
describe("the gaps of a reader are agent work", () => {
  const WEB = "web_ui/reg";
  const ENGINE = "transaction_engine/reg";
  const GAPS = { unresolved_target: 2, external_dependency: 3, unsupported_format: 4 };

  function readerData(): FakeData {
    const data = fixture();
    data.graphs.push(
      graph(WEB, "web_ui", { by_status: { gap: 9 }, by_gap_reason: GAPS }),
      graph(ENGINE, "transaction_engine", { by_status: { gap: 9 }, by_gap_reason: GAPS }),
    );
    return data;
  }

  beforeEach(() => {
    resetFakeStore();
    onQuery(fakeDb(readerData()));
  });

  for (const graphId of [WEB, ENGINE]) {
    it(`${graphId}: unresolved_target and unsupported_format are agent work for the technical audience, external_dependency is out of the perimeter`, async () => {
      const { items } = await queue({ graph_id: graphId });
      expect(items.map((i) => [i.id, i.nature, i.audience, i.score.total, i.triage]).sort()).toEqual(
        [
          [`lot:${graphId}:agent_work:unresolved_target`, "agent_work", ["technical"], 2, "reader_to_add"],
          [`lot:${graphId}:agent_work:unsupported_format`, "agent_work", ["technical"], 4, "reader_to_add"],
        ].sort(),
      );
      const hidden = await queue({ graph_id: graphId, triage: ["out_of_perimeter"] });
      expect(hidden.items.map((i) => [i.id, i.nature, i.audience, i.score.total])).toEqual([
        [`lot:${graphId}:agent_work:external_dependency`, "agent_work", ["technical"], 3],
      ]);
    });
  }

  it("names the reader to add, in English and in French, and says there is nothing to provide", async () => {
    const english = (await queue({ graph_id: WEB })).items;
    const action = byId(english, `lot:${WEB}:agent_work:unsupported_format`).suggested_action;
    expect(action).toBe(
      `Nothing to provide: the source is already there. A reader must be added or extended for the language or the format of the gaps of the lot, or for the link to the graph that holds their target. Then the reading that produced "${WEB}" is replayed.`,
    );
    for (const i of english) expect(i.suggested_action, i.id).toBe(action);
    const fr = createReadApi({ store: fakeStore, catalog, audiences: AUDIENCES, language: "fr" });
    const french = (await fr.listPendingDecisions({ graph_id: ENGINE, limit: LIMITS.pendingPageMax })).items;
    expect(byId(french, `lot:${ENGINE}:agent_work:unsupported_format`)).toMatchObject({
      suggested_action: `Rien à fournir : la source est déjà là. Il faut ajouter ou étendre un lecteur pour le langage ou le format des trous du lot, ou pour le lien vers le graphe qui porte leur cible. La lecture qui a produit « ${ENGINE} » est ensuite rejouée.`,
      triage_text: "Aucun lecteur ne lit encore ce langage ou ce format.",
    });
  });

  it("makes an unresolved callee of a technical graph a reader to improve, and an unsupported format a reader to add", async () => {
    resetFakeStore();
    const data = fixture();
    data.graphs.push(graph("technical/gaps", "technical", { by_status: { gap: 5 }, by_gap_reason: GAPS }));
    onQuery(fakeDb(data));
    const { items } = await queue({ graph_id: "technical/gaps" });
    expect(items.every((i) => i.nature === "agent_work")).toBe(true);
    // DECISIONS 25.7: the code reader reads the source but cannot type the receivers: a rule to add, not an agent's pass.
    expect(byId(items, "lot:technical/gaps:agent_work:unresolved_target")).toMatchObject({
      triage: "reader_to_improve",
      resolve: null,
    });
    expect(byId(items, "lot:technical/gaps:agent_work:unresolved_target").suggested_action).toMatch(
      /^Add this rule to the reader, then read the source of "technical\/gaps" again/,
    );
    expect(byId(items, "lot:technical/gaps:agent_work:unsupported_format").suggested_action).toMatch(
      /^Nothing to provide/,
    );
    expect(byId(items, "lot:technical/gaps:agent_work:unsupported_format").triage).toBe("reader_to_add");
  });

  it("still asks for material on the graphs that are not written by a reader of the code", async () => {
    resetFakeStore();
    const data = fixture();
    data.graphs.push(
      graph("database/fmt", "database", { by_status: { gap: 2 }, by_gap_reason: { unsupported_format: 2 } }),
    );
    onQuery(fakeDb(data));
    const { items } = await queue({ graph_id: "database/fmt" });
    expect(items.map((i) => [i.nature, i.audience])).toEqual([["material_to_provide", ["technical"]]]);
  });
});

describe("what the code realises and what an agent cannot settle (TRIAGE-MAPS-BRIEF decisions 1 and 3)", () => {
  const questions = (items: PendingDecision[]) =>
    items.filter((i) => i.element && i.nature === "question_to_ask").map((i) => i.element?.id);

  it("no longer lists a task the code realises", async () => {
    resetFakeStore();
    const data = fixture();
    // The kernel derived T3 asserted: a template the web_ui reader asserts realises it (an implements link).
    Object.assign(data.nodes.find((n) => n.id === T3) as Record<string, unknown>, {
      status: "asserted",
      confidence: "asserted",
      support_family: "document",
      realized_by: "web_ui/reg::template:a.jsp",
    });
    data.graphs[4] = graph(PROC, "process", {
      by_status: { hypothesis: 4, asserted: 3, gap: 27 },
      by_class: { precedes: 2, implements: 1, depends_on: 1 },
      by_gap_reason: { unresolved_target: 27 },
    });
    onQuery(fakeDb(data));
    const { items } = await queue({ graph_id: PROC });
    // T1 and T2 are agent work (DECISIONS 25.10), T3 is not in the queue at all.
    expect(items.filter((i) => i.element?.type === "task").map((i) => i.element?.id)).toEqual(
      expect.arrayContaining([T1, T2]),
    );
    expect(items.some((i) => i.element?.id === T3)).toBe(false);
  });

  const VERDICT_NOTE = "no screen, service or document names it";
  const judged = (verdict: "unresolvable" | "resolved") => ({
    agent_verdict: verdict,
    agent_verdict_note: VERDICT_NOTE,
    agent_verdict_at: "2026-10-22T09:00:00Z",
    agent_verdict_by: "resolve-agent",
  });
  const GW = nodeId(PROC, "gateway:p/g1");
  const EV1 = nodeId(PROC, "event:p/e1");
  const EV2 = nodeId(PROC, "event:p/e2");

  /** T2 (a task) and GW (a gateway) judged, EV1 (an event) judged, EV2 not; R2 (a contradiction) judged too. */
  function judgedData(): FakeData {
    const data = fixture();
    Object.assign(data.nodes.find((n) => n.id === T2) as Record<string, unknown>, judged("unresolvable"));
    Object.assign(data.nodes.find((n) => n.id === R2) as Record<string, unknown>, judged("unresolvable"));
    data.nodes.push(
      node(PROC, "process", "gateway", "gateway:p/g1", { status: "hypothesis", ...judged("resolved") }),
      node(PROC, "process", "event", "event:p/e1", { status: "hypothesis", ...judged("unresolvable") }),
      node(PROC, "process", "event", "event:p/e2", { status: "hypothesis" }),
    );
    data.graphs[4] = graphProps({
      id: PROC,
      name: PROC,
      ontology: "process",
      scope: [APP],
      counts_json: JSON.stringify({
        nodes: 0,
        links: 0,
        by_status: { hypothesis: 8, asserted: 2, gap: 27 },
        by_type: {},
        by_class: { precedes: 2, implements: 1, depends_on: 1 },
        by_gap_reason: { unresolved_target: 27 },
        unresolvable: { total: 7, by_status: { hypothesis: 2, gap: 5 }, by_gap_reason: { unresolved_target: 5 } },
        resolved: { total: 4, by_status: { hypothesis: 1, gap: 3 }, by_gap_reason: { unresolved_target: 3 } },
      }),
    });
    return data;
  }

  it("asks a person what an agent judged unresolvable in a process, with the agent's note as its reason (DECISIONS 25.10)", async () => {
    resetFakeStore();
    onQuery(fakeDb(judgedData()));
    const { items } = await queue({ graph_id: PROC });
    // The task T2 and the event EV1 an agent could not settle come back as questions for a person, whatever their type:
    // triage human, audience business, the verdict's note as the reason, an interview as the action.
    expect(questions(items).sort()).toEqual([EV1, T2].sort());
    for (const id of [T2, EV1]) {
      expect(byId(items, id)).toMatchObject({
        nature: "question_to_ask",
        triage: "human",
        audience: ["business"],
        resolve: null,
        triage_text: null,
        reason: `The agent searched: ${VERDICT_NOTE}. To be asked of a person.`,
        suggested_action: "Put it to the business expert in an interview, with what the agent searched.",
        verdict: { verdict: "unresolvable", note: VERDICT_NOTE, at: "2026-10-22T09:00:00Z", by: "resolve-agent" },
      });
    }
    expect(items.filter((i) => i.element?.id === T2)).toHaveLength(1);
    // A verdict resolved keeps the gateway out; the agent work without a verdict stays, agent work.
    expect(items.some((i) => i.element?.id === GW)).toBe(false);
    expect(byId(items, T1)).toMatchObject({ nature: "agent_work", triage: "agent_resolvable", verdict: null });
    expect(byId(items, EV2)).toMatchObject({ nature: "agent_work", verdict: null });
    const fr = createReadApi({ store: fakeStore, catalog, audiences: AUDIENCES, language: "fr" });
    const french = (await fr.listPendingDecisions({ graph_id: PROC, limit: LIMITS.pendingPageMax })).items;
    expect(byId(french, T2).reason).toBe(`L'agent a cherché : ${VERDICT_NOTE}. À demander à une personne.`);
    expect(byId(french, T2).suggested_action).toBe(
      "Le poser à l'expert métier en entretien, avec ce que l'agent a cherché.",
    );
    // The lot members stay net of both verdicts (R2: 27 - 5 unresolvable - 3 resolved), which the lot says it left out
    // so that count and listing agree; the items that are not per element carry no verdict.
    const lot = items.find((i) => i.lot?.gap_reason === "unresolved_target");
    expect([lot?.lot?.count, lot?.score.total, lot?.verdict]).toEqual([19, 19, null]);
    expect(lot?.lot?.judged).toEqual({ unresolvable: 5, resolved: 3 });
  });

  it("keeps a contradiction listed whatever its verdict", async () => {
    resetFakeStore();
    onQuery(fakeDb(judgedData()));
    const { items } = await queue({ graph_id: FUNC });
    expect(byId(items, R2)).toMatchObject({ nature: "question_to_ask", triage: "human" });
    expect(byId(items, R2).verdict?.note).toBe(VERDICT_NOTE);
  });

  it("keeps judged initiative questions and gates listed, and the lot of the rest net of them", async () => {
    useData(
      initiativeFixture((d) => {
        for (const id of [I1, G1]) Object.assign(d.nodes.find((n) => n.id === id) as object, judged("unresolvable"));
        d.graphs[d.graphs.length - 1] = graphProps({
          id: INI,
          name: INI,
          ontology: "initiative",
          scope: [PROJECT],
          counts_json: JSON.stringify({
            nodes: 0,
            links: 0,
            by_status: { hypothesis: 4, to_confirm: 1 },
            by_type: {},
            by_class: {},
            by_gap_reason: {},
            unresolvable: { total: 2, by_status: { hypothesis: 2 }, by_gap_reason: {} },
          }),
        });
      }),
    );
    const { items } = await queue({ graph_id: INI });
    expect(byId(items, I1)).toMatchObject({ nature: "question_to_ask", triage: "human" });
    expect(byId(items, I1).verdict?.verdict).toBe("unresolvable");
    expect(byId(items, G1)).toMatchObject({ nature: "governance_decision" });
    expect(byId(items, G1).verdict?.note).toBe(VERDICT_NOTE);
    // The need is all the lot holds: the judged impact and gate are listed, and the net counters already leave them out
    // (the lot's judged count leaves out what the listed impact and gate hold, so that it reads zero).
    const rest = byId(items, `lot:${INI}:agent_work:hypothesis`).lot;
    expect(rest?.count).toBe(1);
    expect(rest?.judged).toEqual({ unresolvable: 0, resolved: 0 });
  });

  it("says how many verdicts a lot above the per-source cap leaves out, counted on the lot's own slice (R2)", async () => {
    const many = LIMITS.pendingElementsPerSource + 6;
    useData(
      initiativeFixture((d) => {
        for (let k = 0; k < many; k++) {
          const extra = k < 3 ? judged("unresolvable") : k < 5 ? judged("resolved") : {};
          d.nodes.push(
            node(INI, "initiative", "anchoring_point", `anchoring_point:m${k}`, {
              status: "hypothesis",
              anchor_ref: APP,
              ...extra,
            }),
          );
        }
        d.graphs[d.graphs.length - 1] = graphProps({
          id: INI,
          name: INI,
          ontology: "initiative",
          scope: [PROJECT],
          counts_json: JSON.stringify({
            nodes: 0,
            links: 0,
            by_status: { hypothesis: many + 4 },
            by_type: {},
            by_class: {},
            by_gap_reason: {},
            unresolvable: { total: 3, by_status: { hypothesis: 3 }, by_gap_reason: {} },
            resolved: { total: 2, by_status: { hypothesis: 2 }, by_gap_reason: {} },
          }),
        });
      }),
    );
    const { items } = await queue({ graph_id: INI });
    const lot = byId(items, `lot:${INI}:question_to_ask:hypothesis:node:anchoring_point`).lot;
    expect([lot?.count, lot?.judged]).toEqual([many - 5, { unresolvable: 3, resolved: 2 }]);
  });

  it("gives a link lot the verdicts the counters hold beyond the nodes it read (R2)", async () => {
    const many = LIMITS.pendingElementsPerSource + 2;
    resetFakeStore();
    const data = judgedData();
    // more process links at hypothesis than the cap: they become a lot
    data.graphs[4] = graphProps({
      id: PROC,
      name: PROC,
      ontology: "process",
      scope: [APP],
      counts_json: JSON.stringify({
        nodes: 0,
        links: 0,
        by_status: { hypothesis: 7 + many },
        by_type: {},
        by_class: { precedes: many, implements: 1, depends_on: 1 },
        by_gap_reason: {},
        unresolvable: { total: 4, by_status: { hypothesis: 4 }, by_gap_reason: {} },
        resolved: { total: 2, by_status: { hypothesis: 2 }, by_gap_reason: {} },
      }),
    });
    onQuery(fakeDb(data));
    const { items } = await queue({ graph_id: PROC });
    const lot = items.find((i) => i.lot?.kind === "link" && i.lot.status === "hypothesis")?.lot;
    // the nodes read per element hold 3 of the 6 verdicts counted (T2 and EV1 unresolvable, GW resolved): the rest is the links
    expect(lot?.judged).toEqual({ unresolvable: 2, resolved: 1 });
  });
});

describe("a realisation to verify (FRONTEND-ROUND4-BRIEF decision 1b)", () => {
  /** T3 realised by a template through a link at level linkLevel. */
  function realisedData(linkLevel: "hypothesis" | "asserted"): FakeData {
    const data = fixture();
    Object.assign(data.nodes.find((n) => n.id === T3) as Record<string, unknown>, {
      status: "asserted",
      confidence: "asserted",
      support_family: "document",
      realized_by: "web_ui/reg::template:a.jsp",
      realized_link_level: linkLevel,
    });
    data.graphs[4] = graph(PROC, "process", {
      by_status: { hypothesis: 4, asserted: 3, gap: 27 },
      by_class: { precedes: 2, implements: 1, depends_on: 1 },
      by_gap_reason: { unresolved_target: 27 },
    });
    return data;
  }

  it("lists a task realised by a hypothesis link as agent work an agent can settle, in the class of its graph", async () => {
    resetFakeStore();
    onQuery(fakeDb(realisedData("hypothesis")));
    const { items } = await queue({ graph_id: PROC });
    const t3 = byId(items, T3);
    const unfold = { graph_id: PROC, kind: "node", level_basis: "realized_unverified" };
    // DECISIONS 25.10: agent work, never a question for a person (the nature follows the triage).
    expect(t3).toMatchObject({
      nature: "agent_work",
      triage: "agent_resolvable",
      audience: ["technical"],
      reason: "Realisation to verify by an agent: the link that realises it is a hypothesis.",
      triage_text: "An agent's second pass can probably settle it from the code and the documents.",
      resolve: {
        skill: "kanopai-write",
        arguments: {
          operation: "find_elements",
          arguments: unfold,
          cursor: null,
          family: {
            key: "process:asserted:-:node",
            label: "Realisations to verify",
            ontology: "process",
            status: "asserted",
            gap_reason: null,
            kind: "node",
          },
          triage: "agent_resolvable",
        },
      },
    });
    // DECISIONS 25.7: the class, never the element; the realiser's id stays out of the sentence.
    expect(t3.resolve?.arguments.natural_key).toBeUndefined();
    expect(t3.suggested_action).not.toContain("web_ui/reg::template:a.jsp");
    // The unfold reads exactly the realisations to verify of the graph.
    const listed = await api.findElements({ ...unfold, limit: 50 } as never);
    expect(listed.items.map((e) => e.id)).toEqual([T3]);
    const fr = createReadApi({ store: fakeStore, catalog, audiences: AUDIENCES, language: "fr" });
    const french = (await fr.listPendingDecisions({ graph_id: PROC, limit: LIMITS.pendingPageMax })).items;
    expect(byId(french, T3).reason).toBe(
      "Réalisation à vérifier par un agent : le lien qui la réalise est une hypothèse.",
    );
    expect(byId(french, T3).suggested_action).toMatch(/^Faire vérifier ce lien dans le code par un agent\./);
  });

  it("gives every realisation to verify of a graph the same resolve: one target for the group, never one per element", async () => {
    resetFakeStore();
    const data = realisedData("hypothesis");
    Object.assign(data.nodes.find((n) => n.id === T2) as Record<string, unknown>, {
      status: "asserted",
      confidence: "asserted",
      support_family: "document",
      realized_by: "web_ui/reg::template:b.jsp",
      realized_link_level: "hypothesis",
    });
    onQuery(fakeDb(data));
    const { items } = await queue({ graph_id: PROC });
    const realised = items.filter((i) => i.resolve?.arguments.family.key === "process:asserted:-:node");
    expect(realised.map((i) => i.id).sort()).toEqual([T2, T3].sort());
    expect(new Set(realised.map((i) => JSON.stringify(i.resolve))).size).toBe(1);
  });

  it("turns more realisations to verify than the cap into one lot of the class, unfolded by find_elements with level_basis", async () => {
    resetFakeStore();
    const data = realisedData("hypothesis");
    const many = LIMITS.pendingElementsPerSource + 1;
    for (let k = 0; k < many; k++)
      data.nodes.push(
        node(PROC, "process", "task", `task:p/more-${k}`, {
          status: "asserted",
          support_family: "document",
          realized_by: "web_ui/reg::template:a.jsp",
          realized_link_level: "hypothesis",
          ...(k === 0 ? { agent_verdict: "unresolvable" } : {}),
        }),
      );
    onQuery(fakeDb(data));
    const { items } = await queue({ graph_id: PROC });
    expect(items.some((i) => i.element?.id === T3)).toBe(false);
    const lot = byId(items, `lot:${PROC}:agent_work:asserted:node:realized_unverified`);
    const unfold = { graph_id: PROC, kind: "node", level_basis: "realized_unverified" };
    expect(lot).toMatchObject({
      nature: "agent_work",
      triage: "agent_resolvable",
      audience: ["technical"],
      reason: `${many} realisations to verify in "${PROC}": the links that realise them are hypotheses.`,
      lot: { kind: "node", status: "asserted", count: many, judged: { unresolvable: 1, resolved: 0 } },
      resolve: { arguments: { operation: "find_elements", arguments: unfold, cursor: null } },
    });
    expect(lot.lot?.unfold).toMatchObject({ operation: "find_elements", arguments: unfold });
    expect(lot.lot?.samples.length).toBe(LIMITS.pendingSamples);
  });

  it("does not list a task realised by an asserted link, nor read the code graphs for it", async () => {
    resetFakeStore();
    onQuery(fakeDb(realisedData("asserted")));
    const { items } = await queue();
    expect(items.some((i) => i.element?.id === T3)).toBe(false);
    const reads = calls.filter((c) => c.query.includes("realized_link_level"));
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.some((c) => [TECH, DA].includes(String(c.params.graph)))).toBe(false);
  });
});

describe("reader driver", () => {
  it("runs every query on the layer mode, never with a variable-length pattern", async () => {
    await queue();
    await queue({ graph_id: PROC });
    await queue({ graph_id: GOV });
    expect(calls.length).toBeGreaterThan(20);
    expect(calls.filter((c) => c.mode !== "layer")).toEqual([]);
    expect(calls.filter((c) => /\[[^\]]*\*/.test(c.query))).toEqual([]);
  });
});

// docs/TRIAGE-MAPS-BRIEF.md decision 2: every item says what it is worth (a person, an agent, a reader to add,
// nothing), the page hides what is out of the perimeter unless asked, and an agent_resolvable item carries the second
// pass to run on it.
describe("triage", () => {
  const ALL = ["human", "agent_resolvable", "reader_to_improve", "reader_to_add", "out_of_perimeter"] as const;
  const WEB = "web_ui/reg";
  const triageOf = (items: PendingDecision[]) => Object.fromEntries(items.map((i) => [i.id, i.triage]));

  function triageData(): FakeData {
    const data = fixture();
    data.graphs.push(
      graph(WEB, "web_ui", {
        by_status: { gap: 9, hypothesis: 5 },
        by_gap_reason: { unresolved_target: 2, external_dependency: 3, unsupported_format: 4 },
      }),
    );
    return data;
  }

  beforeEach(() => useData(triageData()));

  it("classes every lot and every element item", async () => {
    const { items } = await queue({ anchor_id: APP, triage: [...ALL] });
    expect(triageOf(items)).toMatchObject({
      // out_of_perimeter: the external dependencies of the code graphs
      [`lot:${TECH}:agent_work:external_dependency`]: "out_of_perimeter",
      [`lot:${WEB}:agent_work:external_dependency`]: "out_of_perimeter",
      // reader_to_add: an unsupported format, an unresolved target of a reader's graph
      [`lot:${WEB}:agent_work:unsupported_format`]: "reader_to_add",
      [`lot:${WEB}:agent_work:unresolved_target`]: "reader_to_add",
      // reader_to_improve (DECISIONS 25.7): an unresolved callee of the code, the hypotheses a code reader guessed
      [`lot:${TECH}:agent_work:unresolved_target`]: "reader_to_improve",
      [`lot:${WEB}:agent_work:hypothesis`]: "reader_to_improve",
      // agent_resolvable: what needs judgment, the hypotheses of a functional or process graph
      [`lot:${FUNC}:agent_work:hypothesis`]: "agent_resolvable",
      [T2]: "agent_resolvable",
      [T3]: "agent_resolvable",
      // human: material of a non-code graph, contradictions, to_confirm, gaps of a code graph that no tool resolves,
      // workshop and governance items
      [`lot:${DB}:material_to_provide:missing_source`]: "human",
      [`lot:${DB}:material_to_provide:unresolved_target`]: "human",
      [`lot:${PROC}:material_to_provide:unresolved_target`]: "human",
      [`lot:${DA}:agent_work:parse_failure`]: "human",
      [`lot:${DA}:agent_work:to_confirm`]: "human",
      [R2]: "human",
      [R3]: "human",
      [Q1]: "human",
      [Q2]: "human",
      [N1]: "human",
      [P1]: "human",
      "s-20261015T100000Z-0001": "human",
    });
  });

  it("makes the unresolved targets of a data access graph a reader to improve too", async () => {
    resetFakeStore();
    const data = triageData();
    data.graphs.push(graph("data_access/gaps", "data_access", { by_gap_reason: { unresolved_target: 17 } }));
    onQuery(fakeDb(data));
    const { items } = await queue({ graph_id: "data_access/gaps" });
    expect(byId(items, "lot:data_access/gaps:agent_work:unresolved_target")).toMatchObject({
      triage: "reader_to_improve",
      resolve: null,
      triage_text:
        "The data access reader guesses these elements or cannot resolve them, although it reads the source. A reading rule is missing from it.",
    });
  });

  it("keeps an initiative's questions and gates human, and the lot of its other hypotheses agent_resolvable", async () => {
    useData(initiativeFixture());
    const { items } = await queue({ graph_id: INI });
    expect(byId(items, I1)).toMatchObject({ triage: "human", resolve: null, triage_text: null });
    expect(byId(items, G1)).toMatchObject({ triage: "human", resolve: null });
    expect(byId(items, `lot:${INI}:agent_work:hypothesis`).triage).toBe("agent_resolvable");
    // The impact lot that overflowed the cap is a question for a person too.
    const data = initiativeFixture();
    const many = LIMITS.pendingElementsPerSource + 1;
    for (let k = 0; k < many; k++)
      data.nodes.push(node(INI, "initiative", "impact", `impact:big${k}`, { status: "hypothesis", anchor_ref: APP }));
    useData(data);
    const big = await queue({ graph_id: INI });
    const lot = big.items.find((i) => i.lot?.type === "impact");
    expect(lot).toMatchObject({ triage: "human", resolve: null });
  });

  it("hides out_of_perimeter by default and still counts it, by triage and in the total", async () => {
    const all = await queue({ anchor_id: APP, triage: [...ALL] });
    const page = await queue();
    expect(page.items.some((i) => i.triage === "out_of_perimeter")).toBe(false);
    expect(page.items.map((i) => i.id)).toEqual(
      all.items.filter((i) => i.triage !== "out_of_perimeter").map((i) => i.id),
    );
    expect(page.counts.by_triage).toEqual(all.counts.by_triage);
    expect(page.counts.by_triage?.out_of_perimeter).toBe(2);
    expect(page.counts.by_triage?.reader_to_improve).toBe(2);
    expect(page.counts.total).toBe(all.items.length);
    expect(page.counts.total).toBe(page.items.length + 2);
    const sum = Object.values(page.counts.by_triage ?? {}).reduce((a, b) => a + b, 0);
    expect(sum).toBe(page.counts.total);
  });

  it("filters by triage with a list, and the filter does not change the counts", async () => {
    const all = await queue();
    const hidden = await queue({ anchor_id: APP, triage: ["out_of_perimeter"] });
    expect(hidden.items.map((i) => i.id).sort()).toEqual(
      [`lot:${TECH}:agent_work:external_dependency`, `lot:${WEB}:agent_work:external_dependency`].sort(),
    );
    const two = await queue({ anchor_id: APP, triage: ["reader_to_add", "agent_resolvable"] });
    expect(two.items.length).toBeGreaterThan(0);
    expect(new Set(two.items.map((i) => i.triage))).toEqual(new Set(["reader_to_add", "agent_resolvable"]));
    const improve = await queue({ anchor_id: APP, triage: ["reader_to_improve"] });
    expect(improve.items.map((i) => i.id).sort()).toEqual(
      [`lot:${TECH}:agent_work:unresolved_target`, `lot:${WEB}:agent_work:hypothesis`].sort(),
    );
    const human = await queue({ anchor_id: APP, triage: ["human"] });
    expect(human.items.every((i) => i.triage === "human")).toBe(true);
    for (const r of [hidden, two, improve, human]) expect(r.counts).toEqual(all.counts);
    // An empty list is no filter; combined with a nature it narrows both.
    expect((await queue({ anchor_id: APP, triage: [] })).items).toHaveLength(all.items.length);
    const material = await queue({ anchor_id: APP, triage: ["human"], natures: ["material_to_provide"] });
    expect(material.items.map((i) => i.nature)).toEqual(Array(3).fill("material_to_provide"));
    await expectCode(
      () => api.listPendingDecisions({ anchor_id: APP, triage: ["later" as never] }),
      "INVALID_ARGUMENT",
    );
    await expectCode(() => api.listPendingDecisions({ anchor_id: APP, triage: "human" as never }), "INVALID_ARGUMENT");
  });

  it("gives an agent_resolvable lot its unfold verbatim as the second pass to run, with its family and its triage (R4)", async () => {
    const { items } = await queue({ anchor_id: APP });
    const lot = byId(items, `lot:${FUNC}:agent_work:hypothesis`);
    expect(lot.resolve).toEqual({
      skill: "kanopai-write",
      arguments: {
        operation: "list_gaps",
        arguments: { graph_id: FUNC, statuses: ["hypothesis"] },
        cursor: null,
        family: {
          key: "functional:hypothesis:-:both",
          label: "Functional model: hypotheses",
          ontology: "functional",
          status: "hypothesis",
          gap_reason: null,
          kind: "both",
        },
        triage: "agent_resolvable",
      },
    });
    // verbatim: the operation and the arguments are the lot's own; the lot's cursor is where its samples end
    expect(lot.resolve?.arguments.operation).toBe(lot.lot?.unfold.operation);
    expect(lot.resolve?.arguments.arguments).toEqual(lot.lot?.unfold.arguments);
    // a reader to improve is not a pass of an agent
    expect(byId(items, `lot:${TECH}:agent_work:unresolved_target`).resolve).toBeNull();
  });

  it("gives an agent_resolvable element the class of its type, and nothing to a human or a reader item", async () => {
    resetFakeStore();
    const data = triageData();
    data.nodes.push(
      node(PROC, "process", "event", "event:p/e1", { status: "hypothesis" }),
      node(PROC, "process", "event", "event:p/e2", { status: "hypothesis" }),
      node(PROC, "process", "gateway", "gateway:p/g1", { status: "hypothesis" }),
    );
    data.graphs[4] = graph(PROC, "process", {
      by_status: { hypothesis: 8, asserted: 2, gap: 27 },
      by_class: { precedes: 2, implements: 1, depends_on: 1 },
      by_gap_reason: { unresolved_target: 27 },
    });
    onQuery(fakeDb(data));
    const { items } = await queue({ anchor_id: APP, triage: [...ALL] });
    expect(byId(items, T2).resolve).toEqual({
      skill: "kanopai-write",
      arguments: {
        operation: "list_gaps",
        arguments: { graph_id: PROC, statuses: ["hypothesis"], kind: "node", type: "task" },
        cursor: null,
        family: {
          key: "process:hypothesis:-:node",
          label: "Process elements not realised",
          ontology: "process",
          status: "hypothesis",
          gap_reason: null,
          kind: "node",
        },
        triage: "agent_resolvable",
      },
    });
    const flow = items.find((i) => i.element?.type === "sequence_flow");
    expect(flow?.resolve?.arguments).toMatchObject({
      operation: "list_gaps",
      arguments: { graph_id: PROC, statuses: ["hypothesis"], kind: "link" },
      family: { key: "process:hypothesis:-:link", label: "Guessed process links" },
    });
    // DECISIONS 25.7: one unfold per type, never per element: the two tasks share one, the two events another.
    const nodes = items.filter((i) => i.element?.graph_id === PROC && i.element.kind === "node" && i.resolve);
    const unfolds = new Map<string, Set<string>>();
    for (const i of nodes) {
      const type = i.element?.type ?? "";
      unfolds.set(type, new Set([...(unfolds.get(type) ?? []), JSON.stringify(i.resolve)]));
    }
    expect([...unfolds.keys()].sort()).toEqual(["event", "gateway", "task"]);
    for (const [type, set] of unfolds) expect(set.size, type).toBe(1);
    expect(new Set(nodes.map((i) => JSON.stringify(i.resolve))).size).toBe(3);
    for (const i of items) {
      if (i.triage === "agent_resolvable") expect(i.resolve?.skill, i.id).toBe("kanopai-write");
      else expect(i.resolve, i.id).toBeNull();
    }
  });

  it("names the rule a reader lacks from the graph's ontology and the elements' attributes", async () => {
    resetFakeStore();
    const data = triageData();
    for (let k = 0; k < 3; k++)
      data.nodes.push(
        node(WEB, "web_ui", "template", `template:a.xml#d${k}`, {
          status: "hypothesis",
          mechanisms: [k === 0 ? "decorator_screen" : "include_screen"],
        }),
      );
    data.graphs.push(graph("web_ui/plain", "web_ui", { by_status: { hypothesis: 1 } }));
    data.nodes.push(
      node("web_ui/plain", "web_ui", "template", "template:b.xml#s", {
        status: "hypothesis",
        mechanisms: ["include_screen"],
      }),
    );
    onQuery(fakeDb(data));
    const { items } = await queue({ anchor_id: APP, triage: ["reader_to_improve"] });
    expect(byId(items, `lot:${TECH}:agent_work:unresolved_target`).triage_text).toBe(
      "The code reader guesses these calls or cannot resolve them. The rule it lacks: know the type of the object a call is made on. Most of these calls go to libraries or to methods that a declared type names.",
    );
    expect(byId(items, `lot:${WEB}:agent_work:hypothesis`).triage_text).toBe(
      "The screens reader guesses these links. The rule it lacks: a location given by a context parameter, read as one link per web application.",
    );
    expect(byId(items, "lot:web_ui/plain:agent_work:hypothesis").triage_text).toBe(
      "The screens reader guesses these elements or cannot resolve them, although it reads the source. A reading rule is missing from it.",
    );
    for (const i of items) {
      expect(i.suggested_action, i.id).toMatch(/^Add this rule to the reader, then read the source of /);
      expect(i.reason, i.id).not.toContain(i.triage_text ?? "-");
    }
    const fr = createReadApi({ store: fakeStore, catalog, audiences: AUDIENCES, language: "fr" });
    const french = (await fr.listPendingDecisions({ anchor_id: APP, triage: ["reader_to_improve"] })).items;
    expect(byId(french, `lot:${WEB}:agent_work:hypothesis`).triage_text).toBe(
      "Le lecteur des écrans devine ces liens. La règle qui lui manque : un emplacement donné par un paramètre de contexte, lu comme un lien par application web.",
    );
  });

  it("says the triage sentence apart from the reason, on the item and once per group of the page (DECISIONS 25.7)", async () => {
    const en = await queue({ anchor_id: APP, triage: [...ALL] });
    const fr = await createReadApi({
      store: fakeStore,
      catalog,
      audiences: AUDIENCES,
      language: "fr",
    }).listPendingDecisions({ anchor_id: APP, triage: [...ALL], limit: LIMITS.pendingPageMax });
    const outEn = byId(en.items, `lot:${TECH}:agent_work:external_dependency`);
    expect(outEn).toMatchObject({
      reason: `1 gap in "${TECH}": external dependency.`,
      triage_text: "Outside the perimeter: libraries and platform code, which are not part of the analysed system.",
      suggested_action: `Nothing to do for "${TECH}": this code is not documented. The queue hides it by default.`,
    });
    expect(byId(fr.items, `lot:${TECH}:agent_work:external_dependency`)).toMatchObject({
      reason: `1 trou dans « ${TECH} » : dépendance externe.`,
      triage_text:
        "Hors périmètre : bibliothèques et code de la plateforme, qui ne font pas partie du système analysé.",
    });
    expect(byId(en.items, `lot:${WEB}:agent_work:unsupported_format`)).toMatchObject({
      reason: `4 gaps in "${WEB}": format not read.`,
      triage_text: "No reader reads this language or this format yet.",
    });
    expect(byId(en.items, `lot:${WEB}:agent_work:unsupported_format`).suggested_action).toMatch(/^Nothing to provide/);
    expect(byId(en.items, `lot:${FUNC}:agent_work:hypothesis`).suggested_action).toBe(
      `In the block "Seconde passe d'agent", tick the families to treat, then click "Lancer la seconde passe". The button copies the prompt of a lead agent, which launches one agent per family. Each agent finds the evidence in the code behind "${FUNC}", or records that only a person can settle it.`,
    );
    // A human item keeps its own texts and has no triage sentence.
    expect(byId(en.items, R3)).toMatchObject({
      reason: `Contradiction in "${FUNC}". A contrary evidence or a workshop answer opposes it, and no person has settled it.`,
      triage_text: null,
    });
    // No reason ends with a triage sentence any more.
    for (const i of en.items) if (i.triage_text) expect(i.reason.endsWith(i.triage_text), i.id).toBe(false);
    // The groups: one per class of the whole queue, in the order of the classes, with the kernel's counts.
    expect(en.groups?.map((g) => [g.triage, g.count])).toEqual(
      ALL.map((triage) => [triage, en.counts.by_triage?.[triage] ?? 0]),
    );
    expect(en.groups?.find((g) => g.triage === "reader_to_improve")?.text).toBe(
      "A reader of the code guesses these elements or cannot resolve them, although it reads the source. A reading rule added to the reader settles a whole lot at once.",
    );
    expect(fr.groups?.find((g) => g.triage === "human")?.text).toBe(
      "Seule une personne peut trancher ces éléments : une question à poser, une contradiction à arbitrer, une matière à fournir ou une décision.",
    );
    // the default page (out_of_perimeter hidden) still has its group: the groups count the whole queue
    expect((await queue()).groups?.some((g) => g.triage === "out_of_perimeter")).toBe(true);
  });
});

// DECISIONS 25.10 (FRONTEND-ROUND4-BRIEF decision 6a): the nature follows the triage. What an agent can settle is agent
// work, shown in the second pass only; what an agent judged unresolvable in a process, functional or initiative graph is
// asked of a person, its reason the agent's note.
describe("the nature follows the triage (DECISIONS 25.10)", () => {
  const PLAT = "application:ofbiz";
  const ORDER = "application:ofbiz-order";
  const PROCESS = "process/ofbiz-order";
  const SCREENS = "web_ui/ofbiz-order";
  const CODE = "technical/ofbiz";
  const GATEWAY = nodeId(PROCESS, "gateway:order-to-cash/shipment-packed");
  const TASK = nodeId(PROCESS, "task:order-to-cash/store-order");
  const EVENT = nodeId(PROCESS, "event:order-to-cash/start");
  const LANE = nodeId(PROCESS, "lane:order-to-cash/warehouse");
  const NOTE = "no screen, service or document names the condition of this gateway.";
  const verdict = (note: string | null = NOTE) => ({
    agent_verdict: "unresolvable",
    ...(note === null ? {} : { agent_verdict_note: note }),
    agent_verdict_at: "2026-10-22T09:00:00Z",
    agent_verdict_by: "resolve-agent",
  });

  /** An OFBiz-like platform: Order's process (a gateway, a task to verify, an event, a lane, a flow), its screens' guesses, the platform's code. */
  function ofbizData(judged: { gateway?: object; task?: object; unresolvable?: Record<string, number> } = {}) {
    const data = emptyData();
    const unresolvable = judged.unresolvable ?? {};
    const total = Object.values(unresolvable).reduce((a, b) => a + b, 0);
    data.graphs.push(
      graphProps({
        id: PROCESS,
        name: PROCESS,
        ontology: "process",
        scope: [ORDER],
        counts_json: JSON.stringify({
          nodes: 5,
          links: 1,
          by_status: { hypothesis: 4, asserted: 1 },
          by_type: {},
          by_class: { precedes: 1 },
          by_gap_reason: {},
          ...(total > 0 ? { unresolvable: { total, by_status: unresolvable, by_gap_reason: {} } } : {}),
        }),
      }),
      graph(SCREENS, "web_ui", { by_status: { hypothesis: 120 } }, [ORDER]),
      graph(CODE, "technical", { by_status: { gap: 9 }, by_gap_reason: { unresolved_target: 9 } }, [PLAT]),
      graph("anchors", "anchors", { by_status: { asserted: 2 } }, []),
    );
    data.nodes.push(
      nodeProps({
        id: anchorNodeId(PLAT),
        graph_id: "anchors",
        ontology: "anchors",
        type: "application",
        natural_key: PLAT,
        label: PLAT,
      }),
      nodeProps({
        id: anchorNodeId(ORDER),
        graph_id: "anchors",
        ontology: "anchors",
        type: "application",
        natural_key: ORDER,
        label: ORDER,
      }),
      node(PROCESS, "process", "gateway", "gateway:order-to-cash/shipment-packed", {
        status: "hypothesis",
        label: "Shipment packed",
        ...judged.gateway,
      }),
      node(PROCESS, "process", "task", "task:order-to-cash/store-order", {
        status: "asserted",
        support_family: "document",
        label: "Store the order",
        realized_by: `${CODE}::method:OrderServices#storeOrder`,
        realized_link_level: "hypothesis",
        ...judged.task,
      }),
      node(PROCESS, "process", "event", "event:order-to-cash/start", { status: "hypothesis" }),
      node(PROCESS, "process", "lane", "lane:order-to-cash/warehouse", { status: "hypothesis" }),
    );
    data.links.push(
      link("anchors", "anchors", "contains", "application_contains", anchorNodeId(PLAT), anchorNodeId(ORDER)),
      link(PROCESS, "process", "precedes", "sequence_flow", EVENT, GATEWAY, { status: "hypothesis" }),
    );
    return data;
  }

  it("makes a gateway at hypothesis agent work for the second pass, never a question", async () => {
    useData(ofbizData());
    const { items } = await queue({ anchor_id: ORDER });
    expect(byId(items, GATEWAY)).toMatchObject({
      nature: "agent_work",
      triage: "agent_resolvable",
      audience: ["technical"],
      verdict: null,
      resolve: {
        arguments: {
          operation: "list_gaps",
          arguments: { graph_id: PROCESS, statuses: ["hypothesis"], kind: "node", type: "gateway" },
        },
      },
    });
    for (const id of [EVENT, LANE]) expect(byId(items, id)).toMatchObject({ nature: "agent_work" });
  });

  it("makes a task whose realisation is unverified agent work", async () => {
    useData(ofbizData());
    const { items } = await queue({ anchor_id: ORDER });
    expect(byId(items, TASK)).toMatchObject({
      nature: "agent_work",
      triage: "agent_resolvable",
      resolve: { arguments: { operation: "find_elements", arguments: { level_basis: "realized_unverified" } } },
    });
  });

  it("holds no agent_resolvable item in the questions of the platform, and every agent_resolvable item is agent work", async () => {
    useData(ofbizData());
    const { items, counts } = await queue({ anchor_id: PLAT });
    expect(items.filter((i) => i.nature === "question_to_ask" && i.triage !== "human")).toEqual([]);
    const resolvable = items.filter((i) => i.triage === "agent_resolvable");
    expect(resolvable.length).toBe(counts.by_triage?.agent_resolvable);
    expect(resolvable.map((i) => i.element?.id ?? i.id).sort()).toEqual(
      [EVENT, GATEWAY, LANE, TASK, items.find((i) => i.element?.type === "sequence_flow")?.id].sort(),
    );
    for (const i of resolvable) expect(i.nature, i.id).toBe("agent_work");
    expect(counts.by_nature.question_to_ask ?? 0).toBe(0);
  });

  it("asks a person about a gateway an agent judged unresolvable: triage human, business, the note as its reason", async () => {
    useData(ofbizData({ gateway: verdict(), unresolvable: { hypothesis: 1 } }));
    const { items } = await queue({ anchor_id: PLAT });
    const gateway = items.filter((i) => i.element?.id === GATEWAY);
    expect(gateway).toHaveLength(1);
    expect(gateway[0]).toMatchObject({
      nature: "question_to_ask",
      triage: "human",
      audience: ["business"],
      resolve: null,
      triage_text: null,
      // the note's own full stop is not doubled
      reason:
        "The agent searched: no screen, service or document names the condition of this gateway. To be asked of a person.",
      suggested_action: "Put it to the business expert in an interview, with what the agent searched.",
      verdict: { verdict: "unresolvable", note: NOTE },
    });
    const fr = createReadApi({ store: fakeStore, catalog, audiences: AUDIENCES, language: "fr" });
    const french = await fr.listPendingDecisions({ anchor_id: PLAT, limit: LIMITS.pendingPageMax });
    expect(byId(french.items, GATEWAY).reason).toBe(
      "L'agent a cherché : no screen, service or document names the condition of this gateway. À demander à une personne.",
    );
    // the other process elements stay agent work
    expect(byId(items, EVENT)).toMatchObject({ nature: "agent_work", triage: "agent_resolvable" });
  });

  it("asks a person about a realisation an agent could not verify, and says so without a note", async () => {
    useData(ofbizData({ task: verdict(null), unresolvable: { asserted: 1 } }));
    const { items } = await queue({ anchor_id: ORDER });
    expect(items.filter((i) => i.element?.id === TASK)).toHaveLength(1);
    expect(byId(items, TASK)).toMatchObject({
      nature: "question_to_ask",
      triage: "human",
      audience: ["business"],
      reason: "The agent searched and could not settle it. To be asked of a person.",
    });
  });

  // PROCESS-GATEWAYS-BRIEF decision 2 (DECISIONS 26.1): a gateway the code realises follows the rule of a task.
  const realisedGateway = (level: "asserted" | "hypothesis") => ({
    status: "asserted",
    support_family: "document",
    realized_by: `${CODE}::method:CheckOutHelper#processPayment`,
    realized_link_level: level,
  });

  it("leaves out a gateway realised and verified: the code takes its decision", async () => {
    useData(ofbizData({ gateway: realisedGateway("asserted") }));
    const { items } = await queue({ anchor_id: PLAT });
    expect(items.some((i) => i.element?.id === GATEWAY)).toBe(false);
    expect(byId(items, TASK)).toMatchObject({ nature: "agent_work", triage: "agent_resolvable" });
  });

  it("makes a gateway realised through a guessed link a realisation to verify, agent work", async () => {
    useData(ofbizData({ gateway: realisedGateway("hypothesis") }));
    const { items } = await queue({ anchor_id: ORDER });
    const unfold = { operation: "find_elements", arguments: { level_basis: "realized_unverified" } };
    for (const id of [GATEWAY, TASK])
      expect(byId(items, id), id).toMatchObject({
        nature: "agent_work",
        triage: "agent_resolvable",
        audience: ["technical"],
        resolve: { arguments: unfold },
      });
  });

  it("keeps out an element whose verdict is resolved", async () => {
    useData(ofbizData({ gateway: { ...verdict(), agent_verdict: "resolved" } }));
    const { items } = await queue({ anchor_id: ORDER });
    expect(items.some((i) => i.element?.id === GATEWAY)).toBe(false);
  });

  it("reads nothing more while the counters hold no unresolvable element", async () => {
    useData(ofbizData());
    await queue({ anchor_id: ORDER });
    expect(
      calls.filter((c) => c.query.includes("agent_verdict = 'unresolvable'") && !c.query.includes("count(")),
    ).toEqual([]);
  });

  it("turns more unsettled elements than the cap into one lot of questions, unfolded with the verdict filter", async () => {
    const data = ofbizData();
    const many = LIMITS.pendingElementsPerSource + 1;
    for (let k = 0; k < many; k++)
      data.nodes.push(
        node(PROCESS, "process", "event", `event:order-to-cash/e${k}`, { status: "hypothesis", ...verdict() }),
      );
    data.graphs[0] = graph(PROCESS, "process", { by_status: { hypothesis: 4 + many } });
    (data.graphs[0] as { counts_json: string }).counts_json = JSON.stringify({
      ...JSON.parse((data.graphs[0] as { counts_json: string }).counts_json),
      unresolvable: { total: many, by_status: { hypothesis: many }, by_gap_reason: {} },
    });
    useData(data);
    const { items } = await queue({ graph_id: PROCESS });
    const lot = byId(items, `lot:${PROCESS}:question_to_ask:hypothesis:unresolvable`);
    expect(lot).toMatchObject({
      nature: "question_to_ask",
      triage: "human",
      audience: ["business"],
      resolve: null,
      reason: `${many} elements in "${PROCESS}" that an agent could not settle. To be asked of a person.`,
      lot: {
        status: "hypothesis",
        count: many,
        unfold: {
          operation: "list_gaps",
          arguments: { graph_id: PROCESS, statuses: ["hypothesis"], verdict: "unresolvable" },
        },
      },
    });
    expect(items.filter((i) => i.element?.type === "event" && i.nature === "question_to_ask")).toEqual([]);
  });

  it("asks once about an initiative's need an agent could not settle, and keeps its impact a question as before", async () => {
    useData(
      initiativeFixture((d) => {
        for (const id of [I1, NEED]) Object.assign(d.nodes.find((n) => n.id === id) as object, verdict());
        d.graphs[d.graphs.length - 1] = graphProps({
          id: INI,
          name: INI,
          ontology: "initiative",
          scope: [PROJECT],
          counts_json: JSON.stringify({
            nodes: 0,
            links: 0,
            by_status: { hypothesis: 4, to_confirm: 1 },
            by_type: {},
            by_class: {},
            by_gap_reason: {},
            unresolvable: { total: 2, by_status: { hypothesis: 2 }, by_gap_reason: {} },
          }),
        });
      }),
    );
    const { items } = await queue({ graph_id: INI });
    expect(items.filter((i) => i.element?.id === I1)).toHaveLength(1);
    expect(byId(items, I1).reason).toMatch(/^Impact of the initiative/);
    expect(byId(items, NEED)).toMatchObject({ nature: "question_to_ask", triage: "human", audience: ["business"] });
  });
});

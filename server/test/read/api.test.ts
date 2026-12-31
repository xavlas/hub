import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/core/index.ts", () => import("./fakes/core.ts"));
vi.mock("../../src/ontology/index.ts", () => import("./fakes/ontology.ts"));
vi.mock("../../src/store/index.ts", () => import("./fakes/store.ts"));

const { createReadApi, decodeCursor } = await import("../../src/read/index.ts");
const { anchorNodeId, nodeId, explain } = await import("./fakes/core.ts");
const { fakeCatalog, completenessCypher } = await import("./fakes/ontology.ts");
const { calls, fakeStore, lastReplaceSubmission, onQuery, resetFakeStore, toSubmissionSummary } = await import(
  "./fakes/store.ts"
);
const { emptyData, fakeDb } = await import("./fakes/db.ts");
const { expectCode, graphProps, linkProps, nodeProps, NOW } = await import("./helpers.ts");

import type { Principal } from "../../src/contract/index.ts";
import { LIMITS } from "../../src/contract/index.ts";
import type { FakeData } from "./fakes/db.ts";

const nid = (n: number) => `n-${n.toString(16).padStart(24, "0")}`;
const lid = (cls: string, n: number) => `l-${cls}-${n.toString(16).padStart(24, "0")}`;
const APP = "application:demo";
const APP_ID = anchorNodeId(APP);
const T = "technical/demo";

const A = nid(0xa);
const B = nid(0xb);
const C = nid(0xc);
const D = nid(0xd);
const X = nid(0xe);
const R = nid(0xf);
const G1 = nid(0x101);
const G2 = nid(0x102);
const F1 = nid(0x201);

function method(id: string, key: string, extra: Record<string, unknown> = {}) {
  return nodeProps({ id, natural_key: key, label: key, ...extra });
}

function dependsOn(n: number, source: string, target: string, extra: Record<string, unknown> = {}) {
  return {
    props: linkProps({ id: lid("depends_on", n), natural_key: `calls(${source}->${target})`, ...extra }),
    rel: "DEPENDS_ON",
    source,
    target,
  };
}

function fixture(): FakeData {
  const data = emptyData();
  data.graphs.push(
    graphProps(),
    graphProps({ id: "technical/other", scope: ["application:other", "repository:other"] }),
    graphProps({ id: "anchors", ontology: "anchors", scope: [], counts_json: undefined }),
    graphProps({
      id: "functional/demo",
      ontology: "technical",
      scope: [APP],
      state: "applying",
      counts_json: JSON.stringify({
        nodes: 1,
        links: 1,
        by_status: { to_confirm: 1 },
        by_type: {},
        by_class: { concerns: 1 },
        by_gap_reason: {},
      }),
    }),
  );
  data.nodes.push(
    nodeProps({
      id: APP_ID,
      graph_id: "anchors",
      ontology: "anchors",
      type: "application",
      natural_key: APP,
      label: "Demo application",
      aliases: ["DMO"],
      file_path: undefined,
    }),
    method(A, "A::a"),
    method(B, "B::b"),
    method(C, "C::c"),
    method(D, "D::d"),
    method(X, "X::x", { graph_id: "technical/other" }),
    method(R, "R::r", { retired: true }),
    method(G1, "unresolved:strcmp", { status: "gap", declared_gap: true, gap_reason: "unresolved_target" }),
    method(G2, "unresolved:memcpy", { status: "gap", declared_gap: true, gap_reason: "external_dependency" }),
    nodeProps({
      id: F1,
      graph_id: "functional/demo",
      type: "rule",
      natural_key: "rule:r1",
      label: "Rule one",
      anchor_ref: APP,
      status: "to_confirm",
    }),
  );
  data.links.push(
    dependsOn(1, A, B),
    dependsOn(2, B, C),
    dependsOn(3, C, D),
    dependsOn(4, B, X),
    dependsOn(5, A, R, { status: "gap", link_state: "orphaned", target_state: "orphaned" }),
    dependsOn(6, A, G1, { status: "gap", declared_gap: true, gap_reason: "unresolved_target" }),
    {
      props: linkProps({
        id: lid("concerns", 7),
        graph_id: "functional/demo",
        link_type: "rule_concerns",
        status: "to_confirm",
      }),
      rel: "CONCERNS",
      source: F1,
      target: APP_ID,
    },
  );
  data.evidence.push(
    {
      id: "e-1",
      family: "tool",
      polarity: "supports",
      resolution: "not_applicable",
      shared: true,
      target_ref: '{"uri":"codegraph://run/1"}',
    },
    {
      id: "e-2",
      family: "human",
      polarity: "contradicts",
      resolution: "not_applicable",
      shared: false,
      target_ref: '{"uri":"workshop://1"}',
    },
    { id: "e-3", family: "inference", polarity: "supports", overruled_by: "e-4", target_ref: '{"uri":"x"}' },
  );
  data.events.push(
    {
      id: "v-1",
      element_id: A,
      at: "2026-10-14T00:00:00Z",
      kind: "updated",
      submission_id: "s-2",
      principal: "p",
      reason: "updated",
    },
    {
      id: "v-2",
      element_id: A,
      at: "2026-10-15T00:00:00Z",
      kind: "status_changed",
      submission_id: "s-3",
      principal: "p",
      reason: "status_changed",
      from_status: "asserted",
      to_status: "to_confirm",
    },
    {
      id: "v-3",
      element_id: A,
      at: "2026-10-15T00:00:00Z",
      kind: "level_changed",
      submission_id: "s-3",
      principal: "p",
      reason: "level_changed",
    },
    {
      // A notification that names the element is an inbox entry, never part of its history.
      id: "v-n0",
      element_id: A,
      kind: "notification",
      audience: "team-elsewhere",
      topic: "impacted_by",
      at: "2026-10-14T12:00:00Z",
      graph_id: T,
      submission_id: "s-2",
      reason: "impacted_by",
    },
    {
      id: "v-n1",
      element_id: "s-1",
      kind: "notification",
      audience: "team-demo",
      topic: "applied",
      at: "2026-10-13T01:00:00Z",
      graph_id: T,
      submission_id: "s-1",
      reason: "applied",
    },
    {
      id: "v-n2",
      element_id: "s-2",
      kind: "notification",
      audience: "alice",
      topic: "impacted_by",
      at: "2026-10-13T02:00:00Z",
      graph_id: T,
      submission_id: "s-2",
      reason: "impacted",
    },
    {
      id: "v-n3",
      element_id: "s-3",
      kind: "notification",
      audience: "role:steward",
      topic: "review_requested",
      at: "2026-10-13T03:00:00Z",
      graph_id: "anchors",
      submission_id: "s-3",
      reason: "review",
    },
    {
      id: "v-n4",
      element_id: "s-4",
      kind: "notification",
      audience: "bob",
      topic: "applied",
      at: "2026-10-13T04:00:00Z",
      graph_id: T,
      submission_id: "s-4",
      reason: "other",
    },
  );
  data.submissions.push(
    {
      id: "s-20261013T100000Z-0001",
      graph_id: T,
      status: "applied",
      principal: "codegraph-demo",
      created_at: NOW,
      diff_json: "{}",
    },
    {
      id: "s-20261014T100000Z-0002",
      graph_id: T,
      status: "pending_review",
      principal: "codegraph-demo",
      created_at: NOW,
    },
  );
  return data;
}

const api = createReadApi({ store: fakeStore, catalog: fakeCatalog, audiences: { technical: ["technical"] } });

const caller: Principal = {
  id: "alice",
  kind: "person",
  team: "team-demo",
  roles: ["steward"],
  evidence_families: ["human"],
  write: { graphs: [], anchors: [] },
  acts_for: [],
};

beforeEach(() => {
  resetFakeStore();
  onQuery(fakeDb(fixture()));
});

describe("bounds and partition", () => {
  const cases: [string, () => Promise<unknown>, string][] = [
    ["list_graphs limit", () => api.listGraphs({ limit: 101 }), "LIMIT_EXCEEDED"],
    ["find_anchors limit", () => api.findAnchors({ limit: 101 }), "LIMIT_EXCEEDED"],
    ["anchor_neighbourhood limit", () => api.anchorNeighbourhood({ anchor_id: APP, limit: 201 }), "LIMIT_EXCEEDED"],
    [
      "traverse limit",
      () => api.traverse({ start: { id: A }, classes: ["depends_on"], direction: "out", depth: 1, limit: 2001 }),
      "LIMIT_EXCEEDED",
    ],
    [
      "traverse depth",
      () => api.traverse({ start: { id: A }, classes: ["depends_on"], direction: "out", depth: 5 }),
      "LIMIT_EXCEEDED",
    ],
    [
      "traverse depth 0",
      () => api.traverse({ start: { id: A }, classes: ["depends_on"], direction: "out", depth: 0 }),
      "INVALID_ARGUMENT",
    ],
    [
      "traverse graphs",
      () =>
        api.traverse({
          start: { id: A },
          classes: ["depends_on"],
          direction: "out",
          depth: 1,
          graphs: Array.from({ length: LIMITS.traverseGraphs + 1 }, (_, i) => `g${i}`),
        }),
      "LIMIT_EXCEEDED",
    ],
    [
      "traverse no class",
      () => api.traverse({ start: { id: A }, classes: [], direction: "out", depth: 1 }),
      "INVALID_ARGUMENT",
    ],
    [
      "traverse unknown class",
      () => api.traverse({ start: { id: A }, classes: ["calls" as never], direction: "out", depth: 1 }),
      "INVALID_ARGUMENT",
    ],
    [
      "traverse direction",
      () => api.traverse({ start: { id: A }, classes: ["depends_on"], direction: "up" as never, depth: 1 }),
      "INVALID_ARGUMENT",
    ],
    ["find_elements limit", () => api.findElements({ graph_id: T, limit: 201 }), "LIMIT_EXCEEDED"],
    ["find_elements partition", () => api.findElements({} as never), "PARTITION_REQUIRED"],
    [
      "find_elements links need a type or class",
      () => api.findElements({ graph_id: T, kind: "link" }),
      "INVALID_ARGUMENT",
    ],
    ["get_evidence limit", () => api.getEvidence({ ref: { id: A }, limit: 501 }), "LIMIT_EXCEEDED"],
    ["get_history limit", () => api.getHistory({ ref: { id: A }, limit: 101 }), "LIMIT_EXCEEDED"],
    ["list_gaps limit", () => api.listGaps({ graph_id: T, limit: 201 }), "LIMIT_EXCEEDED"],
    ["list_gaps partition", () => api.listGaps({}), "PARTITION_REQUIRED"],
    ["list_gaps graph and anchor", () => api.listGaps({ graph_id: T, anchor_id: APP }), "INVALID_ARGUMENT"],
    ["list_pending_decisions limit", () => api.listPendingDecisions({ graph_id: T, limit: 101 }), "LIMIT_EXCEEDED"],
    ["list_pending_decisions partition", () => api.listPendingDecisions({}), "PARTITION_REQUIRED"],
    [
      "list_gaps unknown status",
      () => api.listGaps({ graph_id: T, statuses: ["broken" as never] }),
      "INVALID_ARGUMENT",
    ],
    ["search_existing limit", () => api.searchExisting({ anchor_id: APP, limit: 201 }), "LIMIT_EXCEEDED"],
    ["search_existing partition", () => api.searchExisting({} as never), "PARTITION_REQUIRED"],
    ["list_notifications limit", () => api.listNotifications({ limit: 101 }, caller), "LIMIT_EXCEEDED"],
    ["key ref without graph", () => api.getElement({ ref: { key: "A::a" } }), "INVALID_ARGUMENT"],
    ["malformed anchor", () => api.anchorNeighbourhood({ anchor_id: "pilot" }), "INVALID_ARGUMENT"],
    ["unknown element", () => api.getElement({ ref: { id: nid(0x999) } }), "NOT_FOUND"],
    ["unknown graph", () => api.getGraph({ graph_id: "technical/nope" }), "NOT_FOUND"],
  ];
  for (const [name, run, code] of cases) {
    it(`${name}: ${code}`, async () => {
      await expectCode(run, code as never);
    });
  }

  it("rejects bounds before querying anything", async () => {
    await expectCode(() => api.findElements({ graph_id: T, limit: 1000 }), "LIMIT_EXCEEDED");
    await expectCode(() => api.listGaps({}), "PARTITION_REQUIRED");
    expect(calls).toHaveLength(0);
  });
});

describe("every read runs on the reader driver", () => {
  it("uses the layer mode for every query of every operation", async () => {
    await api.listGraphs({});
    await api.getGraph({ graph_id: T });
    await api.findAnchors({});
    await api.findAnchors({ text: "demo" });
    await api.anchorNeighbourhood({ anchor_id: APP });
    await api.traverse({ start: { id: A }, classes: ["depends_on"], direction: "both", depth: 2 });
    await api.findElements({ graph_id: T });
    await api.findElements({ graph_id: T, kind: "link", type: "calls" });
    await api.getElement({ ref: { id: A }, include_links_summary: true });
    await api.getEvidence({ ref: { id: A } });
    await api.getHistory({ ref: { id: A } });
    await api.listGaps({ graph_id: T });
    await api.listGaps({ anchor_id: APP });
    await api.completeness({ graph_id: T });
    await api.searchExisting({ anchor_id: APP });
    await api.searchExisting({ anchor_id: APP, text: "rule" });
    await api.listNotifications({}, caller);
    await api.listPendingDecisions({ anchor_id: APP });
    await api.listPendingDecisions({ graph_id: T });
    expect(calls.length).toBeGreaterThan(20);
    expect(calls.filter((c) => c.mode !== "layer")).toEqual([]);
    // Never a variable-length pattern.
    expect(calls.filter((c) => /\[[^\]]*\*/.test(c.query))).toEqual([]);
  });
});

describe("traverse", () => {
  it("expands breadth-first by class, depth and graphs, with the partition frontier", async () => {
    const t = await api.traverse({ start: { id: A }, classes: ["depends_on"], direction: "out", depth: 2 });
    expect(t.start.id).toBe(A);
    expect(t.nodes.map((n) => n.id).sort()).toEqual([B, C, R, G1].sort());
    expect(t.links.map((l) => l.id).sort()).toEqual(
      [lid("depends_on", 1), lid("depends_on", 2), lid("depends_on", 5), lid("depends_on", 6)].sort(),
    );
    expect(t.frontier).toEqual([{ graph_id: "technical/other", links: 1 }]);
    expect(t.truncated).toBe(false);
    expect(t.links.every((l) => l.class === "depends_on")).toBe(true);
    const ab = t.links.find((l) => l.id === lid("depends_on", 1));
    expect(ab?.source?.id).toBe(A);
    expect(ab?.target?.id).toBe(B);
  });

  it("returns a retired far end but never expands it", async () => {
    const t = await api.traverse({ start: { id: A }, classes: ["depends_on"], direction: "out", depth: 3 });
    expect(t.nodes.find((n) => n.id === R)?.retired).toBe(true);
    const hops = calls.filter((c) => c.query.startsWith("UNWIND $frontier"));
    for (const hop of hops) expect(hop.params.frontier).not.toContain(R);
    expect(t.nodes.map((n) => n.id)).toContain(D);
  });

  it("respects depth", async () => {
    const t = await api.traverse({ start: { id: A }, classes: ["depends_on"], direction: "out", depth: 1 });
    expect(t.nodes.map((n) => n.id).sort()).toEqual([B, R, G1].sort());
    expect(calls.filter((c) => c.query.startsWith("UNWIND $frontier"))).toHaveLength(1);
  });

  it("counts its budget in nodes and reports what each hop added", async () => {
    const t = await api.traverse({ start: { id: A }, classes: ["depends_on"], direction: "out", depth: 4, limit: 3 });
    expect(t.truncated).toBe(true);
    // Three nodes and the three links that reached them: links no longer spend the node budget.
    expect(t.nodes).toHaveLength(3);
    expect(t.links).toHaveLength(3);
    expect(t.hops).toEqual([
      { hop: 1, nodes: 3, links: 3, frontier_links: 0 },
      { hop: 2, nodes: 0, links: 0, frontier_links: 0 },
    ]);
    const first = calls.find((c) => c.query.startsWith("UNWIND $frontier"));
    expect(Number(String(first?.params.budget))).toBe(LIMITS.traverseLinks + 1);
    const full = await api.traverse({ start: { id: A }, classes: ["depends_on"], direction: "out", depth: 2 });
    expect(full.hops).toEqual([
      { hop: 1, nodes: 3, links: 3, frontier_links: 0 },
      { hop: 2, nodes: 1, links: 1, frontier_links: 1 },
    ]);
  });

  it("accepts up to 100 graphs and refuses more with LIMIT_EXCEEDED, never silently", async () => {
    expect(LIMITS.traverseGraphs).toBe(100);
    const graphs = (n: number) => Array.from({ length: n }, (_, i) => `g${i}`);
    const run = (n: number) =>
      api.traverse({ start: { id: A }, classes: ["depends_on"], direction: "out", depth: 1, graphs: graphs(n) });
    await run(100);
    await expectCode(() => run(101), "LIMIT_EXCEEDED");
  });

  it("accepts up to traverseNodes nodes, 500 by default", async () => {
    await api.traverse({ start: { id: A }, classes: ["depends_on"], direction: "out", depth: 1, limit: 2000 });
    await expectCode(
      () => api.traverse({ start: { id: A }, classes: ["depends_on"], direction: "out", depth: 1, limit: 2001 }),
      "LIMIT_EXCEEDED",
    );
    expect(LIMITS.traverseNodes).toBe(2000);
    expect(LIMITS.traverseNodesDefault).toBe(500);
  });

  it("stops at the link budget, counted over every row read", async () => {
    resetFakeStore();
    const data = fixture();
    for (let n = 0; n <= LIMITS.traverseLinks; n++) data.links.push(dependsOn(0x1000 + n, C, D));
    onQuery(fakeDb(data));
    const t = await api.traverse({ start: { id: C }, classes: ["depends_on"], direction: "out", depth: 2 });
    expect(t.truncated).toBe(true);
    expect(t.nodes.map((n) => n.id)).toEqual([D]);
    expect(t.links).toHaveLength(LIMITS.traverseLinks);
    expect(t.hops).toEqual([{ hop: 1, nodes: 1, links: LIMITS.traverseLinks, frontier_links: 0 }]);
  });

  it("includes or excludes link types", async () => {
    resetFakeStore();
    const data = fixture();
    data.links.push(dependsOn(0x20, A, C, { link_type: "imports" }));
    onQuery(fakeDb(data));
    const excluded = await api.traverse({
      start: { id: A },
      classes: ["depends_on"],
      direction: "out",
      depth: 1,
      exclude_link_types: ["calls"],
    });
    expect(excluded.nodes.map((n) => n.id)).toEqual([C]);
    const hop = calls.find((c) => c.query.startsWith("UNWIND $frontier"));
    expect(hop?.query).toContain("NOT r.link_type IN $exclude");
    expect(hop?.params).toMatchObject({ include: null, exclude: ["calls"] });
    const included = await api.traverse({
      start: { id: A },
      classes: ["depends_on"],
      direction: "out",
      depth: 1,
      include_link_types: ["imports"],
    });
    expect(included.nodes.map((n) => n.id)).toEqual([C]);
    // link_types is the former name of include_link_types.
    const legacy = await api.traverse({
      start: { id: A },
      classes: ["depends_on"],
      direction: "out",
      depth: 1,
      link_types: ["imports"],
    });
    expect(legacy.nodes.map((n) => n.id)).toEqual([C]);
    await expectCode(
      () =>
        api.traverse({
          start: { id: A },
          classes: ["depends_on"],
          direction: "out",
          depth: 1,
          link_types: ["imports"],
          include_link_types: ["calls"],
        }),
      "INVALID_ARGUMENT",
    );
  });

  it("follows the graphs it is given and reads incoming links", async () => {
    const t = await api.traverse({
      start: { id: X },
      classes: ["depends_on"],
      direction: "in",
      depth: 1,
      graphs: ["technical/other", T],
    });
    expect(t.nodes.map((n) => n.id)).toEqual([B]);
    expect(t.frontier).toEqual([]);
  });

  it("resolves a key ref in its graph", async () => {
    resetFakeStore();
    const data = fixture();
    data.nodes.push(method(nodeId(T, "K::k"), "K::k"));
    onQuery(fakeDb(data));
    const t = await api.traverse({
      start: { key: "K::k", graph: T },
      classes: ["depends_on"],
      direction: "out",
      depth: 1,
    });
    expect(t.start.natural_key).toBe("K::k");
  });
});

describe("find_elements filters", () => {
  const XF = nid(0x301);
  const XG = nid(0x302);
  const YF = nid(0x303);
  const XOLD = nid(0x304);
  const FILE = nid(0x305);

  beforeEach(() => {
    resetFakeStore();
    const data = fixture();
    data.nodes.push(
      method(XG, "method:src/x.cpp#X::g", { file_path: "src/x.cpp", start_line: 30 }),
      method(XF, "method:src/x.cpp#X::f", { file_path: "src/x.cpp", start_line: 10, is_static: true }),
      method(YF, "method:src/y.cpp#Y::f", { file_path: "src/y.cpp", start_line: 10 }),
      method(XOLD, "method:src/x.cpp#X::old", { file_path: "src/x.cpp", retired: true }),
      nodeProps({
        id: FILE,
        type: "file",
        natural_key: "file:src/x.cpp",
        label: "src/x.cpp",
        file_path: undefined,
        path: "src/x.cpp",
      }),
    );
    data.links.push(dependsOn(0x40, XF, YF, { occurrences: 3 }), dependsOn(0x41, XG, YF, { occurrences: 1 }));
    onQuery(fakeDb(data));
  });

  it("natural_key_prefix seeks the node_key index and pages by natural key", async () => {
    const p1 = await api.findElements({
      graph_id: T,
      type: "method",
      natural_key_prefix: "method:src/x.cpp#",
      limit: 1,
    });
    expect(p1.items.map((v) => v.id)).toEqual([XF]);
    const q = calls.find((c) => c.query.includes("n:Node(graph_id, natural_key)"));
    expect(q?.query).toContain("n.natural_key >= $from AND n.natural_key < $to");
    expect(q?.query).toContain("ORDER BY n.graph_id, n.natural_key LIMIT $limit");
    expect(q?.params).toMatchObject({ from: "method:src/x.cpp#", to: "method:src/x.cpp$" });
    const p2 = await api.findElements({
      graph_id: T,
      type: "method",
      natural_key_prefix: "method:src/x.cpp#",
      limit: 1,
      cursor: p1.next_cursor ?? undefined,
    });
    expect(p2.items.map((v) => v.id)).toEqual([XG]);
    expect(p2.next_cursor).toBeNull();
    const retired = await api.findElements({
      graph_id: T,
      natural_key_prefix: "method:src/x.cpp#",
      include_retired: true,
    });
    expect(retired.items.map((v) => v.id)).toEqual([XF, XG, XOLD]);
    // A cursor of the id-ordered read does not belong to the natural key one.
    const byId = await api.findElements({ graph_id: T, limit: 1 });
    await expectCode(
      () => api.findElements({ graph_id: T, natural_key_prefix: "m", cursor: byId.next_cursor ?? undefined }),
      "INVALID_ARGUMENT",
    );
  });

  it("natural_key_prefix falls back to STARTS WITH when the prefix has no safe upper bound", async () => {
    const r = await api.findElements({ graph_id: T, natural_key_prefix: "method:src/x.cpp#X::\uD7FF" });
    expect(r.items).toEqual([]);
    const q = calls.find((c) => c.query.includes("n:Node(graph_id, natural_key)"));
    expect(q?.query).toContain("n.natural_key >= $from AND n.natural_key STARTS WITH $keyPrefix");
    expect(q?.params.to).toBeNull();
  });

  it("file_path_prefix matches the file_path of symbols and the path of files", async () => {
    const methods = await api.findElements({ graph_id: T, type: "method", file_path_prefix: "src/x" });
    expect(methods.items.map((v) => v.id)).toEqual([XF, XG]);
    expect(calls.some((c) => c.query.includes("n.file_path STARTS WITH $filePath"))).toBe(true);
    const files = await api.findElements({ graph_id: T, type: "file", file_path_prefix: "src/" });
    expect(files.items.map((v) => v.id)).toEqual([FILE]);
    const both = await api.findElements({ graph_id: T, file_path_prefix: "src/x.cpp" });
    expect(both.items.map((v) => v.id)).toEqual([XF, XG, FILE]);
    await expectCode(
      () => api.findElements({ graph_id: T, kind: "link", type: "calls", file_path_prefix: "src/" }),
      "INVALID_ARGUMENT",
    );
  });

  it("attributes filters by equality on declared scalar attributes, in one call with the path", async () => {
    const r = await api.findElements({
      graph_id: T,
      type: "method",
      file_path_prefix: "src/",
      attributes: { start_line: 10, is_static: true },
    });
    expect(r.items.map((v) => v.id)).toEqual([XF]);
    const q = calls.find((c) => c.query.includes("n[$attr0] = $value0"));
    expect(q?.query).toContain("USING INDEX SEEK n:Node(graph_id, type, retired, id)");
    expect(q?.params).toMatchObject({ attr0: "start_line", value0: 10, attr1: "is_static", value1: true });
    const links = await api.findElements({ graph_id: T, kind: "link", type: "calls", attributes: { occurrences: 3 } });
    expect(links.items.map((v) => v.id)).toEqual([lid("depends_on", 0x40)]);
    const byClass = await api.findElements({
      graph_id: T,
      kind: "link",
      class: "depends_on",
      attributes: { occurrences: 1 },
    });
    expect(byClass.items.map((v) => v.id)).toEqual([lid("depends_on", 0x41)]);
  });

  const rejected: [string, () => Promise<unknown>, string][] = [
    [
      "an undeclared attribute",
      () => api.findElements({ graph_id: T, attributes: { colour: "red" } }),
      "INVALID_ARGUMENT",
    ],
    [
      "an attribute of another type",
      () => api.findElements({ graph_id: T, type: "file", attributes: { start_line: 1 } }),
      "INVALID_ARGUMENT",
    ],
    ["a list attribute", () => api.findElements({ graph_id: T, attributes: { decorators: "x" } }), "INVALID_ARGUMENT"],
    [
      "a list value",
      () => api.findElements({ graph_id: T, attributes: { file_path: ["a"] as never } }),
      "INVALID_ARGUMENT",
    ],
    ["a reserved property", () => api.findElements({ graph_id: T, attributes: { status: "gap" } }), "INVALID_ARGUMENT"],
    [
      "too many attributes",
      () =>
        api.findElements({
          graph_id: T,
          attributes: Object.fromEntries(Array.from({ length: LIMITS.attributeFilters + 1 }, (_, k) => [`a${k}`, 1])),
        }),
      "LIMIT_EXCEEDED",
    ],
    [
      "a type without a path",
      () => api.findElements({ graph_id: "anchors", file_path_prefix: "x" }),
      "INVALID_ARGUMENT",
    ],
  ];
  for (const [name, run, code] of rejected) {
    it(`refuses ${name}: ${code}`, async () => {
      await expectCode(run, code as never);
    });
  }
});

describe("verdict filter of list_gaps and find_elements (R1)", () => {
  const NOTE = "no definition under src/";
  const judged = (verdict: "unresolvable" | "resolved") => ({
    agent_verdict: verdict,
    agent_verdict_note: NOTE,
    agent_verdict_at: NOW,
    agent_verdict_by: "resolve-agent",
  });
  const L6 = lid("depends_on", 6);

  beforeEach(() => {
    resetFakeStore();
    const data = fixture();
    Object.assign(data.nodes.find((n) => n.id === G1) as object, judged("unresolvable"));
    Object.assign(data.nodes.find((n) => n.id === A) as object, judged("resolved"));
    Object.assign((data.links.find((l) => l.props.id === L6) as { props: object }).props, judged("unresolvable"));
    onQuery(fakeDb(data));
  });

  const ids = (r: { items: { id: string }[] }) => r.items.map((v) => v.id);

  it("lists everything by default, with the verdict and its note in each judged item", async () => {
    const r = await api.listGaps({ graph_id: T });
    expect(ids(r.items)).toEqual([G1, G2, lid("depends_on", 5), L6]);
    expect(r.items.items.find((v) => v.id === G1)?.verdict).toEqual({
      verdict: "unresolvable",
      note: NOTE,
      at: NOW,
      by: "resolve-agent",
    });
    expect(r.items.items.find((v) => v.id === G2)).not.toHaveProperty("verdict");
    expect(ids(await api.listGaps({ graph_id: T, verdict: "any" }).then((x) => x.items))).toEqual(ids(r.items));
    const found = await api.findElements({ graph_id: T });
    expect(found.items.find((v) => v.id === A)?.verdict?.verdict).toBe("resolved");
    expect((await api.getElement({ ref: { id: A } })).verdict?.note).toBe(NOTE);
  });

  it("starts a run on the elements without a verdict: none", async () => {
    const r = await api.listGaps({ graph_id: T, verdict: "none" });
    expect(ids(r.items)).toEqual([G2, lid("depends_on", 5)]);
    const found = await api.findElements({ graph_id: T, verdict: "none" });
    expect(ids(found)).not.toContain(A);
    expect(ids(found)).not.toContain(G1);
    expect(ids(found)).toContain(G2);
  });

  it("lists the judged ones for the panel: unresolvable, resolved, on nodes and on links", async () => {
    expect(ids((await api.listGaps({ graph_id: T, verdict: "unresolvable" })).items)).toEqual([G1, L6]);
    expect(ids((await api.listGaps({ graph_id: T, verdict: "unresolvable", kind: "node" })).items)).toEqual([G1]);
    expect(ids(await api.findElements({ graph_id: T, verdict: "resolved" }))).toEqual([A]);
    expect(ids(await api.findElements({ graph_id: T, verdict: "unresolvable", kind: "link", type: "calls" }))).toEqual([
      L6,
    ]);
    // the filter pages like any other: the cursor of one page leads to the next judged element
    const first = await api.listGaps({ graph_id: T, verdict: "unresolvable", limit: 1 });
    expect(ids(first.items)).toEqual([G1]);
    const second = await api.listGaps({
      graph_id: T,
      verdict: "unresolvable",
      limit: 1,
      cursor: first.items.next_cursor ?? "",
    });
    expect(ids(second.items)).toEqual([L6]);
  });

  it("refuses a verdict that is not one of the four", async () => {
    await expectCode(() => api.listGaps({ graph_id: T, verdict: "maybe" as never }), "INVALID_ARGUMENT");
    await expectCode(() => api.findElements({ graph_id: T, verdict: "maybe" as never }), "INVALID_ARGUMENT");
  });
});

describe("level_basis filter of find_elements (DECISIONS 25.7)", () => {
  beforeEach(() => {
    resetFakeStore();
    const data = fixture();
    // A realised by a guessed link, G2 by an asserted one, G1 stored before realized_link_level existed (verified).
    Object.assign(data.nodes.find((n) => n.id === A) as object, {
      realized_by: "web_ui/x::template:a",
      realized_link_level: "hypothesis",
    });
    Object.assign(data.nodes.find((n) => n.id === G2) as object, {
      realized_by: "web_ui/x::template:b",
      realized_link_level: "asserted",
    });
    Object.assign(data.nodes.find((n) => n.id === G1) as object, { realized_by: "web_ui/x::template:c" });
    onQuery(fakeDb(data));
  });

  const ids = (r: { items: { id: string }[] }) => r.items.map((v) => v.id).sort();

  it("lists the realisations to verify, and the verified ones apart", async () => {
    expect(ids(await api.findElements({ graph_id: T, level_basis: "realized_unverified" }))).toEqual([A]);
    expect(ids(await api.findElements({ graph_id: T, level_basis: "realized" }))).toEqual([G1, G2].sort());
    const all = ids(await api.findElements({ graph_id: T }));
    expect(all).toEqual(expect.arrayContaining([A, G1, G2]));
    // it combines with the other filters
    expect(ids(await api.findElements({ graph_id: T, level_basis: "realized_unverified", verdict: "none" }))).toEqual([
      A,
    ]);
  });

  it("refuses a basis that is not a realisation, and a filter on links", async () => {
    await expectCode(() => api.findElements({ graph_id: T, level_basis: "code" as never }), "INVALID_ARGUMENT");
    await expectCode(
      () => api.findElements({ graph_id: T, kind: "link", type: "calls", level_basis: "realized" }),
      "INVALID_ARGUMENT",
    );
  });
});

describe("search_existing types", () => {
  it("searches several types, one keyset segment per graph and type", async () => {
    resetFakeStore();
    const data = fixture();
    data.nodes.push(
      nodeProps({ id: nid(0x401), type: "file", natural_key: "file:a.cpp", label: "a.cpp", anchor_ref: undefined }),
    );
    onQuery(fakeDb(data));
    const r = await api.searchExisting({ anchor_id: APP, types: ["rule", "file"], limit: 200 });
    expect(r.items.map((i) => i.id).sort()).toEqual([F1, nid(0x401)].sort());
    const segments = calls.filter((c) => c.query.includes("n:Node(graph_id, type, retired, id)"));
    expect(segments.map((c) => `${c.params.graph}|${c.params.type}`)).toEqual([
      "functional/demo|rule",
      "functional/demo|file",
      "technical/demo|rule",
      "technical/demo|file",
    ]);
    const merged = await api.searchExisting({ anchor_id: APP, type: "method", types: ["rule"], limit: 200 });
    expect(new Set(merged.items.map((i) => i.type))).toEqual(new Set(["method", "rule"]));
    const text = await api.searchExisting({ anchor_id: APP, types: ["file"], text: "a.cpp" });
    expect(calls.some((c) => c.query.includes("db.index.fulltext") && c.query.includes("n.type IN $types"))).toBe(true);
    expect(text.items.map((i) => i.id)).toEqual([nid(0x401)]);
    await expectCode(
      () => api.searchExisting({ anchor_id: APP, types: Array.from({ length: 21 }, (_, k) => `t${k}`) }),
      "LIMIT_EXCEEDED",
    );
  });
});

describe("pagination", () => {
  async function all<T>(page: (cursor?: string) => Promise<{ items: T[]; next_cursor: string | null }>) {
    const out: T[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 50; i++) {
      const p = await page(cursor);
      out.push(...p.items);
      if (p.next_cursor === null) return out;
      cursor = p.next_cursor;
    }
    throw new Error("pagination does not end");
  }

  it("list_gaps pages nodes first, then links class by class, completely and without duplicates", async () => {
    const ids = await all(async (cursor) => (await api.listGaps({ graph_id: T, limit: 1, cursor })).items);
    const views = ids as { id: string; kind: string }[];
    expect(views.map((v) => v.id)).toEqual([G1, G2, lid("depends_on", 5), lid("depends_on", 6)]);
    // Classes absent from counts_json are not queried.
    expect(calls.some((c) => c.query.includes("[r:CONTAINS]"))).toBe(false);
  });

  it("list_gaps filters by reason and returns the stored counts", async () => {
    const r = await api.listGaps({ graph_id: T, gap_reasons: ["unresolved_target"], kind: "node" });
    expect(r.items.items.map((v) => v.id)).toEqual([G1]);
    expect(r.counts).toEqual({ by_status: { asserted: 4, gap: 1 }, by_gap_reason: { unresolved_target: 1 } });
    expect(r.applying_graphs).toEqual([]);
  });

  it("list_gaps on an anchor reads the graphs scoped on it and flags the ones being applied", async () => {
    const r = await api.listGaps({ anchor_id: APP, limit: 200 });
    expect(r.items.items.map((v) => v.id)).toContain(F1);
    expect(r.applying_graphs).toEqual(["functional/demo"]);
  });

  it("find_elements pages by id and hides retired nodes unless asked", async () => {
    const active = await all((cursor) => api.findElements({ graph_id: T, limit: 2, cursor }));
    expect(active.map((v) => v.id)).toEqual([A, B, C, D, R, G1, G2].filter((id) => id !== R).sort());
    const withRetired = await all((cursor) =>
      api.findElements({ graph_id: T, include_retired: true, limit: 3, cursor }),
    );
    // Active elements by id, then retired ones by id: one keyset segment per value of retired.
    expect(withRetired.map((v) => v.id)).toEqual([...active.map((v) => v.id), R]);
  });

  it("find_elements on links maps a type to its class and shows the retired endpoint of an orphaned link", async () => {
    const r = await api.findElements({ graph_id: T, kind: "link", type: "calls", status: "gap" });
    expect(
      calls.some((c) =>
        c.query.startsWith(
          "MATCH (s)-[r:DEPENDS_ON]->(t) USING INDEX SEEK r:DEPENDS_ON(graph_id, link_type, retired, id) WHERE",
        ),
      ),
    ).toBe(true);
    const orphaned = r.items.find((v) => v.id === lid("depends_on", 5));
    expect(orphaned?.link_state).toBe("orphaned");
    expect(orphaned?.target?.retired).toBe(true);
    await expectCode(
      () => api.findElements({ graph_id: T, kind: "link", type: "calls", class: "contains" }),
      "INVALID_ARGUMENT",
    );
  });

  it("list_graphs filters by anchor and pages", async () => {
    const graphs = await all((cursor) => api.listGraphs({ anchor_id: APP, limit: 1, cursor }));
    expect(graphs.map((g) => g.id)).toEqual(["functional/demo", T]);
  });

  it("refuses a cursor from another request", async () => {
    const first = await api.listGaps({ graph_id: T, limit: 1 });
    expect(decodeCursor(first.items.next_cursor ?? undefined)).toEqual({ k: `n:${T}:gap`, a: G1 });
    await expectCode(
      () => api.listGaps({ graph_id: T, kind: "link", cursor: first.items.next_cursor ?? undefined }),
      "INVALID_ARGUMENT",
    );
  });
});

describe("element, evidence, history", () => {
  it("get_element summarizes links when asked", async () => {
    onQuery((q) =>
      q.includes("WITH n, r LIMIT $cap")
        ? [
            { rel: "DEPENDS_ON", out: true, graph_id: T, count: 3 },
            { rel: "CONCERNS", out: false, graph_id: "functional/demo", count: 1 },
          ]
        : undefined,
    );
    const e = await api.getElement({ ref: { id: A }, include_links_summary: true });
    expect(e.links_summary).toEqual([
      { class: "depends_on", direction: "out", graph_id: T, count: 3 },
      { class: "concerns", direction: "in", graph_id: "functional/demo", count: 1 },
    ]);
  });

  it("get_element reads a link by id with its endpoints", async () => {
    const e = await api.getElement({ ref: { id: lid("depends_on", 5) } });
    expect(e.kind).toBe("link");
    expect(e.target?.id).toBe(R);
    expect(e.target?.retired).toBe(true);
  });

  it("get_evidence splits supports, contradicts and overruled, with locator and last reaffirmation", async () => {
    resetFakeStore();
    const data = fixture();
    const a = data.nodes.find((n) => n.id === A);
    if (a) a.evidence_ids = ["e-3", "e-1", "e-2"];
    onQuery(fakeDb(data));
    lastReplaceSubmission.mockResolvedValue({
      id: "s-20261013T100000Z-0001",
      applied_at: NOW,
      created_at: NOW,
      tool: "codegraph",
      tool_version: "1.6.2",
      shared_evidence_ids: ["e-1"],
      graph_version_after: 1,
    } as never);
    const r = await api.getEvidence({ ref: { id: A } });
    expect(r.supports.map((e) => e.id)).toEqual(["e-1"]);
    expect(r.contradicts.map((e) => e.id)).toEqual(["e-2"]);
    expect(r.overruled.map((e) => e.id)).toEqual(["e-3"]);
    expect(r.supports[0]?.target).toEqual({ uri: "codegraph://run/1" });
    expect(r.locator).toEqual({ file_path: "a.cpp", start_line: 10, end_line: 20 });
    expect(r.last_reaffirmed).toEqual({
      submission_id: "s-20261013T100000Z-0001",
      at: NOW,
      tool: "codegraph",
      tool_version: "1.6.2",
      evidence_ids: ["e-1"],
    });
    expect(lastReplaceSubmission.mock.calls[0]?.slice(1)).toEqual([T, ["application:demo", "repository:demo"]]);

    const page = await api.getEvidence({ ref: { id: A }, limit: 2 });
    expect([...page.supports, ...page.contradicts, ...page.overruled].map((e) => e.id).sort()).toEqual(["e-1", "e-2"]);
    const rest = await api.getEvidence({ ref: { id: A }, limit: 2, cursor: page.next_cursor ?? undefined });
    expect(rest.overruled.map((e) => e.id)).toEqual(["e-3"]);
    expect(rest.next_cursor).toBeNull();
  });

  it("get_evidence shows the element's verdict of a second agentic pass and the evidence that carried it", async () => {
    resetFakeStore();
    const data = fixture();
    const a = data.nodes.find((n) => n.id === A);
    if (a)
      Object.assign(a, {
        evidence_ids: ["e-1", "e-v"],
        agent_verdict: "unresolvable",
        agent_verdict_note: "the callee is built by reflection",
        agent_verdict_at: NOW,
        agent_verdict_by: "resolve-agent",
      });
    data.evidence.push({
      id: "e-v",
      family: "inference",
      declared_family: "inference",
      polarity: "supports",
      target_kind: "uri",
      target_uri: "kanopai://skill/kanopai-resolve",
      verdict: "unresolvable",
      verdict_note: "the callee is built by reflection",
    });
    onQuery(fakeDb(data));
    const r = await api.getEvidence({ ref: { id: A } });
    expect(r.verdict).toEqual({
      verdict: "unresolvable",
      note: "the callee is built by reflection",
      at: NOW,
      by: "resolve-agent",
    });
    const carried = r.supports.find((e) => e.id === "e-v");
    expect([carried?.verdict, carried?.verdict_note]).toEqual(["unresolvable", "the callee is built by reflection"]);
    expect(r.supports.find((e) => e.id === "e-1")).not.toHaveProperty("verdict");
    expect((await api.getElement({ ref: { id: A } })).attributes).not.toHaveProperty("agent_verdict");
  });

  it("get_evidence names no reaffirmation by a replace that predates the element's creation or revival", async () => {
    resetFakeStore();
    const data = fixture();
    const later = method(nid(0x301), "A::later", { origin_graph_version: 2 });
    const revived = method(nid(0x302), "A::revived");
    data.nodes.push(later, revived);
    data.events.push({
      id: "v-r",
      element_id: revived.id,
      at: "2026-10-14T00:00:00Z",
      kind: "revived",
      submission_id: "s-4",
      principal: "p",
      reason: "upsert",
    });
    onQuery(fakeDb(data));
    lastReplaceSubmission.mockResolvedValue({
      id: "s-20261013T100000Z-0001",
      applied_at: NOW,
      created_at: NOW,
      tool: "codegraph",
      tool_version: "1.6.2",
      shared_evidence_ids: ["e-1"],
      graph_version_after: 1,
    } as never);
    expect((await api.getEvidence({ ref: { id: later.id as string } })).last_reaffirmed).toBeNull();
    expect((await api.getEvidence({ ref: { id: revived.id as string } })).last_reaffirmed).toBeNull();
    // Events other than a revival after the replace (A was updated since) keep the reaffirmation.
    expect((await api.getEvidence({ ref: { id: A } })).last_reaffirmed?.submission_id).toBe("s-20261013T100000Z-0001");
  });

  it("get_history starts with the synthesized creation and pages events oldest first", async () => {
    const p1 = await api.getHistory({ ref: { id: A }, limit: 2 });
    expect(p1.items.map((h) => h.kind)).toEqual(["created", "updated"]);
    expect(p1.items[0]).toMatchObject({
      at: NOW,
      submission_id: "s-20261013T100000Z-0001",
      principal: "codegraph-demo",
    });
    const p2 = await api.getHistory({ ref: { id: A }, limit: 2, cursor: p1.next_cursor ?? undefined });
    expect(p2.items.map((h) => h.kind)).toEqual(["status_changed", "level_changed"]);
    expect(p2.items[0]).toMatchObject({ from_status: "asserted", to_status: "to_confirm" });
    expect(p2.next_cursor).toBeNull();
    const single = await api.getHistory({ ref: { id: A }, limit: 1 });
    expect(single.items.map((h) => h.kind)).toEqual(["created"]);
    const after = await api.getHistory({ ref: { id: A }, limit: 5, cursor: single.next_cursor ?? undefined });
    expect(after.items.map((h) => h.kind)).toEqual(["updated", "status_changed", "level_changed"]);
  });
});

describe("graphs, anchors, neighbourhood, search, notifications, catalog", () => {
  it("get_graph returns the view and the recent submissions through M3's summary", async () => {
    const g = await api.getGraph({ graph_id: T });
    expect(g.counts.nodes).toBe(3);
    expect(g.recent_submissions.map((s) => s.id)).toEqual(["s-20261014T100000Z-0002", "s-20261013T100000Z-0001"]);
    expect(toSubmissionSummary).toHaveBeenCalledTimes(2);
    expect(toSubmissionSummary.mock.calls[0]?.[1]).toBeNull();
    expect(toSubmissionSummary.mock.calls[1]?.[0]).toMatchObject({ diff_json: null, status: "applied" });
  });

  it("find_anchors matches aliases exactly, then fulltext, in graph anchors only", async () => {
    const byAlias = await api.findAnchors({ text: "dmo" });
    expect(byAlias.items.map((a) => a.natural_key)).toEqual([APP]);
    const byText = await api.findAnchors({ text: "Demo", anchor_type: "application" });
    expect(byText.items.map((a) => a.id)).toEqual([APP_ID]);
    const listed = await api.findAnchors({});
    expect(listed.items.every((a) => a.graph_id === "anchors")).toBe(true);
  });

  it("anchor_neighbourhood returns the anchor, scoped graphs, anchored counts and one-hop links", async () => {
    const r = await api.anchorNeighbourhood({ anchor_id: APP });
    expect(r.anchor.id).toBe(APP_ID);
    expect(r.graphs_in_scope.map((g) => g.id)).toEqual(["functional/demo", T]);
    expect(r.anchored).toEqual([{ graph_id: "functional/demo", type: "rule", count: 1 }]);
    expect(r.links.items).toHaveLength(1);
    expect(r.links.items[0]).toMatchObject({ direction: "in", other_end: { id: F1, label: "Rule one" } });
    expect(r.links.items[0]?.link.target?.id).toBe(APP_ID);
    expect(r.applying_graphs).toEqual(["functional/demo"]);
  });

  it("search_existing lists nodes anchored on the anchor or in a graph scoped on it", async () => {
    const r = await api.searchExisting({ anchor_id: APP, type: "rule" });
    expect(r.items).toEqual([
      {
        id: F1,
        graph_id: "functional/demo",
        type: "rule",
        natural_key: "rule:r1",
        label: "Rule one",
        status: "to_confirm",
      },
    ]);
    const text = await api.searchExisting({ anchor_id: APP, text: "rule" });
    expect(text.items.map((i) => i.id)).toEqual([F1]);
    // The fulltext index returns only the hits of the anchor's partitions, never the whole hub's.
    const fulltext = calls.filter((c) => c.query.includes("db.index.fulltext.queryNodes"));
    expect(fulltext.at(-1)?.query).toContain("'node_scoped_search'");
    expect(fulltext.at(-1)?.params.q).toBe(
      '(label:(rule rule*) OR natural_key:(rule rule*)) AND (anchor_ref:"application:demo" OR graph_id:"functional/demo" OR graph_id:"technical/demo")',
    );
  });

  it("find_anchors searches the fulltext index of anchors only", async () => {
    await api.findAnchors({ text: "demo" });
    const fulltext = calls.filter((c) => c.query.includes("db.index.fulltext.queryNodes"));
    expect(fulltext.map((c) => /queryNodes\('(\w+)'/.exec(c.query)?.[1])).toEqual(["anchor_search"]);
  });

  it("list_notifications reads the caller's, its team's and its roles' inboxes, newest first", async () => {
    const p1 = await api.listNotifications({ limit: 2 }, caller);
    expect(p1.items.map((n) => n.id)).toEqual(["v-n3", "v-n2"]);
    const p2 = await api.listNotifications({ limit: 2, cursor: p1.next_cursor ?? undefined }, caller);
    expect(p2.items.map((n) => n.id)).toEqual(["v-n1"]);
    expect(p2.items[0]).toMatchObject({ topic: "applied", audience: "team-demo", graph_id: T, message: "applied" });
    const since = await api.listNotifications({ since: "2026-10-13T02:30:00Z" }, caller);
    expect(since.items.map((n) => n.id)).toEqual(["v-n3"]);
  });

  it("get_completeness runs the constraint queries of M2 on the live graph", async () => {
    let counted = 0;
    let sample = [{ key: "m1" }, { key: "m2" }];
    onQuery((q) => {
      if (q.startsWith("// count")) {
        counted++;
        return [{ violations: 57 }];
      }
      return q.startsWith("// sample") ? sample : undefined;
    });
    const r = await api.completeness({ graph_id: T });
    expect(r.results).toEqual([
      {
        constraint: "symbols_are_contained",
        kind: "node_has_link_of_class",
        description: "Every symbol is contained.",
        violations: 2,
        violations_before: null,
        sample: ["m1", "m2"],
      },
    ]);
    // A sample shorter than its limit is every violation: the whole constraint is not evaluated a second time.
    expect(counted).toBe(0);
    expect(completenessCypher).toHaveBeenCalledWith(expect.objectContaining({ id: "symbols_are_contained" }), T, 21);
    sample = Array.from({ length: 21 }, (_, i) => ({ key: `m${String(i).padStart(2, "0")}` }));
    const more = await api.completeness({ graph_id: T });
    expect(counted).toBe(1);
    expect(more.results[0]).toMatchObject({ violations: 57, sample: sample.slice(0, 20).map((x) => x.key) });
  });

  it("get_catalog and get_ontology serve the loaded catalog", () => {
    const c = api.catalog();
    expect(c.ontologies.map((o) => o.ref)).toEqual(["anchors@1.0.0", "technical@1.0.0"]);
    expect(c.ontologies[1]?.link_types).toContainEqual({
      name: "calls",
      class: "depends_on",
      description: "calls description",
    });
    expect(c.relation_classes).toHaveLength(10);
    expect(c.ontologies.map((o) => o.audience)).toEqual([[], ["technical"]]);
    expect(c.audiences).toEqual(["business", "technical", "governance"]);
    expect(api.ontology({ name: "technical" })).toEqual({
      ref: "technical@1.0.0",
      sha256: "sha-technical",
      status: "published",
      audience: ["technical"],
      document: { ontology: "technical" },
    });
    expect(api.ontology({ name: "technical", format: "yaml" }).yaml).toBe("ontology: technical\n");
  });
});

describe("language (KANOPAI_LANGUAGE) of the explanation", () => {
  const fr = createReadApi({ store: fakeStore, catalog: fakeCatalog, audiences: {}, language: "fr" });
  const withCase = () =>
    explain.mockImplementation((i) => ({
      level_basis: i.support_family,
      caps: [],
      case: "asserted" as const,
      status_rule: "asserted",
      next_step: "Human confirmation (a workshop or an arbitration) would raise this element to confirmed.",
    }));
  const FRENCH = "Une confirmation humaine (un atelier ou un arbitrage) ferait passer cet élément à confirmed.";

  it("renders the next step of get_element, find_elements and traverse in the hub's language, English by default", async () => {
    withCase();
    try {
      expect((await fr.getElement({ ref: { id: A } })).explanation.next_step).toBe(FRENCH);
      const found = await fr.findElements({ graph_id: T });
      expect(found.items.length).toBeGreaterThan(0);
      expect(found.items.every((e) => e.explanation.next_step === FRENCH)).toBe(true);
      const walked = await fr.traverse({ start: { id: A }, classes: ["depends_on"], direction: "out", depth: 1 });
      const all = [walked.start, ...walked.nodes, ...walked.links];
      expect(all.every((e) => e.explanation.next_step === FRENCH)).toBe(true);

      const en = (await api.getElement({ ref: { id: A } })).explanation;
      expect(en.next_step).toMatch(/^Human confirmation/);
      expect(en.case).toBe("asserted");
    } finally {
      explain.mockReset();
    }
  });
});

// DECISIONS 25.10 (FRONTEND-ROUND4-BRIEF decision 6a): the sentences name the realising element by its label and its
// graph's readable name, never by its key, which stays in explanation.realized_by.
describe("the realising element named in the explanation (DECISIONS 25.10)", () => {
  const fr = createReadApi({ store: fakeStore, catalog: fakeCatalog, audiences: {}, language: "fr" });
  const SCREENS = "web_ui/demo";
  const BY = `${SCREENS}::template:order-entry`;
  const realised = () =>
    explain.mockImplementation((i) => {
      const by = (i as { realized_by?: string | null }).realized_by ?? null;
      return {
        level_basis: by ? ("realized_unverified" as const) : i.support_family,
        caps: [],
        ...(by
          ? { realized_by: by, realized_link_level: "hypothesis" as const, case: "realized_unverified" as const }
          : {}),
        status_rule: by ? `asserted: realized by ${by} through a hypothesis link (to verify)` : "fake",
        next_step: null,
      };
    });
  function withRealiser(name: string | undefined, realiser = true): void {
    const data = fixture();
    data.graphs.push(graphProps({ id: SCREENS, name: SCREENS, ontology: "web_ui", scope: [APP] }));
    const anchor = data.nodes.find((n) => n.id === APP_ID) as Record<string, unknown>;
    if (name) anchor.name = name;
    if (realiser)
      data.nodes.push(
        nodeProps({
          id: nodeId(SCREENS, "template:order-entry"),
          graph_id: SCREENS,
          ontology: "web_ui",
          type: "template",
          natural_key: "template:order-entry",
          label: "Order entry",
        }),
      );
    Object.assign(data.nodes.find((n) => n.id === A) as object, { realized_by: BY });
    resetFakeStore();
    onQuery(fakeDb(data));
  }

  it("names the realiser by its label and its graph's readable name in both languages, the key kept for clients", async () => {
    realised();
    try {
      withRealiser("Demo");
      const french = (await fr.getElement({ ref: { id: A } })).explanation;
      expect(french.status_rule).toBe(
        "asserted : réalisé par « Order entry » dans les écrans de Demo, par un lien hypothesis (à vérifier)",
      );
      expect(french.next_step).toMatch(
        /^Un élément du code, « Order entry » dans les écrans de Demo, réalise cet élément/,
      );
      expect(french.realized_by).toBe(BY);
      const english = (await api.getElement({ ref: { id: A } })).explanation;
      expect(english.status_rule).toBe(
        'asserted: realized by "Order entry" in the screens of Demo through a hypothesis link (to verify)',
      );
      expect(english.next_step).toMatch(/^An element of the code, "Order entry" in the screens of Demo, realises/);
      // never the key inside a sentence, in every view that returns the element
      const found = (await fr.findElements({ graph_id: T })).items.find((e) => e.id === A);
      const walked = await fr.traverse({ start: { id: A }, classes: ["depends_on"], direction: "out", depth: 1 });
      const gaps = await fr.listGaps({ graph_id: T, statuses: ["asserted"] });
      for (const e of [found, walked.start, gaps.items.items.find((x) => x.id === A)]) {
        expect(e?.explanation.status_rule).toContain("« Order entry » dans les écrans de Demo");
        expect(`${e?.explanation.status_rule} ${e?.explanation.next_step}`).not.toContain(BY);
        expect(e?.explanation.realized_by).toBe(BY);
      }
      // one read of the realisers for the page, by id
      const reads = calls.filter(
        (c) =>
          c.query.includes("WHERE n.id IN $ids") &&
          (c.params.ids as string[]).includes(nodeId(SCREENS, "template:order-entry")),
      );
      expect(reads.length).toBeGreaterThan(0);
    } finally {
      explain.mockReset();
    }
  });

  it("names the graph by its id in quotes when the anchors give no name, and keeps the key when the realiser cannot be read", async () => {
    realised();
    try {
      withRealiser(undefined);
      expect((await fr.getElement({ ref: { id: A } })).explanation.status_rule).toBe(
        `asserted : réalisé par « Order entry » dans « ${SCREENS} », par un lien hypothesis (à vérifier)`,
      );
      withRealiser("Demo", false);
      expect((await fr.getElement({ ref: { id: A } })).explanation.status_rule).toBe(
        `asserted : réalisé par ${BY}, par un lien hypothesis (à vérifier)`,
      );
    } finally {
      explain.mockReset();
    }
  });
});

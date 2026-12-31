import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RelationClass } from "../../src/contract/index.ts";
import {
  contradictsFacts,
  countForeignLinks,
  findEvidenceTargeting,
  findProbableDuplicates,
  fragileFacts,
  getGraph,
  getGraphs,
  graphsScopedOn,
  graphsWithScope,
  type LinkRow,
  loadEvidenceFacts,
  lookupElements,
  lookupNodeBriefs,
  type Store,
  streamForeignLinks,
  streamScopeIds,
  writeEvidence,
  writeLinks,
  writeNodes,
  writeTx,
} from "../../src/store/index.ts";
import { toNeo4jProps } from "../../src/store/plain.ts";
import { graphProps } from "../../src/store/records.ts";
import { resetDb, testStore } from "../neo4j/harness.ts";
import { AT, linkRow, nodeRow, sampleGraph } from "./fixtures.ts";

const T = "technical/demo";
const F = "functional/demo";
const X = "reconcile/demo";

const app = nodeRow(
  "anchors",
  "application:demo",
  { type: "application", ontology: "anchors", label: "Demo App", label_key: "demo app", anchor_type: "application" },
  true,
);
const repo = nodeRow(
  "anchors",
  "repository:demo",
  { type: "repository", ontology: "anchors", anchor_type: "repository" },
  true,
);
const A = nodeRow(T, "A::f");
const B = nodeRow(T, "B::g");
const C = nodeRow(T, "C::gone", { retired: true, retired_in_submission: "s-2", retired_at: AT });
const D = nodeRow(T, "D::h");
const fx = { type: "rule", ontology: "fixture_functional" };
const R1 = nodeRow(F, "R1", {
  ...fx,
  anchor_ref: "application:demo",
  label: "Pricing rule",
  label_key: "pricing rule",
});
const R2 = nodeRow(F, "R2", { ...fx, anchor_ref: "application:other" });
const R3 = nodeRow(F, "R3", fx);

const tAB = linkRow(T, "depends_on", A, B);
const tAD = linkRow(T, "contains", A, D, { link_type: "contains" });
const tAC = linkRow(T, "depends_on", A, C, { retired: true });
const fBR1 = linkRow(F, "implements", { id: B.id, graph_id: T }, R1, {
  link_type: "implements_rule",
  partial_floor: true,
});
const fAR2 = linkRow(F, "implements", { id: A.id, graph_id: T }, R2, {
  link_type: "implements_rule",
  link_state: "derived",
  source_state: "derived",
});
const fR1R3 = linkRow(F, "contradicts", R1, R3, { link_type: "contradicts_rule", overruled: false });
const fR2R3 = linkRow(F, "contradicts", R2, R3, { link_type: "contradicts_rule", overruled: true });
const fR3C = linkRow(F, "concerns", R3, { id: C.id, graph_id: T }, { link_type: "concerns_symbol", retired: true });
const xAB = linkRow(X, "same_as", { id: A.id, graph_id: T }, { id: B.id, graph_id: T }, { link_type: "same_symbol" });

const links: [RelationClass, LinkRow][] = [
  ["depends_on", tAB],
  ["contains", tAD],
  ["depends_on", tAC],
  ["implements", fBR1],
  ["implements", fAR2],
  ["contradicts", fR1R3],
  ["contradicts", fR2R3],
  ["concerns", fR3C],
  ["same_as", xAB],
];

function evidence(id: string, over: Record<string, unknown>) {
  return {
    id,
    props: {
      graph_id: F,
      family: "inference",
      declared_family: "code",
      polarity: "supports",
      target_kind: "element",
      resolution: "resolved",
      shared: false,
      submission_id: "s-3",
      principal: "agent",
      team: "platform",
      created_at: AT,
      ...over,
    },
  };
}

let s: Store;

beforeAll(async () => {
  s = await testStore();
  await resetDb(s);
  await writeTx(s, async (tx) => {
    await writeNodes(tx, [app, repo, A, B, C, D, R1, R2, R3]);
    for (const [cls, l] of links) await writeLinks(tx, cls, [l]);
    await writeEvidence(tx, [
      evidence("e-1", { target_element_id: B.id, holder_id: R1.id, holder_kind: "node" }),
      evidence("e-2", { target_element_id: B.id, holder_id: fBR1.id, holder_kind: "link", graph_id: "not-the-holder" }),
      evidence("e-3", { target_kind: "uri", target_uri: "codegraph://run/1", shared: true, family: "tool" }),
      evidence("e-4", { target_element_id: D.id, holder_id: R3.id, holder_kind: "node", family: "code" }),
      evidence("e-5", { polarity: "contradicts", overruled_by: "e-6", target_kind: "uri", target_uri: "doc://x" }),
    ]);
    for (const g of [
      sampleGraph({ id: T, name: T, scope: ["application:demo", "repository:demo"] }),
      sampleGraph({ id: F, name: F, ontology: "fixture_functional", scope: ["application:demo"], coverage: "partial" }),
      sampleGraph({ id: X, name: X, ontology: "reconcile", scope: ["application:demo"] }),
      sampleGraph({ id: "anchors", name: "anchors", ontology: "anchors", scope: [], perimeter: null }),
    ]) {
      await tx.run("CREATE (g:Graph) SET g = $p", { p: toNeo4jProps(graphProps(g)) });
    }
  });
});

afterAll(async () => {
  await s.close();
});

async function collect<T>(it: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const x of it) out.push(x);
  return out;
}

describe("lookupElements", () => {
  it("returns nodes and links of several classes in one call, retired included", async () => {
    const m = await lookupElements(s, [
      A.id,
      C.id,
      tAB.id,
      fBR1.id,
      fR1R3.id,
      tAC.id,
      "n-000000000000000000000000",
      "e-1",
      A.id,
    ]);
    expect([...m.keys()].sort()).toEqual([A.id, C.id, tAB.id, fBR1.id, fR1R3.id, tAC.id].sort());
    expect(m.get(A.id)).toMatchObject({ kind: "node", class: null, source_id: null, target_id: null });
    expect(m.get(A.id)?.props).toMatchObject({ natural_key: "A::f", graph_id: T, retired: false });
    expect(m.get(C.id)?.props.retired).toBe(true);
    expect(m.get(fBR1.id)).toMatchObject({ kind: "link", class: "implements", source_id: B.id, target_id: R1.id });
    expect(m.get(fR1R3.id)?.class).toBe("contradicts");
    expect(m.get(tAC.id)?.props.retired).toBe(true);
  });

  it("returns an empty map for no ids", async () => {
    expect((await lookupElements(s, [])).size).toBe(0);
  });
});

describe("lookupNodeBriefs", () => {
  it("briefs nodes only", async () => {
    const m = await lookupNodeBriefs(s, [A.id, app.id, C.id, tAB.id]);
    expect(m.get(app.id)).toEqual({
      id: app.id,
      graph_id: "anchors",
      ontology: "anchors",
      type: "application",
      natural_key: "application:demo",
      retired: false,
      status: "asserted",
      anchor_type: "application",
      origin_principal: "codegraph-pilot",
    });
    expect(m.get(A.id)?.anchor_type).toBe(null);
    expect(m.get(C.id)?.retired).toBe(true);
    expect(m.has(tAB.id)).toBe(false);
  });
});

describe("streamScopeIds", () => {
  it("streams every active element of the graph for replace_scope graph", async () => {
    const items = await collect(streamScopeIds(s, T, "graph", ["application:demo", "repository:demo"]));
    expect(items.map((i) => i.id).sort()).toEqual([A.id, B.id, D.id, tAB.id, tAD.id].sort());
    expect(items.find((i) => i.id === tAB.id)).toEqual({
      id: tAB.id,
      kind: "link",
      natural_key: tAB.key,
      type: "calls",
      origin_principal: "codegraph-pilot",
    });
    expect(items.find((i) => i.id === A.id)).toMatchObject({ kind: "node", type: "method", natural_key: "A::f" });
  });

  it("applies the anchor rules of section 5.1 to nodes and links", async () => {
    const demo = await collect(streamScopeIds(s, F, ["application:demo"], ["application:demo"]));
    expect(demo.map((i) => i.id).sort()).toEqual([R1.id, R3.id, fBR1.id, fR1R3.id].sort());
    const other = await collect(streamScopeIds(s, F, ["application:other"], ["application:demo"]));
    expect(other.map((i) => i.id).sort()).toEqual([R2.id, fAR2.id, fR2R3.id].sort());
    // a link with no endpoint in its own graph follows the graph scope
    expect((await collect(streamScopeIds(s, X, ["application:demo"], ["application:demo"]))).map((i) => i.id)).toEqual([
      xAB.id,
    ]);
    expect(await collect(streamScopeIds(s, X, ["application:x"], ["application:demo"]))).toEqual([]);
  });
});

describe("foreign links", () => {
  it("countForeignLinks counts active links of other graphs only, once each", async () => {
    expect(await countForeignLinks(s, T)).toBe(3);
    expect(await countForeignLinks(s, F)).toBe(0);
    expect(await countForeignLinks(s, "anchors")).toBe(0);
  });

  it("streamForeignLinks ignores intra-graph and retired links and says which end lies in the graph", async () => {
    const items = await collect(streamForeignLinks(s, T));
    const byId = new Map(items.map((i) => [i.id, i]));
    expect([...byId.keys()].sort()).toEqual([fBR1.id, fAR2.id, xAB.id].sort());
    expect(byId.get(fBR1.id)).toMatchObject({
      class: "implements",
      graph_id: F,
      link_type: "implements_rule",
      source_id: B.id,
      target_id: R1.id,
      end_in_graph: "source",
    });
    expect(byId.get(xAB.id)?.end_in_graph).toBe("both");
    expect(byId.get(fAR2.id)?.props.link_state).toBe("derived");
    expect(await collect(streamForeignLinks(s, F))).toEqual([]);
  });
});

describe("evidence", () => {
  it("findEvidenceTargeting finds element-targeted evidence and the holder's graph, node or link", async () => {
    const rows = await findEvidenceTargeting(s, [B.id, D.id, "n-none"]);
    expect(rows).toEqual([
      {
        evidence_id: "e-1",
        target_element_id: B.id,
        holder_id: R1.id,
        holder_graph_id: F,
        declared_family: "code",
        family: "inference",
        resolution: "resolved",
      },
      {
        evidence_id: "e-2",
        target_element_id: B.id,
        holder_id: fBR1.id,
        holder_graph_id: F,
        declared_family: "code",
        family: "inference",
        resolution: "resolved",
      },
      {
        evidence_id: "e-4",
        target_element_id: D.id,
        holder_id: R3.id,
        holder_graph_id: F,
        declared_family: "code",
        family: "code",
        resolution: "resolved",
      },
    ]);
  });

  it("loadEvidenceFacts returns family, polarity and overruled", async () => {
    const m = await loadEvidenceFacts(s, ["e-1", "e-3", "e-5", "e-none"]);
    expect(Object.fromEntries(m)).toEqual({
      "e-1": { family: "inference", polarity: "supports", overruled: false },
      "e-3": { family: "tool", polarity: "supports", overruled: false },
      "e-5": { family: "inference", polarity: "contradicts", overruled: true },
    });
  });
});

describe("findProbableDuplicates", () => {
  const probe = {
    id: "n-new",
    key: "application:demo-app",
    type: "application",
    ontology: "anchors",
    label: "Demo  App",
    label_keys: ["demo app"],
    anchor_ref: null,
    scope_graphs: ["anchors"],
  };

  it("matches the normalized label of an active node of the same type and ontology", async () => {
    expect(await findProbableDuplicates(s, [probe])).toEqual([
      {
        key: "application:demo-app",
        type: "application",
        label: "Demo  App",
        existing_id: app.id,
        existing_graph_id: "anchors",
        existing_key: "application:demo",
        existing_label: "Demo App",
      },
    ]);
  });

  it("ignores other types, other graphs, other anchors and the node itself", async () => {
    expect(await findProbableDuplicates(s, [{ ...probe, type: "repository" }])).toEqual([]);
    expect(await findProbableDuplicates(s, [{ ...probe, scope_graphs: ["governance"] }])).toEqual([]);
    expect(await findProbableDuplicates(s, [{ ...probe, id: app.id }])).toEqual([]);
    const rule = {
      id: "n-new-rule",
      key: "R9",
      type: "rule",
      ontology: "fixture_functional",
      label: "pricing rule",
      label_keys: ["pricing rule"],
      scope_graphs: [F],
    };
    expect(await findProbableDuplicates(s, [{ ...rule, anchor_ref: "application:other" }])).toEqual([]);
    expect(
      (await findProbableDuplicates(s, [{ ...rule, anchor_ref: "application:demo" }])).map((d) => d.existing_id),
    ).toEqual([R1.id]);
    expect((await findProbableDuplicates(s, [{ ...rule, anchor_ref: null, scope_graphs: [] }])).length).toBe(1);
  });
});

describe("fragileFacts and contradictsFacts", () => {
  it("fragileFacts lists the own-graph links that are not intact or carry partial_floor", async () => {
    const m = await fragileFacts(s, [A.id, B.id, R1.id, R2.id, "n-none"]);
    expect(m.get(A.id)).toEqual([]);
    expect(m.get(B.id)).toEqual([]);
    expect(m.get(R1.id)).toEqual([{ id: fBR1.id, link_state: "intact", partial_floor: true }]);
    expect(m.get(R2.id)).toEqual([{ id: fAR2.id, link_state: "derived", partial_floor: false }]);
    expect(m.get("n-none")).toEqual([]);
  });

  it("contradictsFacts says whether a node is an endpoint of an active non-overruled contradicts link", async () => {
    const m = await contradictsFacts(s, [R1.id, R2.id, R3.id, A.id]);
    expect(Object.fromEntries(m)).toEqual({ [R1.id]: true, [R2.id]: false, [R3.id]: true, [A.id]: false });
  });
});

describe("graphs", () => {
  it("graphsScopedOn and graphsWithScope", async () => {
    expect(await graphsScopedOn(s, "application:demo")).toEqual([F, X, T].sort());
    expect(await graphsScopedOn(s, "application:none")).toEqual([]);
    expect(await graphsWithScope(s, "technical", ["repository:demo", "application:demo"])).toEqual([T]);
    expect(await graphsWithScope(s, "technical", ["application:demo"])).toEqual([]);
    expect(await graphsWithScope(s, "anchors", [])).toEqual(["anchors"]);
  });

  it("getGraph and getGraphs return records", async () => {
    expect(await getGraph(s, T)).toEqual(
      sampleGraph({ id: T, name: T, scope: ["application:demo", "repository:demo"] }),
    );
    expect(await getGraph(s, "none")).toBe(null);
    const m = await getGraphs(s, [T, F, "none"]);
    expect([...m.keys()].sort()).toEqual([F, T]);
    expect(m.get(F)?.coverage).toBe("partial");
  });
});

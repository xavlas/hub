import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  applyBatch,
  finishApply,
  getGraph,
  getSubmission,
  hubSeq,
  lookupElements,
  recountGraph,
  retireLinks,
  retireNodes,
  runRead,
  type Store,
  saveSubmission,
  setLinkProps,
  setNodeProps,
  startApply,
  updateEvidence,
  writeEvents,
  writeEvidence,
  writeLinks,
  writeNodes,
  writeTx,
} from "../../src/store/index.ts";
import { resetDb, testStore } from "../neo4j/harness.ts";
import { AT, fullSubmission, linkRow, minimalSubmission, nodeRow, sampleGraph } from "./fixtures.ts";

let s: Store;
const G = "technical/demo";

beforeAll(async () => {
  s = await testStore();
});
beforeEach(async () => {
  await resetDb(s);
});
afterAll(async () => {
  await s.close();
});

async function count(query: string, params: Record<string, unknown> = {}): Promise<number> {
  const rows = await runRead(s, "kernel", query, params);
  return rows[0]?.n as number;
}

async function snapshot(): Promise<unknown[]> {
  const nodes = await runRead(s, "kernel", "MATCH (n) RETURN labels(n) AS l, properties(n) AS p ORDER BY n.id");
  const rels = await runRead(s, "kernel", "MATCH ()-[r]->() RETURN type(r) AS t, properties(r) AS p ORDER BY r.id");
  return [nodes, rels];
}

describe("writeNodes and writeLinks", () => {
  it("are idempotent on replay", async () => {
    const a = nodeRow(G, "A::f", { start_line: 10 });
    const b = nodeRow(G, "B::g");
    const l = linkRow(G, "depends_on", a, b, { weight: 0.5 });
    const c = linkRow(G, "contains", b, a);
    const write = () =>
      writeTx(s, async (tx) => {
        await writeNodes(tx, [a, b]);
        await writeLinks(tx, "depends_on", [l]);
        await writeLinks(tx, "contains", [c]);
      });
    await write();
    const before = await snapshot();
    await write();
    expect(await snapshot()).toEqual(before);
    expect(await count("MATCH (n:Node) RETURN count(n) AS n")).toBe(2);
    expect(await count("MATCH ()-[r]->() RETURN count(r) AS n")).toBe(2);
    const stored = await lookupElements(s, [a.id, l.id]);
    expect(stored.get(a.id)?.props.start_line).toBe(10);
    expect(stored.get(l.id)?.props.weight).toBe(0.5);
    // integers are stored as integers, not floats
    const types = await runRead(s, "kernel", "MATCH (n:Node {id: $id}) RETURN valueType(n.start_line) AS t", {
      id: a.id,
    });
    expect(types).toEqual([{ t: "INTEGER NOT NULL" }]);
  });

  it("replace the whole property map: dropped attributes disappear", async () => {
    const a = nodeRow(G, "A::f", { docstring: "old", start_line: 10 });
    const b = nodeRow(G, "B::g");
    const l = linkRow(G, "depends_on", a, b, { line: 3 });
    await writeTx(s, async (tx) => {
      await writeNodes(tx, [a, b]);
      await writeLinks(tx, "depends_on", [l]);
    });
    const { docstring: _d, ...aProps } = a.props;
    const { line: _l, ...lProps } = l.props;
    await writeTx(s, async (tx) => {
      await writeNodes(tx, [{ ...a, props: { ...aProps, start_line: 12 } }]);
      await writeLinks(tx, "depends_on", [{ ...l, props: lProps }]);
    });
    const stored = await lookupElements(s, [a.id, l.id]);
    expect(stored.get(a.id)?.props).not.toHaveProperty("docstring");
    expect(stored.get(a.id)?.props.start_line).toBe(12);
    expect(stored.get(l.id)?.props).not.toHaveProperty("line");
    expect(stored.get(a.id)?.props.id).toBe(a.id);
  });

  it("write retired = false explicitly and the Anchor label for anchors", async () => {
    const { retired: _r, ...props } = nodeRow("anchors", "application:demo").props;
    const anchor = {
      ...nodeRow("anchors", "application:demo"),
      anchor: true,
      props: { ...props, type: "application" },
    };
    const a = nodeRow(G, "A::f");
    const { retired: _lr, ...lp } = linkRow(G, "depends_on", a, anchor).props;
    const l = { ...linkRow(G, "depends_on", a, anchor), props: lp };
    await writeTx(s, async (tx) => {
      await writeNodes(tx, [anchor, a]);
      await writeLinks(tx, "depends_on", [l]);
    });
    const rows = await runRead(
      s,
      "kernel",
      "MATCH (n:Node) RETURN n.id AS id, n.retired AS retired, n:Anchor AS anchor ORDER BY id",
    );
    expect(rows).toEqual(
      [
        { id: anchor.id, retired: false, anchor: true },
        { id: a.id, retired: false, anchor: false },
      ].sort((x, y) => (x.id < y.id ? -1 : 1)),
    );
    expect(await count("MATCH ()-[r:DEPENDS_ON {retired: false}]->() RETURN count(r) AS n")).toBe(1);
  });

  it("refuse a link whose endpoint does not exist, and the transaction writes nothing", async () => {
    const a = nodeRow(G, "A::f");
    const ghost = nodeRow(G, "ghost");
    await expect(
      writeTx(s, async (tx) => {
        await writeNodes(tx, [a]);
        await writeLinks(tx, "depends_on", [linkRow(G, "depends_on", a, ghost)]);
      }),
    ).rejects.toThrow(new RegExp(`missing endpoint .*${ghost.id}`));
    expect(await count("MATCH (n:Node) RETURN count(n) AS n")).toBe(0);
  });

  it("refuse more than LIMITS.writeBatch rows in one call", async () => {
    const rows = Array.from({ length: 2001 }, (_, i) => nodeRow(G, `k${i}`));
    await expect(writeTx(s, (tx) => writeNodes(tx, rows))).rejects.toThrow(
      /2001 rows .* at most LIMITS.writeBatch \(2000\)/,
    );
  });
});

describe("retire", () => {
  it("tombstones nodes and links; retired elements keep their relationships", async () => {
    const a = nodeRow(G, "A::f");
    const b = nodeRow(G, "B::g");
    const f = nodeRow("functional/demo", "R1", { type: "rule", ontology: "fixture_functional" });
    const own = linkRow(G, "depends_on", a, b);
    const foreign = linkRow("functional/demo", "implements", { id: b.id, graph_id: G }, f);
    await writeTx(s, async (tx) => {
      await writeNodes(tx, [a, b, f]);
      await writeLinks(tx, "depends_on", [own]);
      await writeLinks(tx, "implements", [foreign]);
    });
    await writeTx(s, async (tx) => {
      await retireNodes(tx, [b.id], "s-2", AT);
      await retireLinks(tx, "depends_on", [own.id], "s-2", AT);
    });
    const stored = await lookupElements(s, [b.id, own.id, foreign.id]);
    expect(stored.get(b.id)?.props).toMatchObject({ retired: true, retired_in_submission: "s-2", retired_at: AT });
    expect(stored.get(own.id)?.props).toMatchObject({ retired: true, retired_in_submission: "s-2" });
    expect(stored.get(foreign.id)?.props.retired).toBe(false);
    expect(stored.get(foreign.id)?.source_id).toBe(b.id);
    expect(await count("MATCH (n:Node {id: $id})-[r]-() RETURN count(r) AS n", { id: b.id })).toBe(2);
    expect(await count("MATCH (n) RETURN count(n) AS n")).toBe(4); // three nodes and the hub: nothing deleted
  });
});

describe("post updates", () => {
  it("setNodeProps and setLinkProps merge, null removes, the id never changes", async () => {
    const a = nodeRow(G, "A::f", { fragile: false });
    const b = nodeRow(G, "B::g");
    const l = linkRow(G, "depends_on", a, b);
    await writeTx(s, async (tx) => {
      await writeNodes(tx, [a, b]);
      await writeLinks(tx, "depends_on", [l]);
    });
    await writeTx(s, async (tx) => {
      await setNodeProps(tx, [{ id: a.id, set: { status: "to_confirm", fragile: true, label: null, id: "n-hijack" } }]);
      await setLinkProps(tx, "depends_on", [
        { id: l.id, set: { link_state: "derived", target_state: "derived", target_derived_to: b.id } },
      ]);
    });
    const stored = await lookupElements(s, [a.id, l.id]);
    expect(stored.get(a.id)?.props).toMatchObject({
      id: a.id,
      status: "to_confirm",
      fragile: true,
      natural_key: "A::f",
    });
    expect(stored.get(a.id)?.props).not.toHaveProperty("label");
    expect(stored.get(l.id)?.props).toMatchObject({
      link_state: "derived",
      target_derived_to: b.id,
      source_state: "intact",
    });
  });

  it("writeEvidence creates once; updateEvidence changes family, resolution and overruled_by only when given", async () => {
    const props = {
      graph_id: G,
      family: "code",
      declared_family: "code",
      polarity: "supports",
      target_kind: "element",
      target_ref: '{"element":{"key":"A::f"}}',
      target_element_id: "n-x",
      resolution: "resolved",
      overrules: [],
      shared: false,
      holder_id: "n-holder",
      holder_kind: "node",
      submission_id: "s-1",
      principal: "agent",
      team: "platform",
      created_at: AT,
    };
    await writeTx(s, (tx) => writeEvidence(tx, [{ id: "e-1", props }]));
    await writeTx(s, (tx) => writeEvidence(tx, [{ id: "e-1", props: { ...props, note: "replayed", family: "tool" } }]));
    let e = (await runRead(s, "kernel", "MATCH (e:Evidence {id: 'e-1'}) RETURN properties(e) AS p"))[0]?.p;
    expect(e).toMatchObject({ id: "e-1", family: "code" });
    expect(e).not.toHaveProperty("note");

    await writeTx(s, (tx) => updateEvidence(tx, [{ id: "e-1", family: "inference", resolution: "unresolved" }]));
    await writeTx(s, (tx) =>
      updateEvidence(tx, [{ id: "e-1", family: "inference", resolution: "unresolved", overruled_by: "e-2" }]),
    );
    await writeTx(s, (tx) => updateEvidence(tx, [{ id: "e-1", family: "code", resolution: "resolved" }]));
    e = (await runRead(s, "kernel", "MATCH (e:Evidence {id: 'e-1'}) RETURN properties(e) AS p"))[0]?.p;
    expect(e).toMatchObject({ family: "code", resolution: "resolved", overruled_by: "e-2", declared_family: "code" });
    await writeTx(s, (tx) =>
      updateEvidence(tx, [{ id: "e-1", family: "code", resolution: "resolved", overruled_by: null }]),
    );
    e = (await runRead(s, "kernel", "MATCH (e:Evidence {id: 'e-1'}) RETURN properties(e) AS p"))[0]?.p;
    expect(e).not.toHaveProperty("overruled_by");
  });

  it("writeEvents is idempotent on deterministic ids", async () => {
    const ev = {
      id: "v-1",
      props: { element_id: "n-1", element_kind: "node", graph_id: G, submission_id: "s-2", at: AT, kind: "retired" },
    };
    await writeTx(s, (tx) => writeEvents(tx, [ev]));
    await writeTx(s, (tx) => writeEvents(tx, [ev, { ...ev, id: "v-2" }]));
    expect(await count("MATCH (e:Event) RETURN count(e) AS n")).toBe(2);
  });
});

describe("applyBatch", () => {
  it("records apply_step and apply_offset in the same transaction as the write", async () => {
    await saveSubmission(s, minimalSubmission({ id: "s-a", status: "applying" }));
    const a = nodeRow(G, "A::f");
    await applyBatch(s, { submissionId: "s-a", step: "nodes", offset: 2000 }, (tx) => writeNodes(tx, [a]));
    expect(await getSubmission(s, "s-a")).toMatchObject({ apply_step: "nodes", apply_offset: 2000 });
    expect(await count("MATCH (n:Node) RETURN count(n) AS n")).toBe(1);
  });

  it("leaves both the write and the progress unchanged when the write throws", async () => {
    await saveSubmission(s, minimalSubmission({ id: "s-a", status: "applying", apply_step: "nodes", apply_offset: 0 }));
    const a = nodeRow(G, "A::f");
    await expect(
      applyBatch(s, { submissionId: "s-a", step: "links-depends_on", offset: 4000 }, async (tx) => {
        await writeNodes(tx, [a]);
        throw new Error("crash in the middle of a batch");
      }),
    ).rejects.toThrow(/crash in the middle/);
    expect(await getSubmission(s, "s-a")).toMatchObject({ apply_step: "nodes", apply_offset: 0 });
    expect(await count("MATCH (n:Node) RETURN count(n) AS n")).toBe(0);
  });

  it("refuses a missing submission and rolls the write back", async () => {
    await expect(
      applyBatch(s, { submissionId: "s-none", step: "nodes", offset: 1 }, (tx) => writeNodes(tx, [nodeRow(G, "x")])),
    ).rejects.toThrow(/submission s-none does not exist/);
    expect(await count("MATCH (n:Node) RETURN count(n) AS n")).toBe(0);
  });
});

describe("startApply, recountGraph, finishApply", () => {
  it("create the graph, recount it, bump graph version and hub seq exactly once", async () => {
    await saveSubmission(s, fullSubmission({ id: "s-1", status: "approved", graph_id: G }));
    const graph = sampleGraph({ id: G, name: G, version: 0, version_at: null, state: "active" });
    await writeTx(s, (tx) => startApply(tx, graph, "s-1"));
    let g = await getGraph(s, G);
    expect(g).toMatchObject({ id: G, state: "applying", applying_submission: "s-1", owner: "team-pilot" });
    expect((await getSubmission(s, "s-1"))?.status).toBe("applying");

    const a = nodeRow(G, "A::f");
    const b = nodeRow(G, "B::g", {
      status: "gap",
      declared_gap: true,
      gap_reason: "unresolved_target",
      type: "unresolved_reference",
    });
    const c = nodeRow(G, "C::h");
    await writeTx(s, async (tx) => {
      await writeNodes(tx, [a, b, c]);
      await writeLinks(tx, "depends_on", [
        linkRow(G, "depends_on", a, b, { status: "gap", gap_reason: "external_dependency" }),
        linkRow(G, "depends_on", a, c),
      ]);
      await writeLinks(tx, "contains", [linkRow(G, "contains", c, a, { link_type: "contains" })]);
      await retireNodes(tx, [c.id], "s-1", AT);
    });
    const counts = await recountGraph(s, G);
    expect(counts).toEqual({
      nodes: 2,
      links: 3,
      by_status: { asserted: 3, gap: 2 },
      by_type: { method: 1, unresolved_reference: 1, calls: 2, contains: 1 },
      by_class: { depends_on: 2, contains: 1 },
      by_gap_reason: { unresolved_target: 1, external_dependency: 1 },
    });

    const seq0 = await hubSeq(s);
    const graphSet = { contributors: ["codegraph-pilot"], last_replace_submission: "s-1", last_replace_at: AT };
    const f = { graphId: G, graphSet, counts, submissionId: "s-1", at: AT };
    const first = await writeTx(s, (tx) => finishApply(tx, f));
    expect(first).toEqual({ version: 1, seq: seq0 + 1 });
    const again = await writeTx(s, (tx) => finishApply(tx, f));
    expect(again).toEqual(first);
    expect(await hubSeq(s)).toBe(seq0 + 1);

    g = await getGraph(s, G);
    expect(g).toMatchObject({ version: 1, version_at: AT, state: "active", applying_submission: null, counts });
    expect(await getSubmission(s, "s-1")).toMatchObject({ status: "applied", applied_at: AT, graph_version_after: 1 });

    // A second submission on the existing graph: version + 1, the creation record is left alone.
    await saveSubmission(s, fullSubmission({ id: "s-2", status: "approved", graph_id: G }));
    await writeTx(s, (tx) => startApply(tx, { ...graph, owner: "someone-else" }, "s-2"));
    expect((await getGraph(s, G))?.owner).toBe("team-pilot");
    const second = await writeTx(s, (tx) => finishApply(tx, { ...f, submissionId: "s-2" }));
    expect(second).toEqual({ version: 2, seq: seq0 + 2 });
  });

  it("give version 1 to a graph created by the submission, whatever version its creating record carried", async () => {
    await saveSubmission(s, minimalSubmission({ id: "s-n", graph_id: "technical/new", status: "approved" }));
    const graph = sampleGraph({ id: "technical/new", version: 1, version_at: AT, created_in_submission: "s-n" });
    await writeTx(s, (tx) => startApply(tx, graph, "s-n"));
    const counts = await recountGraph(s, "technical/new");
    const r = await writeTx(s, (tx) =>
      finishApply(tx, { graphId: "technical/new", graphSet: {}, counts, submissionId: "s-n", at: AT }),
    );
    expect(r.version).toBe(1);
    expect((await getGraph(s, "technical/new"))?.counts).toEqual(counts);
  });

  it("refuse to finish without a graph or a hub", async () => {
    await saveSubmission(s, minimalSubmission({ id: "s-x" }));
    const f = { graphId: "nope", graphSet: {}, counts: await recountGraph(s, "nope"), submissionId: "s-x", at: AT };
    await expect(writeTx(s, (tx) => finishApply(tx, f))).rejects.toThrow(/graph nope does not exist/);
  });
});

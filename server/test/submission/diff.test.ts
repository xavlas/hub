import { describe, expect, it } from "vitest";
import { assembleDiff, BoundedSample, DiffCounters } from "../../src/submission/diff.ts";

const frame = {
  submission_id: "s-1",
  graph_id: "technical/demo",
  graph_created: false,
  ontology: "technical@1.0.0",
  ontology_version_change: false,
  replace_scope: "graph" as const,
  graph_version_before: 3,
  instructed_at_seq: 7,
  items: 12,
};

describe("BoundedSample", () => {
  it("keeps the k smallest keys whatever the insertion order", () => {
    const s = new BoundedSample<string>(3, (x) => x);
    for (const x of ["m", "c", "z", "a", "q", "b"]) s.add(x);
    expect(s.values()).toEqual(["a", "b", "c"]);
  });
});

describe("diff assembly (DESIGN.md 5.5)", () => {
  it("aggregates actions by kind, type, class and anchor", () => {
    const c = new DiffCounters();
    c.action("node", "method", null, null, "created");
    c.action("node", "method", null, null, "updated");
    c.action("node", "rule", null, "application:demo", "created");
    c.action("link", "calls", "depends_on", null, "retired");
    c.action("link", "contains", "contains", null, "reaffirmed");
    const d = assembleDiff(frame, c, [], { required: false, reasons: [] });
    expect(d.totals.nodes).toEqual({ created: 2, updated: 1, unchanged: 0, reaffirmed: 0, revived: 0, retired: 0 });
    expect(d.totals.links.retired).toBe(1);
    expect(d.by_type.method).toEqual({ created: 1, updated: 1 });
    expect(d.by_class).toEqual({ depends_on: { retired: 1 }, contains: { reaffirmed: 1 } });
    expect(d.by_anchor["@scope"]).toEqual({ created: 1, updated: 1, retired: 1, reaffirmed: 1 });
    expect(d.by_anchor["application:demo"]).toEqual({ created: 1 });
    expect(d.graph_version_after).toBe(4);
    expect(d.totals.items).toBe(12);
  });

  it("derives introduced and resolved from the status transitions and retirements", () => {
    const c = new DiffCounters();
    c.transition(null, "gap", false, "n-1");
    c.transition(null, "gap", false, "n-2");
    c.transition("asserted", "to_confirm", true, "n-3");
    c.transition("gap", "asserted", false, "n-4");
    c.transition("asserted", "asserted", false, "n-5");
    c.transition("hypothesis", "contradiction", false, "n-6");
    c.retiredByStatus.gap = 3;
    const d = assembleDiff(frame, c, [], { required: false, reasons: [] });
    expect(d.status_transitions.this_graph).toEqual({
      "new->gap": 2,
      "gap->asserted": 1,
      "hypothesis->contradiction": 1,
    });
    expect(d.status_transitions.elsewhere).toEqual({ "asserted->to_confirm": 1 });
    expect(d.introduced).toEqual({ gap: 2, refuted: 0, contradiction: 1, to_confirm: 1, hypothesis: 0 });
    expect(d.resolved).toEqual({ gap: 4, contradiction: 0, to_confirm: 0 });
  });

  it("counts contradictions once per element, and undoes a corrected transition", () => {
    const c = new DiffCounters();
    c.contradictionIds.add("n-1");
    c.transition("asserted", "contradiction", false, "n-1");
    c.transition("asserted", "contradiction", false, "n-2");
    c.transition("asserted", "contradiction", false, "n-2", -1);
    c.transition("asserted", "hypothesis", false, "n-2");
    const d = assembleDiff(frame, c, [], { required: false, reasons: [] });
    expect(d.introduced.contradiction).toBe(1);
    expect(d.status_transitions.this_graph).toEqual({ "asserted->contradiction": 1, "asserted->hypothesis": 1 });
  });

  it("reports breaks elsewhere by graph and sorts the sample", () => {
    const c = new DiffCounters();
    c.breaks("functional/demo", "platform", "derived");
    c.breaks("functional/demo", "platform", "orphaned");
    c.breaks("workshop/x", "team-x", "evidence_unresolved");
    c.unknownAnchors.add("project:b");
    c.unknownAnchors.add("project:a");
    c.atypicalShape("calls", "method->type_alias");
    c.atypicalShape("calls", "method->type_alias");
    const d = assembleDiff(frame, c, [], { required: true, reasons: ["breaks_elsewhere"] });
    expect(d.breaks_elsewhere.total).toBe(3);
    expect(d.breaks_elsewhere.by_graph["functional/demo"]).toEqual({
      owner: "platform",
      derived: 1,
      orphaned: 1,
      evidence_unresolved: 0,
    });
    expect(d.unknown_anchors).toEqual(["project:a", "project:b"]);
    expect(d.atypical_endpoints).toEqual({ count: 2, by_link_type: { calls: { "method->type_alias": 2 } } });
  });

  it("counts the links to review elsewhere apart from the breaks", () => {
    const c = new DiffCounters();
    c.toReview("functional/demo", "platform");
    c.toReview("functional/demo", "platform");
    c.toReview("process/demo", "team-x");
    const d = assembleDiff(frame, c, [], { required: false, reasons: [] });
    expect(d.to_review_elsewhere).toEqual({
      total: 3,
      by_graph: { "functional/demo": { owner: "platform", links: 2 }, "process/demo": { owner: "team-x", links: 1 } },
    });
    expect(d.breaks_elsewhere.total).toBe(0);
  });
});

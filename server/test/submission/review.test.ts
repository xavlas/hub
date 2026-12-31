import { describe, expect, it } from "vitest";
import type { GraphDiff, Impact } from "../../src/contract/index.ts";
import { REVIEW_REASONS } from "../../src/contract/index.ts";
import { computeReview, diffHash } from "../../src/submission/index.ts";

const clean = {
  validation_errors: 0,
  always_review: false,
  unknown_anchors: 0,
  breaks_elsewhere: 0,
  introduced_contradictions: 0,
  removes_other_contributors: 0,
  ontology_version_change: false,
};

describe("computeReview (DESIGN.md 5.6)", () => {
  it("does not require review when nothing breaks", () => {
    expect(computeReview(clean)).toEqual({ required: false, reasons: [] });
  });

  const rows: [keyof typeof clean, unknown, (typeof REVIEW_REASONS)[number]][] = [
    ["validation_errors", 3, "validation_errors"],
    ["always_review", true, "always_review"],
    ["unknown_anchors", 1, "unknown_anchors"],
    ["breaks_elsewhere", 2, "breaks_elsewhere"],
    ["introduced_contradictions", 1, "introduces_contradiction"],
    ["removes_other_contributors", 5, "removes_other_contributors"],
    ["ontology_version_change", true, "ontology_version_change"],
  ];
  it.each(rows)("requires review when %s is %s", (field, value, reason) => {
    expect(computeReview({ ...clean, [field]: value })).toEqual({ required: true, reasons: [reason] });
  });

  it("lists every failing reason in the order of REVIEW_REASONS", () => {
    const all = computeReview({
      validation_errors: 1,
      always_review: true,
      unknown_anchors: 1,
      breaks_elsewhere: 1,
      introduced_contradictions: 1,
      removes_other_contributors: 1,
      ontology_version_change: true,
    });
    expect(all.required).toBe(true);
    expect(all.reasons).toEqual([...REVIEW_REASONS]);
  });
});

function impact(link: string, endpoint: "source" | "target"): Impact {
  return {
    link_id: link,
    link_graph_id: "functional/demo",
    link_type: "implements_rule",
    class: "implements",
    endpoint,
    from_state: "intact",
    to_state: "derived",
    cause: "fallback_key_match",
    endpoint_id: "n-1",
    endpoint_key: "method:a.cpp#A::f",
    derived_to: null,
    dependent_ids: [],
  };
}

function diff(): GraphDiff {
  return {
    submission_id: "s-1",
    graph_id: "technical/demo",
    graph_created: false,
    ontology: "technical@1.0.0",
    ontology_version_change: false,
    replace_scope: "graph",
    graph_version_before: 1,
    graph_version_after: 2,
    instructed_at_seq: 4,
    totals: {
      items: 10,
      nodes: { created: 1, updated: 2, unchanged: 0, reaffirmed: 3, revived: 0, retired: 1 },
      links: { created: 0, updated: 0, unchanged: 0, reaffirmed: 3, revived: 0, retired: 1 },
      evidence: { created: 1, reresolved: 0 },
    },
    by_type: { method: { created: 1, updated: 2 }, file: { reaffirmed: 1 } },
    by_class: { contains: { reaffirmed: 3 } },
    by_anchor: { "@scope": { created: 1 } },
    status_transitions: { this_graph: { "new->asserted": 1 }, elsewhere: { "asserted->to_confirm": 1 } },
    introduced: { gap: 0, contradiction: 0, to_confirm: 1, hypothesis: 0 },
    resolved: { gap: 0, contradiction: 0, to_confirm: 0 },
    gaps_by_reason: {},
    link_states_elsewhere: { examined: 2, intact: 1, derived: 1, orphaned: 0 },
    breaks_elsewhere: {
      total: 2,
      by_graph: { "functional/demo": { owner: "platform", derived: 2, orphaned: 0, evidence_unresolved: 0 } },
      sample: [impact("l-b", "target"), impact("l-a", "source")],
    },
    to_review_elsewhere: { total: 0, by_graph: {} },
    removes_other_contributors: 0,
    kept_contributions: 0,
    unknown_anchors: ["project:b", "project:a"],
    probable_duplicates: { count: 0, sample: [] },
    atypical_endpoints: { count: 0, by_link_type: {} },
    completeness: [
      {
        constraint: "z",
        kind: "node_has_attribute",
        description: "",
        violations: 2,
        violations_before: 1,
        sample: ["k2", "k1"],
      },
      { constraint: "a", kind: "node_has_attribute", description: "", violations: 0, violations_before: 0, sample: [] },
    ],
    validation: { errors: 0, warnings: 0, sample: [] },
    review: { required: true, reasons: ["breaks_elsewhere"] },
  };
}

describe("diffHash (DESIGN.md 5.5)", () => {
  it("is a sha256 hex digest", () => {
    expect(diffHash(diff())).toMatch(/^[0-9a-f]{64}$/);
  });

  it("ignores submission_id, instructed_at_seq and review", () => {
    const d = diff();
    expect(
      diffHash({ ...d, submission_id: "s-2", instructed_at_seq: 99, review: { required: false, reasons: [] } }),
    ).toBe(diffHash(d));
  });

  it("is stable under reordering of samples and object keys", () => {
    const a = diff();
    const b = diff();
    b.breaks_elsewhere.sample.reverse();
    b.unknown_anchors.reverse();
    b.completeness.reverse();
    for (const c of b.completeness) c.sample.reverse();
    b.by_type = { file: { reaffirmed: 1 }, method: { updated: 2, created: 1 } };
    expect(diffHash(b)).toBe(diffHash(a));
  });

  it("changes when the content changes", () => {
    const a = diff();
    const b = diff();
    b.totals.nodes.retired = 2;
    expect(diffHash(b)).not.toBe(diffHash(a));
    const c = diff();
    c.graph_version_before = 2;
    expect(diffHash(c)).not.toBe(diffHash(a));
  });
});

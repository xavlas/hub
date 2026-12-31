// Copied from producers/data-access/test/summaries.ts (itself from producers/database).
import type { GraphDiff, SubmissionSummary } from "@kanopai/server/contract";

export function summary(status: SubmissionSummary["status"], over: Partial<SubmissionSummary> = {}): SubmissionSummary {
  return {
    id: "s-1",
    graph_id: "data_access/pilot",
    status,
    title: "t",
    principal: "scan-pilot",
    team: "team-pilot",
    on_behalf_of: null,
    tool: null,
    created_at: "2026-10-13T15:00:00Z",
    closed_at: null,
    instructed_at: null,
    applied_at: null,
    item_count: 0,
    error_count: 0,
    warning_count: 0,
    review: { required: null, reasons: [], mode: null, decided_by: null, decided_at: null, comment: null },
    diff_hash: null,
    graph_version_after: null,
    reinstructed_count: 0,
    queue_position: null,
    failure: null,
    ...over,
  };
}

const zero = { created: 0, updated: 0, unchanged: 0, reaffirmed: 0, revived: 0, retired: 0 };

/** The parts of a GraphDiff the producer prints; the rest is irrelevant to it. */
export function diff(over: Partial<GraphDiff> = {}): GraphDiff {
  return {
    totals: {
      items: 10,
      nodes: { ...zero, created: 6 },
      links: { ...zero, created: 4 },
      evidence: { created: 2, reresolved: 0 },
    },
    gaps_by_reason: { external_dependency: 3 },
    link_states_elsewhere: { examined: 0, intact: 0, derived: 0, orphaned: 0 },
    breaks_elsewhere: { total: 0, by_graph: {}, sample: [] },
    removes_other_contributors: 0,
    unknown_anchors: [],
    validation: { errors: 0, warnings: 0, sample: [] },
    completeness: [
      {
        constraint: "columns_are_contained",
        kind: "node_has_link_of_class",
        description: "",
        violations: 0,
        violations_before: null,
        sample: [],
      },
    ],
    atypical_endpoints: { count: 0, by_link_type: {} },
    review: { required: false, reasons: [] },
    ...over,
  } as GraphDiff;
}

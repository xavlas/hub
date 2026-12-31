// Fixtures of the store tests. Ids follow the kernel's format (DESIGN.md 5.1) without depending on M1.
import { createHash } from "node:crypto";
import type { RelationClass } from "../../src/contract/index.ts";
import type { GraphRecord, LinkRow, NodeRow, SubmissionRecord } from "../../src/store/index.ts";

function hex(graphId: string, key: string): string {
  return createHash("sha256").update(`${graphId}\u0000${key}`).digest("hex").slice(0, 24);
}

export function nid(graphId: string, key: string): string {
  return `n-${hex(graphId, key)}`;
}

export function lid(graphId: string, cls: RelationClass, key: string): string {
  return `l-${cls}-${hex(graphId, key)}`;
}

export const AT = "2026-10-13T15:30:12.000Z";

/** A node row with the meta properties of section 2.2 that the tests read. */
export function nodeRow(
  graphId: string,
  key: string,
  over: Record<string, unknown> = {},
  anchor = false,
): NodeRow & { key: string } {
  const id = nid(graphId, key);
  return {
    id,
    key,
    anchor,
    props: {
      id,
      graph_id: graphId,
      natural_key: key,
      type: "method",
      ontology: "technical",
      ontology_version: "1.0.0",
      label: key,
      confidence: "asserted",
      status: "asserted",
      declared_gap: false,
      evidence_ids: ["e-run"],
      origin_submission: "s-1",
      origin_principal: "codegraph-pilot",
      origin_team: "team-pilot",
      created_at: AT,
      updated_in_submission: "s-1",
      updated_by: "codegraph-pilot",
      updated_at: AT,
      retired: false,
      ...over,
    },
  };
}

export function linkRow(
  graphId: string,
  cls: RelationClass,
  source: { id: string; graph_id?: string },
  target: { id: string; graph_id?: string },
  over: Record<string, unknown> = {},
): LinkRow & { key: string } {
  const key = `calls(${source.id}->${target.id})`;
  const id = lid(graphId, cls, key);
  const props: Record<string, unknown> = {
    id,
    graph_id: graphId,
    natural_key: key,
    link_type: "calls",
    ontology: "technical",
    ontology_version: "1.0.0",
    label: key,
    confidence: "asserted",
    status: "asserted",
    link_state: "intact",
    source_state: "intact",
    target_state: "intact",
    evidence_ids: ["e-run"],
    origin_submission: "s-1",
    origin_principal: "codegraph-pilot",
    origin_team: "team-pilot",
    created_at: AT,
    retired: false,
    ...over,
  };
  if (source.graph_id !== undefined && source.graph_id !== graphId) props.cross_graph_source = source.graph_id;
  if (target.graph_id !== undefined && target.graph_id !== graphId) props.cross_graph_target = target.graph_id;
  return { id, key, source_id: source.id, target_id: target.id, props };
}

export function sampleGraph(over: Partial<GraphRecord> = {}): GraphRecord {
  return {
    id: "technical/pilot",
    name: "technical/pilot",
    ontology: "technical",
    ontology_version: "1.0.0",
    owner: "team-pilot",
    contributors: ["codegraph-pilot"],
    scope: ["application:pilot", "repository:pilot"],
    perimeter: { covers: "whole repository", excludes: ["third_party"], depth: "symbols", coverage: "complete" },
    coverage: "complete",
    version: 1,
    version_at: AT,
    created_at: AT,
    created_in_submission: "s-1",
    state: "active",
    applying_submission: null,
    last_replace_submission: "s-1",
    last_replace_at: AT,
    counts: {
      nodes: 2,
      links: 1,
      by_status: { asserted: 3 },
      by_type: { method: 2, calls: 1 },
      by_class: { depends_on: 1 },
      by_gap_reason: {},
    },
    ...over,
  };
}

export function fullSubmission(over: Partial<SubmissionRecord> = {}): SubmissionRecord {
  return {
    id: "s-20261013T153012Z-3f9a",
    graph_id: "technical/pilot",
    status: "pending_review",
    principal: "codegraph-pilot",
    principal_kind: "tool",
    team: "team-pilot",
    on_behalf_of_person: "operator",
    on_behalf_of_team: "team-pilot",
    tool: "codegraph",
    tool_version: "1.6.2",
    tool_run_id: "run-1",
    title: "CodeGraph run",
    ontology: "technical",
    ontology_version: "1.0.0",
    replace_mode: "anchors",
    replace_scope: ["application:pilot"],
    creates_graph: true,
    keep_contributions: false,
    expected_base_version: 1,
    base_version: 1,
    imported_from: "hub-dev",
    created_at: "2026-10-13T15:30:12.000Z",
    closed_at: "2026-10-13T15:31:00.000Z",
    instructed_at: "2026-10-13T15:32:00.000Z",
    instructed_at_seq: 7,
    review_required: true,
    review_reasons: ["breaks_elsewhere", "unknown_anchors"],
    review_mode: "human",
    decided_by: "operator",
    decided_at: "2026-10-13T15:35:00.000Z",
    decision_comment: "ok",
    approved_diff_hash: "a".repeat(64),
    applied_at: "2026-10-13T15:40:00.000Z",
    graph_version_after: 2,
    item_count: 661428,
    error_count: 1,
    warning_count: 2,
    impacted_graphs: ["functional/billing"],
    shared_evidence_ids: ["e-run", "e-tool"],
    diff_json: JSON.stringify({ totals: { items: 661428 }, ratio: 0.5 }),
    diff_hash: "d".repeat(64),
    reinstructed_count: 1,
    apply_step: "links-depends_on",
    apply_offset: 4000,
    failure: "none",
    ...over,
  };
}

export function minimalSubmission(over: Partial<SubmissionRecord> = {}): SubmissionRecord {
  return {
    id: "s-20261013T160000Z-0001",
    graph_id: "anchors",
    status: "open",
    principal: "steward",
    principal_kind: "person",
    team: "platform",
    on_behalf_of_person: null,
    on_behalf_of_team: null,
    tool: null,
    tool_version: null,
    tool_run_id: null,
    title: "Seed",
    ontology: "anchors",
    ontology_version: "1.0.0",
    replace_mode: "none",
    replace_scope: [],
    creates_graph: false,
    keep_contributions: false,
    expected_base_version: null,
    base_version: null,
    imported_from: null,
    created_at: "2026-10-13T16:00:00.000Z",
    closed_at: null,
    instructed_at: null,
    instructed_at_seq: null,
    review_required: null,
    review_reasons: [],
    review_mode: null,
    decided_by: null,
    decided_at: null,
    decision_comment: null,
    approved_diff_hash: null,
    applied_at: null,
    graph_version_after: null,
    item_count: 0,
    error_count: 0,
    warning_count: 0,
    impacted_graphs: [],
    shared_evidence_ids: [],
    diff_json: null,
    diff_hash: null,
    reinstructed_count: 0,
    apply_step: null,
    apply_offset: null,
    failure: null,
    ...over,
  };
}

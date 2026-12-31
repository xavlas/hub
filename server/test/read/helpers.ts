import { expect } from "vitest";
import type { ErrorCode } from "../../src/contract/index.ts";

/** Asserts that fn throws (or rejects with) a KanopaiError with this code. */
export async function expectCode(fn: () => unknown, code: ErrorCode): Promise<void> {
  let error: unknown;
  try {
    await fn();
  } catch (e) {
    error = e;
  }
  expect(error, `expected ${code}`).toBeInstanceOf(Error);
  expect((error as { code?: string }).code).toBe(code);
}

export const NOW = "2026-10-13T10:00:00.000Z";

/** Element properties as apply writes them (section 2.2), with overrides. */
export function nodeProps(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "n-000000000000000000000001",
    graph_id: "technical/demo",
    natural_key: "method:a.cpp#A::f",
    type: "method",
    ontology: "technical",
    ontology_version: "1.0.0",
    label: "A::f",
    confidence: "asserted",
    status: "asserted",
    support_family: "tool",
    contradicted: false,
    contrary_evidence: false,
    fragile: false,
    partial_floor: false,
    was_confirmed: false,
    declared_gap: false,
    evidence_ids: ["e-000000000000000000000001"],
    origin_submission: "s-20261013T100000Z-0001",
    origin_principal: "codegraph-demo",
    origin_team: "team-demo",
    origin_tool: "codegraph",
    origin_tool_version: "1.6.2",
    origin_graph_version: 1,
    created_at: NOW,
    updated_in_submission: "s-20261013T100000Z-0001",
    updated_by: "codegraph-demo",
    updated_at: NOW,
    retired: false,
    _content_hash: "abc",
    _form_hash: "def",
    file_path: "a.cpp",
    start_line: 10,
    end_line: 20,
    ...overrides,
  };
}

export function linkProps(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const { type: _type, file_path: _f, start_line: _s, end_line: _e, ...rest } = nodeProps();
  return {
    ...rest,
    id: "l-depends_on-000000000000000000000001",
    natural_key: "calls(method:a.cpp#A::f->method:b.cpp#B::g)",
    link_type: "calls",
    label: "calls(method:a.cpp#A::f->method:b.cpp#B::g)",
    link_state: "intact",
    source_state: "intact",
    target_state: "intact",
    source_state_cause: "created",
    target_state_cause: "created",
    line: 12,
    ...overrides,
  };
}

export function graphProps(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "technical/demo",
    name: "technical/demo",
    ontology: "technical",
    ontology_version: "1.0.0",
    owner: "team-demo",
    contributors: ["codegraph-demo"],
    scope: ["application:demo", "repository:demo"],
    perimeter_covers: "the demo repository",
    perimeter_excludes: [],
    coverage: "complete",
    version: 1,
    version_at: NOW,
    created_at: NOW,
    created_in_submission: "s-20261013T100000Z-0001",
    state: "active",
    last_replace_submission: "s-20261013T100000Z-0001",
    last_replace_at: NOW,
    node_count: 3,
    link_count: 2,
    counts_json: JSON.stringify({
      nodes: 3,
      links: 2,
      by_status: { asserted: 4, gap: 1 },
      by_type: { method: 3, calls: 2 },
      by_class: { depends_on: 2 },
      by_gap_reason: { unresolved_target: 1 },
    }),
    ...overrides,
  };
}

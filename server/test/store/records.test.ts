import { describe, expect, it } from "vitest";
import type { GraphRecord, SubmissionRecord } from "../../src/store/index.ts";
import { toSubmissionSummary } from "../../src/store/index.ts";
import { toNeo4jProps, toPlain } from "../../src/store/plain.ts";
import {
  graphProps,
  graphSetProps,
  SUBMISSION_FIELDS,
  submissionProps,
  toGraphRecord,
  toSubmissionRecord,
} from "../../src/store/records.ts";
import { fullSubmission, minimalSubmission, sampleGraph } from "./fixtures.ts";

/** What Neo4j does to a property map: nulls are not stored, values come back through toPlain. */
function storeAndRead(props: Record<string, unknown>): Record<string, unknown> {
  const stored = Object.fromEntries(Object.entries(toNeo4jProps(props)).filter(([, v]) => v !== null));
  return toPlain(stored) as Record<string, unknown>;
}

describe("submission records", () => {
  it("declare a storage kind for every field", () => {
    expect(Object.keys(SUBMISSION_FIELDS).sort()).toEqual(Object.keys(fullSubmission()).sort());
  });

  it("round-trip every field, set or null", () => {
    for (const r of [fullSubmission(), minimalSubmission()]) {
      expect(toSubmissionRecord(storeAndRead(submissionProps(r)))).toEqual(r);
    }
  });

  it("refuse an unknown field", () => {
    expect(() => submissionProps({ nope: 1 } as unknown as Partial<SubmissionRecord>)).toThrow(
      /unknown SubmissionRecord field: nope/,
    );
  });

  it("summarize a full record", () => {
    const r = fullSubmission();
    expect(toSubmissionSummary(r, 3)).toEqual({
      id: r.id,
      graph_id: "technical/pilot",
      status: "pending_review",
      title: "CodeGraph run",
      principal: "codegraph-pilot",
      team: "team-pilot",
      on_behalf_of: { person: "operator", team: "team-pilot" },
      tool: { name: "codegraph", version: "1.6.2", run_id: "run-1" },
      created_at: "2026-10-13T15:30:12.000Z",
      closed_at: "2026-10-13T15:31:00.000Z",
      instructed_at: "2026-10-13T15:32:00.000Z",
      applied_at: "2026-10-13T15:40:00.000Z",
      item_count: 661428,
      error_count: 1,
      warning_count: 2,
      review: {
        required: true,
        reasons: ["breaks_elsewhere", "unknown_anchors"],
        mode: "human",
        decided_by: "operator",
        decided_at: "2026-10-13T15:35:00.000Z",
        comment: "ok",
      },
      diff_hash: "d".repeat(64),
      graph_version_after: 2,
      reinstructed_count: 1,
      queue_position: 3,
      failure: "none",
    });
  });

  it("summarize a minimal record with nulls", () => {
    const s = toSubmissionSummary(minimalSubmission(), null);
    expect(s.on_behalf_of).toBe(null);
    expect(s.tool).toBe(null);
    expect(s.queue_position).toBe(null);
    expect(s.review).toEqual({
      required: null,
      reasons: [],
      mode: null,
      decided_by: null,
      decided_at: null,
      comment: null,
    });
  });

  it("omit absent halves of on_behalf_of and tool", () => {
    const r: SubmissionRecord = {
      ...minimalSubmission(),
      on_behalf_of_team: "team-x",
      tool: "codegraph",
      tool_version: "1.6.2",
    };
    const s = toSubmissionSummary(r, 0);
    expect(s.on_behalf_of).toEqual({ team: "team-x" });
    expect(s.tool).toEqual({ name: "codegraph", version: "1.6.2" });
  });
});

describe("graph records", () => {
  it("round-trip through the Graph node properties", () => {
    const g = sampleGraph();
    expect(toGraphRecord(storeAndRead(graphProps(g)))).toEqual(g);
    const bare: GraphRecord = {
      ...g,
      perimeter: null,
      version_at: null,
      last_replace_at: null,
      last_replace_submission: null,
    };
    expect(toGraphRecord(storeAndRead(graphProps(bare)))).toEqual(bare);
    const declared: GraphRecord = { ...g, perimeter_by: "agent" };
    expect(toGraphRecord(storeAndRead(graphProps(declared)))).toEqual(declared);
  });

  it("flatten the perimeter of a graphSet and drop the keys finishApply owns", () => {
    expect(
      graphSetProps({
        perimeter: { covers: "all", excludes: ["tests"], coverage: "partial" },
        contributors: ["a"],
        version: 9,
        state: "applying",
        counts_json: "{}",
        last_replace_at: "x",
      }),
    ).toEqual({
      perimeter_covers: "all",
      perimeter_excludes: ["tests"],
      perimeter_depth: null,
      coverage: "partial",
      contributors: ["a"],
      last_replace_at: "x",
    });
  });
});

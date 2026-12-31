import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  getSubmission,
  lastReplaceSubmission,
  listSubmissionRecords,
  patchSubmission,
  runRead,
  type Store,
  saveSubmission,
  submissionsByStatus,
  toSubmissionSummary,
} from "../../src/store/index.ts";
import { resetDb, testStore } from "../neo4j/harness.ts";
import { fullSubmission, minimalSubmission } from "./fixtures.ts";

let s: Store;

beforeAll(async () => {
  s = await testStore();
});
beforeEach(async () => {
  await resetDb(s);
});
afterAll(async () => {
  await s.close();
});

describe("saveSubmission and getSubmission", () => {
  it("round-trip every field, set or null", async () => {
    for (const r of [fullSubmission(), minimalSubmission()]) {
      await saveSubmission(s, r);
      expect(await getSubmission(s, r.id)).toEqual(r);
    }
    expect(await getSubmission(s, "s-none")).toBe(null);
  });

  it("store integers as integers and no property for a null field", async () => {
    await saveSubmission(s, minimalSubmission());
    const rows = await runRead(
      s,
      "kernel",
      "MATCH (x:Submission) RETURN valueType(x.item_count) AS t, x.closed_at IS NULL AS absent, keys(x) AS keys",
    );
    expect(rows[0]).toMatchObject({ t: "INTEGER NOT NULL", absent: true });
    expect(rows[0]?.keys).not.toContain("closed_at");
  });

  it("save refuses an id already taken and keeps the first record", async () => {
    await saveSubmission(s, fullSubmission());
    await expect(saveSubmission(s, fullSubmission({ principal: "intruder", graph_id: "other" }))).rejects.toThrow();
    expect(await getSubmission(s, fullSubmission().id)).toEqual(fullSubmission());
  });

  it("toSubmissionSummary of a stored record", async () => {
    await saveSubmission(s, fullSubmission());
    const r = await getSubmission(s, fullSubmission().id);
    expect(r).not.toBe(null);
    if (r !== null) expect(toSubmissionSummary(r, null)).toEqual(toSubmissionSummary(fullSubmission(), null));
  });
});

describe("patchSubmission", () => {
  it("merges fields, null clears one, the id never changes", async () => {
    await saveSubmission(s, fullSubmission());
    const id = fullSubmission().id;
    await patchSubmission(s, id, { id: "s-other", status: "applied", failure: null, apply_offset: 6000 });
    const r = await getSubmission(s, id);
    expect(r).toEqual(fullSubmission({ status: "applied", failure: null, apply_offset: 6000 }));
    expect(await getSubmission(s, "s-other")).toBe(null);
  });

  it("refuses a missing submission and an unknown field", async () => {
    await expect(patchSubmission(s, "s-none", { status: "failed" })).rejects.toThrow(/s-none does not exist/);
    await saveSubmission(s, minimalSubmission());
    await expect(patchSubmission(s, minimalSubmission().id, { nope: 1 } as never)).rejects.toThrow(/unknown/);
  });
});

describe("listing", () => {
  const ids = [
    "s-20261013T100000Z-0001",
    "s-20261013T110000Z-0002",
    "s-20261013T120000Z-0003",
    "s-20261013T130000Z-0004",
    "s-20261013T140000Z-0005",
  ];

  beforeEach(async () => {
    const base = minimalSubmission();
    await saveSubmission(s, {
      ...base,
      id: ids[0] ?? "",
      graph_id: "technical/a",
      status: "applied",
      replace_mode: "graph",
      applied_at: "2026-10-13T10:05:00Z",
      created_at: "2026-10-13T10:00:00Z",
    });
    await saveSubmission(s, {
      ...base,
      id: ids[1] ?? "",
      graph_id: "technical/a",
      status: "applied",
      replace_mode: "anchors",
      replace_scope: ["application:a"],
      applied_at: "2026-10-13T11:05:00Z",
      created_at: "2026-10-13T11:00:00Z",
      impacted_graphs: ["functional/a"],
    });
    await saveSubmission(s, {
      ...base,
      id: ids[2] ?? "",
      graph_id: "functional/a",
      status: "pending_review",
      principal: "agent",
      created_at: "2026-10-13T12:00:00Z",
    });
    await saveSubmission(s, {
      ...base,
      id: ids[3] ?? "",
      graph_id: "technical/a",
      status: "applied",
      replace_mode: "none",
      applied_at: "2026-10-13T13:05:00Z",
      created_at: "2026-10-13T13:00:00Z",
    });
    await saveSubmission(s, {
      ...base,
      id: ids[4] ?? "",
      graph_id: "technical/a",
      status: "approved",
      created_at: "2026-10-13T14:00:00Z",
    });
  });

  it("lists newest first and pages with after", async () => {
    const page1 = await listSubmissionRecords(s, { limit: 2 });
    expect(page1.map((r) => r.id)).toEqual([ids[4], ids[3]]);
    const page2 = await listSubmissionRecords(s, { limit: 2, after: page1[1]?.id });
    expect(page2.map((r) => r.id)).toEqual([ids[2], ids[1]]);
    const page3 = await listSubmissionRecords(s, { limit: 2, after: page2[1]?.id });
    expect(page3.map((r) => r.id)).toEqual([ids[0]]);
  });

  it("filters by graph, status, principal, since and impacted graph", async () => {
    const list = async (f: Parameters<typeof listSubmissionRecords>[1]) =>
      (await listSubmissionRecords(s, f)).map((r) => r.id);
    expect(await list({ graph_id: "technical/a", limit: 10 })).toEqual([ids[4], ids[3], ids[1], ids[0]]);
    expect(await list({ graph_id: "technical/a", status: "applied", limit: 10 })).toEqual([ids[3], ids[1], ids[0]]);
    expect(await list({ status: "pending_review", limit: 10 })).toEqual([ids[2]]);
    expect(await list({ principal: "agent", limit: 10 })).toEqual([ids[2]]);
    expect(await list({ since: "2026-10-13T12:30:00Z", limit: 10 })).toEqual([ids[4], ids[3]]);
    expect(await list({ impacting_graph: "functional/a", limit: 10 })).toEqual([ids[1]]);
    expect(await list({ limit: 0 })).toEqual([]);
  });

  it("submissionsByStatus returns oldest first", async () => {
    expect((await submissionsByStatus(s, ["approved", "pending_review"])).map((r) => r.id)).toEqual([ids[2], ids[4]]);
    expect(await submissionsByStatus(s, [])).toEqual([]);
  });

  it("lastReplaceSubmission is the latest applied replace covering the anchors or the whole graph", async () => {
    expect((await lastReplaceSubmission(s, "technical/a", ["application:a"]))?.id).toBe(ids[1]);
    expect((await lastReplaceSubmission(s, "technical/a", ["application:b"]))?.id).toBe(ids[0]);
    expect(await lastReplaceSubmission(s, "functional/a", ["application:a"])).toBe(null);
  });
});

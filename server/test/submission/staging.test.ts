import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DeltaItem } from "../../src/contract/index.ts";
import { LIMITS } from "../../src/contract/index.ts";
import type { SubmissionService } from "../../src/submission/index.ts";
import { SubmissionDir } from "../../src/submission/staging.ts";
import { fakeStore, resetFakeDb } from "./fake-store.ts";
import {
  functionalHeader,
  implementsRule,
  method,
  P,
  rule,
  service,
  technicalHeader,
  technicalItems,
  tempDataDir,
} from "./helpers.ts";
import { seedAnchors } from "./scenario.ts";

vi.mock("../../src/store/index.ts", async () => await import("./fake-store.ts"));

let svc: SubmissionService;
let dataDir: string;

beforeEach(async () => {
  resetFakeDb();
  dataDir = await tempDataDir();
  svc = await service(fakeStore(), { dataDir });
});

async function rejects(p: Promise<unknown>, code: string): Promise<void> {
  await expect(p).rejects.toMatchObject({ code });
}

const items = (): DeltaItem[] => technicalItems([["a.cpp", "A::f", 1]]);

describe("append (DESIGN.md 5.2)", () => {
  it("is idempotent for the same seq and content, CONFLICT for other content", async () => {
    await seedAnchors(svc);
    const { submission_id: id } = await svc.open(P.codegraph, technicalHeader("chunks"));
    const first = await svc.append(P.codegraph, id, 0, items());
    expect(first).toMatchObject({ seq: 0, accepted: 3, total_items: 3, error_count: 0 });
    const again = await svc.append(P.codegraph, id, 0, items());
    expect(again).toEqual(first);
    await rejects(svc.append(P.codegraph, id, 0, technicalItems([["a.cpp", "A::g", 2]])), "CONFLICT");
    const second = await svc.append(P.codegraph, id, 1, [method("a.cpp", "A::g", 2)]);
    expect(second.total_items).toBe(4);
    const closed = await svc.close(P.codegraph, id);
    expect(closed.status).toBe("instructing");
    await svc.idle();
    const done = await svc.get(id);
    expect(done.status).toBe("applied");
    expect(done.item_count).toBe(4);
    expect(done.diff?.totals.nodes.created).toBe(3);
  });

  it("returns validation errors at once and makes the submission invalid at close", async () => {
    await seedAnchors(svc);
    const { submission_id: id } = await svc.open(P.codegraph, technicalHeader("bad"));
    const r = await svc.append(P.codegraph, id, 0, [
      ...items(),
      { op: "upsert_node", key: "x:1", type: "no_such_type", evidence: [{ ref: "run" }] },
    ]);
    expect(r.error_count).toBe(1);
    expect(r.errors[0]).toMatchObject({ seq: 0, index: 3, code: "unknown_type" });
    expect(r.accepted).toBe(3);
    const page = await svc.diffSection(id, "validation_errors");
    expect(page.items).toHaveLength(1);
    await svc.close(P.codegraph, id);
    await svc.idle();
    const done = await svc.get(id);
    expect(done.status).toBe("invalid");
    expect(done.diff?.validation.errors).toBe(1);
    expect((await svc.diffSection(id, "validation_errors")).items).toHaveLength(1);
  });

  it("refuses another principal, a closed submission, holes in seqs and oversized chunks", async () => {
    await seedAnchors(svc);
    const { submission_id: id } = await svc.open(P.codegraph, technicalHeader("rules"));
    await rejects(svc.append(P.operator, id, 0, items()), "FORBIDDEN");
    await rejects(svc.append(P.codegraph, id, -1, items()), "INVALID_ARGUMENT");
    const many = Array.from({ length: LIMITS.appendItems + 1 }, (_, i) => method("a.cpp", `A::f${i}`, i + 1));
    await rejects(svc.append(P.codegraph, id, 0, many), "LIMIT_EXCEEDED");
    await svc.append(P.codegraph, id, 1, items());
    await rejects(svc.close(P.codegraph, id), "INVALID_STATE");
    await svc.append(P.codegraph, id, 0, [method("a.cpp", "A::g", 9)]);
    await rejects(svc.close(P.operator, id), "FORBIDDEN");
    await svc.close(P.codegraph, id);
    await rejects(svc.append(P.codegraph, id, 2, items()), "INVALID_STATE");
    await rejects(svc.close(P.codegraph, id), "INVALID_STATE");
    await svc.idle();
  });

  it("checks write rights at open and per anchor at append; evidence-only submissions are open to all", async () => {
    await seedAnchors(svc);
    await rejects(svc.open(P.reader, technicalHeader("not mine")), "FORBIDDEN");
    await svc.submit(P.codegraph, technicalHeader("first"), items());
    // A reader may still add evidence to an existing graph, but nothing else.
    const { submission_id: id } = await svc.open(P.reader, {
      ...technicalHeader("evidence", false),
      scope: undefined,
      perimeter: undefined,
    });
    await rejects(svc.append(P.reader, id, 0, items()), "FORBIDDEN");
    const r = await svc.append(P.reader, id, 0, [
      {
        op: "add_evidence",
        ref: { key: "method:a.cpp#A::f" },
        evidence: [{ family: "inference", target: { uri: "kanopai://note/1" } }],
      },
    ]);
    expect(r.error_count).toBe(0);
    await svc.close(P.reader, id);
    await svc.idle();
    expect((await svc.get(id)).status).toBe("applied");
    // An anchor_ref outside the principal's write.anchors is refused at append.
    await svc.submit(P.agent, functionalHeader("rules"), [rule("R1")]);
    const { submission_id: f } = await svc.open(P.operator, { ...functionalHeader("more", false), scope: undefined });
    const ok = await svc.append(P.operator, f, 0, [{ ...rule("R2"), anchor_ref: "application:demo" }]);
    expect(ok.error_count).toBe(0);
    await rejects(svc.append(P.operator, f, 1, [{ ...rule("R3"), anchor_ref: "application:other" }]), "FORBIDDEN");
    await rejects(svc.append(P.agent, f, 1, [rule("R3")]), "FORBIDDEN");
  });
});

describe("submission directory", () => {
  it("refuses an id already staged and keeps the first header", async () => {
    const meta = { exempt_rights: false, evidence_only: false };
    await new SubmissionDir(dataDir, "s-x").create({ principal: "producer" }, meta);
    const again = new SubmissionDir(dataDir, "s-x");
    await expect(again.create({ principal: "intruder" }, { ...meta, evidence_only: true })).rejects.toMatchObject({
      code: "EEXIST",
    });
    expect(await again.header()).toEqual({ principal: "producer" });
    expect(await again.meta()).toEqual(meta);
  });
});

describe("plan and report layout (DESIGN.md 5.2)", () => {
  it("writes the plan under plan/ while pending, and keeps only feedback and report/ once terminal", async () => {
    await seedAnchors(svc);
    await svc.submit(
      P.codegraph,
      technicalHeader("index"),
      technicalItems([
        ["a.cpp", "A::keep", 1],
        ["a.cpp", "A::gone", 5],
      ]),
    );
    await svc.submit(P.agent, functionalHeader("rules"), [rule("R1"), implementsRule("a.cpp", "A::gone", "R1")]);
    const r = await svc.submit(P.codegraph, technicalHeader("re-index"), technicalItems([["a.cpp", "A::keep", 1]]));
    expect(r.status).toBe("pending_review");
    const root = join(dataDir, "submissions", r.id);
    const plan = (await readdir(join(root, "plan"))).sort();
    expect(plan).toEqual(
      expect.arrayContaining([
        "evidence.ndjson",
        "nodes.ndjson",
        "retire.ndjson",
        "post-nodes.ndjson",
        "post-links-implements.ndjson",
        "evidence-updates.ndjson",
        "events.ndjson",
        "graph.json",
      ]),
    );
    expect((await readdir(join(root, "report"))).sort()).toEqual([
      "atypical.ndjson",
      "duplicates.ndjson",
      "impacts.ndjson",
      "retired.ndjson",
      "status-transitions.ndjson",
    ]);
    expect((await readdir(join(root, "parts"))).sort()).toEqual([
      "0.errors.ndjson",
      "0.ndjson",
      "0.result.json",
      "0.sha256",
      "0.warnings.ndjson",
    ]);
    expect((await svc.diffSection(r.id, "retired")).items).toHaveLength(2);
    expect((await svc.diffSection(r.id, "impacts")).items).toHaveLength(1);

    await svc.review(P.steward, r.id, "reject", "not now");
    const kept = (await readdir(root)).sort();
    expect(kept).toEqual(["errors.ndjson", "header.json", "report", "staging.json", "warnings.ndjson"]);
    expect((await svc.get(r.id)).status).toBe("rejected");
    expect((await svc.diffSection(r.id, "impacts")).items).toHaveLength(1);
  });

  it("pages a diff section with an opaque cursor", async () => {
    await seedAnchors(svc);
    const methods = Array.from({ length: 7 }, (_, i) => ["a.cpp", `A::m${i}`, i + 1] as [string, string, number]);
    await svc.submit(P.codegraph, technicalHeader("index"), technicalItems(methods));
    const r = await svc.submit(
      P.codegraph,
      { ...technicalHeader("index 2"), title: "re" },
      technicalItems([["a.cpp", "A::m0", 1]]),
    );
    const page1 = await svc.diffSection(r.id, "retired", undefined, 5);
    expect(page1.items).toHaveLength(5);
    expect(page1.next_cursor).not.toBeNull();
    const page2 = await svc.diffSection(r.id, "retired", page1.next_cursor ?? undefined, 5);
    expect(page2.items).toHaveLength(5);
    const page3 = await svc.diffSection(r.id, "retired", page2.next_cursor ?? undefined, 5);
    expect(page3.items).toHaveLength(2);
    expect(page3.next_cursor).toBeNull();
    const all = [...page1.items, ...page2.items, ...page3.items].map((x) => (x as { element_id: string }).element_id);
    expect(new Set(all).size).toBe(12);
  });
});

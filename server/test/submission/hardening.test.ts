// Regression tests of the M4 review findings: feedback files, queue and resume, rights, arbitration, provenance.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Principal, UpsertLinkItem } from "../../src/contract/index.ts";
import { evidenceId, linkId, nodeId } from "../../src/core/index.ts";
import type { SubmissionService } from "../../src/submission/index.ts";
import { fakeDb, fakeStore, resetFakeDb } from "./fake-store.ts";
import {
  anchorsHeader,
  component,
  file,
  fileKey,
  functionalHeader,
  implementsRule,
  inventoryHeader,
  methodKey,
  P,
  registry,
  rule,
  service,
  technicalHeader,
  technicalItems,
  tempDataDir,
} from "./helpers.ts";
import { seedAnchors } from "./scenario.ts";

vi.mock("../../src/store/index.ts", async () => await import("./fake-store.ts"));

let svc: SubmissionService;

beforeEach(async () => {
  resetFakeDb();
  svc = await service(fakeStore());
});

async function rejects(p: Promise<unknown>, code: string): Promise<void> {
  await expect(p).rejects.toMatchObject({ code });
}

describe("feedback files (DESIGN.md 5.2)", () => {
  it("rebuilds errors.ndjson and warnings.ndjson at each instruction instead of appending to them", async () => {
    const r = await svc.submit(P.operator, inventoryHeader("before the anchors"), [
      { ...component("api"), attributes: { name: "api", nmae: "typo" } },
    ]);
    expect(r.status).toBe("pending_review");
    expect(r.warning_count).toBe(1);
    await seedAnchors(svc);
    await rejects(svc.review(P.steward, r.id, "approve", "ok", r.diff_hash ?? ""), "STALE_DIFF");
    await svc.idle();
    const done = await svc.get(r.id);
    expect(done.status).toBe("applied");
    expect(done.warning_count).toBe(1);
    const page = await svc.diffSection(r.id, "warnings");
    expect(page.items).toHaveLength(1);
    expect(fakeDb().graphs.get("inventory/demo")?.state).toBe("active");
  });
});

describe("notifications (DESIGN.md 5.10)", () => {
  const project = (name: string) => ({
    op: "upsert_node" as const,
    key: `project:${name}`,
    type: "project",
    attributes: { name },
    evidence: [{ ref: "seed" }],
  });
  const topics = (submission: string, topic: string) =>
    [...fakeDb().events.values()].filter(
      (e) => e.kind === "notification" && e.submission_id === submission && e.topic === topic,
    );

  it("notifies every re-instruction, not only the first one", async () => {
    await seedAnchors(svc);
    const a = await svc.submit(P.steward, anchorsHeader("project a"), [project("a")]);
    const b = await svc.submit(P.steward, anchorsHeader("project b"), [project("b")]);
    const c = await svc.submit(P.steward, anchorsHeader("project c"), [project("c")]);
    await svc.review(P.steward2, a.id, "approve", "a", a.diff_hash ?? "");
    await svc.idle();
    await svc.review(P.steward2, b.id, "approve", "b", b.diff_hash ?? "");
    await svc.idle();
    const once = await svc.get(b.id);
    expect(once).toMatchObject({ status: "pending_review", reinstructed_count: 1 });
    await svc.review(P.steward2, c.id, "approve", "c", (await svc.get(c.id)).diff_hash ?? "");
    await svc.idle();
    const cNow = await svc.get(c.id);
    if (cNow.status === "pending_review") {
      await svc.review(P.steward2, c.id, "approve", "c", cNow.diff_hash ?? "");
      await svc.idle();
    }
    expect((await svc.get(c.id)).status).toBe("applied");
    await svc.review(P.steward2, b.id, "approve", "b again", once.diff_hash ?? "");
    await svc.idle();
    expect(await svc.get(b.id)).toMatchObject({ status: "pending_review", reinstructed_count: 2 });
    expect(topics(b.id, "reinstructed").filter((e) => e.audience === "steward")).toHaveLength(2);
  });

  it("asks for review again when a submission is instructed again after its anchors were created", async () => {
    await seedAnchors(svc);
    expect((await svc.submit(P.operator, inventoryHeader("inventory"), [component("api")])).status).toBe("applied");
    const r = await svc.submit(P.steward, inventoryHeader("steward's changes"), [
      { op: "remove", ref: { key: "component:api" } },
      component("web", "repository:extra"),
    ]);
    expect(r.review.reasons).toEqual(["unknown_anchors", "removes_other_contributors"]);
    expect(topics(r.id, "review_requested")).toHaveLength(1);
    const anchor = await svc.submit(P.steward, anchorsHeader("extra repository"), [
      {
        op: "upsert_node",
        key: "repository:extra",
        type: "repository",
        attributes: { name: "extra" },
        evidence: [{ ref: "seed" }],
      },
    ]);
    await svc.review(P.steward2, anchor.id, "approve", "ok", anchor.diff_hash ?? "");
    await svc.idle();
    await rejects(svc.review(P.operator, r.id, "approve", "ok", r.diff_hash ?? ""), "STALE_DIFF");
    await svc.idle();
    expect(await svc.get(r.id)).toMatchObject({
      status: "pending_review",
      review: { reasons: ["removes_other_contributors"] },
    });
    expect(topics(r.id, "review_requested")).toHaveLength(2);
  });
});

describe("queue (DESIGN.md 5.9)", () => {
  const settle = () => new Promise((resolve) => setImmediate(resolve));

  /** S0 waits for review on inventory/demo; S2, auto-approved, fails transiently in the middle of its apply. */
  async function halfApplied(
    s: SubmissionService,
    arm: () => void,
    crashed: () => boolean,
  ): Promise<{ s0: string; s2: string }> {
    await seedAnchors(s);
    expect((await s.submit(P.operator, inventoryHeader("inventory"), [component("api")])).status).toBe("applied");
    const s0 = await s.submit(P.steward, inventoryHeader("steward removes api"), [
      { op: "remove", ref: { key: "component:api" } },
    ]);
    expect(s0.status).toBe("pending_review");
    arm();
    const s2 = await s.submit(
      P.operator,
      inventoryHeader("operator adds web"),
      [component("api"), component("web")],
      0,
    );
    for (let k = 0; k < 10_000 && !crashed(); k++) await settle();
    expect(fakeDb().submissions.get(s2.id)?.status).toBe("applying");
    expect(fakeDb().graphs.get("inventory/demo")?.state).toBe("applying");
    return { s0: s0.id, s2: s2.id };
  }

  it("applies nothing on a graph while another submission's apply waits for its retry", async () => {
    let armed = false;
    let crashes = 0;
    const s = await service(fakeStore(), {
      beforeBatch: (step) => {
        if (armed && step === "nodes" && crashes++ === 0)
          throw Object.assign(new Error("simulated crash"), { code: "ServiceUnavailable" });
      },
    });
    const { s0, s2 } = await halfApplied(
      s,
      () => {
        armed = true;
      },
      () => crashes > 0,
    );
    const before = await s.get(s0);
    await s.review(P.operator, s0, "approve", "ok", before.diff_hash ?? "");
    await s.idle();
    expect((await s.get(s2)).status).toBe("applied");
    // S0 is instructed again against the state that includes S2, and its diff changed.
    expect(await s.get(s0)).toMatchObject({ status: "pending_review", reinstructed_count: 1 });
    expect(
      fakeDb().nodes.get(
        [...fakeDb().nodes.keys()].find((k) => fakeDb().nodes.get(k)?.natural_key === "component:api") ?? "",
      )?.retired,
    ).toBe(false);
  });

  it("resumes the interrupted apply before older approved or instructing submissions", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const dataDir = await tempDataDir();
      let armed = false;
      let crashes = 0;
      const crashing = await service(fakeStore(), {
        dataDir,
        beforeBatch: (step) => {
          if (armed && step === "nodes" && ++crashes > 0)
            throw Object.assign(new Error("simulated crash"), { code: "ServiceUnavailable" });
        },
      });
      const { s0, s2 } = await halfApplied(
        crashing,
        () => {
          armed = true;
        },
        () => crashes > 0,
      );
      // S0 was approved while S2 was applying, then the process stopped (its retry timer never fires).
      const r0 = fakeDb().submissions.get(s0);
      if (r0)
        Object.assign(r0, {
          status: "approved",
          approved_diff_hash: r0.diff_hash,
          decided_by: "operator",
          decided_at: "2026-10-13T09:00:00.000Z",
          review_mode: "human",
        });
      const restarted = await service(fakeStore(), { dataDir });
      await restarted.resume();
      await restarted.idle();
      expect((await restarted.get(s2)).status).toBe("applied");
      expect(await restarted.get(s0)).toMatchObject({ status: "pending_review", reinstructed_count: 1 });
    } finally {
      vi.useRealTimers();
    }
  });

  it("resumes the apply of an auto-approved submission after a transient failure", async () => {
    let failures = 0;
    let armed = false;
    const s = await service(fakeStore(), {
      beforeBatch: (step) => {
        if (armed && step === "nodes" && failures === 0) {
          failures++;
          throw Object.assign(new Error("transient"), { code: "Neo.TransientError.General.Unknown" });
        }
      },
    });
    await seedAnchors(s);
    armed = true;
    const r = await s.submit(P.operator, inventoryHeader("inventory"), [component("api")], 0);
    await s.idle();
    expect(failures).toBe(1);
    expect((await s.get(r.id)).status).toBe("applied");
    expect(fakeDb().graphs.get("inventory/demo")?.state).toBe("active");
  });
});

describe("failed apply (DESIGN.md 5.8)", () => {
  it("hands the graph back when an apply fails for good", async () => {
    let armed = false;
    const s = await service(fakeStore(), {
      beforeBatch: (step) => {
        if (armed && step === "nodes") throw new Error("disk full");
      },
    });
    await seedAnchors(s);
    armed = true;
    const r = await s.submit(P.operator, inventoryHeader("inventory"), [component("api")], 0);
    await s.idle();
    expect(await s.get(r.id)).toMatchObject({ status: "failed", failure: "instruct: disk full" });
    expect(fakeDb().graphs.get("inventory/demo")).toMatchObject({ state: "active", applying_submission: null });
  });
});

describe("origin (DESIGN.md 6.2)", () => {
  it("takes the tool of the origin from the authenticated principal, not from the header", async () => {
    await seedAnchors(svc);
    const r = await svc.submit(
      P.operator,
      { ...inventoryHeader("a person claiming a tool"), tool: { name: "codegraph", version: "1.6.2" } },
      [component("api")],
    );
    expect(r.status).toBe("applied");
    expect(r.tool).toMatchObject({ name: "codegraph" });
    const api = [...fakeDb().nodes.values()].find((n) => n.natural_key === "component:api");
    expect(api).toMatchObject({ origin_principal: "operator", origin_person: "operator" });
    expect(api?.origin_tool).toBeUndefined();
    expect(api?.origin_tool_version).toBeUndefined();
  });
});

describe("evidence-only submissions (DESIGN.md 5.1)", () => {
  const note = (): import("../../src/contract/index.ts").DeltaItem => ({
    op: "add_evidence",
    ref: { key: "component:api" },
    evidence: [{ family: "inference", target: { uri: "kanopai://note/1" } }],
  });

  it("refuses a perimeter from a principal that may only add evidence, and does not make it a contributor", async () => {
    await seedAnchors(svc);
    await svc.submit(P.operator, inventoryHeader("inventory"), [component("api")]);
    const header = { ...inventoryHeader("a note"), scope: undefined };
    await rejects(
      svc.submit(P.reader, { ...header, perimeter: { covers: "nothing", coverage: "partial" } }, [note()]),
      "FORBIDDEN",
    );
    await rejects(
      svc.validateDelta(P.reader, { ...header, perimeter: { covers: "nothing", coverage: "partial" } }, [note()]),
      "FORBIDDEN",
    );
    const r = await svc.submit(P.reader, header, [note()]);
    expect(r.status).toBe("applied");
    expect(fakeDb().graphs.get("inventory/demo")).toMatchObject({ coverage: "complete", contributors: ["operator"] });
  });
});

describe("arbitration (DESIGN.md 4.6)", () => {
  it("refuses to overrule evidence held in another graph, and reviews the overrule of someone else's evidence", async () => {
    await seedAnchors(svc);
    await svc.submit(P.operator, inventoryHeader("inventory"), [component("api")]);
    const contrary = { family: "inference" as const, polarity: "contradicts" as const, target: { uri: "kanopai://x" } };
    const c = await svc.submit(P.reader, { ...inventoryHeader("contrary"), scope: undefined }, [
      { op: "add_evidence", ref: { key: "component:api" }, evidence: [contrary] },
    ]);
    await svc.review(P.operator, c.id, "approve", "recorded", c.diff_hash ?? "");
    await svc.idle();
    const contraryId = [...fakeDb().evidence.values()].find((e) => e.polarity === "contradicts")?.id as string;
    const inline = { family: "inference" as const, target: { uri: "kanopai://analysis/r1" } };
    await svc.submit(P.agent, functionalHeader("rules"), [{ ...rule("R1"), evidence: [inline] }]);
    const foreignEvidence = [...fakeDb().evidence.values()].find((e) => e.graph_id === "functional/demo" && e.holder_id)
      ?.id as string;
    expect(foreignEvidence).toBeDefined();
    const human = (overrules: string[]) => ({
      family: "human" as const,
      target: { uri: "kanopai://workshop/1" },
      overrules,
    });
    // An arbitration on inventory/demo cannot reach into the functional graph.
    const foreign = await svc
      .submit(P.operator, { ...inventoryHeader("reach out"), scope: undefined }, [
        { op: "add_evidence", ref: { key: "component:api" }, evidence: [human([foreignEvidence])] },
      ])
      .catch((e: { code: string; details: { errors: { code: string }[] } }) => e);
    expect(foreign).toMatchObject({ code: "VALIDATION_FAILED" });
    expect((foreign as { details: { errors: { code: string }[] } }).details.errors.map((e) => e.code)).toEqual([
      "overrule_foreign_evidence",
    ]);
    const a = await svc.submit(P.operator, { ...inventoryHeader("arbitration"), scope: undefined }, [
      { op: "add_evidence", ref: { key: "component:api" }, evidence: [human([contraryId])] },
    ]);
    expect(a.review.reasons).toEqual(["removes_other_contributors"]);
  });
});

describe("overwrites (VISION 5.2)", () => {
  it("reviews a delta that changes an element another principal created, not one that changes its own", async () => {
    await seedAnchors(svc);
    await svc.submit(P.operator, inventoryHeader("inventory"), [component("api")]);
    const own = await svc.submit(P.operator, inventoryHeader("rename own"), [
      { ...component("api"), label: "API gateway" },
    ]);
    expect(own.status).toBe("applied");
    const other = await svc.submit(P.steward, inventoryHeader("rename someone else's"), [
      { ...component("api"), label: "Public API" },
    ]);
    expect(other.status).toBe("pending_review");
    expect(other.review.reasons).toEqual(["removes_other_contributors"]);
    expect(other.diff?.removes_other_contributors).toBe(1);
    // Adding evidence to it is not an overwrite.
    const more = await svc.submit(P.steward, inventoryHeader("more evidence"), [
      {
        ...component("api"),
        label: "API gateway",
        evidence: [{ ref: "doc" }, { family: "human", target: { uri: "kanopai://workshop/2" } }],
      },
    ]);
    expect(more.review.reasons).toEqual([]);
  });
});

describe("rights on removals (DESIGN.md 6.2)", () => {
  const codes = (e: unknown) =>
    ((e as { details?: { errors?: { code: string }[] } }).details?.errors ?? []).map((x) => x.code);

  it("refuses to retire an anchor outside the principal's write.anchors, or a governance element", async () => {
    await seedAnchors(svc);
    const x = await svc.submit(P.steward, anchorsHeader("project x"), [
      { op: "upsert_node", key: "project:x", type: "project", attributes: { name: "X" }, evidence: [{ ref: "seed" }] },
    ]);
    await svc.review(P.steward2, x.id, "approve", "ok", x.diff_hash ?? "");
    await svc.idle();
    const anchor = await svc
      .submit(P.operator, anchorsHeader("drop project x"), [{ op: "remove", ref: { anchor: "project:x" } }])
      .catch((e: unknown) => e);
    expect(anchor).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(codes(anchor)).toEqual(["forbidden_anchor"]);

    await svc.syncCatalog();
    // Outside the governance operations, only a steward writes the governance graph (5.11).
    const release = await svc
      .submit(P.operator, { graph: "governance", ontology: "governance@1.1.0", title: "drop a release" }, [
        { op: "remove", ref: { key: "ontology:technical@1.0.0" } },
      ])
      .catch((e: unknown) => e);
    expect(release).toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("unresolved_anchor (DESIGN.md 3.2)", () => {
  const billing = {
    op: "upsert_node" as const,
    key: "unresolved_anchor:external_system:billing",
    type: "unresolved_anchor",
    attributes: { anchor_type: "external_system", name: "billing" },
    gap: { reason: "unresolved_anchor" as const },
    evidence: [{ ref: "analysis" }],
  };
  const concerns = (r: string) => ({
    op: "upsert_link" as const,
    type: "rule_concerns",
    source: { key: `rule:${r}` },
    target: { key: billing.key },
    evidence: [{ ref: "analysis" }],
  });

  it("stands for an anchor of its type in the same submission and later ones, without becoming an anchor", async () => {
    await seedAnchors(svc);
    const first = await svc.submit(P.agent, functionalHeader("rules"), [rule("R1"), billing, concerns("R1")]);
    expect(first.status).toBe("applied");
    const node = [...fakeDb().nodes.values()].find((n) => n.natural_key === billing.key);
    expect(node).toMatchObject({ type: "unresolved_anchor", status: "gap", name: "billing" });
    expect(node?.anchor_type).toBeUndefined();
    const report = await svc.validateDelta(P.agent, { ...functionalHeader("more"), scope: undefined }, [
      rule("R2"),
      concerns("R2"),
    ]);
    expect(report.errors).toEqual([]);
    const second = await svc.submit(P.agent, { ...functionalHeader("more"), scope: undefined }, [
      rule("R2"),
      concerns("R2"),
    ]);
    expect(second.status).toBe("applied");
  });
});

describe("re-index support (DESIGN.md 8.5, decision D09)", () => {
  const T = "technical/demo";
  const methods: [string, string, number][] = [
    ["a.cpp", "A::f", 1],
    ["a.cpp", "A::g", 10],
  ];
  const calls = (strong: number) => ({
    op: "upsert_link" as const,
    type: "calls",
    source: { key: methodKey("a.cpp", "A::f") },
    target: { key: methodKey("a.cpp", "A::g") },
    attributes: { occurrences: 1, strong_occurrences: strong },
    evidence: [{ ref: strong > 0 ? "run" : "run_weak" }],
  });
  const header = (title: string) => {
    const h = technicalHeader(title);
    return {
      ...h,
      evidence_catalog: {
        ...h.evidence_catalog,
        run_weak: { family: "inference" as const, target: { uri: "codegraph://demo/run#weak" } },
      },
    };
  };
  const link = () =>
    fakeDb().links.get(linkId(T, "depends_on", `calls(${methodKey("a.cpp", "A::f")}->${methodKey("a.cpp", "A::g")})`))
      ?.props;

  it("computes the level of a re-indexed link from the evidence of this run, not from the previous run's", async () => {
    await seedAnchors(svc);
    await svc.submit(P.codegraph, header("strong"), [...technicalItems(methods), calls(1)]);
    expect(link()).toMatchObject({ support_family: "tool", confidence: "asserted" });
    const weak = await svc.submit(P.codegraph, header("weak"), [...technicalItems(methods), calls(0)]);
    expect(weak.status).toBe("applied");
    expect(link()).toMatchObject({ support_family: "inference", confidence: "hypothesis", status: "hypothesis" });
    // The evidence of the previous run stays held (history), it only stops counting.
    expect(link()?.evidence_ids).toHaveLength(2);
    const strong = await svc.submit(P.codegraph, header("strong again"), [...technicalItems(methods), calls(1)]);
    expect(strong.status).toBe("applied");
    expect(link()).toMatchObject({ support_family: "tool", confidence: "asserted" });
  });
});

describe("a producer's own inline evidence under replace (DESIGN.md 4.1)", () => {
  const methods: [string, string, number][] = [["a.cpp", "A::f", 1]];
  const ruleLink = (evidence: UpsertLinkItem["evidence"]): UpsertLinkItem => ({
    ...implementsRule("a.cpp", "A::f", "R1"),
    evidence,
  });
  const codeOnMethod = {
    family: "code" as const,
    target: { element: { key: methodKey("a.cpp", "A::f"), graph: "technical/demo" } },
    citation: "a.cpp:1",
  };
  const stored = () =>
    [...fakeDb().links.values()].find((l) => l.props.link_type === "implements_rule" && l.props.retired !== true)
      ?.props;

  it("stops counting when the producer re-states the element without it, and counts again when cited", async () => {
    await seedAnchors(svc);
    await svc.submit(P.codegraph, technicalHeader("index"), technicalItems(methods));
    const first = await svc.submit(P.agent, functionalHeader("code", true), [rule("R1"), ruleLink([codeOnMethod])]);
    expect(first.status).toBe("applied");
    expect(stored()).toMatchObject({ support_family: "code", confidence: "asserted" });
    const weak = await svc.submit(P.agent, functionalHeader("inference only", true), [
      rule("R1"),
      ruleLink([{ ref: "analysis" }]),
    ]);
    expect(weak.status).toBe("applied");
    expect(stored()).toMatchObject({ support_family: "inference", confidence: "hypothesis", status: "hypothesis" });
    // The withdrawn evidence stays held (history), it only stops counting.
    expect(stored()?.evidence_ids).toHaveLength(2);
    const again = await svc.submit(P.agent, functionalHeader("code again", true), [
      rule("R1"),
      ruleLink([codeOnMethod]),
    ]);
    expect(again.status).toBe("applied");
    expect(stored()).toMatchObject({ support_family: "code", confidence: "asserted" });
  });

  it("keeps counting the evidence another principal deposited", async () => {
    await seedAnchors(svc);
    await svc.submit(P.codegraph, technicalHeader("index"), technicalItems(methods));
    await svc.submit(P.agent, functionalHeader("rules", true), [rule("R1"), ruleLink([{ ref: "analysis" }])]);
    const human = await svc.submit(P.operator, functionalHeader("workshop"), [
      ruleLink([{ family: "human", target: { uri: "kanopai://workshop/2026-10-14" } }]),
    ]);
    expect(human.status).toBe("applied");
    expect(stored()).toMatchObject({ support_family: "human", confidence: "confirmed" });
    await svc.submit(P.agent, functionalHeader("rules again", true), [rule("R1"), ruleLink([{ ref: "analysis" }])]);
    expect(stored()).toMatchObject({ support_family: "human", confidence: "confirmed" });
  });
});

describe("evidence that targets a declared gap (DESIGN.md 4.2)", () => {
  const gapFile = (path: string, reason: "missing_source" | "parse_failure") => ({
    ...file(path),
    gap: { reason, detail: `${path}: ${reason}` },
  });
  const ruleCiting = (id: string, path: string) => ({
    ...rule(id),
    evidence: [{ family: "code" as const, target: { element: { key: fileKey(path), graph: "technical/demo" } } }],
  });
  const ruleProps = (id: string) => [...fakeDb().nodes.values()].find((n) => n.natural_key === `rule:${id}`);

  it("does not resolve code evidence to a node whose source is missing, and does to one partly read", async () => {
    await seedAnchors(svc);
    const index = await svc.submit(P.codegraph, technicalHeader("index"), [
      gapFile("gone.cpp", "missing_source"),
      gapFile("odd.cpp", "parse_failure"),
    ]);
    expect(index.status).toBe("applied");
    const r = await svc.submit(P.agent, functionalHeader("rules"), [
      ruleCiting("R1", "gone.cpp"),
      ruleCiting("R2", "odd.cpp"),
    ]);
    expect(r.status).toBe("applied");
    expect(ruleProps("R1")).toMatchObject({ support_family: "inference", confidence: "hypothesis" });
    expect(ruleProps("R2")).toMatchObject({ support_family: "code", confidence: "asserted" });
    const evidence = [...fakeDb().evidence.values()].filter((e) => e.declared_family === "code");
    expect(evidence.map((e) => e.resolution).sort()).toEqual(["resolved", "unresolved"]);
  });
});

describe("completeness probe (DESIGN.md 5.4)", () => {
  it("never counts a link this submission retires, however many it retires", async () => {
    const s = await service(fakeStore(), { lookupBatch: 2 });
    await seedAnchors(s);
    const methods: [string, string, number][] = [1, 2, 3, 4].map((k) => ["a.cpp", `A::m${k}`, k * 10]);
    await s.submit(P.codegraph, technicalHeader("index"), technicalItems(methods));
    const unlink = (qn: string) => ({
      op: "remove" as const,
      ref: { key: `contains(${"file:a.cpp"}->${methodKey("a.cpp", qn)})`, link_type: "contains" },
    });
    const items = technicalItems(methods).filter((it) => it.op === "upsert_node" && it.type === "method");
    const r = await s.submit(P.codegraph, technicalHeader("drop containment", false), [
      ...items.slice(0, 3),
      unlink("A::m1"),
      unlink("A::m2"),
      unlink("A::m4"),
    ]);
    expect(r.diff?.totals.links.retired).toBe(3);
    const c = r.diff?.completeness.find((x) => x.constraint === "symbols_are_contained");
    expect(c?.violations).toBe(2);
    expect(c?.sample).toEqual([methodKey("a.cpp", "A::m1"), methodKey("a.cpp", "A::m2")]);
  });
});

describe("links of other graphs (DESIGN.md 4.7)", () => {
  it("classifies them in batches, with the fallback keys of the retired endpoints", async () => {
    const s = await service(fakeStore(), { lookupBatch: 2 });
    await seedAnchors(s);
    const before: [string, string, number][] = [1, 2, 3].map((k) => ["a.cpp", `A::m${k}`, k * 10]);
    await s.submit(P.codegraph, technicalHeader("index"), technicalItems(before));
    const rules = [1, 2, 3].flatMap((k) => [rule(`R${k}`), implementsRule("a.cpp", `A::m${k}`, `R${k}`)]);
    expect((await s.submit(P.agent, functionalHeader("rules"), rules)).status).toBe("applied");
    // Renamed in place: same file and line, another name (fallback key [file_path, start_line]).
    const after: [string, string, number][] = [1, 2, 3].map((k) => ["a.cpp", `A::n${k}`, k * 10]);
    const r = await s.submit(P.codegraph, technicalHeader("rename"), technicalItems(after));
    expect(r.diff?.link_states_elsewhere).toMatchObject({ examined: 3, derived: 3, orphaned: 0 });
    expect(r.diff?.breaks_elsewhere.total).toBe(3);
    const impacts = await s.diffSection(r.id, "impacts");
    expect(impacts.items.map((i) => (i as { endpoint_key: string }).endpoint_key).sort()).toEqual(
      before.map(([p, q]) => methodKey(p, q)),
    );
    expect(impacts.items.every((i) => (i as { cause: string }).cause === "fallback_key_match")).toBe(true);
  });
});

describe("import (DESIGN.md 9)", () => {
  const F = "functional/demo";
  const origin = (principal: string, team: string) => ({
    principal,
    principal_kind: "tool" as const,
    team,
    submission_id: "s-20261001T000000Z-aaaaaaaaaaaaaaaa",
    at: "2026-10-01T00:00:00.000Z",
    instance: "hub",
  });
  const claim = (key: string, by: { principal: string; team: string }, family: "document" | "human") => ({
    ...rule(key),
    origin: origin(by.principal, by.team),
    evidence: [{ family, target: { uri: `kanopai://doc/${key}` }, note: "The SPEC says so.", deposited_by: by }],
  });
  const importHeader = (owner?: string) => ({
    ...functionalHeader("import of functional/demo"),
    imported_from: { instance: "hub", exported_at: "2026-10-01T00:00:00.000Z", ...(owner ? { owner } : {}) },
  });
  const ruleNode = (key: string) => fakeDb().nodes.get(nodeId(F, `rule:${key}`));
  const evidenceOf = (key: string) =>
    [...fakeDb().evidence.values()].filter((e) => e.holder_id === nodeId(F, `rule:${key}`));

  const workshopBot: Principal = {
    id: "workshop-bot",
    kind: "tool",
    team: "platform",
    roles: [],
    evidence_families: ["human", "inference"],
    write: { graphs: [], anchors: [] },
    acts_for: [],
  };

  async function imported() {
    svc = await service(fakeStore(), { principals: registry([...Object.values(P), workshopBot]) });
    await seedAnchors(svc);
    const r = await svc.submit(P.steward, importHeader("team-demo"), [
      claim("R1", { principal: "workshop-bot", team: "platform" }, "human"),
      claim("R2", { principal: "ghost", team: "elsewhere" }, "human"),
      claim("R3", { principal: "operator", team: "team-demo" }, "human"),
      claim("R4", { principal: "agent", team: "platform" }, "human"),
    ]);
    if (r.status === "pending_review") await svc.review(P.steward2, r.id, "approve", "ok", r.diff_hash ?? "");
    await svc.idle();
    return r;
  }

  it("verifies an evidence against the rights of its own principal here, not the defaults of its kind", async () => {
    await imported();
    // workshop-bot is a tool that may deposit human here, which the defaults of its kind (tool) would have lowered.
    expect(evidenceOf("R1")[0]).toMatchObject({ family: "human", principal: "workshop-bot", team: "platform" });
    expect(ruleNode("R1")).toMatchObject({ support_family: "human" });
    // agent may not deposit human here.
    expect(evidenceOf("R4")[0]).toMatchObject({ family: "inference", declared_family: "human", principal: "agent" });
    // operator is a person known here: human is one of its families.
    expect(evidenceOf("R3")[0]).toMatchObject({ family: "human", principal: "operator" });
  });

  it("caps at inference what a principal this instance does not know declared, and keeps who it was", async () => {
    await imported();
    expect(evidenceOf("R2")[0]).toMatchObject({
      family: "inference",
      declared_family: "human",
      principal: "ghost",
      team: "elsewhere",
    });
    expect(ruleNode("R2")).toMatchObject({ support_family: "inference", origin_principal: "ghost" });
  });

  it("gives a graph it creates to the owner declared by the source, not to the importer's team", async () => {
    await imported();
    expect(fakeDb().graphs.get(F)?.owner).toBe("team-demo");
  });

  it("falls back to the importer's team when the file declares no owner", async () => {
    await seedAnchors(svc);
    const r = await svc.submit(P.steward, importHeader(), [
      claim("R1", { principal: "agent", team: "platform" }, "document"),
    ]);
    if (r.status === "pending_review") await svc.review(P.steward2, r.id, "approve", "ok", r.diff_hash ?? "");
    await svc.idle();
    expect(fakeDb().graphs.get(F)?.owner).toBe("platform");
  });

  it("refuses deposited_by from a principal that is not an importer", async () => {
    await seedAnchors(svc);
    const r = await svc.validateDelta(P.agent, functionalHeader("not an import"), [
      {
        ...rule("R1"),
        evidence: [
          {
            family: "document",
            target: { uri: "kanopai://doc/x" },
            deposited_by: { principal: "agent", team: "platform" },
          },
        ],
      },
    ]);
    expect(r.errors.map((e) => `${e.code}@${e.path}`)).toEqual(["invalid_evidence@evidence.0.deposited_by"]);
  });

  it("gives the same evidence id with or without deposited_by, so a re-import changes nothing", () => {
    const spec = { family: "document", target: { uri: "kanopai://doc/x" } } as const;
    expect(evidenceId({ holderId: "n-1", spec })).toBe(
      evidenceId({ holderId: "n-1", spec: { ...spec, deposited_by: { principal: "agent", team: "platform" } } }),
    );
  });
});

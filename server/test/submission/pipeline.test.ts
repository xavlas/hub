import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DeltaItem, EvidenceSpec, SubmissionHeader } from "../../src/contract/index.ts";
import { anchorNodeId, evidenceId, linkId, nodeId } from "../../src/core/index.ts";
import type { SubmissionService } from "../../src/submission/index.ts";
import { fakeDb, fakeStore, resetFakeDb } from "./fake-store.ts";
import {
  anchorItems,
  anchorsHeader,
  CATALOG_VERSIONS,
  component,
  functionalHeader,
  implementsRule,
  inventoryHeader,
  methodKey,
  P,
  rule,
  service,
  technicalHeader,
  technicalItems,
  tempDataDir,
  uses,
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

const T = "technical/demo";
const F = "functional/demo";
const methodId = (path: string, qn: string) => nodeId(T, methodKey(path, qn));
const ruleId = (r: string) => nodeId(F, `rule:${r}`);
const notifications = () =>
  [...fakeDb().events.values()].filter((e) => e.kind === "notification").map((e) => `${e.topic}:${e.audience}`);

describe("no self-approval (DESIGN.md 5.7)", () => {
  it("refuses the submitter, a steward on its own submission, and names who can review", async () => {
    const own = await svc.submit(P.steward, anchorsHeader(), anchorItems());
    expect(own.status).toBe("pending_review");
    await expect(svc.review(P.steward, own.id, "approve", "me", own.diff_hash ?? "")).rejects.toMatchObject({
      code: "FORBIDDEN",
      hint: expect.stringMatching(/Another person who can review anchors/),
    });
    await expect(svc.review(P.steward, own.id, "reject", "me")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await svc.review(P.steward2, own.id, "approve", "other steward", own.diff_hash ?? "");
    await svc.idle();
    expect((await svc.get(own.id)).status).toBe("applied");
  });

  it("refuses the person and the team a submission was made on behalf of, and accepts another reviewer", async () => {
    await seedAnchors(svc);
    await svc.submit(P.codegraph, technicalHeader("index"), technicalItems([["a.cpp", "A::f", 1]]));
    await svc.submit(P.agent, functionalHeader("rules"), [rule("R1"), implementsRule("a.cpp", "A::f", "R1")]);
    const breaking = async (behalf: { person?: string; team?: string }, n: number) => {
      const r = await svc.submit(
        P.codegraph,
        { ...technicalHeader(`re-index ${n}`), on_behalf_of: behalf },
        technicalItems([["a.cpp", `A::g${n}`, 1]]),
      );
      expect(r.status).toBe("pending_review");
      return r;
    };
    const byPerson = await breaking({ person: "operator" }, 1);
    await expect(svc.review(P.operator, byPerson.id, "reject", "mine")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(svc.review(P.codegraph, byPerson.id, "reject", "tool")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await svc.review(P.steward, byPerson.id, "reject", "someone else");
    const byTeam = await breaking({ team: "team-demo" }, 2);
    await expect(svc.review(P.operator, byTeam.id, "reject", "my team")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await svc.review(P.steward, byTeam.id, "reject", "another team");
  });

  it("refuses the person a tool may act for even when the tool left on_behalf_of out", async () => {
    await seedAnchors(svc);
    await svc.submit(P.codegraph, technicalHeader("index"), technicalItems([["a.cpp", "A::f", 1]]));
    await svc.submit(P.agent, functionalHeader("rules"), [rule("R1"), implementsRule("a.cpp", "A::f", "R1")]);
    // operator owns team-demo, the tool's key and the tool's acts_for, but the header names nobody.
    const silent = await svc.submit(P.codegraph, technicalHeader("re-index"), technicalItems([["a.cpp", "A::g", 1]]));
    expect(silent.status).toBe("pending_review");
    await expect(svc.review(P.operator, silent.id, "approve", "mine", silent.diff_hash ?? "")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(svc.review(P.operator, silent.id, "reject", "mine")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await svc.review(P.steward, silent.id, "reject", "someone else");
  });
});

describe("first submissions", () => {
  it("reviews anchors always, then auto-approves a technical graph that breaks nothing", async () => {
    await seedAnchors(svc);
    const app = fakeDb().nodes.get(anchorNodeId("application:demo"));
    expect(app?.status).toBe("asserted");
    expect(app?.confidence).toBe("confirmed");
    expect(fakeDb().anchors.has(anchorNodeId("application:demo"))).toBe(true);

    const r = await svc.submit(
      P.codegraph,
      technicalHeader("first index"),
      technicalItems([
        ["a.cpp", "A::keep", 3],
        ["b.cpp", "B::f", 5],
      ]),
    );
    expect(r.status).toBe("applied");
    expect(r.review.mode).toBe("auto");
    expect(r.diff?.graph_created).toBe(true);
    expect(r.diff?.totals.nodes.created).toBe(4);
    expect(r.diff?.totals.links.created).toBe(2);
    const m = fakeDb().nodes.get(methodId("a.cpp", "A::keep"));
    expect(m).toMatchObject({ confidence: "asserted", status: "asserted", support_family: "tool", retired: false });
    expect(m).toMatchObject({ origin_tool: "codegraph-demo", origin_tool_version: "1.6.2" });
    const g = fakeDb().graphs.get(T);
    expect(g).toMatchObject({ version: 1, owner: "team-demo", state: "active" });
    expect(g?.counts.nodes).toBe(4);
    expect(notifications()).toEqual(
      expect.arrayContaining(["auto_approved:team-demo", "applied:codegraph-demo", "review_requested:role:steward"]),
    );

    // A second identical run reaffirms everything and writes nothing.
    const again = await svc.submit(
      P.codegraph,
      technicalHeader("same index"),
      technicalItems([
        ["a.cpp", "A::keep", 3],
        ["b.cpp", "B::f", 5],
      ]),
    );
    expect(again.status).toBe("applied");
    expect(again.diff?.totals.nodes).toMatchObject({ created: 0, updated: 0, reaffirmed: 4, retired: 0 });
    expect(again.diff?.totals.links).toMatchObject({ created: 0, reaffirmed: 2 });
    expect(fakeDb().graphs.get(T)?.version).toBe(2);
  });

  it("makes a submission with an unknown type invalid", async () => {
    await seedAnchors(svc);
    await rejects(
      svc.submit(P.codegraph, technicalHeader("bad"), [
        { op: "upsert_node", key: "x:1", type: "no_such_type", evidence: [{ ref: "run" }] },
      ]),
      "VALIDATION_FAILED",
    );
    const list = await svc.list({ graph_id: T }, P.codegraph);
    expect(list.items.map((s) => s.status)).toEqual(["invalid"]);
    expect(fakeDb().graphs.has(T)).toBe(false);
  });

  it("reports an unknown endpoint as an instruction error", async () => {
    await seedAnchors(svc);
    await svc.submit(P.codegraph, technicalHeader("index"), technicalItems([["a.cpp", "A::f", 1]]));
    await rejects(
      svc.submit(P.agent, functionalHeader("rules"), [rule("R1"), implementsRule("a.cpp", "A::nope", "R1")]),
      "VALIDATION_FAILED",
    );
  });
});

describe("several graphs of one scope (DESIGN.md 5.3, cardinality many_per_scope)", () => {
  const SCOPE = ["application:demo", "repository:demo"];
  const header = (graph: string, ontology = "database@1.1.0"): SubmissionHeader => ({
    graph,
    ontology,
    title: `Oracle schema of ${graph}`,
    scope: SCOPE,
    replace_scope: "graph",
    evidence_catalog: { ddl: { family: "inference", target: { uri: "kanopai-ddl:demo" } } },
  });
  const schema = (name: string): DeltaItem => ({
    op: "upsert_node",
    key: `schema:${name}`,
    type: "schema",
    attributes: { name },
    evidence: [{ ref: "ddl" }],
  });
  const refused = (h: SubmissionHeader, message: string) =>
    expect(svc.open(P.operator, h)).rejects.toMatchObject({
      code: "INVALID_ARGUMENT",
      message: expect.stringContaining(message),
    });

  it("creates database/demo and database/demo-audit on the same scope, and refuses any other id", async () => {
    await seedAnchors(svc);
    for (const [graph, owner] of [
      ["database/demo", "DEMO"],
      ["database/demo-audit", "AUDIT"],
    ] as const) {
      const r = await svc.submit(P.operator, header(graph), [schema(owner)]);
      expect(r.status, graph).toBe("applied");
      expect(fakeDb().graphs.get(graph)).toMatchObject({
        ontology: "database",
        ontology_version: "1.1.0",
        scope: SCOPE,
      });
    }
    expect(fakeDb().nodes.get(nodeId("database/demo-audit", "schema:AUDIT"))?.type).toBe("schema");
    for (const graph of ["database/demo_audit", "database/demoaudit", "database/other-audit"])
      await refused(header(graph), 'has id "database/demo[-<suffix>]"');
  });

  it("keeps exactly one id per scope for one_per_scope: database 1.0.0 and technical refuse a suffix", async () => {
    await seedAnchors(svc);
    await refused(header("database/demo-audit", "database@1.0.0"), 'has id "database/demo", not "database/demo-audit"');
    await refused({ ...technicalHeader("suffixed"), graph: "technical/demo-audit" }, 'has id "technical/demo"');
  });

  it("migrates a database graph written in 1.0.0 to 1.1.0 by a replace a steward reviews", async () => {
    await seedAnchors(svc);
    expect((await svc.submit(P.operator, header("database/demo", "database@1.0.0"), [schema("DEMO")])).status).toBe(
      "applied",
    );
    const r = await svc.submit(P.operator, header("database/demo"), [schema("DEMO")]);
    expect(r.status).toBe("pending_review");
    expect(r.review.reasons).toContain("ontology_version_change");
    await svc.review(P.steward, r.id, "approve", "database 1.1.0", r.diff_hash ?? "");
    await svc.idle();
    expect((await svc.get(r.id)).status).toBe("applied");
    expect(fakeDb().graphs.get("database/demo")?.ontology_version).toBe("1.1.0");
    expect((await svc.submit(P.operator, header("database/demo-audit"), [schema("AUDIT")])).status).toBe("applied");
  });
});

describe("review (DESIGN.md 5.7)", () => {
  it("refuses approval with unknown anchors, and instructs again once they exist", async () => {
    const r = await svc.submit(
      P.codegraph,
      technicalHeader("before the anchors"),
      technicalItems([["a.cpp", "A::f", 1]]),
    );
    expect(r.status).toBe("pending_review");
    expect(r.review.reasons).toEqual(["unknown_anchors"]);
    expect(r.diff?.unknown_anchors).toEqual(["application:demo", "repository:demo"]);
    await rejects(svc.review(P.codegraph, r.id, "approve", "tools never review", r.diff_hash ?? ""), "FORBIDDEN");
    await rejects(svc.review(P.reader, r.id, "approve", "no", r.diff_hash ?? ""), "FORBIDDEN");
    await rejects(svc.review(P.steward, r.id, "approve", "ok", r.diff_hash ?? ""), "UNKNOWN_ANCHORS");
    await seedAnchors(svc);
    await rejects(svc.review(P.steward, r.id, "approve", "ok", r.diff_hash ?? ""), "STALE_DIFF");
    await svc.idle();
    const done = await svc.get(r.id);
    expect(done.status).toBe("applied");
    expect(done.review.mode).toBe("auto");
  });

  it("refuses a stale diff hash", async () => {
    const r = await svc.submit(P.steward, anchorsHeader(), anchorItems());
    await rejects(svc.review(P.steward2, r.id, "approve", "ok", "0".repeat(64)), "STALE_DIFF");
    await rejects(svc.review(P.steward2, r.id, "approve", "ok"), "INVALID_ARGUMENT");
    await rejects(svc.review(P.operator, r.id, "approve", "ok", r.diff_hash ?? ""), "FORBIDDEN");
  });

  it("instructs an approved submission again when the hub moved; a changed diff returns to review", async () => {
    await seedAnchors(svc);
    const a = await svc.submit(P.steward, anchorsHeader("project x"), [
      { op: "upsert_node", key: "project:x", type: "project", attributes: { name: "X" }, evidence: [{ ref: "seed" }] },
    ]);
    const b = await svc.submit(P.steward, anchorsHeader("project y"), [
      { op: "upsert_node", key: "project:y", type: "project", attributes: { name: "Y" }, evidence: [{ ref: "seed" }] },
    ]);
    expect([a.status, b.status]).toEqual(["pending_review", "pending_review"]);
    await svc.review(P.steward2, a.id, "approve", "a", a.diff_hash ?? "");
    await svc.idle();
    await svc.review(P.steward2, b.id, "approve", "b", b.diff_hash ?? "");
    await svc.idle();
    const again = await svc.get(b.id);
    expect(again.status).toBe("pending_review");
    expect(again.reinstructed_count).toBe(1);
    expect(again.diff?.graph_version_before).toBe(2);
    expect(again.diff_hash).not.toBe(b.diff_hash);
    expect(notifications()).toEqual(expect.arrayContaining(["reinstructed:steward"]));
    await svc.review(P.steward2, b.id, "approve", "b again", again.diff_hash ?? "");
    await svc.idle();
    expect((await svc.get(b.id)).status).toBe("applied");
  });

  it("applies an approved submission whose diff did not change although the hub moved", async () => {
    await seedAnchors(svc);
    await svc.submit(
      P.codegraph,
      technicalHeader("index"),
      technicalItems([
        ["a.cpp", "A::f", 1],
        ["a.cpp", "A::g", 2],
      ]),
    );
    await svc.submit(P.agent, functionalHeader("rules"), [rule("R1"), implementsRule("a.cpp", "A::g", "R1")]);
    const r = await svc.submit(P.codegraph, technicalHeader("re-index"), technicalItems([["a.cpp", "A::f", 1]]));
    expect(r.status).toBe("pending_review");
    const other = await svc.submit(P.steward, anchorsHeader("project x"), [
      { op: "upsert_node", key: "project:x", type: "project", attributes: { name: "X" }, evidence: [{ ref: "seed" }] },
    ]);
    await svc.review(P.steward2, other.id, "approve", "x", other.diff_hash ?? "");
    await svc.idle();
    await svc.review(P.steward, r.id, "approve", "ok", r.diff_hash ?? "");
    await svc.idle();
    const done = await svc.get(r.id);
    expect(done.status).toBe("applied");
    expect(done.reinstructed_count).toBe(0);
    expect(done.review).toMatchObject({ mode: "human", decided_by: "steward" });
  });

  it("rejects and withdraws", async () => {
    const r = await svc.submit(P.steward, anchorsHeader(), anchorItems());
    await svc.review(P.steward2, r.id, "reject", "duplicate of another seed");
    expect((await svc.get(r.id)).status).toBe("rejected");
    expect(notifications()).toContain("rejected:steward");
    await rejects(svc.review(P.steward2, r.id, "approve", "x", r.diff_hash ?? ""), "INVALID_STATE");

    const w = await svc.submit(P.steward, anchorsHeader(), anchorItems());
    await rejects(svc.withdraw(P.operator, w.id), "FORBIDDEN");
    expect((await svc.withdraw(P.steward, w.id)).status).toBe("withdrawn");
    await rejects(svc.withdraw(P.steward, w.id), "INVALID_STATE");
    const { submission_id } = await svc.open(P.steward, anchorsHeader());
    expect((await svc.withdraw(P.steward, submission_id)).status).toBe("withdrawn");
  });
});

describe("apply (DESIGN.md 5.8)", () => {
  function projection() {
    const pick = (p: Record<string, unknown>) => ({
      status: p.status,
      confidence: p.confidence,
      retired: p.retired,
      link_state: p.link_state,
      natural_key: p.natural_key,
      evidence: Array.isArray(p.evidence_ids) ? p.evidence_ids.length : 0,
    });
    const db = fakeDb();
    return {
      nodes: Object.fromEntries([...db.nodes].map(([id, p]) => [id, pick(p)])),
      links: Object.fromEntries([...db.links].map(([id, l]) => [id, pick(l.props)])),
      evidence: db.evidence.size,
      events: [...db.events.values()].filter((e) => e.kind !== "notification").length,
      graph: { version: db.graphs.get(T)?.version, counts: db.graphs.get(T)?.counts, state: db.graphs.get(T)?.state },
    };
  }

  async function run(s: SubmissionService): Promise<string> {
    await seedAnchors(s);
    const methods = Array.from({ length: 9 }, (_, i) => ["a.cpp", `A::m${i}`, i + 1] as [string, string, number]);
    await s.submit(P.codegraph, technicalHeader("index"), technicalItems(methods));
    await s.submit(P.agent, functionalHeader("rules"), [rule("R1"), implementsRule("a.cpp", "A::m8", "R1")]);
    const r = await s.submit(P.codegraph, technicalHeader("re-index"), technicalItems(methods.slice(0, 5)));
    expect(r.status).toBe("pending_review");
    await s.review(P.steward, r.id, "approve", "ok", r.diff_hash ?? "");
    return r.id;
  }

  it("resumes an apply interrupted in the middle and reaches the same end state", async () => {
    const reference = await service(fakeStore(), { writeBatch: 2 });
    await run(reference);
    await reference.idle();
    const expected = projection();

    resetFakeDb();
    const dataDir = await tempDataDir();
    let crashes = 0;
    const crashing = await service(fakeStore(), {
      dataDir,
      writeBatch: 2,
      beforeBatch: (step, offset) => {
        if (step === "retire" && offset === 2 && crashes === 0) {
          crashes++;
          throw Object.assign(new Error("simulated crash"), { code: "ServiceUnavailable" });
        }
      },
    });
    const id = await run(crashing);
    // Wait for the simulated crash itself: a fixed 20 ms was too short on a loaded machine. The queue retries the
    // transient failure only after 1 s, so the half-applied state stays observable meanwhile.
    for (let waited = 0; crashes === 0 && waited < 5000; waited += 5) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(crashes).toBe(1);
    const half = fakeDb().submissions.get(id);
    expect(half?.status).toBe("applying");
    expect(half?.apply_step).toBe("retire");
    expect(fakeDb().graphs.get(T)?.state).toBe("applying");

    const restarted = await service(fakeStore(), { dataDir, writeBatch: 2 });
    await restarted.resume();
    await restarted.idle();
    await crashing.idle();
    expect(fakeDb().submissions.get(id)?.status).toBe("applied");
    expect(projection()).toEqual(expected);
  });
});

describe("replace scopes and removals (DESIGN.md 5.1)", () => {
  const I = "inventory/demo";
  const comp = (name: string) => fakeDb().nodes.get(nodeId(I, `component:${name}`));
  const usesId = (from: string, to: string) => linkId(I, "depends_on", `uses(component:${from}->component:${to})`);
  const usesLink = (from: string, to: string) => fakeDb().links.get(usesId(from, to))?.props;

  it("replaces the elements of one anchor, retires the links of retired nodes and keeps the rest", async () => {
    await seedAnchors(svc);
    const first = await svc.submit(P.operator, inventoryHeader("inventory"), [
      component("api", "repository:demo"),
      component("web"),
      component("db", "repository:demo"),
      uses("web", "api"),
      uses("api", "db"),
    ]);
    expect(first.status).toBe("applied");

    const r = await svc.submit(P.operator, inventoryHeader("repository components", ["repository:demo"]), [
      component("db", "repository:demo"),
    ]);
    expect(r.status).toBe("applied");
    expect(r.diff?.totals.nodes).toMatchObject({ retired: 1, reaffirmed: 1, created: 0 });
    expect(r.diff?.totals.links.retired).toBe(2);
    expect(comp("api")?.retired).toBe(true);
    expect(comp("web")?.retired).toBe(false);
    expect(comp("db")?.retired).toBe(false);
    // api -> db is under the scope by its source; web -> api follows its retired target.
    expect(usesLink("api", "db")?.retired).toBe(true);
    expect(usesLink("web", "api")?.retired).toBe(true);
    const retiredEvents = [...fakeDb().events.values()].filter(
      (e) => e.element_id === usesId("web", "api") && e.kind === "retired",
    );
    expect(retiredEvents.map((e) => e.reason)).toEqual(["endpoint_removed"]);

    // A replace scope that meets the graph scope covers the nodes without anchor_ref, not those of other anchors.
    const s = await svc.submit(P.operator, inventoryHeader("application components", ["application:demo"]), [
      component("cache", "application:demo"),
      uses("cache", "db"),
    ]);
    expect(s.status).toBe("applied");
    expect(s.diff?.totals.nodes).toMatchObject({ created: 1, retired: 1 });
    expect(comp("web")?.retired).toBe(true);
    expect(comp("db")?.retired).toBe(false);
    expect(usesLink("cache", "db")).toMatchObject({ retired: false, link_state: "intact" });
  });

  it("removes an element explicitly with the links of its graph, and refuses to remove what is not active", async () => {
    await seedAnchors(svc);
    await svc.submit(P.operator, inventoryHeader("inventory"), [
      component("api"),
      component("web"),
      uses("web", "api"),
    ]);
    const r = await svc.submit(P.operator, inventoryHeader("drop api"), [
      { op: "remove", ref: { key: "component:api" }, reason: "decommissioned" },
    ]);
    expect(r.status).toBe("applied");
    expect(r.diff?.totals.nodes.retired).toBe(1);
    expect(r.diff?.totals.links.retired).toBe(1);
    expect(comp("api")?.retired).toBe(true);
    expect(comp("web")?.retired).toBe(false);
    expect(usesLink("web", "api")?.retired).toBe(true);
    await rejects(
      svc.submit(P.operator, inventoryHeader("drop api again"), [{ op: "remove", ref: { key: "component:api" } }]),
      "VALIDATION_FAILED",
    );
    await rejects(
      svc.submit(P.operator, inventoryHeader("link to a removed node"), [
        { op: "remove", ref: { key: "component:web" } },
        component("api2"),
        uses("web", "api2"),
      ]),
      "VALIDATION_FAILED",
    );
  });
});

describe("evidence (DESIGN.md 4.2, 4.6)", () => {
  const codeEvidence = (qn: string): EvidenceSpec => ({
    family: "code",
    target: { element: { key: methodKey("a.cpp", qn), graph: T } },
    citation: "a.cpp:1",
  });

  it("re-resolves evidence when the cited symbol disappears and comes back", async () => {
    await seedAnchors(svc);
    await svc.submit(
      P.codegraph,
      technicalHeader("index"),
      technicalItems([
        ["a.cpp", "A::f", 1],
        ["a.cpp", "A::g", 2],
      ]),
    );
    await svc.submit(P.agent, functionalHeader("rules"), [{ ...rule("R5"), evidence: [codeEvidence("A::f")] }]);
    expect(fakeDb().nodes.get(ruleId("R5"))).toMatchObject({
      support_family: "code",
      confidence: "asserted",
      status: "asserted",
    });

    const down = await svc.submit(P.codegraph, technicalHeader("A::f removed"), technicalItems([["a.cpp", "A::g", 2]]));
    expect(down.status).toBe("pending_review");
    expect(down.diff?.breaks_elsewhere.by_graph[F]).toMatchObject({ evidence_unresolved: 1 });
    expect(down.diff?.totals.evidence.reresolved).toBe(1);
    await svc.review(P.steward, down.id, "approve", "ok", down.diff_hash ?? "");
    await svc.idle();
    expect(fakeDb().nodes.get(ruleId("R5"))).toMatchObject({ confidence: "hypothesis", status: "hypothesis" });
    const ev = [...fakeDb().evidence.values()].find((e) => e.holder_id === ruleId("R5"));
    expect(ev).toMatchObject({ resolution: "unresolved", family: "inference", declared_family: "code" });

    const up = await svc.submit(
      P.codegraph,
      technicalHeader("A::f back"),
      technicalItems([
        ["a.cpp", "A::f", 1],
        ["a.cpp", "A::g", 2],
      ]),
    );
    expect(up.status).toBe("applied");
    expect(up.diff?.totals.nodes.revived).toBe(1);
    expect(fakeDb().nodes.get(ruleId("R5"))).toMatchObject({ support_family: "code", confidence: "asserted" });
    expect(
      [...fakeDb().events.values()].filter((e) => e.element_id === ruleId("R5") && e.kind === "evidence_reresolved"),
    ).toHaveLength(2);
  });

  it("records contrary evidence as a contradiction, reviewed, and settles it by human arbitration", async () => {
    await seedAnchors(svc);
    await svc.submit(P.agent, functionalHeader("rules"), [rule("R1")]);
    const contrary: EvidenceSpec = {
      family: "inference",
      polarity: "contradicts",
      target: { uri: "kanopai://doc/42" },
      note: "The code says otherwise.",
    };
    const c = await svc.submit(P.agent, { ...functionalHeader("contradiction"), scope: undefined }, [
      { op: "add_evidence", ref: { key: "rule:R1" }, evidence: [contrary] },
    ]);
    expect(c.status).toBe("pending_review");
    expect(c.review.reasons).toEqual(["introduces_contradiction"]);
    expect(c.diff?.introduced.contradiction).toBe(1);
    await svc.review(P.steward, c.id, "approve", "keep the contradiction", c.diff_hash ?? "");
    await svc.idle();
    expect(fakeDb().nodes.get(ruleId("R1"))).toMatchObject({
      status: "contradiction",
      contradicted: true,
      contrary_evidence: true,
    });

    const contraryId = evidenceId({ holderId: ruleId("R1"), spec: contrary });
    const arbitration = await svc.submit(P.steward, { ...functionalHeader("arbitration"), scope: undefined }, [
      {
        op: "add_evidence",
        ref: { key: "rule:R1" },
        evidence: [
          {
            family: "human",
            target: { uri: "kanopai://workshop/7" },
            overrules: [contraryId],
            note: "Workshop: the rule holds.",
          },
        ],
      },
    ]);
    // Overruling evidence another principal deposited goes to the graph owner (VISION 5.2).
    expect(arbitration.status).toBe("pending_review");
    expect(arbitration.review.reasons).toEqual(["removes_other_contributors"]);
    expect(arbitration.diff?.removes_other_contributors).toBe(1);
    await svc.review(P.steward2, arbitration.id, "approve", "workshop 7", arbitration.diff_hash ?? "");
    await svc.idle();
    const humanId = evidenceId({
      holderId: ruleId("R1"),
      spec: {
        family: "human",
        target: { uri: "kanopai://workshop/7" },
        overrules: [contraryId],
        note: "Workshop: the rule holds.",
      },
    });
    expect(fakeDb().nodes.get(ruleId("R1"))).toMatchObject({
      status: "asserted",
      confidence: "confirmed",
      contrary_evidence: false,
      contradicted: false,
      arbitrated: true,
      arbitrated_by: "steward",
      arbitration_evidence_id: humanId,
      arbitration_polarity: "supports",
    });
    expect(fakeDb().nodes.get(ruleId("R1"))?.arbitrated_at).toBe(fakeDb().evidence.get(humanId)?.created_at);
    expect(fakeDb().evidence.get(contraryId)?.overruled_by).toBeDefined();
    const history = [...fakeDb().events.values()].filter((e) => e.element_id === ruleId("R1"));
    expect(history.filter((e) => e.kind === "evidence_reresolved").map((e) => e.reason)).toEqual(["overruled"]);
  });

  it("a human siding with the contrary evidence refutes the claim; a disagreeing human reopens it", async () => {
    await seedAnchors(svc);
    await svc.submit(P.agent, functionalHeader("rules"), [rule("R1")]);
    const settle = async (r: { id: string; status: string; diff_hash?: string | null }) => {
      // steward2, not steward: the verdict below is the steward's own submission (no self-approval, H2).
      if (r.status === "pending_review") await svc.review(P.steward2, r.id, "approve", "ok", r.diff_hash ?? "");
      await svc.idle();
    };
    const supporting: EvidenceSpec = {
      family: "inference",
      target: { uri: "kanopai://doc/spec" },
      note: "The SPEC says so.",
    };
    await settle(
      await svc.submit(P.agent, { ...functionalHeader("support"), scope: undefined }, [
        { op: "add_evidence", ref: { key: "rule:R1" }, evidence: [supporting] },
      ]),
    );
    const supportingId = evidenceId({ holderId: ruleId("R1"), spec: supporting });
    const verdict: EvidenceSpec = {
      family: "human",
      polarity: "contradicts",
      target: { uri: "kanopai://workshop/9" },
      overrules: [supportingId],
      note: "The code is right, the SPEC is imprecise.",
    };
    const arbitration = await svc.submit(P.steward, { ...functionalHeader("arbitration"), scope: undefined }, [
      { op: "add_evidence", ref: { key: "rule:R1" }, evidence: [verdict] },
    ]);
    // The verdict refutes the rule: the diff says refuted, not a contradiction introduced.
    expect(arbitration.diff?.introduced.refuted).toBe(1);
    expect(arbitration.diff?.introduced.contradiction).toBe(0);
    expect(arbitration.diff?.review.reasons).toContain("introduces_contradiction");
    await settle(arbitration);
    const verdictId = evidenceId({ holderId: ruleId("R1"), spec: verdict });
    expect(fakeDb().nodes.get(ruleId("R1"))).toMatchObject({
      status: "refuted",
      confidence: "hypothesis",
      contradicted: true,
      contrary_evidence: true,
      arbitrated: true,
      arbitrated_by: "steward",
      arbitration_evidence_id: verdictId,
      arbitration_polarity: "contradicts",
    });
    expect(fakeDb().evidence.get(supportingId)?.overruled_by).toBe(verdictId);

    // The producer re-states the rule under its replace scope: the verdict of another principal still holds.
    await settle(await svc.submit(P.agent, functionalHeader("rules again", true), [rule("R1")]));
    expect(fakeDb().nodes.get(ruleId("R1"))).toMatchObject({
      status: "refuted",
      arbitration_evidence_id: verdictId,
    });

    // A second person disagrees without overruling the verdict: two humans settle nothing.
    await settle(
      await svc.submit(P.operator, { ...functionalHeader("dispute"), scope: undefined }, [
        {
          op: "add_evidence",
          ref: { key: "rule:R1" },
          evidence: [{ family: "human", target: { uri: "kanopai://workshop/10" }, note: "The rule holds." }],
        },
      ]),
    );
    const disputed = fakeDb().nodes.get(ruleId("R1"));
    expect(disputed).toMatchObject({ status: "contradiction", contradicted: true });
    expect(disputed?.arbitrated).toBeUndefined();
    expect(disputed?.arbitration_evidence_id).toBeUndefined();
  });

  it("contradicts links contaminate both endpoints until a human overrules them", async () => {
    await seedAnchors(svc);
    const f = await svc.submit(P.agent, functionalHeader("rules"), [rule("R1"), rule("R2"), rule("R3")]);
    expect(f.status).toBe("applied");
    const x = await svc.submit(P.agent, { ...functionalHeader("conflict"), scope: undefined }, [
      {
        op: "upsert_link",
        type: "rules_conflict",
        source: { key: "rule:R1" },
        target: { key: "rule:R2" },
        evidence: [{ ref: "analysis" }],
      },
    ]);
    expect(x.status).toBe("pending_review");
    expect(x.review.reasons).toEqual(["introduces_contradiction"]);
    expect(x.diff?.introduced.contradiction).toBe(3);
    await svc.review(P.steward, x.id, "approve", "record it", x.diff_hash ?? "");
    await svc.idle();
    for (const r of ["R1", "R2"])
      expect(fakeDb().nodes.get(ruleId(r))).toMatchObject({ status: "contradiction", contradicted: true });
    expect(fakeDb().nodes.get(ruleId("R3"))?.status).toBe("hypothesis");

    const arbitration = await svc.submit(P.steward, { ...functionalHeader("arbitration"), scope: undefined }, [
      {
        op: "add_evidence",
        ref: { key: "rules_conflict(rule:R1->rule:R2)", link_type: "rules_conflict" },
        evidence: [
          {
            family: "human",
            polarity: "contradicts",
            target: { uri: "kanopai://workshop/8" },
            note: "Both rules hold.",
          },
        ],
      },
    ]);
    // Contrary evidence on the link itself is a contradiction of the link claim: it is reviewed too.
    expect(arbitration.review.reasons).toEqual(["introduces_contradiction"]);
    await svc.review(P.steward2, arbitration.id, "approve", "settled", arbitration.diff_hash ?? "");
    await svc.idle();
    for (const r of ["R1", "R2"])
      expect(fakeDb().nodes.get(ruleId(r))).toMatchObject({ status: "hypothesis", contradicted: false });
    const link = [...fakeDb().links.values()].find((l) => l.cls === "contradicts");
    // The human verdict against the contradicts claim refutes the link, which stays as the record.
    expect(link?.props).toMatchObject({
      overruled: true,
      retired: false,
      status: "refuted",
      arbitrated: true,
      arbitration_polarity: "contradicts",
    });
  });
});

describe("governance (DESIGN.md 5.11)", () => {
  it("records a proposal, its instruction and the steward's decision", async () => {
    await seedAnchors(svc);
    const p = await svc.propose(P.agent, {
      title: "Regulatory obligations",
      why: "Obligations discussed in workshops have no place.",
      missing_today: "obligations and their texts",
      proposed_name: "regulatory",
      ontology_draft:
        "kanopai_ontology: 1\nontology: regulatory\nversion: 1.0.0\nstatus: published\ndescription: d\n" +
        "graph: {scope_anchor_types: [], cardinality: single, id_pattern: regulatory, default_owner: submitter_team, always_review: false, replace: none}\n" +
        "node_types:\n  obligation:\n    description: An obligation.\n    anchor: inherit\n    gap: never\n" +
        '    natural_key: { template: "obligation:{id}", example: "obligation:1" }\n    attributes: {}\n' +
        "link_types: {}\n",
      anchor_types: ["application"],
      interfaces: "concerns links to applications",
      producers: "the compliance team",
      evidence_families: ["document", "human"],
      anchors: ["application:demo"],
    });
    expect(p.proposal_key).toMatch(/^proposal:/);
    expect(p.draft_issues).toEqual([]);
    const proposal = fakeDb().nodes.get(p.proposal_id);
    expect(proposal).toMatchObject({
      type: "proposal",
      state: "open",
      graph_id: "governance",
      origin_principal: "agent",
    });
    expect(fakeDb().graphs.get("governance")?.owner).toBe("role:steward");

    const ins = await svc.recordInstruction(P.agent, {
      proposal: { key: p.proposal_key },
      verdict: "new_graph_type",
      summary: "A real need.",
    });
    expect(fakeDb().nodes.get(ins.instruction_id)?.type).toBe("proposal_instruction");
    expect(fakeDb().nodes.get(p.proposal_id)?.state).toBe("instructed");

    // A write.graphs glob matching governance does not let a non-steward rewrite the proposal state directly.
    const forged = [
      {
        op: "upsert_node" as const,
        key: p.proposal_key,
        type: "proposal",
        attributes: {
          title: "Regulatory obligations",
          why: "w",
          missing_today: "m",
          proposed_name: "regulatory",
          ontology_draft: "d",
          anchor_types: ["application"],
          interfaces: "i",
          producers: "p",
          evidence_families: ["document"],
          state: "approved",
        },
        evidence: [{ family: "human" as const, target: { uri: "kanopai://forged" } }],
      },
    ];
    const direct = { graph: "governance", ontology: "governance@1.1.0", title: "approve it myself" };
    await rejects(svc.submit(P.operator, direct, forged), "FORBIDDEN");
    await rejects(svc.validateDelta(P.operator, direct, forged), "FORBIDDEN");
    expect(fakeDb().nodes.get(p.proposal_id)?.state).toBe("instructed");

    await rejects(
      svc.decideProposal(P.agent, { proposal: { key: p.proposal_key }, outcome: "approved", rationale: "yes" }),
      "FORBIDDEN",
    );
    await rejects(
      svc.decideProposal(P.steward, { proposal: { key: p.proposal_key }, outcome: "approved", rationale: "yes" }),
      "INVALID_ARGUMENT",
    );
    const d = await svc.decideProposal(P.steward, {
      proposal: { id: p.proposal_id },
      outcome: "approved",
      rationale: "Committed producer.",
      commitment: { producer: "compliance skill", team: "team-compliance", evidence_families: ["document", "human"] },
    });
    expect(d.next_step).toContain("catalog/regulatory/1.0.0.yaml");
    expect(fakeDb().nodes.get(d.decision_id)?.type).toBe("decision");
    expect(fakeDb().nodes.get(p.proposal_id)?.state).toBe("approved");
    expect([...fakeDb().nodes.values()].some((n) => n.type === "production_commitment")).toBe(true);
    await rejects(
      svc.recordInstruction(P.agent, { proposal: { key: p.proposal_key }, verdict: "duplicate", summary: "late" }),
      "INVALID_STATE",
    );
    await rejects(
      svc.recordInstruction(P.agent, { proposal: { key: "proposal:nope" }, verdict: "duplicate", summary: "x" }),
      "NOT_FOUND",
    );
  });

  it("syncs the catalog once per file content", async () => {
    const first = await svc.syncCatalog();
    expect(first.submitted).toBe(CATALOG_VERSIONS);
    const releases = [...fakeDb().nodes.values()].filter((n) => n.type === "ontology_release");
    expect(releases.map((r) => r.ref).sort()).toEqual([
      "anchors@1.0.0",
      "anchors@1.1.0",
      "batch@1.0.0",
      "chain@1.0.0",
      "chain@1.1.0",
      "data_access@1.0.0",
      "data_access@1.1.0",
      "data_access@1.2.0",
      "data_access@1.3.0",
      "data_access@1.4.0",
      "database@1.0.0",
      "database@1.1.0",
      "fixture_functional@1.0.0",
      "fixture_inventory@1.0.0",
      "functional@1.0.0",
      "functional@1.1.0",
      "governance@1.0.0",
      "governance@1.1.0",
      "initiative@1.0.0",
      "initiative@1.1.0",
      "landscape@1.0.0",
      "landscape@1.1.0",
      "process@1.0.0",
      "process@1.1.0",
      "process@1.2.0",
      "technical@1.0.0",
      "technical@1.1.0",
      "technical@1.2.0",
      "transaction_engine@1.0.0",
      "view@1.0.0",
      "view@1.1.0",
      "web_ui@1.0.0",
      "web_ui@1.1.0",
      "web_ui@1.2.0",
      "web_ui@1.3.0",
      "web_ui@1.4.0",
      "web_ui@1.5.0",
      "workshop@1.0.0",
      "workshop@1.1.0",
    ]);
    expect(releases.every((r) => r.origin_principal === "kanopai" && r.support_family === "tool")).toBe(true);
    expect(releases.every((r) => r.status === "asserted")).toBe(true);
    expect(releases.filter((r) => r.release_status === "deprecated").map((r) => r.ref)).toEqual(["data_access@1.0.0"]);
    expect((await svc.syncCatalog()).submitted).toBe(0);
  });

  it("seeds the anchors of a file once", async () => {
    const dir = await tempDataDir();
    const file = join(dir, "seed-anchors.yaml");
    await writeFile(
      file,
      `title: Operator seed
evidence_catalog:
  seed: { family: human, target: { uri: "file:///config/seed-anchors.yaml" } }
items:
  - { op: upsert_node, key: "application:demo", type: application, attributes: { name: Demo }, evidence: [{ ref: seed }] }
  - { op: upsert_node, key: "repository:demo", type: repository, attributes: { name: demo }, evidence: [{ ref: seed }] }
  - op: upsert_link
    type: application_has_repository
    source: { key: "application:demo" }
    target: { key: "repository:demo" }
    evidence: [{ ref: seed }]
`,
    );
    const first = await svc.seed(file, "steward");
    expect(first.anchors).toBe(2);
    const pending = await svc.get(first.submission_id ?? "");
    expect(pending.status).toBe("pending_review");
    await svc.review(P.steward2, pending.id, "approve", "seed", pending.diff_hash ?? "");
    await svc.idle();
    expect((await svc.get(pending.id)).status).toBe("applied");
    expect(fakeDb().nodes.get(anchorNodeId("application:demo"))?.retired).toBe(false);
    expect(await svc.seed(file, "steward")).toEqual({ submission_id: null, anchors: 0 });
    await rejects(svc.seed(file, "operator"), "FORBIDDEN");
  });

  it("approves the seed with the reviewer steward, the way the dev compose with two stewards does", async () => {
    const dir = await tempDataDir();
    const file = join(dir, "seed-anchors.yaml");
    await writeFile(
      file,
      `title: Operator seed
evidence_catalog:
  seed: { family: human, target: { uri: "file:///config/seed-anchors.yaml" } }
items:
  - { op: upsert_node, key: "application:demo", type: application, attributes: { name: Demo }, evidence: [{ ref: seed }] }
`,
    );
    await rejects(svc.seed(file, "steward", "operator"), "FORBIDDEN");
    await rejects(svc.seed(file, "steward", "nobody"), "INVALID_ARGUMENT");
    const seeded = await svc.seed(file, "steward", "steward2");
    expect(seeded.anchors).toBe(1);
    await svc.idle();
    expect(await svc.get(seeded.submission_id ?? "")).toMatchObject({
      status: "applied",
      review: { mode: "human", decided_by: "steward2" },
    });
    expect(fakeDb().nodes.get(anchorNodeId("application:demo"))?.retired).toBe(false);
  });
});

describe("validate_delta (DESIGN.md 6.5)", () => {
  it("reports errors, unknown endpoints and anchors, and evidence resolution without writing", async () => {
    await seedAnchors(svc);
    await svc.submit(P.codegraph, technicalHeader("index"), technicalItems([["a.cpp", "A::f", 1]]));
    const before = fakeDb().nodes.size;
    const r = await svc.validateDelta(P.agent, functionalHeader("check"), [
      rule("R1"),
      {
        ...rule("R2"),
        evidence: [{ family: "code", target: { element: { key: methodKey("a.cpp", "A::f"), graph: T } } }],
      },
      implementsRule("a.cpp", "A::f", "R1"),
      implementsRule("a.cpp", "A::nope", "R1"),
      { op: "upsert_node", key: "x", type: "no_such_type", evidence: [{ ref: "analysis" }] },
    ]);
    expect(r.valid).toBe(false);
    expect(r.errors.map((e) => e.code).sort()).toEqual(["unknown_endpoint", "unknown_type"]);
    expect(r.endpoint_resolution.map((e) => e.exists)).toEqual([true, false]);
    expect(r.evidence_resolution.find((e) => e.index === 1)).toMatchObject({
      declared: "code",
      effective: "code",
      resolution: "resolved",
    });
    expect(fakeDb().nodes.size).toBe(before);

    const tool = await svc.validateDelta(P.codegraph, technicalHeader("check", false), [
      {
        ...technicalItems([["a.cpp", "A::g", 2]])[1],
        evidence: [{ family: "code", target: { uri: "file:///a.cpp" } }],
      } as never,
    ]);
    expect(tool.evidence_resolution[0]).toMatchObject({ declared: "code", effective: "inference" });
    await rejects(
      svc.validateDelta(P.reader, technicalHeader("check"), technicalItems([["a.cpp", "A::f", 1]])),
      "FORBIDDEN",
    );
  });
});

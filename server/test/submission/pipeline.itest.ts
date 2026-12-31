// M4 integration tests (DESIGN.md 12.2, 12.3) against a real Neo4j: concurrency and STALE_DIFF, anchors always
// reviewed, approval refused with unknown anchors, invalid on unknown type, resume after a crash in apply, evidence
// re-resolution, contrary evidence and arbitration, governance, catalog sync and seed.
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { EvidenceSpec } from "../../src/contract/index.ts";
import { anchorNodeId, evidenceId, linkId, nodeId } from "../../src/core/index.ts";
import type { Store } from "../../src/store/index.ts";
import { runRead } from "../../src/store/index.ts";
import type { SubmissionService } from "../../src/submission/index.ts";
import { resetDb, testStore } from "../neo4j/harness.ts";
import {
  anchorsHeader,
  functionalHeader,
  implementsRule,
  methodKey,
  P,
  rule,
  service,
  technicalHeader,
  technicalItems,
  tempDataDir,
  testCatalog,
} from "./helpers.ts";
import { neo4jInspector } from "./neo4j-inspector.ts";
import type { Inspector } from "./scenario.ts";
import { seedAnchors } from "./scenario.ts";

let store: Store;
let svc: SubmissionService;
let i: Inspector;

const T = "technical/demo";
const F = "functional/demo";
const methodId = (path: string, qn: string) => nodeId(T, methodKey(path, qn));
const ruleId = (r: string) => nodeId(F, `rule:${r}`);

async function rejects(p: Promise<unknown>, code: string): Promise<void> {
  await expect(p).rejects.toMatchObject({ code });
}

async function graph(id: string): Promise<Record<string, unknown> | null> {
  const rows = await runRead(store, "kernel", "MATCH (g:Graph {id: $id}) RETURN properties(g) AS p", { id });
  return (rows[0]?.p as Record<string, unknown> | undefined) ?? null;
}

async function projection(): Promise<unknown> {
  const nodes = await runRead(
    store,
    "kernel",
    "MATCH (n:Node) RETURN n.id AS id, n.status AS status, n.confidence AS confidence, n.retired AS retired, size(n.evidence_ids) AS evidence ORDER BY id",
    {},
  );
  const links = await runRead(
    store,
    "kernel",
    "MATCH (:Node)-[r]->(:Node) RETURN r.id AS id, r.status AS status, r.link_state AS link_state, r.retired AS retired, size(r.evidence_ids) AS evidence ORDER BY id",
    {},
  );
  const counts = await runRead(
    store,
    "kernel",
    "MATCH (e:Evidence) WITH count(e) AS evidence MATCH (v:Event) WHERE v.kind <> 'notification' RETURN evidence, count(v) AS events",
    {},
  );
  const g = await graph(T);
  return { nodes, links, counts, graph: { version: g?.version, state: g?.state } };
}

beforeAll(async () => {
  store = await testStore();
});

afterAll(async () => {
  await store.close();
});

beforeEach(async () => {
  await resetDb(store);
  svc = await service(store);
  i = neo4jInspector(store);
});

describe("anchors, technical graph, validation", () => {
  it("reviews anchors always and auto-approves a technical graph that breaks nothing", async () => {
    await seedAnchors(svc);
    expect((await i.node(anchorNodeId("application:demo")))?.confidence).toBe("confirmed");
    const r = await svc.submit(P.codegraph, technicalHeader("index"), technicalItems([["a.cpp", "A::f", 1]]));
    expect(r.status).toBe("applied");
    expect(r.review.mode).toBe("auto");
    expect(await i.node(methodId("a.cpp", "A::f"))).toMatchObject({
      status: "asserted",
      confidence: "asserted",
      support_family: "tool",
    });
    expect(await graph(T)).toMatchObject({ version: 1, owner: "team-demo", state: "active" });
  });

  it("makes a submission with an unknown type invalid, and refuses approval with unknown anchors", async () => {
    await rejects(
      svc.submit(P.steward, anchorsHeader(), [
        { op: "upsert_node", key: "x:1", type: "no_such_type", evidence: [{ ref: "seed" }] },
      ]),
      "VALIDATION_FAILED",
    );
    const r = await svc.submit(
      P.codegraph,
      technicalHeader("before the anchors"),
      technicalItems([["a.cpp", "A::f", 1]]),
    );
    expect(r.review.reasons).toEqual(["unknown_anchors"]);
    await rejects(svc.review(P.steward, r.id, "approve", "ok", r.diff_hash ?? ""), "UNKNOWN_ANCHORS");
    await seedAnchors(svc);
    await rejects(svc.review(P.steward, r.id, "approve", "ok", r.diff_hash ?? ""), "STALE_DIFF");
    await svc.idle();
    expect((await svc.get(r.id)).status).toBe("applied");
  });
});

describe("concurrency (VISION 5.3)", () => {
  it("instructs the second approved submission again and returns it to review when its diff changed", async () => {
    await seedAnchors(svc);
    const project = (k: string) => [
      {
        op: "upsert_node" as const,
        key: `project:${k}`,
        type: "project",
        attributes: { name: k },
        evidence: [{ ref: "seed" }],
      },
    ];
    const a = await svc.submit(P.steward, anchorsHeader("x"), project("x"));
    const b = await svc.submit(P.steward, anchorsHeader("y"), project("y"));
    await rejects(svc.review(P.steward2, b.id, "approve", "b", "f".repeat(64)), "STALE_DIFF");
    await svc.review(P.steward2, a.id, "approve", "a", a.diff_hash ?? "");
    await svc.idle();
    await svc.review(P.steward2, b.id, "approve", "b", b.diff_hash ?? "");
    await svc.idle();
    const again = await svc.get(b.id);
    expect(again).toMatchObject({ status: "pending_review", reinstructed_count: 1 });
    await svc.review(P.steward2, b.id, "approve", "b again", again.diff_hash ?? "");
    await svc.idle();
    expect((await svc.get(b.id)).status).toBe("applied");
    expect((await i.notifications("steward")).map((n) => n.topic)).toContain("reinstructed");
  });
});

/** The same database, where every read and write first waits for `gate`. */
function behind(real: Store, gate: () => Promise<void>): Store {
  const driver = (d: Store["writer"]): Store["writer"] =>
    new Proxy(d, {
      get(target, key) {
        const value = Reflect.get(target, key);
        if (key !== "session") return typeof value === "function" ? value.bind(target) : value;
        return (...args: Parameters<Store["writer"]["session"]>) =>
          new Proxy(target.session(...args), {
            get(session, name) {
              const own = Reflect.get(session, name);
              if (typeof own !== "function") return own;
              if (name !== "executeRead" && name !== "executeWrite") return own.bind(session);
              return async (...work: unknown[]) => {
                await gate();
                return own.apply(session, work);
              };
            },
          });
      },
    });
  return { ...real, writer: driver(real.writer), reader: driver(real.reader), close: () => real.close() };
}

describe("resume (DESIGN.md 5.8)", () => {
  async function run(s: SubmissionService): Promise<string> {
    await seedAnchors(s);
    const methods = Array.from({ length: 9 }, (_, k) => ["a.cpp", `A::m${k}`, k + 1] as [string, string, number]);
    await s.submit(P.codegraph, technicalHeader("index"), technicalItems(methods));
    await s.submit(P.agent, functionalHeader("rules"), [rule("R1"), implementsRule("a.cpp", "A::m8", "R1")]);
    const r = await s.submit(P.codegraph, technicalHeader("re-index"), technicalItems(methods.slice(0, 5)));
    await s.review(P.steward, r.id, "approve", "ok", r.diff_hash ?? "");
    return r.id;
  }

  it("resumes an apply interrupted in the middle and reaches the same end state", async () => {
    const reference = await service(store, { writeBatch: 2 });
    await run(reference);
    await reference.idle();
    const expected = await projection();

    await resetDb(store);
    const dataDir = await tempDataDir();
    let crashes = 0;
    // The interrupted service plays a dead process: from the moment it gives the job up until the restarted one is
    // done, it reaches the database no more. Its own retry, a second later, would else apply along with the resume.
    let revive!: () => void;
    const revived = new Promise<void>((resolve) => {
      revive = resolve;
    });
    let dead = false;
    let interrupted!: () => void;
    const interruption = new Promise<void>((resolve) => {
      interrupted = resolve;
    });
    const said: string[] = [];
    const crashing = await service(
      behind(store, () => (dead ? revived : Promise.resolve())),
      {
        log: (message) => {
          said.push(message);
          if (message !== "submission job failed, retrying") return;
          dead = true;
          interrupted();
        },
        dataDir,
        writeBatch: 2,
        beforeBatch: (step, offset) => {
          if (step === "retire" && offset === 2 && crashes++ === 0)
            throw Object.assign(new Error("simulated crash"), { code: "ServiceUnavailable" });
        },
      },
    );
    const id = await run(crashing);
    await interruption;
    expect(crashes).toBe(1);
    expect((await svc.get(id)).status).toBe("applying");
    const restarted = await service(store, { dataDir, writeBatch: 2 });
    await restarted.resume();
    await restarted.idle();
    expect((await restarted.get(id)).status).toBe("applied");
    expect(await projection()).toEqual(expected);
    // back, the first service finds the work done and leaves it alone
    const before = said.filter((m) => m === "applied").length;
    revive();
    await crashing.idle();
    expect(said.filter((m) => m === "applied")).toHaveLength(before);
    expect(await projection()).toEqual(expected);
  });

  it("hands the graph back when an apply fails for good", async () => {
    let armed = false;
    const s = await service(store, {
      beforeBatch: (step) => {
        if (armed && step === "nodes") throw new Error("disk full");
      },
    });
    await seedAnchors(s);
    armed = true;
    const r = await s.submit(P.codegraph, technicalHeader("index"), technicalItems([["a.cpp", "A::f", 1]]), 0);
    await s.idle();
    expect((await s.get(r.id)).status).toBe("failed");
    const g = await graph(T);
    expect(g?.state).toBe("active");
    expect(g?.applying_submission).toBeUndefined();
  });
});

describe("evidence (DESIGN.md 4.2, 4.6)", () => {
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
    const code: EvidenceSpec = { family: "code", target: { element: { key: methodKey("a.cpp", "A::f"), graph: T } } };
    await svc.submit(P.agent, functionalHeader("rules"), [{ ...rule("R5"), evidence: [code] }]);
    expect(await i.node(ruleId("R5"))).toMatchObject({ support_family: "code", confidence: "asserted" });
    const down = await svc.submit(P.codegraph, technicalHeader("A::f removed"), technicalItems([["a.cpp", "A::g", 2]]));
    expect(down.diff?.breaks_elsewhere.by_graph[F]).toMatchObject({ evidence_unresolved: 1 });
    await svc.review(P.steward, down.id, "approve", "ok", down.diff_hash ?? "");
    await svc.idle();
    expect(await i.node(ruleId("R5"))).toMatchObject({ confidence: "hypothesis" });
    await svc.submit(
      P.codegraph,
      technicalHeader("A::f back"),
      technicalItems([
        ["a.cpp", "A::f", 1],
        ["a.cpp", "A::g", 2],
      ]),
    );
    expect(await i.node(ruleId("R5"))).toMatchObject({ support_family: "code", confidence: "asserted" });
  });

  it("records contrary evidence as a reviewed contradiction and settles it by human arbitration", async () => {
    await seedAnchors(svc);
    await svc.submit(P.agent, functionalHeader("rules"), [rule("R1")]);
    const contrary: EvidenceSpec = {
      family: "inference",
      polarity: "contradicts",
      target: { uri: "kanopai://doc/42" },
    };
    const c = await svc.submit(P.agent, { ...functionalHeader("contradiction"), scope: undefined }, [
      { op: "add_evidence", ref: { key: "rule:R1" }, evidence: [contrary] },
    ]);
    expect(c.review.reasons).toEqual(["introduces_contradiction"]);
    await svc.review(P.steward, c.id, "approve", "record", c.diff_hash ?? "");
    await svc.idle();
    expect((await i.node(ruleId("R1")))?.status).toBe("contradiction");
    const a = await svc.submit(P.steward, { ...functionalHeader("arbitration"), scope: undefined }, [
      {
        op: "add_evidence",
        ref: { key: "rule:R1" },
        evidence: [
          {
            family: "human",
            target: { uri: "kanopai://workshop/7" },
            overrules: [evidenceId({ holderId: ruleId("R1"), spec: contrary })],
          },
        ],
      },
    ]);
    // Overruling evidence another principal deposited goes to the graph owner.
    expect(a.review.reasons).toEqual(["removes_other_contributors"]);
    await svc.review(P.steward2, a.id, "approve", "workshop 7", a.diff_hash ?? "");
    await svc.idle();
    expect(await i.node(ruleId("R1"))).toMatchObject({ status: "asserted", confidence: "confirmed" });
  });
});

describe("re-index support (DESIGN.md 8.5)", () => {
  it("computes the level of a re-indexed link from this run's evidence, not from the previous run's", async () => {
    await seedAnchors(svc);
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
    const id = linkId(T, "depends_on", `calls(${methodKey("a.cpp", "A::f")}->${methodKey("a.cpp", "A::g")})`);
    await svc.submit(P.codegraph, header("strong"), [...technicalItems(methods), calls(1)]);
    expect(await i.link(id)).toMatchObject({ support_family: "tool", confidence: "asserted" });
    await svc.submit(P.codegraph, header("weak"), [...technicalItems(methods), calls(0)]);
    expect(await i.link(id)).toMatchObject({ support_family: "inference", confidence: "hypothesis" });
  });
});

describe("completeness probe (DESIGN.md 5.4)", () => {
  it("never counts a link this submission retires, however many it retires", async () => {
    const s = await service(store, { lookupBatch: 2 });
    await seedAnchors(s);
    const methods: [string, string, number][] = [1, 2, 3, 4].map((k) => ["a.cpp", `A::m${k}`, k * 10]);
    await s.submit(P.codegraph, technicalHeader("index"), technicalItems(methods));
    const unlink = (qn: string) => ({
      op: "remove" as const,
      ref: { key: `contains(file:a.cpp->${methodKey("a.cpp", qn)})`, link_type: "contains" },
    });
    const items = technicalItems(methods).filter((it) => it.op === "upsert_node" && it.type === "method");
    const r = await s.submit(P.codegraph, technicalHeader("drop containment", false), [
      ...items.slice(0, 3),
      unlink("A::m1"),
      unlink("A::m2"),
      unlink("A::m4"),
    ]);
    const c = r.diff?.completeness.find((x) => x.constraint === "symbols_are_contained");
    expect(c?.violations).toBe(2);
  });
});

describe("governance (DESIGN.md 5.11)", () => {
  it("records a proposal, its instruction and a decision with a commitment", async () => {
    await seedAnchors(svc);
    const p = await svc.propose(P.agent, {
      title: "Regulatory obligations",
      why: "No place for obligations.",
      missing_today: "obligations",
      proposed_name: "regulatory",
      ontology_draft: "not: [valid",
      anchor_types: ["application"],
      interfaces: "concerns links",
      producers: "compliance",
      evidence_families: ["document"],
      anchors: ["application:demo"],
    });
    expect(p.draft_issues.length).toBeGreaterThan(0);
    expect((await i.node(p.proposal_id))?.state).toBe("open");
    await svc.recordInstruction(P.agent, {
      proposal: { key: p.proposal_key },
      verdict: "new_graph_type",
      summary: "Real.",
    });
    await rejects(
      svc.decideProposal(P.steward, { proposal: { key: p.proposal_key }, outcome: "approved", rationale: "x" }),
      "INVALID_ARGUMENT",
    );
    const d = await svc.decideProposal(P.steward, {
      proposal: { key: p.proposal_key },
      outcome: "approved",
      rationale: "x",
      commitment: { producer: "skill", team: "team-compliance", evidence_families: ["document"] },
    });
    expect((await i.node(d.decision_id))?.type).toBe("decision");
    expect((await i.node(p.proposal_id))?.state).toBe("approved");
  });

  it("syncs the catalog once and seeds anchors once", async () => {
    // One release per catalog file: the published ontologies and the two test fixtures.
    expect((await svc.syncCatalog()).submitted).toBe([...testCatalog().list()].length);
    expect((await svc.syncCatalog()).submitted).toBe(0);
    const file = join(await tempDataDir(), "seed.yaml");
    await writeFile(
      file,
      `title: Seed
evidence_catalog:
  seed: { family: human, target: { uri: "file:///seed.yaml" } }
items:
  - { op: upsert_node, key: "application:demo", type: application, attributes: { name: Demo }, evidence: [{ ref: seed }] }
`,
    );
    // The seed principal cannot approve its own seed (H2): it waits for another steward.
    const seeded = await svc.seed(file, "steward");
    expect(seeded.anchors).toBe(1);
    const pending = await svc.get(seeded.submission_id ?? "");
    expect(pending.status).toBe("pending_review");
    await svc.review(P.steward2, pending.id, "approve", "seed", pending.diff_hash ?? "");
    await svc.idle();
    expect(await svc.seed(file, "steward")).toEqual({ submission_id: null, anchors: 0 });
  });
});

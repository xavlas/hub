// docs/TRIAGE-MAPS-BRIEF.md decisions 1 and 3 on the in-memory store: a node that the code realises rises to asserted
// (and falls back), and the verdict of a second agentic pass is kept on the element until it changes.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DeltaItem, EvidenceSpec, Principal, SubmissionHeader, UpsertNodeItem } from "../../src/contract/index.ts";
import { explain, linkId, nodeId } from "../../src/core/index.ts";
import type { SubmissionService } from "../../src/submission/index.ts";
import { fakeDb, fakeStore, resetFakeDb } from "./fake-store.ts";
import { methodKey, P, registry, service, technicalHeader, technicalItems } from "./helpers.ts";
import { seedAnchors } from "./scenario.ts";

vi.mock("../../src/store/index.ts", async () => await import("./fake-store.ts"));

const W = "web_ui/demo";
const PR = "process/demo";

const reader: Principal = {
  id: "web-ui-demo",
  kind: "tool",
  team: "team-demo",
  roles: [],
  evidence_families: ["tool", "inference"],
  write: { graphs: [W], anchors: ["application:demo", "repository:demo"] },
  acts_for: [],
};
const analyst: Principal = {
  id: "process-agent",
  kind: "tool",
  team: "team-demo",
  roles: [],
  evidence_families: ["inference", "document"],
  write: { graphs: [PR], anchors: ["application:demo"] },
  acts_for: [],
};
/** A tool that checks a guessed link in the code (the second agentic pass) and may assert it. */
const verifier: Principal = {
  id: "resolve-agent",
  kind: "tool",
  team: "team-demo",
  roles: [],
  evidence_families: ["tool", "code", "inference"],
  write: { graphs: [PR], anchors: ["application:demo"] },
  acts_for: [],
};
const RUN: EvidenceSpec = { family: "tool", target: { uri: "kanopai-web-ui:run-1" } };
const GUESS: EvidenceSpec = { family: "inference", target: { uri: "kanopai-web-ui:run-1#guess" } };
const DOC: EvidenceSpec = { family: "document", target: { uri: "kanopai://doc/order-to-cash" } };
const LINKED: EvidenceSpec = { family: "inference", target: { uri: "kanopai://skill/process-analysis" } };

const task = (t: string) => nodeId(PR, `task:p/${t}`);
const realizes = (path: string, t: string) =>
  linkId(PR, "implements", `ui_realizes(${W}::template:${path}->task:p/${t})`);

let svc: SubmissionService;

beforeEach(async () => {
  resetFakeDb();
  svc = await service(fakeStore(), { principals: registry([...Object.values(P), reader, analyst, verifier]) });
  await seedAnchors(svc);
});

function webUiHeader(): SubmissionHeader {
  return {
    graph: W,
    ontology: "web_ui@1.1.0",
    title: "web_ui reader run",
    scope: ["application:demo", "repository:demo"],
    replace_scope: "graph",
  };
}

function template(path: string, evidence: EvidenceSpec): DeltaItem {
  return {
    op: "upsert_node",
    key: `template:${path}`,
    type: "template",
    attributes: { path, engine: "jsp", role: "page", content_hash: `sha-${path}` },
    evidence: [evidence],
  };
}

function processHeader(): SubmissionHeader {
  return { graph: PR, ontology: "process@1.1.0", title: "Order to cash", scope: ["application:demo"] };
}

function taskItem(t: string): UpsertNodeItem {
  return {
    op: "upsert_node",
    key: `task:p/${t}`,
    type: "task",
    attributes: { process: "p", title: `Task ${t}`, task_kind: "user" },
    evidence: [DOC],
  };
}

function uiRealizes(path: string, t: string): DeltaItem {
  return {
    op: "upsert_link",
    type: "ui_realizes",
    source: { key: `template:${path}`, graph: W },
    target: { key: `task:p/${t}` },
    evidence: [LINKED],
  };
}

async function applied(r: { id: string; status: string; diff_hash?: string | null }): Promise<void> {
  if (r.status === "pending_review") await svc.review(P.steward2, r.id, "approve", "reviewed", r.diff_hash ?? "");
  await svc.idle();
  const done = await svc.get(r.id);
  expect(done.failure ?? null, JSON.stringify(done.failure)).toBe(null);
  expect(done.status, `${r.id} errors ${done.error_count}`).toBe("applied");
}

const node = (id: string) => fakeDb().nodes.get(id) as Record<string, unknown>;

/** Templates a.jsp (read by the tool: asserted) and b.jsp (guessed: hypothesis), tasks t1 to t3 realised by them. */
async function seedMap(): Promise<void> {
  await applied(await svc.submit(reader, webUiHeader(), [template("a.jsp", RUN), template("b.jsp", GUESS)]));
  expect(node(nodeId(W, "template:a.jsp")).confidence).toBe("asserted");
  expect(node(nodeId(W, "template:b.jsp")).confidence).toBe("hypothesis");
  await applied(
    await svc.submit(analyst, processHeader(), [
      taskItem("t1"),
      taskItem("t2"),
      taskItem("t3"),
      taskItem("t4"),
      uiRealizes("a.jsp", "t1"),
      uiRealizes("b.jsp", "t2"),
      uiRealizes("a.jsp", "t3"),
    ]),
  );
}

describe("a node realised by the code rises to asserted (TRIAGE-MAPS-BRIEF decision 1)", () => {
  it("lifts a task realised by an asserted screen, not one realised by a hypothesis screen nor an unlinked one", async () => {
    await seedMap();
    const t1 = node(task("t1"));
    expect([t1.status, t1.confidence, t1.realized_by]).toEqual(["asserted", "asserted", `${W}::template:a.jsp`]);
    expect(t1.support_family).toBe("inference");
    const t2 = node(task("t2"));
    expect([t2.status, t2.confidence, t2.realized_by ?? null]).toEqual(["hypothesis", "hypothesis", null]);
    expect(node(task("t4")).confidence).toBe("hypothesis");
    // The link rests on the agent's inference: it stays a hypothesis, the task does not wait for it.
    expect(fakeDb().links.get(realizes("a.jsp", "t1"))?.props.confidence).toBe("hypothesis");
  });

  it("lifts a task when the screen that realises it becomes asserted later, and lowers it back", async () => {
    await seedMap();
    await applied(await svc.submit(reader, webUiHeader(), [template("a.jsp", RUN), template("b.jsp", RUN)]));
    expect(node(task("t2")).realized_by).toBe(`${W}::template:b.jsp`);
    expect(node(task("t2")).confidence).toBe("asserted");
    await applied(await svc.submit(reader, webUiHeader(), [template("a.jsp", RUN), template("b.jsp", GUESS)]));
    expect([node(task("t2")).confidence, node(task("t2")).realized_by ?? null]).toEqual(["hypothesis", null]);
  });

  it("does not lift a task through a refuted link", async () => {
    await seedMap();
    const linkEvidence = [...fakeDb().evidence.values()]
      .filter((e) => e.holder_id === realizes("a.jsp", "t3"))
      .map((e) => String(e.id));
    const refute = await svc.submit(
      P.steward,
      { graph: PR, ontology: "process@1.1.0", title: "Workshop: t3 is not done on a.jsp" },
      [
        {
          op: "add_evidence",
          ref: { id: realizes("a.jsp", "t3") },
          evidence: [
            {
              family: "human",
              polarity: "contradicts",
              target: { uri: "kanopai://workshop/demo-2" },
              overrules: linkEvidence,
            },
          ],
        },
      ],
    );
    await applied(refute);
    expect(fakeDb().links.get(realizes("a.jsp", "t3"))?.props.status).toBe("refuted");
    const t3 = node(task("t3"));
    expect([t3.confidence, t3.realized_by ?? null]).toEqual(["hypothesis", null]);
    expect(node(task("t1")).confidence).toBe("asserted");
  });

  it("falls back when the realising screen is retired, and when the link is", async () => {
    await seedMap();
    // The reader no longer finds a.jsp: its links elsewhere are orphaned, t1 and t3 lose their realisation.
    await applied(await svc.submit(reader, webUiHeader(), [template("b.jsp", GUESS)]));
    for (const t of ["t1", "t3"]) {
      const n = node(task(t));
      expect([n.confidence, n.realized_by ?? null], t).toEqual(["hypothesis", null]);
    }
    // a.jsp comes back; the agent's next run drops the link to t3: t1 is realised again, t3 is not.
    await applied(await svc.submit(reader, webUiHeader(), [template("a.jsp", RUN), template("b.jsp", GUESS)]));
    await applied(
      await svc.submit(analyst, { ...processHeader(), replace_scope: "graph" }, [
        taskItem("t1"),
        taskItem("t2"),
        taskItem("t3"),
        taskItem("t4"),
        uiRealizes("a.jsp", "t1"),
        uiRealizes("b.jsp", "t2"),
      ]),
    );
    expect([node(task("t1")).status, node(task("t1")).realized_by]).toEqual(["asserted", `${W}::template:a.jsp`]);
    expect([node(task("t3")).status, node(task("t3")).realized_by ?? null]).toEqual(["hypothesis", null]);
  });

  it("never confirms: a realised task reaches confirmed only by a human evidence", async () => {
    await seedMap();
    expect(node(task("t1")).confidence).toBe("asserted");
    await applied(
      await svc.submit(P.steward, { graph: PR, ontology: "process@1.1.0", title: "Workshop: t1 confirmed" }, [
        {
          op: "add_evidence",
          ref: { key: "task:p/t1" },
          evidence: [{ family: "human", target: { uri: "kanopai://workshop/demo-3" } }],
        },
      ]),
    );
    const t1 = node(task("t1"));
    expect([t1.confidence, t1.support_family, t1.realized_by ?? null]).toEqual(["confirmed", "human", null]);
  });
});

describe("a realisation through a guessed link is unverified (FRONTEND-ROUND4-BRIEF decision 1b)", () => {
  it("records the realising link's level with the realiser, and verifies the realisation when the link is asserted", async () => {
    await seedMap();
    // The agent's ui_realizes links rest on its inference: hypothesis, so t1 and t3 are realised but unverified.
    for (const t of ["t1", "t3"]) {
      const n = node(task(t));
      expect([n.status, n.confidence, n.realized_by, n.realized_link_level], t).toEqual([
        "asserted",
        "asserted",
        `${W}::template:a.jsp`,
        "hypothesis",
      ]);
    }
    expect(node(task("t2")).realized_link_level ?? null).toBe(null);
    // A tool checks the link of t1 in the code: the link is asserted, the realisation of t1 verified, t3 untouched.
    await applied(
      await svc.submit(verifier, { graph: PR, ontology: "process@1.1.0", title: "kanopai-resolve: t1 checked" }, [
        {
          op: "add_evidence",
          ref: { id: realizes("a.jsp", "t1") },
          evidence: [{ family: "tool", target: { uri: "kanopai-resolve:run-1" }, citation: "a.jsp:12" }],
        },
      ]),
    );
    expect(fakeDb().links.get(realizes("a.jsp", "t1"))?.props.confidence).toBe("asserted");
    const t1 = node(task("t1"));
    expect([t1.confidence, t1.realized_by, t1.realized_link_level]).toEqual([
      "asserted",
      `${W}::template:a.jsp`,
      "asserted",
    ]);
    expect(node(task("t3")).realized_link_level).toBe("hypothesis");
    // The realisation falls back as before, and its link level goes with it.
    await applied(await svc.submit(reader, webUiHeader(), [template("b.jsp", GUESS)]));
    expect([node(task("t1")).realized_by ?? null, node(task("t1")).realized_link_level ?? null]).toEqual([null, null]);
  });
});

describe("verdicts of a second agentic pass (TRIAGE-MAPS-BRIEF decision 3)", () => {
  const verdict = (v: "unresolvable" | "resolved", note: string): DeltaItem => ({
    op: "add_evidence",
    ref: { key: "task:p/t4" },
    evidence: [
      { family: "inference", target: { uri: "kanopai://skill/kanopai-resolve" }, verdict: v, verdict_note: note },
    ],
  });
  const evidenceOnly = (title: string): SubmissionHeader => ({ graph: PR, ontology: "process@1.1.0", title });

  it("keeps the newest verdict on the element and counts the unresolvable ones of the graph", async () => {
    await seedMap();
    await applied(await svc.submit(analyst, evidenceOnly("resolve pass 1"), [verdict("resolved", "first look")]));
    expect(node(task("t4")).agent_verdict).toBe("resolved");
    await applied(
      await svc.submit(analyst, evidenceOnly("resolve pass 2"), [verdict("unresolvable", "no screen names it")]),
    );
    const t4 = node(task("t4"));
    expect([t4.agent_verdict, t4.agent_verdict_note, t4.agent_verdict_by]).toEqual([
      "unresolvable",
      "no screen names it",
      analyst.id,
    ]);
    expect(typeof t4.agent_verdict_at).toBe("string");
    expect(String(t4.agent_verdict_at)).not.toContain("@apply_at");
    expect(t4.status).toBe("hypothesis");
    expect(fakeDb().graphs.get(PR)?.counts.unresolvable).toEqual({
      total: 1,
      by_status: { hypothesis: 1 },
      by_gap_reason: {},
    });
    const stored = [...fakeDb().evidence.values()].find((e) => e.verdict === "unresolvable");
    expect(stored?.verdict_note).toBe("no screen names it");
  });

  it("counts the resolved ones apart from the unresolvable ones (R2), so that a lot leaves out both", async () => {
    await seedMap();
    await applied(await svc.submit(analyst, evidenceOnly("resolve pass 1"), [verdict("resolved", "named the target")]));
    expect(fakeDb().graphs.get(PR)?.counts.resolved).toEqual({
      total: 1,
      by_status: { hypothesis: 1 },
      by_gap_reason: {},
    });
    expect(fakeDb().graphs.get(PR)?.counts.unresolvable).toBeUndefined();
    await applied(
      await svc.submit(analyst, evidenceOnly("resolve pass 2"), [verdict("unresolvable", "changed my mind")]),
    );
    expect(fakeDb().graphs.get(PR)?.counts.resolved).toBeUndefined();
    expect(fakeDb().graphs.get(PR)?.counts.unresolvable?.total).toBe(1);
  });

  it.each(["kanopai-resolve", "kanopai-write"])(
    "keeps the run report as the note of a shared evidence that every verdict of a batch run cites, under the origin prefix %s",
    async (origin) => {
      await seedMap();
      const runId = "resolve-2026-10-22-1/process:hypothesis:-:node/process/demo";
      const header: SubmissionHeader = {
        ...evidenceOnly(`${origin}: process steps, run resolve-2026-10-22-1`),
        tool: { name: origin, version: "1", run_id: runId },
        evidence_catalog: {
          report: {
            family: "inference",
            target: { uri: `${origin}:${runId}` },
            note: "Read 1 of 6; 0 settled; 1 unresolvable (manual step). Next step: ask the expert, not another run.",
          },
        },
      };
      const item: DeltaItem = {
        op: "add_evidence",
        ref: { key: "task:p/t4" },
        evidence: [
          { ref: "report" },
          {
            family: "inference",
            target: { uri: `${origin}:${runId}` },
            citation: "none",
            verdict: "unresolvable",
            verdict_note: "the step is a phone call",
          },
        ],
      };
      expect((await svc.validateDelta(analyst, header, [item])).errors).toEqual([]);
      const sent = await svc.submit(analyst, header, [item]);
      await applied(sent);
      expect((await svc.get(sent.id)).tool?.run_id).toBe(runId);
      const t4 = node(task("t4"));
      expect([t4.agent_verdict, t4.agent_verdict_note]).toEqual(["unresolvable", "the step is a phone call"]);
      const shared = [...fakeDb().evidence.values()].filter((e) => e.shared === true && e.note !== undefined);
      expect(shared.map((e) => e.note)).toEqual([expect.stringContaining("Next step: ask the expert")]);
      expect((t4.evidence_ids as string[]).includes(String(shared[0]?.id))).toBe(true);
    },
  );

  it("clears the verdict when a later supporting evidence arrives, or when the element changes", async () => {
    await seedMap();
    await applied(await svc.submit(analyst, evidenceOnly("resolve"), [verdict("unresolvable", "nothing found")]));
    await applied(
      await svc.submit(analyst, evidenceOnly("a document turns up"), [
        { op: "add_evidence", ref: { key: "task:p/t4" }, evidence: [{ ...DOC, target: { uri: "kanopai://doc/new" } }] },
      ]),
    );
    expect(node(task("t4")).agent_verdict ?? null).toBe(null);
    expect(fakeDb().graphs.get(PR)?.counts.unresolvable).toBeUndefined();

    await applied(await svc.submit(analyst, evidenceOnly("resolve again"), [verdict("unresolvable", "still nothing")]));
    expect(node(task("t4")).agent_verdict).toBe("unresolvable");
    const changed = { ...taskItem("t4"), attributes: { process: "p", title: "Task t4, renamed", task_kind: "user" } };
    await applied(await svc.submit(analyst, processHeader(), [changed]));
    expect(node(task("t4")).agent_verdict ?? null).toBe(null);
  });

  it("accepts a verdict only on an inference evidence of an add_evidence by a tool principal", async () => {
    await seedMap();
    const codes = async (p: Principal, items: DeltaItem[]) =>
      (await svc.validateDelta(p, evidenceOnly("check"), items)).errors.map((e) => `${e.code}@${e.path}`);
    expect(await codes(analyst, [verdict("unresolvable", "ok")])).toEqual([]);
    expect(await codes(P.steward, [verdict("unresolvable", "a person")])).toEqual([
      "invalid_evidence@evidence.0.verdict",
    ]);
    expect(
      await codes(analyst, [
        { op: "add_evidence", ref: { key: "task:p/t4" }, evidence: [{ ...DOC, verdict: "unresolvable" }] },
      ]),
    ).toEqual(["invalid_evidence@evidence.0.verdict"]);
    expect(await codes(analyst, [{ ...taskItem("t5"), evidence: [{ ...LINKED, verdict: "resolved" }] }])).toEqual([
      "invalid_evidence@evidence.0.verdict",
    ]);
    expect(
      await codes(analyst, [
        { op: "add_evidence", ref: { key: "task:p/t4" }, evidence: [{ ...LINKED, verdict_note: "alone" }] },
      ]),
    ).toEqual(["invalid_evidence@evidence.0.verdict_note"]);
    const bad = { ...LINKED, verdict: "maybe" } as unknown as EvidenceSpec;
    expect(await codes(analyst, [{ op: "add_evidence", ref: { key: "task:p/t4" }, evidence: [bad] }])).toEqual([
      "invalid_evidence@evidence.0.verdict",
    ]);
  });
});

// PROCESS-GATEWAYS-BRIEF decisions 1 to 3 (DECISIONS 26.1): in process@1.2.0 the code realises a gateway or an event as
// it realises a task. The second pass, as the principal agent, links the method that takes the decision with code
// evidence citing the condition's line: the link is asserted, the gateway asserted and its realisation verified.
describe("a gateway or an event realised by the code (PROCESS-GATEWAYS-BRIEF decision 2)", () => {
  const T = "technical/demo";
  const CHECKOUT = "src/order/CheckOutHelper.java";
  const DECIDE = methodKey(CHECKOUT, "CheckOutHelper::processPayment");
  const REJECT = methodKey(CHECKOUT, "CheckOutHelper::rejectOrder");
  const gateway = nodeId(PR, "gateway:p/preauthorized");
  const event = nodeId(PR, "event:p/rejected");
  const header = (version = "1.2.0"): SubmissionHeader => ({
    graph: PR,
    ontology: `process@${version}`,
    title: "Order to cash",
    scope: ["application:demo"],
  });
  const flowNode = (type: "gateway" | "event" | "lane", local: string, attributes: Record<string, string>) =>
    ({
      op: "upsert_node",
      key: `${type}:p/${local}`,
      type,
      attributes: { process: "p", title: local, ...attributes },
      evidence: [DOC],
    }) as UpsertNodeItem;
  const codeLink = (type: string, source: string, target: string, evidence: EvidenceSpec[]): DeltaItem => ({
    op: "upsert_link",
    type,
    source: { key: source, graph: T },
    target: { key: target },
    evidence,
  });
  const onMethod = (key: string, citation: string): EvidenceSpec => ({
    family: "code",
    target: { element: { key, graph: T } },
    citation,
    note: "the condition that chooses the outgoing flow",
  });

  /** The explanation the read layer derives from the stored node (toElementView). */
  const explanationOf = (id: string) => {
    const n = node(id);
    return explain({
      kind: "node",
      support_family: n.support_family as EvidenceSpec["family"],
      contrary_evidence: n.contrary_evidence === true,
      contradicted_by_link: false,
      declared_gap: n.declared_gap === true,
      fragile: n.fragile === true,
      partial_floor: n.partial_floor === true,
      was_confirmed: n.was_confirmed === true,
      realized_by: (n.realized_by as string | undefined) ?? null,
      realized_link_level: (n.realized_link_level as "hypothesis" | "asserted" | undefined) ?? null,
      confidence: n.confidence as "asserted",
      status: n.status as "asserted",
    });
  };

  async function seedProcess(): Promise<void> {
    await applied(
      await svc.submit(
        P.codegraph,
        technicalHeader("CodeGraph index"),
        technicalItems([
          [CHECKOUT, "CheckOutHelper::processPayment", 1170],
          [CHECKOUT, "CheckOutHelper::rejectOrder", 1240],
        ]),
      ),
    );
    expect(node(nodeId(T, DECIDE)).confidence).toBe("asserted");
    await applied(
      await svc.submit(analyst, header(), [
        flowNode("gateway", "preauthorized", { kind: "exclusive" }),
        flowNode("event", "rejected", { kind: "end", trigger: "none" }),
        flowNode("lane", "csr", { lane_kind: "actor" }),
      ]),
    );
    for (const id of [gateway, event]) expect(node(id).confidence, id).toBe("hypothesis");
  }

  it("accepts implemented_by and engine_realizes to a gateway and an event in 1.2.0, refuses them to a lane", async () => {
    await seedProcess();
    const codes = async (version: string, items: DeltaItem[]) =>
      (await svc.validateDelta(P.agent, header(version), items)).errors.map((e) => `${e.code}@${e.path}`);
    const evidence = [onMethod(DECIDE, `${CHECKOUT}:1183`)];
    expect(await codes("1.2.0", [codeLink("implemented_by", DECIDE, "gateway:p/preauthorized", evidence)])).toEqual([]);
    expect(await codes("1.2.0", [codeLink("implemented_by", REJECT, "event:p/rejected", evidence)])).toEqual([]);
    const refused = ["endpoint_not_allowed@target"];
    expect(await codes("1.2.0", [codeLink("implemented_by", DECIDE, "lane:p/csr", evidence)])).toEqual(refused);
    const unresolved: DeltaItem = {
      op: "upsert_node",
      key: "unresolved:other:checkPaymentTerm",
      type: "unresolved_reference",
      attributes: { name: "checkPaymentTerm", expected_kind: "other" },
      gap: { reason: "unresolved_target" },
      evidence: [LINKED],
    };
    const engine = (target: string): DeltaItem => ({
      op: "upsert_link",
      type: "engine_realizes",
      source: { key: "unresolved:other:checkPaymentTerm" },
      target: { key: target },
      gap: { reason: "unresolved_target" },
      evidence: [LINKED],
    });
    expect(await codes("1.2.0", [unresolved, engine("event:p/rejected")])).toEqual([]);
    expect(await codes("1.2.0", [unresolved, engine("gateway:p/preauthorized")])).toEqual([]);
    expect(await codes("1.2.0", [unresolved, engine("lane:p/csr")])).toEqual(refused);
    // 1.1.0 knew a task only as the target of implemented_by, and no event as the target of engine_realizes
    expect(await codes("1.1.0", [codeLink("implemented_by", DECIDE, "gateway:p/preauthorized", evidence)])).toEqual(
      refused,
    );
    expect(await codes("1.1.0", [unresolved, engine("event:p/rejected")])).toEqual(refused);
  });

  it("asserts a gateway linked by the agent with code evidence on its method: realised and verified", async () => {
    await seedProcess();
    const link = linkId(PR, "implements", `implemented_by(${T}::${DECIDE}->gateway:p/preauthorized)`);
    await applied(
      await svc.submit(P.agent, { ...header(), title: "kanopai-resolve: the gateway's condition" }, [
        codeLink("implemented_by", DECIDE, "gateway:p/preauthorized", [onMethod(DECIDE, `${CHECKOUT}:1183`)]),
      ]),
    );
    expect(fakeDb().links.get(link)?.props.confidence).toBe("asserted");
    const g = node(gateway);
    expect([g.status, g.confidence, g.support_family, g.realized_by, g.realized_link_level]).toEqual([
      "asserted",
      "asserted",
      "inference",
      `${T}::${DECIDE}`,
      "asserted",
    ]);
    expect(explanationOf(gateway)).toMatchObject({ level_basis: "realized", case: "realized" });
    expect(node(event).confidence).toBe("hypothesis");
  });

  it("makes an event realised through a guessed link a realisation to verify", async () => {
    await seedProcess();
    await applied(
      await svc.submit(analyst, header(), [codeLink("implemented_by", REJECT, "event:p/rejected", [LINKED])]),
    );
    const e = node(event);
    expect([e.status, e.confidence, e.realized_by, e.realized_link_level]).toEqual([
      "asserted",
      "asserted",
      `${T}::${REJECT}`,
      "hypothesis",
    ]);
    expect(explanationOf(event)).toMatchObject({ level_basis: "realized_unverified", case: "realized_unverified" });
  });
});

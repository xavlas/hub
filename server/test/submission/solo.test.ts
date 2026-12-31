// Solo review mode (DESIGN.md 5.7): on a single workstation the declared person approves his own work and his agent's
// on his explicit go, recorded in his name with his words; nothing changes when the mode is not declared.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Principal } from "../../src/contract/index.ts";
import type { SubmissionService } from "../../src/submission/index.ts";
import { fakeStore, resetFakeDb } from "./fake-store.ts";
import { anchorItems, anchorsHeader, P, registry, service } from "./helpers.ts";

vi.mock("../../src/store/index.ts", async () => await import("./fake-store.ts"));

/** The consultant's agent: a tool acting for the solo reviewer (steward here). */
const AGENT: Principal = {
  ...P.agent,
  id: "consultant-agent",
  write: { graphs: ["*"], anchors: ["*"] },
  acts_for: ["steward"],
};

const solo = () => ({ ...registry([...Object.values(P), AGENT]), soloReviewer: "steward" });

let svc: SubmissionService;

beforeEach(async () => {
  resetFakeDb();
  svc = await service(fakeStore(), { principals: solo() });
});

const DRAFT =
  "kanopai_ontology: 1\nontology: regulatory\nversion: 1.0.0\nstatus: published\ndescription: d\n" +
  "graph: {scope_anchor_types: [], cardinality: single, id_pattern: regulatory, default_owner: submitter_team, always_review: false, replace: none}\n" +
  "node_types:\n  obligation:\n    description: An obligation.\n    anchor: inherit\n    gap: never\n" +
  '    natural_key: { template: "obligation:{id}", example: "obligation:1" }\n    attributes: {}\n' +
  "link_types: {}\n";

function propose(s: SubmissionService) {
  return s.propose(AGENT, {
    title: "Regulatory obligations",
    why: "Obligations discussed in workshops have no place.",
    missing_today: "obligations and their texts",
    proposed_name: "regulatory",
    ontology_draft: DRAFT,
    anchor_types: [],
    interfaces: "none",
    producers: "the consultant's agent",
    evidence_families: ["document"],
    anchors: [],
  });
}

describe("solo review mode", () => {
  it("lets the solo reviewer approve his own submission, recorded as a delegated go with his words", async () => {
    const own = await svc.submit(P.steward, anchorsHeader(), anchorItems());
    expect(own.status).toBe("pending_review");
    const go = "Yes, load the anchors of the demo application.";
    const decided = await svc.review(P.steward, own.id, "approve", go, own.diff_hash ?? "");
    expect(decided.review).toMatchObject({ mode: "delegated_go", decided_by: "steward", comment: go });
    await svc.idle();
    expect((await svc.get(own.id)).status).toBe("applied");
  });

  it("lets him decide a submission of a tool acting for him, and never lets the tool review", async () => {
    const r = await svc.submit(AGENT, anchorsHeader("anchors by the agent"), anchorItems());
    expect(r.status).toBe("pending_review");
    await expect(svc.review(AGENT, r.id, "reject", "myself")).rejects.toMatchObject({ code: "FORBIDDEN" });
    const decided = await svc.review(P.steward, r.id, "reject", "No, the names are wrong.");
    expect(decided.status).toBe("rejected");
    expect(decided.review).toMatchObject({ mode: "delegated_go", decided_by: "steward" });
  });

  it("refuses a delegated review without the words of the go", async () => {
    const own = await svc.submit(P.steward, anchorsHeader(), anchorItems());
    for (const comment of ["", "   "])
      await expect(svc.review(P.steward, own.id, "approve", comment, own.diff_hash ?? "")).rejects.toMatchObject({
        code: "INVALID_ARGUMENT",
        hint: expect.stringMatching(/--go/),
      });
    expect((await svc.get(own.id)).status).toBe("pending_review");
  });

  it("keeps the ordinary rules for everybody else", async () => {
    const own = await svc.submit(P.steward2, anchorsHeader(), anchorItems());
    await expect(svc.review(P.steward2, own.id, "approve", "me", own.diff_hash ?? "")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const decided = await svc.review(P.steward, own.id, "approve", "", own.diff_hash ?? "");
    expect(decided.review).toMatchObject({ mode: "human", decided_by: "steward" });
  });

  it("records a proposal decision taken on the go, and refuses one without words", async () => {
    const p = await propose(svc);
    await expect(
      svc.decideProposal(P.steward, { proposal: { key: p.proposal_key }, outcome: "rejected", rationale: " " }),
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    const go = "Reject it, obligations stay in the workshop notes.";
    const d = await svc.decideProposal(P.steward, {
      proposal: { key: p.proposal_key },
      outcome: "rejected",
      rationale: go,
    });
    await svc.idle();
    const rec = await svc.get(d.submission_id);
    expect(rec.status).toBe("applied");
    expect(rec.review).toMatchObject({ mode: "delegated_go", decided_by: "steward", comment: go });
  });
});

describe("without the solo review mode", () => {
  beforeEach(async () => {
    resetFakeDb();
    svc = await service(fakeStore(), { principals: registry([...Object.values(P), AGENT]) });
  });

  it("refuses the reviewer his own submission and his agent's, as before", async () => {
    const own = await svc.submit(P.steward, anchorsHeader(), anchorItems());
    await expect(svc.review(P.steward, own.id, "approve", "my go", own.diff_hash ?? "")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await svc.review(P.steward2, own.id, "reject", "");
    const byAgent = await svc.submit(AGENT, anchorsHeader("by the agent"), anchorItems());
    await expect(svc.review(P.steward, byAgent.id, "reject", "my go")).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("records a proposal decision as an ordinary automatic approval", async () => {
    const p = await propose(svc);
    const d = await svc.decideProposal(P.steward, {
      proposal: { key: p.proposal_key },
      outcome: "rejected",
      rationale: "no",
    });
    await svc.idle();
    expect((await svc.get(d.submission_id)).review.mode).toBe("auto");
  });
});

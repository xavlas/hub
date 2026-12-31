import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DeltaItem } from "../../src/contract/index.ts";
import { nodeId } from "../../src/core/index.ts";
import type { SubmissionService } from "../../src/submission/index.ts";
import { fakeDb, fakeStore, resetFakeDb } from "./fake-store.ts";
import { CATALOG_VERSIONS, P, service } from "./helpers.ts";
import { seedAnchors } from "./scenario.ts";

vi.mock("../../src/store/index.ts", async () => await import("./fake-store.ts"));

let svc: SubmissionService;

beforeEach(async () => {
  resetFakeDb();
  svc = await service(fakeStore());
});

async function rejects(p: Promise<unknown>, code: string): Promise<{ message: string; hint?: string }> {
  const e = await p.then(
    () => null,
    (x: unknown) => x,
  );
  expect(e).toMatchObject({ code });
  return e as { message: string; hint?: string };
}

const DRAFT =
  "kanopai_ontology: 1\nontology: regulatory\nversion: 1.0.0\nstatus: published\ndescription: d\n" +
  "graph: {scope_anchor_types: [], cardinality: single, id_pattern: regulatory, default_owner: submitter_team, always_review: false, replace: none}\n" +
  "node_types:\n  obligation:\n    description: An obligation.\n    anchor: inherit\n    gap: never\n" +
  '    natural_key: { template: "obligation:{id}", example: "obligation:1" }\n    attributes: {}\n' +
  "link_types: {}\n";

function propose() {
  return svc.propose(P.agent, {
    title: "Regulatory obligations",
    why: "Obligations discussed in workshops have no place.",
    missing_today: "obligations and their texts",
    proposed_name: "regulatory",
    ontology_draft: DRAFT,
    anchor_types: ["application"],
    interfaces: "concerns links to applications",
    producers: "the compliance team",
    evidence_families: ["document"],
    anchors: ["application:demo"],
  });
}

const node = (id: string) => fakeDb().nodes.get(id);
const instructionsOf = () => [...fakeDb().nodes.values()].filter((n) => n.type === "proposal_instruction");
const linksOf = (type: string) => [...fakeDb().links.values()].filter((l) => l.props.link_type === type);

describe("a proposal instruction can be superseded (DESIGN.md 5.11)", () => {
  it("makes the first instruction current and refuses a second one that does not say which counts", async () => {
    await seedAnchors(svc);
    const p = await propose();
    const first = await svc.recordInstruction(P.agent, {
      proposal: { key: p.proposal_key },
      verdict: "enrichment_of_existing",
      summary: "Looks like technical.",
      enrichment_target: "technical",
    });
    expect(node(first.instruction_id)).toMatchObject({ current: true, verdict: "enrichment_of_existing" });

    const again = await rejects(
      svc.recordInstruction(P.agent, { proposal: { key: p.proposal_key }, verdict: "new_graph_type", summary: "No." }),
      "INVALID_STATE",
    );
    expect(again.hint).toContain(first.instruction_id);
    expect(instructionsOf()).toHaveLength(1);
  });

  it("supersedes the current instruction: one counts, the older one is linked and no longer current", async () => {
    await seedAnchors(svc);
    const p = await propose();
    const first = await svc.recordInstruction(P.agent, {
      proposal: { key: p.proposal_key },
      verdict: "enrichment_of_existing",
      summary: "Looks like technical.",
      enrichment_target: "technical",
    });
    const second = await svc.recordInstruction(P.agent, {
      proposal: { key: p.proposal_key },
      verdict: "enrichment_of_existing",
      summary: "On second thought, functional.",
      enrichment_target: "functional",
      supersedes: { id: first.instruction_id },
    });
    expect(node(first.instruction_id)?.current).toBe(false);
    expect(node(second.instruction_id)?.current).toBe(true);
    expect(node(first.instruction_id)?.retired).toBe(false);
    expect(node(p.proposal_id)?.state).toBe("instructed");
    const [link] = linksOf("supersedes");
    expect(link).toMatchObject({
      cls: "derives_from",
      source_id: second.instruction_id,
      target_id: first.instruction_id,
    });
    expect(linksOf("instructs")).toHaveLength(2);

    // Only the current instruction can be superseded, and only by a ref that is an instruction of this proposal.
    const old = await rejects(
      svc.recordInstruction(P.agent, {
        proposal: { key: p.proposal_key },
        verdict: "duplicate",
        summary: "x",
        supersedes: { id: first.instruction_id },
      }),
      "INVALID_ARGUMENT",
    );
    expect(old.hint).toContain(second.instruction_id);
    await rejects(
      svc.recordInstruction(P.agent, {
        proposal: { key: p.proposal_key },
        verdict: "duplicate",
        summary: "x",
        supersedes: { id: p.proposal_id },
      }),
      "NOT_FOUND",
    );
    const other = await propose();
    await rejects(
      svc.recordInstruction(P.agent, {
        proposal: { key: other.proposal_key },
        verdict: "duplicate",
        summary: "x",
        supersedes: { id: second.instruction_id },
      }),
      "INVALID_ARGUMENT",
    );
    expect(instructionsOf()).toHaveLength(2);
  });

  it("decides on the current instruction only", async () => {
    await seedAnchors(svc);
    await svc.syncCatalog();
    const p = await propose();
    const first = await svc.recordInstruction(P.agent, {
      proposal: { key: p.proposal_key },
      verdict: "enrichment_of_existing",
      summary: "technical",
      enrichment_target: "technical",
    });
    await svc.recordInstruction(P.agent, {
      proposal: { key: p.proposal_key },
      verdict: "enrichment_of_existing",
      summary: "functional",
      enrichment_target: "functional",
      supersedes: { id: first.instruction_id },
    });
    const d = await svc.decideProposal(P.steward, {
      proposal: { key: p.proposal_key },
      outcome: "converted_to_enrichment",
      rationale: "An enrichment of functional.",
    });
    expect(d.next_step).toContain("catalog/functional/");
    const [enriches] = linksOf("enriches");
    expect(enriches?.target_id).toBe(nodeId("governance", "ontology:functional@1.1.0"));
  });
});

describe("a production commitment names its principals (DESIGN.md 5.11)", () => {
  const approve = async (commitment: NonNullable<Parameters<SubmissionService["decideProposal"]>[1]["commitment"]>) => {
    const p = await propose();
    return svc.decideProposal(P.steward, {
      proposal: { key: p.proposal_key },
      outcome: "approved",
      rationale: "yes",
      commitment,
    });
  };

  it("records several principals, with principal and principals merged", async () => {
    await seedAnchors(svc);
    const d = await approve({
      producer: "functional skills",
      team: "platform",
      principal: "agent",
      principals: ["codegraph-demo", "agent"],
      evidence_families: ["inference"],
    });
    const commitment = [...fakeDb().nodes.values()].find((n) => n.type === "production_commitment");
    expect(commitment).toMatchObject({ principal: "agent", principals: ["agent", "codegraph-demo"] });
    expect(node(d.decision_id)?.outcome).toBe("approved");
  });

  it("refuses a principal that is not in the principals file, with a hint", async () => {
    await seedAnchors(svc);
    const e = await rejects(
      approve({
        producer: "ghost",
        team: "platform",
        principals: ["agent", "ghost"],
        evidence_families: ["inference"],
      }),
      "INVALID_ARGUMENT",
    );
    expect(e.message).toContain("ghost");
    expect(e.hint).toBeTruthy();
    expect([...fakeDb().nodes.values()].some((n) => n.type === "decision")).toBe(false);
  });

  it("refuses a principal that may not deposit a committed family", async () => {
    await seedAnchors(svc);
    const e = await rejects(
      approve({
        producer: "p",
        team: "platform",
        principal: "codegraph-demo",
        evidence_families: ["tool", "document"],
      }),
      "INVALID_ARGUMENT",
    );
    expect(e.message).toContain("document");
    expect(e.hint).toContain("tool, inference");
    await rejects(
      approve({ producer: "p", team: "platform", principals: ["agent"], evidence_families: ["human"] }),
      "INVALID_ARGUMENT",
    );
  });
});

describe("migration of the governance graph by the catalog sync", () => {
  const KEY = "20260901T000000Z-aaaa";
  const legacy: DeltaItem[] = [
    {
      op: "upsert_node",
      key: `proposal:${KEY}`,
      type: "proposal",
      attributes: {
        title: "Old proposal",
        why: "w",
        missing_today: "m",
        proposed_name: "old",
        ontology_draft: "d",
        anchor_types: ["application"],
        interfaces: "i",
        producers: "p",
        evidence_families: ["document"],
        state: "instructed",
      },
      evidence: [{ ref: "legacy" }],
    },
    {
      op: "upsert_node",
      key: `instruction:${KEY}`,
      type: "proposal_instruction",
      attributes: { verdict: "new_graph_type", summary: "s" },
      evidence: [{ ref: "legacy" }],
    },
    {
      op: "upsert_link",
      type: "instructs",
      source: { key: `instruction:${KEY}` },
      target: { key: `proposal:${KEY}` },
      evidence: [{ ref: "legacy" }],
    },
    {
      op: "upsert_link",
      type: "proposal_concerns",
      source: { key: `proposal:${KEY}` },
      target: { anchor: "application:demo" },
      evidence: [{ ref: "legacy" }],
    },
  ];

  async function legacyGraph(): Promise<void> {
    await seedAnchors(svc);
    const r = await svc.submit(
      P.steward,
      {
        graph: "governance",
        ontology: "governance@1.0.0",
        title: "A governance graph written under 1.0.0",
        evidence_catalog: { legacy: { family: "human", target: { uri: "kanopai://test/legacy" } } },
      },
      legacy,
    );
    expect(r.status).toBe("applied");
    expect(fakeDb().graphs.get("governance")?.ontology_version).toBe("1.0.0");
  }

  const activeNodes = () => [...fakeDb().nodes.values()].filter((n) => n.graph_id === "governance" && !n.retired);
  const activeLinks = () =>
    [...fakeDb().links.values()].filter((l) => l.props.graph_id === "governance" && !l.props.retired);
  const waiting = async () => (await svc.list({ graph_id: "governance", status: "pending_review" }, P.steward)).items;

  it("re-states the graph in a submission a steward reviews, and the operations wait for it", async () => {
    await legacyGraph();
    const nodes = activeNodes().length;
    const links = activeLinks().length;

    expect((await svc.syncCatalog()).submitted).toBe(CATALOG_VERSIONS);
    const [migration] = await waiting();
    expect(migration?.review.reasons).toContain("ontology_version_change");
    expect(migration?.principal).toBe("kanopai");
    // Every element of the graph is re-stated as it is: reaffirmed, never rewritten and never retired.
    const detail = await svc.get(migration?.id ?? "");
    expect(detail.diff?.totals.nodes).toMatchObject({ reaffirmed: nodes, updated: 0, retired: 0 });
    expect(detail.diff?.totals.links).toMatchObject({ reaffirmed: links, updated: 0, retired: 0 });
    expect(fakeDb().graphs.get("governance")?.ontology_version).toBe("1.0.0");

    const stop = await rejects(
      svc.recordInstruction(P.agent, {
        proposal: { key: `proposal:${KEY}` },
        verdict: "duplicate",
        summary: "x",
      }),
      "INVALID_STATE",
    );
    expect(stop.message).toContain(migration?.id ?? "?");
    // A proposal recorded now would be retired by the replace when the steward approves the migration.
    const proposalsBefore = activeNodes().filter((n) => n.type === "proposal").length;
    const stopPropose = await rejects(propose(), "INVALID_STATE");
    expect(stopPropose.message).toContain(migration?.id ?? "?");
    expect(activeNodes().filter((n) => n.type === "proposal")).toHaveLength(proposalsBefore);
    expect((await svc.syncCatalog()).submitted).toBe(0);
    expect(await waiting()).toHaveLength(1);

    await svc.review(P.steward, migration?.id ?? "", "approve", "migration reviewed", migration?.diff_hash ?? "");
    await svc.idle();
    expect(fakeDb().graphs.get("governance")?.ontology_version).toBe("1.1.0");
    expect(activeNodes().filter((n) => n.type !== "ontology_release")).toHaveLength(nodes);
    expect(activeLinks().filter((l) => l.props.link_type !== "released_from")).toHaveLength(links);
    expect(activeNodes().filter((n) => n.type === "ontology_release")).toHaveLength(CATALOG_VERSIONS);
    expect((await svc.syncCatalog()).submitted).toBe(0);

    // The graph now follows 1.1.0: an instruction recorded under 1.0.0 counts as current and can be superseded.
    const oldId = String(instructionsOf()[0]?.id);
    const next = await svc.recordInstruction(P.agent, {
      proposal: { key: `proposal:${KEY}` },
      verdict: "insufficient",
      summary: "Needs more.",
      supersedes: { id: oldId },
    });
    expect(node(oldId)?.current).toBe(false);
    expect(node(next.instruction_id)?.current).toBe(true);
  });

  it("migrates nothing when the graph already follows the latest version", async () => {
    await seedAnchors(svc);
    await propose();
    expect((await svc.syncCatalog()).submitted).toBe(CATALOG_VERSIONS);
    expect(await waiting()).toHaveLength(0);
    expect(fakeDb().graphs.get("governance")?.ontology_version).toBe("1.1.0");
  });
});

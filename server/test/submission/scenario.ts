// The VISION 10 re-index scenario of DESIGN.md 12.3, written once and run twice: on the in-memory store (unit) and on
// a real Neo4j (integration). The Inspector hides where the elements are read from.
import { expect } from "vitest";
import type { Status } from "../../src/contract/index.ts";
import { linkId, nodeId } from "../../src/core/index.ts";
import type { SubmissionService } from "../../src/submission/index.ts";
import {
  anchorItems,
  anchorsHeader,
  functionalHeader,
  implementsRule,
  methodKey,
  P,
  rule,
  technicalHeader,
  technicalItems,
} from "./helpers.ts";

export interface Inspector {
  node(id: string): Promise<Record<string, unknown> | null>;
  link(id: string): Promise<Record<string, unknown> | null>;
  events(elementId: string): Promise<Record<string, unknown>[]>;
  notifications(audience: string): Promise<Record<string, unknown>[]>;
  /** Every node and relationship, tombstones included. */
  totals(): Promise<{ nodes: number; links: number }>;
}

const T = "technical/demo";
const F = "functional/demo";
export const ids = {
  keep: nodeId(T, methodKey("a.cpp", "A::keep")),
  renameMe: nodeId(T, methodKey("a.cpp", "A::rename_me")),
  renamed: nodeId(T, methodKey("a.cpp", "A::renamed")),
  removeMe: nodeId(T, methodKey("a.cpp", "A::remove_me")),
  moveMe: nodeId(T, methodKey("b.cpp", "B::move_me")),
  moved: nodeId(T, methodKey("c.cpp", "B::move_me")),
  rule: (r: string) => nodeId(F, `rule:${r}`),
  link: (path: string, qn: string, r: string) =>
    linkId(F, "implements", `implements_rule(${T}::${methodKey(path, qn)}->rule:${r})`),
};

export async function seedAnchors(svc: SubmissionService): Promise<void> {
  const r = await svc.submit(P.steward, anchorsHeader(), anchorItems());
  expect(r.status).toBe("pending_review");
  expect(r.review.reasons).toContain("always_review");
  await svc.review(P.steward2, r.id, "approve", "operator seed", r.diff_hash ?? "");
  await svc.idle();
  expect((await svc.get(r.id)).status).toBe("applied");
}

async function expectState(
  i: Inspector,
  id: string,
  kind: "node" | "link",
  status: Status,
  confidence?: string,
): Promise<Record<string, unknown>> {
  const e = kind === "node" ? await i.node(id) : await i.link(id);
  expect(e, `${kind} ${id}`).not.toBeNull();
  expect(e?.status, `status of ${id}`).toBe(status);
  if (confidence) expect(e?.confidence, `confidence of ${id}`).toBe(confidence);
  return e as Record<string, unknown>;
}

export async function vision10(svc: SubmissionService, i: Inspector): Promise<void> {
  // 1. Anchors, then the first technical graph: auto-approved.
  await seedAnchors(svc);
  const t1 = await svc.submit(
    P.codegraph,
    technicalHeader("CodeGraph index 1"),
    technicalItems([
      ["a.cpp", "A::keep", 3],
      ["a.cpp", "A::rename_me", 10],
      ["a.cpp", "A::remove_me", 20],
      ["b.cpp", "B::move_me", 5],
    ]),
  );
  expect(t1.status).toBe("applied");
  expect(t1.review.mode).toBe("auto");

  // 2. The functional graph of an agent, with inference evidence: auto-approved. Each rule is realised by a method the
  // indexer asserts (an implements link from it, docs/TRIAGE-MAPS-BRIEF.md decision 1): asserted, never confirmed; the
  // links themselves rest on the agent's inference and stay hypotheses.
  const f1 = await svc.submit(P.agent, functionalHeader("Functional analysis"), [
    rule("R1"),
    rule("R2"),
    rule("R3"),
    rule("R4"),
    implementsRule("a.cpp", "A::keep", "R1"),
    implementsRule("a.cpp", "A::rename_me", "R2"),
    implementsRule("a.cpp", "A::remove_me", "R3"),
    implementsRule("b.cpp", "B::move_me", "R4"),
  ]);
  expect(f1.status).toBe("applied");
  for (const [r, path, qn] of [
    ["R1", "a.cpp", "A::keep"],
    ["R2", "a.cpp", "A::rename_me"],
    ["R3", "a.cpp", "A::remove_me"],
    ["R4", "b.cpp", "B::move_me"],
  ] as const) {
    const realised = await expectState(i, ids.rule(r), "node", "asserted", "asserted");
    expect(realised.realized_by).toBe(`${T}::${methodKey(path, qn)}`);
  }
  await expectState(i, ids.link("a.cpp", "A::keep", "R1"), "link", "hypothesis");

  // A human confirmation of R1 by the steward (evidence-only submission).
  const c1 = await svc.submit(
    P.steward,
    { ...functionalHeader("Workshop confirmation of R1"), scope: undefined, evidence_catalog: undefined },
    [
      {
        op: "add_evidence",
        ref: { key: "rule:R1" },
        evidence: [{ family: "human", target: { uri: "kanopai://workshop/demo-1" }, note: "Confirmed in workshop." }],
      },
    ],
  );
  expect(c1.failure).toBe(null);
  expect(c1.status).toBe("applied");
  await expectState(i, ids.rule("R1"), "node", "asserted", "confirmed");

  // 3. Re-index: A::keep shifted, A::rename_me renamed at the same line, A::remove_me gone, B::move_me moved to c.cpp.
  const before = await i.totals();
  const t2 = await svc.submit(
    P.codegraph,
    technicalHeader("CodeGraph index 2"),
    technicalItems([
      ["a.cpp", "A::keep", 4],
      ["a.cpp", "A::renamed", 10],
      ["c.cpp", "B::move_me", 5],
    ]),
  );
  // 4. The diff shows what breaks elsewhere; the owner approves.
  expect(t2.status).toBe("pending_review");
  expect(t2.review.reasons).toEqual(["breaks_elsewhere"]);
  expect(t2.diff?.link_states_elsewhere).toEqual({ examined: 4, intact: 1, derived: 2, orphaned: 1 });
  expect(t2.diff?.breaks_elsewhere.total).toBe(3);
  expect(t2.diff?.breaks_elsewhere.by_graph[F]).toEqual({
    owner: "platform",
    derived: 2,
    orphaned: 1,
    evidence_unresolved: 0,
  });
  expect(t2.diff?.totals.nodes.retired).toBe(4);
  const impacts = await svc.diffSection(t2.id, "impacts");
  expect(impacts.items).toHaveLength(3);
  const approved = await svc.review(P.steward, t2.id, "approve", "re-index reviewed", t2.diff_hash ?? "");
  expect(approved.status).toBe("approved");
  await svc.idle();
  expect((await svc.get(t2.id)).status).toBe("applied");

  await expectState(i, ids.link("a.cpp", "A::keep", "R1"), "link", "hypothesis");
  expect((await i.link(ids.link("a.cpp", "A::keep", "R1")))?.link_state).toBe("intact");
  await expectState(i, ids.rule("R1"), "node", "asserted", "confirmed");

  const renamedLink = await expectState(i, ids.link("a.cpp", "A::rename_me", "R2"), "link", "to_confirm", "hypothesis");
  expect(renamedLink.link_state).toBe("derived");
  expect(renamedLink.source_state_cause).toBe("fallback_key_match");
  expect(renamedLink.source_derived_to).toBe(ids.renamed);
  const movedLink = await expectState(i, ids.link("b.cpp", "B::move_me", "R4"), "link", "to_confirm", "hypothesis");
  expect(movedLink.source_derived_to).toBe(ids.moved);
  expect(movedLink.source_state_cause).toBe("fallback_key_match");
  for (const r of ["R2", "R4"]) await expectState(i, ids.rule(r), "node", "to_confirm", "hypothesis");

  const orphaned = await expectState(i, ids.link("a.cpp", "A::remove_me", "R3"), "link", "gap");
  expect(orphaned.link_state).toBe("orphaned");
  await expectState(i, ids.rule("R3"), "node", "to_confirm", "hypothesis");

  // Nothing deleted: the retired nodes are tombstones, the orphaned link still points to one.
  const after = await i.totals();
  expect(after.nodes).toBe(before.nodes + 3);
  expect(after.links).toBe(before.links + 2);
  expect((await i.node(ids.removeMe))?.retired).toBe(true);
  expect((await i.node(ids.renameMe))?.retired).toBe(true);

  // The owner of the functional graph is notified, and the history of the derived link tells what happened.
  const impacted = (await i.notifications("platform")).filter((n) => n.topic === "impacted_by");
  expect(impacted).toHaveLength(1);
  expect(impacted[0]?.graph_id).toBe(F);
  const history = await i.events(ids.link("a.cpp", "A::rename_me", "R2"));
  expect(history.map((e) => e.kind)).toContain("link_state_changed");

  // 5. The agent re-targets its links to the successors: intact again, R2 and R4 realised again; R3 has no link left.
  const f2 = await svc.submit(P.agent, functionalHeader("Functional analysis, re-targeted", true), [
    rule("R1"),
    rule("R2"),
    rule("R3"),
    rule("R4"),
    implementsRule("a.cpp", "A::keep", "R1"),
    implementsRule("a.cpp", "A::renamed", "R2"),
    implementsRule("c.cpp", "B::move_me", "R4"),
  ]);
  expect(f2.status).toBe("applied");
  expect(f2.diff?.totals.links.retired).toBe(3);
  expect(f2.diff?.status_transitions.this_graph["to_confirm->asserted"]).toBe(2);
  expect(f2.diff?.status_transitions.this_graph["to_confirm->hypothesis"]).toBe(1);
  for (const [path, qn, r] of [
    ["a.cpp", "A::renamed", "R2"],
    ["c.cpp", "B::move_me", "R4"],
  ] as const) {
    const l = await expectState(i, ids.link(path, qn, r), "link", "hypothesis");
    expect(l.link_state).toBe("intact");
  }
  expect((await expectState(i, ids.rule("R2"), "node", "asserted", "asserted")).realized_by).toBe(
    `${T}::${methodKey("a.cpp", "A::renamed")}`,
  );
  expect((await expectState(i, ids.rule("R4"), "node", "asserted", "asserted")).realized_by).toBe(
    `${T}::${methodKey("c.cpp", "B::move_me")}`,
  );
  const unrealised = await expectState(i, ids.rule("R3"), "node", "hypothesis", "hypothesis");
  expect(unrealised.realized_by ?? null).toBe(null);
  await expectState(i, ids.rule("R1"), "node", "asserted", "confirmed");
}

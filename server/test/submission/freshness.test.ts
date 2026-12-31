// KERNEL-FRESHNESS-BRIEF on the in-memory store. Point 1: a method whose body changed under the same key flags the
// links of other graphs "to review" (cause code_changed), without counting them as breaks. Fingerprints are written by
// hand here; the producer computes them in producers/codegraph/src/fingerprint.ts. Point 2: a reader's replace with
// keep_contributions keeps what another principal posted in its graph. Point 3: every tombstone says why it was retired.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DeltaItem, SubmissionHeader, UpsertLinkItem, UpsertNodeItem } from "../../src/contract/index.ts";
import { codeChangedOnly, explain, linkId, nodeId } from "../../src/core/index.ts";
import type { SubmissionService } from "../../src/submission/index.ts";
import { fakeDb, fakeStore, resetFakeDb } from "./fake-store.ts";
import {
  contains,
  file,
  functionalHeader,
  implementsRule,
  method,
  methodKey,
  P,
  registry,
  rule,
  service,
  technicalHeader,
} from "./helpers.ts";
import { seedAnchors } from "./scenario.ts";

vi.mock("../../src/store/index.ts", async () => await import("./fake-store.ts"));

const T = "technical/demo";
const F = "functional/demo";
const PATH = "checks.cpp";

let svc: SubmissionService;

beforeEach(async () => {
  resetFakeDb();
  svc = await service(fakeStore());
  await seedAnchors(svc);
});

const header = (title: string, version = "1.1.0"): SubmissionHeader => ({
  ...technicalHeader(title),
  ontology: `technical@${version}`,
});

/** A method of checks.cpp with its fingerprint, or none (a 1.0.0 reading, or a file the reader could not read). */
function fingerprinted(qn: string, line: number, bodyHash: string | null): UpsertNodeItem {
  const m = method(PATH, qn, line);
  return bodyHash === null ? m : { ...m, attributes: { ...m.attributes, body_hash: bodyHash } };
}

/** The technical delta: one file and the methods given as [qualified name, start line, body_hash]. */
function reading(methods: readonly [string, number, string | null][]): DeltaItem[] {
  return [
    file(PATH),
    ...methods.map(([qn, line, h]) => fingerprinted(qn, line, h)),
    ...methods.map(([qn]) => contains(PATH, qn)),
  ];
}

const FIRST: [string, number, string | null][] = [
  ["Checks::amount", 10, "a00000000000000000000001"],
  ["Checks::customer", 20, "c00000000000000000000001"],
  ["Checks::credit", 30, "d00000000000000000000001"],
];

const RULES: DeltaItem[] = [
  rule("AMOUNT"),
  rule("CUSTOMER"),
  rule("CREDIT"),
  implementsRule(PATH, "Checks::amount", "AMOUNT"),
  implementsRule(PATH, "Checks::customer", "CUSTOMER"),
  implementsRule(PATH, "Checks::credit", "CREDIT"),
];

const ruleLinkId = (qn: string, r: string) =>
  linkId(F, "implements", `implements_rule(${T}::${methodKey(PATH, qn)}->rule:${r})`);
const linkProps = (qn: string, r: string) => fakeDb().links.get(ruleLinkId(qn, r))?.props ?? {};
const ruleProps = (r: string): Record<string, unknown> => fakeDb().nodes.get(nodeId(F, `rule:${r}`)) ?? {};

/** The case the read layer shows for a stored link (views.ts computes code_changed the same way). */
function caseOf(p: Record<string, unknown>): string | undefined {
  return explain({
    kind: "link",
    support_family: (p.support_family ?? null) as never,
    contrary_evidence: p.contrary_evidence === true,
    contradicted_by_link: false,
    declared_gap: false,
    link_state: (p.link_state ?? "intact") as never,
    code_changed: codeChangedOnly(p),
    fragile: false,
    partial_floor: p.partial_floor === true,
    was_confirmed: p.was_confirmed === true,
    confidence: p.confidence as never,
    status: p.status as never,
  }).case;
}

async function approve(r: { id: string; status: string; diff_hash?: string | null }): Promise<void> {
  if (r.status !== "pending_review") return;
  await svc.review(P.steward, r.id, "approve", "re-read", r.diff_hash ?? "");
  await svc.idle();
  expect((await svc.get(r.id)).status).toBe("applied");
}

async function firstReading(version = "1.1.0", methods = FIRST): Promise<void> {
  const r = await svc.submit(P.codegraph, header("first reading", version), reading(methods));
  expect(r.status).toBe("applied");
  const f = await svc.submit(P.agent, functionalHeader("rules"), RULES);
  expect(f.status).toBe("applied");
}

describe("code changed under a link (KERNEL-FRESHNESS point 1)", () => {
  it("flags the link of a changed body to review, leaves a line shift intact and orphans a removed method", async () => {
    await firstReading();
    expect(linkProps("Checks::amount", "AMOUNT").link_state).toBe("intact");
    const r = await svc.submit(
      P.codegraph,
      header("re-read"),
      reading([
        ["Checks::amount", 10, "a00000000000000000000002"],
        ["Checks::credit", 31, "d00000000000000000000001"],
      ]),
    );
    expect(r.diff?.to_review_elsewhere).toEqual({
      total: 1,
      by_graph: { [F]: { owner: expect.any(String), links: 1 } },
    });
    // The customer rule's orphaned link and its code evidence break; the amount rule's link does not.
    expect(r.diff?.breaks_elsewhere.by_graph[F]).toMatchObject({ derived: 0, orphaned: 1 });
    expect(r.diff?.breaks_elsewhere.sample.map((s) => s.cause)).not.toContain("code_changed");
    expect(r.diff?.review.reasons).toEqual(["breaks_elsewhere"]);
    await approve(r);

    const amount = linkProps("Checks::amount", "AMOUNT");
    expect(amount).toMatchObject({
      link_state: "derived",
      source_state: "derived",
      source_state_cause: "code_changed",
      target_state: "intact",
      link_state_since: r.id,
      link_state_since_version: 2,
      status: "to_confirm",
    });
    expect(caseOf(amount)).toBe("code_changed_link");
    expect(ruleProps("AMOUNT")).toMatchObject({ status: "to_confirm", fragile: true });

    const credit = linkProps("Checks::credit", "CREDIT");
    expect(credit.link_state).toBe("intact");
    expect(credit.link_state_since ?? null).toBeNull();

    const customer = linkProps("Checks::customer", "CUSTOMER");
    expect(customer).toMatchObject({ link_state: "orphaned", status: "gap", link_state_since: r.id });
    expect(caseOf(customer)).toBe("orphaned_link");
  });

  it("does not make a re-read reviewed when the only effect elsewhere is a changed body", async () => {
    await firstReading();
    const r = await svc.submit(
      P.codegraph,
      header("re-read"),
      reading(FIRST.map(([qn, line, h]) => [qn, line, qn === "Checks::amount" ? "a00000000000000000000002" : h])),
    );
    expect(r.status).toBe("applied");
    expect(r.diff?.review).toEqual({ required: false, reasons: [] });
    expect(r.diff?.breaks_elsewhere.total).toBe(0);
    expect(r.diff?.to_review_elsewhere.total).toBe(1);
    expect(r.diff?.link_states_elsewhere).toMatchObject({ derived: 1 });
  });

  it("keeps the first since across a second change, and clears the flag when the owner re-submits the link", async () => {
    await firstReading();
    const change = (h: string) =>
      reading(FIRST.map(([qn, line, b]) => [qn, line, qn === "Checks::amount" ? h : b]) as typeof FIRST);
    const second = await svc.submit(P.codegraph, header("re-read 2"), change("a00000000000000000000002"));
    const third = await svc.submit(P.codegraph, header("re-read 3"), change("a00000000000000000000003"));
    expect(third.diff?.to_review_elsewhere.total).toBe(0);
    expect(linkProps("Checks::amount", "AMOUNT")).toMatchObject({
      link_state: "derived",
      link_state_since: second.id,
      link_state_since_version: 2,
    });

    const again = await svc.submit(P.agent, functionalHeader("rule re-read"), [
      implementsRule(PATH, "Checks::amount", "AMOUNT"),
    ]);
    expect(again.status).toBe("applied");
    const reset = linkProps("Checks::amount", "AMOUNT");
    expect(reset.link_state).toBe("intact");
    expect(reset.link_state_since ?? null).toBeNull();
    expect(reset.link_state_since_version ?? null).toBeNull();
    expect(ruleProps("AMOUNT").status).not.toBe("to_confirm");
  });

  it("never flags when a fingerprint is absent before or now", async () => {
    await firstReading(
      "1.1.0",
      FIRST.map(([qn, line, h]) => [qn, line, qn === "Checks::amount" ? null : h]),
    );
    const r = await svc.submit(
      P.codegraph,
      header("re-read"),
      reading(FIRST.map(([qn, line]) => [qn, line, qn === "Checks::credit" ? null : "f00000000000000000000009"])),
    );
    // amount gains a fingerprint, credit loses it, customer's changes: only customer is flagged.
    expect(r.diff?.to_review_elsewhere.total).toBe(1);
    expect(linkProps("Checks::amount", "AMOUNT").link_state).toBe("intact");
    expect(linkProps("Checks::credit", "CREDIT").link_state).toBe("intact");
    expect(linkProps("Checks::customer", "CUSTOMER").source_state_cause).toBe("code_changed");
  });

  it("flags nothing on the first 1.1.0 re-read of a graph read at 1.0.0, then flags a later change", async () => {
    await firstReading(
      "1.0.0",
      FIRST.map(([qn, line]) => [qn, line, null]),
    );
    const upgrade = await svc.submit(P.codegraph, header("upgrade"), reading(FIRST));
    expect(upgrade.diff?.review.reasons).toContain("ontology_version_change");
    expect(upgrade.diff?.to_review_elsewhere.total).toBe(0);
    await approve(upgrade);
    expect(linkProps("Checks::amount", "AMOUNT").link_state).toBe("intact");

    const r = await svc.submit(
      P.codegraph,
      header("re-read"),
      reading(FIRST.map(([qn, line, h]) => [qn, line, qn === "Checks::amount" ? "a00000000000000000000002" : h])),
    );
    expect(r.diff?.to_review_elsewhere.total).toBe(1);
    expect(linkProps("Checks::amount", "AMOUNT")).toMatchObject({
      source_state_cause: "code_changed",
      link_state_since_version: 3,
    });
  });

  it("lets a stronger cause win: a changed signature with a changed body is form_changed, a break", async () => {
    await firstReading();
    const items = reading(
      FIRST.map(([qn, line, h]) => [qn, line, qn === "Checks::amount" ? "a00000000000000000000002" : h]),
    );
    const changed = items.map((i) =>
      i.op === "upsert_node" && i.key === methodKey(PATH, "Checks::amount")
        ? { ...i, attributes: { ...i.attributes, signature: "bool amount(long)" } }
        : i,
    );
    const r = await svc.submit(P.codegraph, header("re-read"), changed);
    expect(r.diff?.to_review_elsewhere.total).toBe(0);
    expect(r.diff?.breaks_elsewhere.total).toBe(1);
    await approve(r);
    expect(linkProps("Checks::amount", "AMOUNT").source_state_cause).toBe("form_changed");
    expect(caseOf(linkProps("Checks::amount", "AMOUNT"))).toBe("derived_link");
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Points 2 and 3: contributions kept by a re-read, and the cause of each retirement

/** The agent of the field template, with write on the reader graphs (K2 widens the principals files the same way). */
const AGENT = { ...P.agent, write: { ...P.agent.write, graphs: [...P.agent.write.graphs, "technical/*"] } };
const keep = (title: string): SubmissionHeader => ({ ...header(title), keep_contributions: true });
const NOTE = { note: { family: "inference" as const, target: { uri: "kanopai://skill/correction" } } };
const correctionHeader = (title: string): SubmissionHeader => ({ ...header(title), evidence_catalog: NOTE });
const { replace_scope: _r, ...pureCorrection } = correctionHeader("corrections");

const HELPER = "Checks::helper";
function calls(from: string, to: string): UpsertLinkItem {
  return {
    op: "upsert_link",
    type: "calls",
    source: { key: methodKey(PATH, from) },
    target: { key: methodKey(PATH, to) },
    attributes: { occurrences: 1, strong_occurrences: 1 },
    evidence: [{ ref: "note" }],
  };
}
const helperId = () => nodeId(T, methodKey(PATH, HELPER));
const linkOf = (type: string, needle: string) =>
  [...fakeDb().links.entries()].find(
    ([, l]) => l.props.link_type === type && String(l.props.natural_key).includes(needle),
  );
const RE_READ: [string, number, string | null][] = [
  ["Checks::amount", 10, "a00000000000000000000002"],
  ["Checks::credit", 31, "d00000000000000000000001"],
];

describe("contributions kept by a re-read and retirement causes (KERNEL-FRESHNESS points 2 and 3)", () => {
  beforeEach(async () => {
    resetFakeDb();
    svc = await service(fakeStore(), {
      principals: registry([...Object.values(P).filter((p) => p.id !== "agent"), AGENT]),
    });
    await seedAnchors(svc);
  });

  /** First reading, the rules, then the agent's corrections: a method the reader missed, two calls to it, a rule
   * linked to it, and the explicit remove of the reader's contains link of Checks::credit. */
  async function corrected(): Promise<{ removedLink: string }> {
    expect((await svc.submit(P.codegraph, keep("first reading"), reading(FIRST))).status).toBe("applied");
    expect((await svc.submit(AGENT, functionalHeader("rules"), RULES)).status).toBe("applied");
    const m = method(PATH, HELPER, 40);
    const removed = linkOf("contains", "Checks::credit");
    expect(removed).toBeDefined();
    const removedLink = removed?.[0] ?? "";
    const c = await svc.submit(AGENT, pureCorrection, [
      { ...m, evidence: [{ ref: "note" }] },
      calls("Checks::amount", HELPER),
      calls("Checks::customer", HELPER),
      { op: "remove", ref: { id: removedLink } },
    ]);
    // Retiring the reader's link removes another principal's element: reviewed, as today.
    expect(c.diff?.review.reasons).toContain("removes_other_contributors");
    await approve(c);
    expect((await svc.submit(AGENT, functionalHeader("helper"), [implementsRule(PATH, HELPER, "AMOUNT")])).status).toBe(
      "applied",
    );
    expect(fakeDb().links.get(removedLink)?.props).toMatchObject({ retired: true, retired_cause: "removed" });
    return { removedLink };
  }

  it("refuses keep_contributions without a replace", async () => {
    const { replace_scope: _x, ...delta } = keep("delta");
    await expect(svc.submit(P.codegraph, delta, reading(FIRST))).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
  });

  it("keeps the contributions under keep_contributions, retires what followed a removed endpoint", async () => {
    const { removedLink } = await corrected();
    const r = await svc.submit(P.codegraph, keep("re-read"), reading(RE_READ));
    expect(r.diff?.kept_contributions).toBe(2);
    // Only the contribution whose endpoint went is another principal's element retired: the reviewer sees it.
    expect(r.diff?.removes_other_contributors).toBe(1);
    expect(r.diff?.to_review_elsewhere.total).toBe(1);
    expect(r.diff?.review.reasons).toEqual(["breaks_elsewhere", "removes_other_contributors"]);
    await approve(r);

    expect(fakeDb().nodes.get(helperId())).toMatchObject({ retired: false, origin_principal: "agent" });
    expect(linkOf("calls", "Checks::amount")?.[1].props).toMatchObject({ retired: false, origin_principal: "agent" });
    // The contribution on code that disappeared goes away with the code.
    expect(linkOf("calls", "Checks::customer")?.[1].props).toMatchObject({
      retired: true,
      retired_cause: "endpoint_removed",
    });
    expect(linkProps(HELPER, "AMOUNT").link_state).toBe("intact");
    // The explicitly removed reader link is revived by the reader (the documented limit), its cause gone.
    const revived = fakeDb().links.get(removedLink)?.props ?? {};
    expect(revived.retired).toBe(false);
    expect(revived.retired_cause).toBeUndefined();
    // The method the reader no longer reads, and its own contains link.
    expect(fakeDb().nodes.get(nodeId(T, methodKey(PATH, "Checks::customer")))).toMatchObject({
      retired: true,
      retired_cause: "replace_scope",
    });
    expect(linkOf("contains", "Checks::customer")?.[1].props).toMatchObject({
      retired: true,
      retired_cause: "replace_scope",
    });
  });

  it("retires the contributions without keep_contributions, as before", async () => {
    await corrected();
    const r = await svc.submit(P.codegraph, header("re-read"), reading(RE_READ));
    expect(r.diff?.kept_contributions).toBe(0);
    expect(r.diff?.removes_other_contributors).toBe(3);
    expect(r.diff?.review.reasons).toEqual(expect.arrayContaining(["breaks_elsewhere", "removes_other_contributors"]));
    await approve(r);
    expect(fakeDb().nodes.get(helperId())).toMatchObject({ retired: true, retired_cause: "replace_scope" });
    expect(linkOf("calls", "Checks::amount")?.[1].props).toMatchObject({
      retired: true,
      retired_cause: "replace_scope",
    });
    expect(linkProps(HELPER, "AMOUNT").link_state).toBe("orphaned");
  });
});

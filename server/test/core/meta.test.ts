import { describe, expect, it } from "vitest";
import type { Arbitration, Confidence, EvidenceFamily, LinkState, Status } from "../../src/contract/index.ts";
import { EVIDENCE_FAMILIES, FAMILY_CAP, LINK_STATES } from "../../src/contract/index.ts";
import type { EvidenceFact, StateInput } from "../../src/core/index.ts";
import {
  arbitrationOf,
  arbitrationProps,
  canBeRealized,
  codeChangedOnly,
  computeConfidence,
  deriveState,
  deriveStatus,
  downOne,
  effectiveFamily,
  endpointStateAfter,
  explain,
  hasContraryEvidence,
  isRealizationUnverified,
  isRealizer,
  levelBasis,
  linkRealizes,
  maxConfidence,
  minConfidence,
  NEXT_STEPS,
  rank,
  realizedBy,
  storedArbitration,
  supportFamily,
  worstLinkState,
} from "../../src/core/index.ts";

function node(over: Partial<StateInput> = {}): StateInput {
  return {
    kind: "node",
    support_family: "tool",
    contrary_evidence: false,
    contradicted_by_link: false,
    declared_gap: false,
    fragile: false,
    partial_floor: false,
    was_confirmed: false,
    ...over,
  };
}

function link(over: Partial<StateInput> = {}): StateInput {
  return node({ kind: "link", link_state: "intact", ...over });
}

describe("confidence helpers", () => {
  it("ranks, compares and drops one level", () => {
    expect([rank("hypothesis"), rank("asserted"), rank("confirmed")]).toEqual([0, 1, 2]);
    expect(minConfidence("asserted", "confirmed")).toBe("asserted");
    expect(minConfidence("confirmed", "hypothesis")).toBe("hypothesis");
    expect(maxConfidence("asserted", "confirmed")).toBe("confirmed");
    expect(maxConfidence("confirmed", "hypothesis")).toBe("confirmed");
    expect(downOne("confirmed")).toBe("asserted");
    expect(downOne("asserted")).toBe("hypothesis");
    expect(downOne("hypothesis")).toBe("hypothesis");
  });
});

describe("effectiveFamily (4.2)", () => {
  it.each([
    { declared: "tool", allowed: false, resolvable: false, resolution: "not_applicable", out: "inference" },
    { declared: "human", allowed: false, resolvable: false, resolution: "not_applicable", out: "inference" },
    { declared: "code", allowed: false, resolvable: true, resolution: "resolved", out: "inference" },
    { declared: "code", allowed: true, resolvable: true, resolution: "resolved", out: "code" },
    { declared: "code", allowed: true, resolvable: true, resolution: "unresolved", out: "inference" },
    { declared: "configuration", allowed: true, resolvable: true, resolution: "not_applicable", out: "inference" },
    { declared: "document", allowed: true, resolvable: false, resolution: "not_applicable", out: "document" },
    { declared: "contract", allowed: true, resolvable: false, resolution: "unresolved", out: "contract" },
    { declared: "tool", allowed: true, resolvable: false, resolution: "not_applicable", out: "tool" },
  ] as const)("$declared allowed=$allowed resolvable=$resolvable $resolution -> $out", (row) => {
    expect(effectiveFamily(row)).toBe(row.out);
  });
});

describe("supportFamily and hasContraryEvidence", () => {
  const f = (family: EvidenceFamily, polarity: "supports" | "contradicts" = "supports", overruled = false) =>
    ({ family, polarity, overruled }) satisfies EvidenceFact;

  it("is null without supporting evidence", () => {
    expect(supportFamily([])).toBeNull();
    expect(supportFamily([f("human", "contradicts")])).toBeNull();
    expect(supportFamily([f("human", "supports", true)])).toBeNull();
  });

  it("takes the strongest family by cap", () => {
    expect(supportFamily([f("inference"), f("tool"), f("document")])).toBe("tool");
    expect(supportFamily([f("tool"), f("inference")])).toBe("tool");
    expect(supportFamily([f("tool"), f("human")])).toBe("human");
  });

  it("breaks ties by EVIDENCE_FAMILIES order", () => {
    expect(supportFamily([f("tool"), f("code")])).toBe("code");
    expect(supportFamily([f("code"), f("tool")])).toBe("code");
    expect(supportFamily([f("inference"), f("document")])).toBe("document");
  });

  it("ignores overruled evidence and contrary evidence", () => {
    expect(supportFamily([f("human", "supports", true), f("tool")])).toBe("tool");
    expect(supportFamily([f("human", "contradicts"), f("inference")])).toBe("inference");
  });

  it("detects non-overruled contrary evidence only", () => {
    expect(hasContraryEvidence([f("tool")])).toBe(false);
    expect(hasContraryEvidence([f("tool", "contradicts", true)])).toBe(false);
    expect(hasContraryEvidence([f("tool"), f("inference", "contradicts")])).toBe(true);
  });
});

describe("computeConfidence (4.3)", () => {
  it.each(EVIDENCE_FAMILIES.map((family) => ({ family, cap: FAMILY_CAP[family] })))(
    "a $family support caps at $cap",
    ({ family, cap }) => {
      expect(computeConfidence(node({ support_family: family }))).toEqual({ confidence: cap, caps: [] });
    },
  );

  it("is hypothesis without support", () => {
    expect(computeConfidence(node({ support_family: null }))).toEqual({ confidence: "hypothesis", caps: [] });
  });

  it.each([
    { name: "contrary evidence on asserted", over: { contrary_evidence: true }, out: "hypothesis" },
    { name: "contradicts link on asserted", over: { contradicted_by_link: true }, out: "hypothesis" },
    {
      name: "both kinds of contradiction drop once",
      over: { support_family: "human", contrary_evidence: true, contradicted_by_link: true },
      out: "asserted",
    },
    {
      name: "confirmed drops to asserted",
      over: { support_family: "human", contrary_evidence: true },
      out: "asserted",
    },
    {
      name: "hypothesis stays hypothesis",
      over: { support_family: "inference", contrary_evidence: true },
      out: "hypothesis",
    },
  ] as const)("one-level drop: $name", ({ over, out }) => {
    expect(computeConfidence(node(over))).toEqual({ confidence: out, caps: ["contrary"] });
  });

  it("fragile node caps at hypothesis", () => {
    expect(computeConfidence(node({ support_family: "human", fragile: true }))).toEqual({
      confidence: "hypothesis",
      caps: ["fragile"],
    });
  });

  it.each(["derived", "orphaned"] as const)("a %s link caps at hypothesis", (state) => {
    expect(computeConfidence(link({ support_family: "human", link_state: state }))).toEqual({
      confidence: "hypothesis",
      caps: ["fragile"],
    });
  });

  it("an intact link or a link without link_state is not capped", () => {
    expect(computeConfidence(link({ support_family: "human" })).confidence).toBe("confirmed");
    expect(computeConfidence(link({ support_family: "human", link_state: undefined })).confidence).toBe("confirmed");
  });

  it("the fragile flag counts for nodes only, link_state for links only", () => {
    expect(computeConfidence(link({ fragile: true }))).toEqual({ confidence: "asserted", caps: [] });
    expect(computeConfidence(node({ link_state: "orphaned" }))).toEqual({ confidence: "asserted", caps: [] });
  });

  it("partial coverage caps at asserted", () => {
    expect(computeConfidence(node({ support_family: "human", partial_floor: true }))).toEqual({
      confidence: "asserted",
      caps: ["partial_coverage"],
    });
    expect(computeConfidence(link({ support_family: "tool", partial_floor: true }))).toEqual({
      confidence: "asserted",
      caps: ["partial_coverage"],
    });
  });

  it("applies every cap in force, in order", () => {
    expect(
      computeConfidence(node({ support_family: "human", contrary_evidence: true, fragile: true, partial_floor: true })),
    ).toEqual({ confidence: "hypothesis", caps: ["contrary", "fragile", "partial_coverage"] });
  });
});

describe("deriveStatus (4.4, priority order)", () => {
  it.each<{ name: string; input: StateInput; confidence: Confidence; status: Status; rule: string }>([
    {
      name: "declared gap",
      input: node({ declared_gap: true, gap_reason: "external_dependency" }),
      confidence: "asserted",
      status: "gap",
      rule: "gap: declared by the producer (external_dependency)",
    },
    {
      name: "declared gap without reason",
      input: node({ declared_gap: true }),
      confidence: "asserted",
      status: "gap",
      rule: "gap: declared by the producer (other)",
    },
    {
      name: "declared gap beats orphaned and contradiction",
      input: link({ declared_gap: true, gap_reason: "ambiguity", link_state: "orphaned", contrary_evidence: true }),
      confidence: "hypothesis",
      status: "gap",
      rule: "gap: declared by the producer (ambiguity)",
    },
    {
      name: "orphaned link beats contradiction",
      input: link({ link_state: "orphaned", contradicted_by_link: true }),
      confidence: "hypothesis",
      status: "gap",
      rule: "gap: orphaned link",
    },
    {
      name: "contradiction beats derived",
      input: link({ link_state: "derived", contrary_evidence: true }),
      confidence: "hypothesis",
      status: "contradiction",
      rule: "contradiction: contrary evidence or contradicts link",
    },
    {
      name: "contradiction by link beats fragile",
      input: node({ contradicted_by_link: true, fragile: true }),
      confidence: "hypothesis",
      status: "contradiction",
      rule: "contradiction: contrary evidence or contradicts link",
    },
    {
      name: "derived link beats lost confirmation",
      input: link({ link_state: "derived", was_confirmed: true }),
      confidence: "hypothesis",
      status: "to_confirm",
      rule: "to_confirm: derived link",
    },
    {
      name: "fragile node beats lost confirmation",
      input: node({ fragile: true, was_confirmed: true }),
      confidence: "hypothesis",
      status: "to_confirm",
      rule: "to_confirm: relies on a derived or orphaned link",
    },
    {
      name: "lost confirmation",
      input: node({ was_confirmed: true }),
      confidence: "asserted",
      status: "to_confirm",
      rule: "to_confirm: level dropped since last confirmation",
    },
    {
      name: "still confirmed",
      input: node({ was_confirmed: true, support_family: "human" }),
      confidence: "confirmed",
      status: "asserted",
      rule: "asserted",
    },
    { name: "asserted", input: node(), confidence: "asserted", status: "asserted", rule: "asserted" },
    {
      name: "asserted under partial coverage",
      input: node({ partial_floor: true }),
      confidence: "asserted",
      status: "asserted",
      rule: "asserted",
    },
    {
      name: "hypothesis",
      input: node({ support_family: "inference" }),
      confidence: "hypothesis",
      status: "hypothesis",
      rule: "hypothesis",
    },
    {
      name: "fragile flag on a link is not a status",
      input: link({ fragile: true }),
      confidence: "asserted",
      status: "asserted",
      rule: "asserted",
    },
    {
      name: "link_state on a node is not a status",
      input: node({ link_state: "derived" }),
      confidence: "asserted",
      status: "asserted",
      rule: "asserted",
    },
  ])("$name", ({ input, confidence, status, rule }) => {
    expect(deriveStatus(input, confidence)).toEqual({ status, status_rule: rule });
  });
});

describe("deriveState and explain (4.4 table)", () => {
  it.each<{
    name: string;
    input: StateInput;
    status: Status;
    confidence: Confidence;
    rule: string;
    step: string | null;
  }>([
    {
      name: "declared gap",
      input: node({ declared_gap: true, gap_reason: "parse_failure", support_family: "tool" }),
      status: "gap",
      confidence: "asserted",
      rule: "gap: declared by the producer (parse_failure)",
      step: "This is a declared gap (parse_failure). Submit the missing element or evidence to resolve it, or keep it as a known limit.",
    },
    {
      name: "orphaned link",
      input: link({ link_state: "orphaned" }),
      status: "gap",
      confidence: "hypothesis",
      rule: "gap: orphaned link",
      step: NEXT_STEPS.orphaned_link as string,
    },
    {
      name: "contradiction",
      input: node({ contrary_evidence: true }),
      status: "contradiction",
      confidence: "hypothesis",
      rule: "contradiction: contrary evidence or contradicts link",
      step: NEXT_STEPS.contradiction as string,
    },
    {
      name: "derived link",
      input: link({ link_state: "derived", support_family: "inference" }),
      status: "to_confirm",
      confidence: "hypothesis",
      rule: "to_confirm: derived link",
      step: NEXT_STEPS.derived_link as string,
    },
    {
      name: "fragile node",
      input: node({ fragile: true, support_family: "human" }),
      status: "to_confirm",
      confidence: "hypothesis",
      rule: "to_confirm: relies on a derived or orphaned link",
      step: NEXT_STEPS.fragile_node as string,
    },
    {
      name: "lost confirmation",
      input: node({ was_confirmed: true, support_family: "tool" }),
      status: "to_confirm",
      confidence: "asserted",
      rule: "to_confirm: level dropped since last confirmation",
      step: NEXT_STEPS.lost_confirmation as string,
    },
    {
      name: "asserted, capped by partial coverage",
      input: node({ partial_floor: true, support_family: "human" }),
      status: "asserted",
      confidence: "asserted",
      rule: "asserted",
      step: "The graph it relies on is partially covered. Completing that graph's coverage lifts the cap.",
    },
    {
      name: "asserted, not confirmed",
      input: node({ support_family: "tool" }),
      status: "asserted",
      confidence: "asserted",
      rule: "asserted",
      step: "Human confirmation (a workshop or an arbitration) would raise this element to confirmed.",
    },
    {
      name: "confirmed",
      input: node({ support_family: "human" }),
      status: "asserted",
      confidence: "confirmed",
      rule: "asserted",
      step: null,
    },
    {
      name: "hypothesis",
      input: node({ support_family: null }),
      status: "hypothesis",
      confidence: "hypothesis",
      rule: "hypothesis",
      step: "Add supporting evidence of family code, configuration, contract or tool that resolves to an existing element, or human confirmation. A code citation counts only when it resolves to a node whose type lists code in resolves_evidence (technical symbols and files, database code objects).",
    },
  ])("$name", ({ input, status, confidence, rule, step }) => {
    const s = deriveState(input);
    expect(s.status).toBe(status);
    expect(s.confidence).toBe(confidence);
    expect(s.explanation.status_rule).toBe(rule);
    expect(s.explanation.next_step).toBe(step);
    expect(s.explanation.level_basis).toBe(input.support_family);
    expect(s.explanation.caps).toEqual(computeConfidence(input).caps);
    expect(s.explanation.status_rule).toBe(deriveStatus(input, confidence).status_rule);
  });

  it("sets was_confirmed once confirmed and never clears it", () => {
    const first = deriveState(node({ support_family: "human" }));
    expect(first.was_confirmed).toBe(true);
    const later = deriveState(node({ support_family: "tool", was_confirmed: first.was_confirmed }));
    expect(later.was_confirmed).toBe(true);
    expect(later.status).toBe("to_confirm");
    expect(deriveState(node()).was_confirmed).toBe(false);
  });

  it("a confirmed element that gets contrary evidence becomes a contradiction at asserted", () => {
    const s = deriveState(node({ support_family: "human", was_confirmed: true, contrary_evidence: true }));
    expect(s).toMatchObject({
      confidence: "asserted",
      status: "contradiction",
      contradicted: true,
      was_confirmed: true,
    });
  });

  it("reports contradicted for evidence or link", () => {
    expect(deriveState(node({ contrary_evidence: true })).contradicted).toBe(true);
    expect(deriveState(node({ contradicted_by_link: true })).contradicted).toBe(true);
    expect(deriveState(node()).contradicted).toBe(false);
  });

  it("an arbitration (overruled contrary evidence) restores the level", () => {
    const facts: EvidenceFact[] = [
      { family: "tool", polarity: "supports", overruled: false },
      { family: "inference", polarity: "contradicts", overruled: true },
    ];
    const s = deriveState(
      node({ support_family: supportFamily(facts), contrary_evidence: hasContraryEvidence(facts) }),
    );
    expect(s).toMatchObject({ confidence: "asserted", status: "asserted", contradicted: false });
  });

  describe("explain keeps to the stored status when stored facts disagree", () => {
    const at = (i: StateInput, confidence: Confidence, status: Status) => explain({ ...i, confidence, status });

    it.each<{ name: string; input: StateInput; confidence: Confidence; status: Status; rule: string }>([
      {
        name: "gap without a declared gap",
        input: node(),
        confidence: "asserted",
        status: "gap",
        rule: "gap: orphaned link",
      },
      {
        name: "contradiction without contrary facts",
        input: node({ declared_gap: true }),
        confidence: "asserted",
        status: "contradiction",
        rule: "contradiction: contrary evidence or contradicts link",
      },
      {
        name: "to_confirm on a contradicted derived link",
        input: link({ link_state: "derived", contrary_evidence: true }),
        confidence: "hypothesis",
        status: "to_confirm",
        rule: "to_confirm: derived link",
      },
      {
        name: "to_confirm on a contradicted fragile node",
        input: node({ fragile: true, contrary_evidence: true }),
        confidence: "hypothesis",
        status: "to_confirm",
        rule: "to_confirm: relies on a derived or orphaned link",
      },
      {
        name: "to_confirm on a contradicted plain node",
        input: node({ contrary_evidence: true }),
        confidence: "hypothesis",
        status: "to_confirm",
        rule: "to_confirm: level dropped since last confirmation",
      },
      {
        name: "to_confirm on a fragile link flag",
        input: link({ fragile: true, contrary_evidence: true }),
        confidence: "hypothesis",
        status: "to_confirm",
        rule: "to_confirm: level dropped since last confirmation",
      },
      {
        name: "asserted on a declared gap",
        input: node({ declared_gap: true }),
        confidence: "asserted",
        status: "asserted",
        rule: "asserted",
      },
      {
        name: "hypothesis on a declared gap",
        input: node({ declared_gap: true }),
        confidence: "asserted",
        status: "hypothesis",
        rule: "hypothesis",
      },
    ])("$name", ({ input, confidence, status, rule }) => {
      expect(at(input, confidence, status).status_rule).toBe(rule);
    });

    it("chooses the asserted case from the stored confidence", () => {
      const gap = node({ declared_gap: true, partial_floor: true });
      expect(at(gap, "confirmed", "asserted").next_step).toBeNull();
      expect(at(gap, "asserted", "asserted").next_step).toBe(NEXT_STEPS.asserted_partial);
      expect(at(node({ declared_gap: true }), "asserted", "asserted").next_step).toBe(NEXT_STEPS.asserted);
    });
  });
});

describe("worstLinkState", () => {
  it.each(LINK_STATES.flatMap((a) => LINK_STATES.map((b) => [a, b] as const)))("%s, %s", (a, b) => {
    const worst = LINK_STATES[Math.max(LINK_STATES.indexOf(a), LINK_STATES.indexOf(b))] as LinkState;
    expect(worstLinkState(a, b)).toBe(worst);
    expect(worstLinkState(b, a)).toBe(worst);
  });
});

describe("endpointStateAfter (4.7), every input combination", () => {
  const rows: {
    retired: boolean;
    revived: boolean;
    form_changed: boolean;
    code_changed: boolean;
    derivation: "declared" | "fallback" | null;
    state: LinkState;
    cause: string;
  }[] = [];
  for (const retired of [false, true]) {
    for (const revived of [false, true]) {
      for (const form_changed of [false, true]) {
        for (const code_changed of [false, true]) {
          for (const derivation of [null, "declared", "fallback"] as const) {
            let expected: { state: LinkState; cause: string };
            if (retired) {
              expected =
                derivation === "declared"
                  ? { state: "derived", cause: "derivation_declared" }
                  : derivation === "fallback"
                    ? { state: "derived", cause: "fallback_key_match" }
                    : { state: "orphaned", cause: "removed" };
            } else if (revived) {
              expected = { state: form_changed ? "derived" : "intact", cause: "revived" };
            } else if (form_changed) {
              expected = { state: "derived", cause: "form_changed" };
            } else if (code_changed) {
              expected = { state: "derived", cause: "code_changed" };
            } else {
              expected = { state: "intact", cause: "reaffirmed" };
            }
            rows.push({ retired, revived, form_changed, code_changed, derivation, ...expected });
          }
        }
      }
    }
  }

  it("covers 48 combinations", () => expect(rows).toHaveLength(48));

  it.each(rows)(
    "retired=$retired revived=$revived form_changed=$form_changed code_changed=$code_changed derivation=$derivation -> $state ($cause)",
    ({ state, cause, ...input }) => {
      expect(endpointStateAfter(input)).toEqual({ state, cause });
    },
  );
});

describe("codeChangedOnly and the case code_changed_link", () => {
  it("holds when every end that is not intact is derived by code_changed", () => {
    expect(codeChangedOnly({ source_state: "derived", source_state_cause: "code_changed" })).toBe(true);
    expect(
      codeChangedOnly({
        source_state: "derived",
        source_state_cause: "code_changed",
        target_state: "derived",
        target_state_cause: "code_changed",
      }),
    ).toBe(true);
    expect(
      codeChangedOnly({ target_state: "derived", target_state_cause: "code_changed", source_state: "intact" }),
    ).toBe(true);
  });

  it("fails when no end is flagged, or another cause or state is present", () => {
    expect(codeChangedOnly({})).toBe(false);
    expect(codeChangedOnly({ source_state: "intact", source_state_cause: "code_changed" })).toBe(false);
    expect(codeChangedOnly({ source_state: "derived", source_state_cause: "form_changed" })).toBe(false);
    expect(codeChangedOnly({ source_state: "orphaned", source_state_cause: "code_changed" })).toBe(false);
    expect(
      codeChangedOnly({
        source_state: "derived",
        source_state_cause: "code_changed",
        target_state: "derived",
        target_state_cause: "fallback_key_match",
      }),
    ).toBe(false);
  });

  const link = (over: Partial<StateInput>): StateInput => ({
    kind: "link",
    support_family: "code",
    contrary_evidence: false,
    contradicted_by_link: false,
    declared_gap: false,
    fragile: false,
    partial_floor: false,
    was_confirmed: false,
    ...over,
  });

  it("explains a derived link by code_changed_link only when code_changed holds", () => {
    const changed = deriveState(link({ link_state: "derived", code_changed: true }));
    expect(changed.status).toBe("to_confirm");
    expect(changed.explanation.case).toBe("code_changed_link");
    expect(changed.explanation.status_rule).toBe("to_confirm: the code under this link changed");
    expect(changed.explanation.next_step).toBe(NEXT_STEPS.code_changed_link);
    expect(deriveState(link({ link_state: "derived" })).explanation.case).toBe("derived_link");
    expect(deriveState(link({ link_state: "derived", code_changed: false })).explanation.case).toBe("derived_link");
    expect(deriveState(link({ link_state: "orphaned", code_changed: true })).explanation.case).toBe("orphaned_link");
    expect(deriveState(link({ link_state: "intact", code_changed: true })).explanation.case).not.toBe(
      "code_changed_link",
    );
    expect(deriveState({ ...link({ code_changed: true }), kind: "node", fragile: true }).explanation.case).toBe(
      "fragile_node",
    );
  });

  it("keeps code_changed_link within a stored to_confirm status", () => {
    const i = link({ link_state: "derived", code_changed: true, contrary_evidence: true });
    expect(explain({ ...i, confidence: "asserted", status: "to_confirm" }).case).toBe("code_changed_link");
  });
});

describe("arbitration (4.6, VISION 5.3)", () => {
  const human = (over: Partial<EvidenceFact> = {}): EvidenceFact => ({
    family: "human",
    polarity: "contradicts",
    overruled: false,
    id: "e-h",
    overrules: true,
    principal: "operator",
    at: "2026-10-15T09:31:19Z",
    ...over,
  });
  const refuting: Arbitration = { evidence_id: "e-h", polarity: "contradicts", by: "operator", at: "2026-10-15" };
  const upholding: Arbitration = { ...refuting, polarity: "supports" };

  describe("arbitrationOf", () => {
    it("records the human evidence that sides with the contrary evidence", () => {
      const facts: EvidenceFact[] = [
        { family: "document", polarity: "supports", overruled: true },
        { family: "code", polarity: "contradicts", overruled: false, id: "e-c" },
        human(),
      ];
      expect(arbitrationOf(facts)).toEqual({
        evidence_id: "e-h",
        polarity: "contradicts",
        by: "operator",
        at: "2026-10-15T09:31:19Z",
      });
    });

    it("records a human contrary evidence without overrules: a verdict against the claim", () => {
      expect(arbitrationOf([human({ overrules: false })])?.polarity).toBe("contradicts");
    });

    it("records a human supporting evidence only when it overrules", () => {
      expect(arbitrationOf([human({ polarity: "supports" })])?.polarity).toBe("supports");
      expect(arbitrationOf([human({ polarity: "supports", overrules: false })])).toBeNull();
      expect(arbitrationOf([human({ polarity: "supports", overrules: undefined })])).toBeNull();
    });

    it("ignores overruled, non-human and anonymous evidence", () => {
      expect(arbitrationOf([])).toBeNull();
      expect(arbitrationOf([human({ overruled: true })])).toBeNull();
      expect(arbitrationOf([human({ family: "code" })])).toBeNull();
      expect(arbitrationOf([human({ id: undefined })])).toBeNull();
    });

    it("settles nothing when two humans disagree", () => {
      expect(arbitrationOf([human(), human({ id: "e-w", polarity: "supports", overrules: false })])).toBeNull();
      expect(arbitrationOf([human(), human({ id: "e-w", polarity: "supports", overruled: true })])?.evidence_id).toBe(
        "e-h",
      );
    });

    it("keeps the last agreeing arbiter in deposit order, with empty provenance when unknown", () => {
      expect(arbitrationOf([human(), human({ id: "e-2", principal: undefined, at: undefined })])).toEqual({
        evidence_id: "e-2",
        polarity: "contradicts",
        by: "",
        at: "",
      });
    });
  });

  describe("stored record", () => {
    it("round-trips through the stored properties and clears every key without an arbitration", () => {
      expect(arbitrationProps(refuting)).toEqual({
        arbitrated: true,
        arbitrated_by: "operator",
        arbitrated_at: "2026-10-15",
        arbitration_evidence_id: "e-h",
        arbitration_polarity: "contradicts",
      });
      expect(storedArbitration(arbitrationProps(refuting))).toEqual(refuting);
      expect(storedArbitration(arbitrationProps(upholding))).toEqual(upholding);
      expect(Object.values(arbitrationProps(null)).every((v) => v === null)).toBe(true);
      expect(storedArbitration(arbitrationProps(null))).toBeNull();
    });

    it("needs arbitrated and the evidence id, and tolerates missing provenance", () => {
      expect(storedArbitration({ arbitrated: true })).toBeNull();
      expect(storedArbitration({ arbitration_evidence_id: "e-h" })).toBeNull();
      expect(storedArbitration({ arbitrated: true, arbitration_evidence_id: "e-h" })).toEqual({
        evidence_id: "e-h",
        polarity: "supports",
        by: "",
        at: "",
      });
    });
  });

  describe("status and explanation", () => {
    it("refuted: contradicted and settled against the claim, just above contradiction", () => {
      const s = deriveState(node({ support_family: "inference", contrary_evidence: true, arbitration: refuting }));
      expect(s).toMatchObject({
        status: "refuted",
        confidence: "hypothesis",
        contradicted: true,
        arbitration: refuting,
      });
      expect(s.explanation).toEqual({
        level_basis: "inference",
        case: "refuted",
        caps: ["contrary"],
        status_rule: "refuted: contradicted and settled by a human arbitration",
        next_step: NEXT_STEPS.refuted,
      });
      expect(deriveStatus(link({ contrary_evidence: true, arbitration: refuting }), "hypothesis").status).toBe(
        "refuted",
      );
    });

    it("a gap still comes first", () => {
      expect(deriveState(node({ declared_gap: true, arbitration: refuting })).status).toBe("gap");
      expect(deriveState(link({ link_state: "orphaned", arbitration: refuting })).status).toBe("gap");
    });

    it("an arbitration for the claim lets the status follow the level once no contrary remains", () => {
      const s = deriveState(node({ support_family: "human", arbitration: upholding }));
      expect(s).toMatchObject({ status: "asserted", confidence: "confirmed", contradicted: false });
      expect(s.arbitration).toEqual(upholding);
      expect(s.explanation.next_step).toBeNull();
    });

    it("an arbitration for the claim that leaves contrary evidence or a contradicts link says so", () => {
      for (const left of [{ contrary_evidence: true }, { contradicted_by_link: true }]) {
        const s = deriveState(node({ support_family: "human", arbitration: upholding, ...left }));
        expect(s.status).toBe("contradiction");
        expect(s.explanation.status_rule).toBe(
          "contradiction: contrary evidence or contradicts link left by the arbitration",
        );
        expect(s.explanation.next_step).toBe(NEXT_STEPS.contradiction_after_arbitration);
      }
    });

    it("without an arbitration, a contradiction still asks for one", () => {
      for (const arbitration of [undefined, null]) {
        const s = deriveState(node({ contrary_evidence: true, arbitration }));
        expect(s).toMatchObject({ status: "contradiction", arbitration: null });
        expect(s.explanation.next_step).toBe(NEXT_STEPS.contradiction);
      }
    });

    it("explain keeps to a stored refuted or contradiction status when the stored facts disagree", () => {
      const at = (i: StateInput, status: Status) => explain({ ...i, confidence: "hypothesis", status });
      expect(at(node(), "refuted").status_rule).toBe("refuted: contradicted and settled by a human arbitration");
      expect(at(node({ declared_gap: true, arbitration: upholding }), "contradiction").next_step).toBe(
        NEXT_STEPS.contradiction_after_arbitration,
      );
      expect(at(node({ declared_gap: true, arbitration: refuting }), "contradiction").next_step).toBe(
        NEXT_STEPS.contradiction,
      );
    });
  });
});

describe("realisation (TRIAGE-MAPS-BRIEF decision 1)", () => {
  const BY = "web_ui/demo::template:a.jsp";
  const realised = (over: Partial<StateInput> = {}) => node({ support_family: "document", realized_by: BY, ...over });

  it("tells realisers, realisable nodes and realising links apart", () => {
    expect(isRealizer({ confidence: "asserted", support_family: "tool" })).toBe(true);
    expect(isRealizer({ confidence: "confirmed", support_family: "code" })).toBe(true);
    expect(isRealizer({ confidence: "hypothesis", support_family: "tool" })).toBe(false);
    expect(isRealizer({ confidence: "confirmed", support_family: "human" })).toBe(false);
    expect(isRealizer({ confidence: "asserted", support_family: null })).toBe(false);
    expect(canBeRealized({ support_family: "inference", declared_gap: false })).toBe(true);
    expect(canBeRealized({ support_family: "document", declared_gap: true })).toBe(false);
    expect(canBeRealized({ support_family: "tool", declared_gap: false })).toBe(false);
    expect(canBeRealized({ support_family: null, declared_gap: false })).toBe(false);
    const statuses = [undefined, null, "gap", "refuted", "hypothesis", "contradiction"] as (
      | Status
      | null
      | undefined
    )[];
    expect(statuses.map((s) => linkRealizes(s))).toEqual([false, false, false, false, true, true]);
  });

  it("lifts a document or inference node to asserted, never higher, and only a node", () => {
    expect(computeConfidence(realised()).confidence).toBe("asserted");
    expect(computeConfidence(realised({ support_family: "inference" })).confidence).toBe("asserted");
    expect(realizedBy(realised())).toBe(BY);
    expect(computeConfidence(realised({ declared_gap: true, gap_reason: "other" })).confidence).toBe("hypothesis");
    expect(realizedBy(realised({ kind: "link", link_state: "intact" }))).toBe(null);
    expect(realizedBy(realised({ realized_by: null }))).toBe(null);
    expect(realizedBy(realised({ support_family: "human" }))).toBe(null);
    expect(computeConfidence(realised({ support_family: "human" })).confidence).toBe("confirmed");
  });

  it("keeps the caps: contrary evidence, a fragile link, a partial graph", () => {
    expect(computeConfidence(realised({ contrary_evidence: true }))).toEqual({
      confidence: "hypothesis",
      caps: ["contrary"],
    });
    expect(deriveState(realised({ fragile: true })).status).toBe("to_confirm");
    expect(computeConfidence(realised({ partial_floor: true }))).toEqual({
      confidence: "asserted",
      caps: ["partial_coverage"],
    });
  });

  it("explains the basis, names the realising element and says what would confirm it", () => {
    const s = deriveState(realised());
    expect(s.status).toBe("asserted");
    expect(s.explanation).toEqual({
      level_basis: "realized",
      case: "realized",
      realized_by: BY,
      caps: [],
      status_rule: `asserted: realized by ${BY}`,
      next_step: (NEXT_STEPS.realized as string).replace("<realizer>", BY),
    });
    expect(s.explanation.next_step).toContain(BY);
    expect(deriveState(realised({ partial_floor: true })).explanation.status_rule).toBe("asserted");
    const fallen = deriveState(realised({ realized_by: null }));
    expect([fallen.confidence, fallen.explanation.level_basis, fallen.explanation.realized_by]).toEqual([
      "hypothesis",
      "document",
      undefined,
    ]);
    expect(explain({ ...realised(), confidence: "asserted", status: "asserted" }).status_rule).toBe(
      `asserted: realized by ${BY}`,
    );
  });
});

describe("an unverified realisation (FRONTEND-ROUND4-BRIEF decision 1b)", () => {
  const BY = "web_ui/demo::template:a.jsp";
  const realised = (level: Confidence | null | undefined, over: Partial<StateInput> = {}) =>
    node({ support_family: "inference", realized_by: BY, realized_link_level: level, ...over });

  it("says realized when a realising link is asserted or better, realized_unverified when all are hypotheses", () => {
    expect(levelBasis(realised("asserted"))).toBe("realized");
    expect(levelBasis(realised("confirmed"))).toBe("realized");
    expect(levelBasis(realised("hypothesis"))).toBe("realized_unverified");
    // A node stored before the rule has no link level: read as verified until instruction re-derives it.
    expect(levelBasis(realised(undefined))).toBe("realized");
    expect(levelBasis(realised("hypothesis", { realized_by: null }))).toBe("inference");
    expect(isRealizationUnverified(realised("hypothesis"))).toBe(true);
    expect(isRealizationUnverified(realised("asserted"))).toBe(false);
    expect(isRealizationUnverified(realised("hypothesis", { support_family: "human" }))).toBe(false);
  });

  it("keeps the level at asserted and explains that the link is to verify", () => {
    const s = deriveState(realised("hypothesis"));
    expect([s.confidence, s.status]).toEqual(["asserted", "asserted"]);
    expect(s.explanation).toEqual({
      level_basis: "realized_unverified",
      case: "realized_unverified",
      realized_by: BY,
      realized_link_level: "hypothesis",
      caps: [],
      status_rule: `asserted: realized by ${BY} through a hypothesis link (to verify)`,
      next_step: (NEXT_STEPS.realized_unverified as string).replace("<realizer>", BY),
    });
    expect(s.explanation.next_step).toContain("kanopai-write");
    const verified = deriveState(realised("asserted"));
    expect([verified.explanation.level_basis, verified.explanation.realized_link_level]).toEqual([
      "realized",
      "asserted",
    ]);
    expect(verified.explanation.status_rule).toBe(`asserted: realized by ${BY}`);
    expect(deriveState(realised("hypothesis", { partial_floor: true })).explanation.status_rule).toBe("asserted");
    expect(deriveState(realised("hypothesis", { realized_by: null })).explanation.realized_link_level).toBeUndefined();
  });
});

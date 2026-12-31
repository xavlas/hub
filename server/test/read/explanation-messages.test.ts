// The message table of an element's explanation (FRONTEND-ROUND4-BRIEF decision 3d): every case of the status table has
// both languages with the same placeholders, English is meta.ts's own text byte for byte, French fills the same
// parameters, and a case is reached by a real derivation.
import { describe, expect, it } from "vitest";
import type { Arbitration, Explanation, ExplanationCase } from "../../src/contract/index.ts";
import { EXPLANATION_CASES } from "../../src/contract/index.ts";
import { deriveState, NEXT_STEPS, type StateInput } from "../../src/core/meta.ts";
import {
  EXPLANATION_MESSAGES,
  localizeExplanation,
  placeholdersOf,
  realizerPhrase,
} from "../../src/read/explanation-messages.ts";
import { LANGUAGES } from "../../src/read/pending-messages.ts";

const BY = "web_ui/demo::template:a.jsp";
const base = (over: Partial<StateInput> = {}): StateInput => ({
  kind: "node",
  support_family: "tool",
  contrary_evidence: false,
  contradicted_by_link: false,
  declared_gap: false,
  fragile: false,
  partial_floor: false,
  was_confirmed: false,
  ...over,
});
const refuting: Arbitration = { evidence_id: "e-1", polarity: "contradicts", by: "operator", at: "2026-10-22" };
const upholding: Arbitration = { ...refuting, polarity: "supports" };

/** An input that reaches each case of the status table. */
const REACHING: Record<ExplanationCase, StateInput> = {
  declared_gap: base({ declared_gap: true, gap_reason: "missing_source" }),
  orphaned_link: base({ kind: "link", link_state: "orphaned" }),
  refuted: base({ support_family: "inference", contrary_evidence: true, arbitration: refuting }),
  contradiction: base({ contrary_evidence: true }),
  contradiction_after_arbitration: base({ contrary_evidence: true, arbitration: upholding }),
  derived_link: base({ kind: "link", link_state: "derived" }),
  code_changed_link: base({ kind: "link", link_state: "derived", code_changed: true }),
  fragile_node: base({ fragile: true }),
  lost_confirmation: base({ support_family: "inference", was_confirmed: true }),
  asserted_partial: base({ partial_floor: true }),
  realized: base({ support_family: "document", realized_by: BY, realized_link_level: "asserted" }),
  realized_unverified: base({ support_family: "document", realized_by: BY, realized_link_level: "hypothesis" }),
  asserted: base(),
  confirmed: base({ support_family: "human" }),
  hypothesis: base({ support_family: "inference" }),
};

const explanationOf = (c: ExplanationCase): Explanation => deriveState(REACHING[c]).explanation;

describe("the explanation messages", () => {
  it("words the case code_changed_link in both languages", () => {
    const derived = explanationOf("code_changed_link");
    expect(localizeExplanation(derived, "en").status_rule).toBe("to_confirm: the code under this link changed");
    expect(localizeExplanation(derived, "fr").status_rule).toBe("to_confirm : le code sous ce lien a changé");
    expect(localizeExplanation(derived, "fr").next_step).toMatch(
      /^Le corps du code à une extrémité de ce lien a changé/,
    );
    expect(localizeExplanation(derived, "en").next_step).toMatch(
      /^The body of the code at one end of this link changed/,
    );
  });

  it("has a case for every case of the status table, and an input that reaches each", () => {
    expect(Object.keys(EXPLANATION_MESSAGES).sort()).toEqual([...EXPLANATION_CASES].sort());
    for (const c of EXPLANATION_CASES) expect(explanationOf(c).case).toBe(c);
  });

  it.each(EXPLANATION_CASES)("%s has both languages with the same placeholders", (c) => {
    const m = EXPLANATION_MESSAGES[c];
    for (const language of LANGUAGES) expect(m.status_rule[language].trim()).not.toBe("");
    expect(placeholdersOf(m.status_rule.fr)).toEqual(placeholdersOf(m.status_rule.en));
    if (m.next_step === null) {
      expect(c).toBe("confirmed");
      expect(NEXT_STEPS[c]).toBeUndefined();
      return;
    }
    for (const language of LANGUAGES) expect(m.next_step[language].trim()).not.toBe("");
    expect(placeholdersOf(m.next_step.fr)).toEqual(placeholdersOf(m.next_step.en));
    expect(m.next_step.fr).not.toBe(m.next_step.en);
  });

  it.each(EXPLANATION_CASES)("%s: English is the text meta.ts derives, French is a different sentence", (c) => {
    const derived = explanationOf(c);
    expect(localizeExplanation(derived, "en")).toEqual(derived);
    const fr = localizeExplanation(derived, "fr");
    expect(fr.case).toBe(c);
    expect(fr.realized_by).toBe(derived.realized_by);
    expect(fr.level_basis).toBe(derived.level_basis);
    // no placeholder is left, and the parameters are in the sentence
    expect(`${fr.status_rule} ${fr.next_step ?? ""}`).not.toMatch(/[{}<>]/);
    if (c === "realized" || c === "realized_unverified") {
      expect(fr.status_rule).toContain(BY);
      expect(fr.next_step).toContain(BY);
    }
    if (c === "declared_gap") {
      expect(derived.reason).toBe("missing_source");
      expect(fr.status_rule).toContain("missing_source");
      expect(fr.next_step).toContain("missing_source");
    }
    if (c === "confirmed") expect(fr.next_step).toBeNull();
    else expect(fr.next_step).not.toBe(derived.next_step);
  });

  it("says in French that a hypothesis link is to verify, and keeps the system terms in English", () => {
    const fr = localizeExplanation(explanationOf("realized_unverified"), "fr");
    expect(fr.status_rule).toBe(`asserted : réalisé par ${BY}, par un lien hypothesis (à vérifier)`);
    expect(fr.next_step).toMatch(/lien implements qui n'est qu'une hypothèse/);
    expect(fr.next_step).toContain("kanopai-write");
    expect(localizeExplanation(explanationOf("realized"), "fr").status_rule).toBe(`asserted : réalisé par ${BY}`);
  });

  // DECISIONS 25.10: the realiser is named by its label and its graph's readable name, key by key, in both languages.
  const NAMED = {
    en: realizerPhrase("en", "Order entry", "the screens of OFBiz Order"),
    fr: realizerPhrase("fr", "Order entry", "les écrans d'OFBiz Order"),
  };
  const REALISED = EXPLANATION_CASES.filter((c) => {
    const m = EXPLANATION_MESSAGES[c];
    return [m.status_rule.en, m.next_step?.en ?? ""].some((t) => t.includes("{realizer}"));
  });

  it("holds the realiser in exactly the two realisation cases, in both sentences and both languages", () => {
    expect(REALISED.sort()).toEqual(["realized", "realized_unverified"]);
    for (const c of REALISED) {
      const m = EXPLANATION_MESSAGES[c];
      for (const language of LANGUAGES) {
        expect(m.status_rule[language], `${c} ${language}`).toContain("{realizer}");
        expect(m.next_step?.[language], `${c} ${language}`).toContain("{realizer}");
      }
    }
  });

  it.each(["realized", "realized_unverified"] as const)(
    "%s names the realiser by its label and its graph, never by its key, the key kept in realized_by",
    (c) => {
      const derived = explanationOf(c);
      for (const language of LANGUAGES) {
        const named = localizeExplanation(derived, language, NAMED[language]);
        expect(named.status_rule, language).toContain(NAMED[language]);
        expect(named.next_step, language).toContain(NAMED[language]);
        expect(`${named.status_rule} ${named.next_step}`, language).not.toContain(BY);
        expect(named.realized_by).toBe(BY);
        expect(named.case).toBe(c);
      }
      // English is meta.ts's sentence with the key replaced by the phrase
      expect(localizeExplanation(derived, "en", NAMED.en).status_rule).toBe(derived.status_rule.replace(BY, NAMED.en));
    },
  );

  it("writes the realiser's phrase in each language", () => {
    expect(NAMED.fr).toBe("« Order entry » dans les écrans d'OFBiz Order");
    expect(NAMED.en).toBe('"Order entry" in the screens of OFBiz Order');
    expect(localizeExplanation(explanationOf("realized"), "fr", NAMED.fr).status_rule).toBe(
      "asserted : réalisé par « Order entry » dans les écrans d'OFBiz Order",
    );
  });

  it("falls back on the gap reason `other`, and leaves an explanation without a case as it is", () => {
    const gap = { ...explanationOf("declared_gap") };
    delete gap.reason;
    expect(localizeExplanation(gap, "fr").next_step).toContain("(other)");
    const old: Explanation = { level_basis: "tool", caps: [], status_rule: "asserted", next_step: "kept" };
    expect(localizeExplanation(old, "fr")).toBe(old);
  });
});

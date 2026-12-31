// The meta-ontology engine (DESIGN.md section 4, VISION 6.2 to 6.4). Pure functions: instruction predicts with them
// and the read side explains with them, so the diff and the stored state cannot disagree.
import type {
  Arbitration,
  Confidence,
  EvidenceFamily,
  Explanation,
  ExplanationCase,
  GapReason,
  LinkState,
  LinkStateCause,
  Status,
} from "../contract/index.ts";
import {
  CONFIDENCE_LEVELS,
  EVIDENCE_FAMILIES,
  FAMILY_CAP,
  LINK_STATES,
  REALIZABLE_FAMILIES,
  REALIZED_BASIS,
  REALIZED_UNVERIFIED_BASIS,
  REALIZING_FAMILIES,
} from "../contract/index.ts";

export type Resolution = "resolved" | "unresolved" | "not_applicable";

export function rank(c: Confidence): 0 | 1 | 2 {
  return CONFIDENCE_LEVELS.indexOf(c) as 0 | 1 | 2;
}

export function minConfidence(a: Confidence, b: Confidence): Confidence {
  return rank(a) <= rank(b) ? a : b;
}

export function maxConfidence(a: Confidence, b: Confidence): Confidence {
  return rank(a) >= rank(b) ? a : b;
}

export function downOne(c: Confidence): Confidence {
  return CONFIDENCE_LEVELS[Math.max(0, rank(c) - 1)] as Confidence;
}

/** VISION 6.2: a family is verified, not declared (DESIGN.md 4.2). */
export function effectiveFamily(e: {
  declared: EvidenceFamily;
  allowed: boolean;
  resolvable: boolean;
  resolution: Resolution;
}): EvidenceFamily {
  if (!e.allowed) return "inference";
  if (e.resolvable && e.resolution !== "resolved") return "inference";
  return e.declared;
}

export interface EvidenceFact {
  family: EvidenceFamily;
  polarity: "supports" | "contradicts";
  overruled: boolean;
  /** Needed to record an arbitration (arbitrationOf); a fact without an id never arbitrates. */
  id?: string;
  /** The evidence lists evidence it overrules (honoured for an effective human family only, 4.6). */
  overrules?: boolean;
  principal?: string;
  at?: string;
}

/** Strongest effective supporting family by FAMILY_CAP among non-overruled supporting facts; ties by EVIDENCE_FAMILIES order. */
export function supportFamily(evidence: readonly EvidenceFact[]): EvidenceFamily | null {
  let best: EvidenceFamily | null = null;
  for (const e of evidence) {
    if (e.overruled || e.polarity !== "supports") continue;
    if (best === null) {
      best = e.family;
      continue;
    }
    const byCap = rank(FAMILY_CAP[e.family]) - rank(FAMILY_CAP[best]);
    if (byCap > 0 || (byCap === 0 && EVIDENCE_FAMILIES.indexOf(e.family) < EVIDENCE_FAMILIES.indexOf(best))) {
      best = e.family;
    }
  }
  return best;
}

export function hasContraryEvidence(evidence: readonly EvidenceFact[]): boolean {
  return evidence.some((e) => !e.overruled && e.polarity === "contradicts");
}

/**
 * VISION 5.3, DESIGN.md 4.6: the human arbitration that settles an element, or null. An arbiter is a non-overruled
 * effective human evidence that contradicts the claim (a human verdict against it) or that overrules evidence. Two
 * humans who disagree (non-overruled human evidence of both polarities) settle nothing: the element stays contradicted
 * until one overrules the other. Among agreeing arbiters, the last in deposit order is recorded.
 */
export function arbitrationOf(evidence: readonly EvidenceFact[]): Arbitration | null {
  let arbiter: EvidenceFact | null = null;
  const humanPolarities = new Set<string>();
  for (const e of evidence) {
    if (e.overruled || e.family !== "human") continue;
    humanPolarities.add(e.polarity);
    if (e.id !== undefined && (e.polarity === "contradicts" || e.overrules === true)) arbiter = e;
  }
  if (arbiter === null || humanPolarities.size > 1) return null;
  return {
    evidence_id: arbiter.id as string,
    polarity: arbiter.polarity,
    by: arbiter.principal ?? "",
    at: arbiter.at ?? "",
  };
}

/** The stored record of an arbitration (DESIGN.md 2.2); every key is null without one, so SET += clears it. */
export function arbitrationProps(a: Arbitration | null): Record<string, string | true | null> {
  return {
    arbitrated: a ? true : null,
    arbitrated_by: a?.by ?? null,
    arbitrated_at: a?.at ?? null,
    arbitration_evidence_id: a?.evidence_id ?? null,
    arbitration_polarity: a?.polarity ?? null,
  };
}

/** The arbitration of stored properties (the inverse of arbitrationProps), or null. */
export function storedArbitration(p: Readonly<Record<string, unknown>>): Arbitration | null {
  const evidenceId = p.arbitration_evidence_id;
  if (p.arbitrated !== true || typeof evidenceId !== "string") return null;
  return {
    evidence_id: evidenceId,
    polarity: p.arbitration_polarity === "contradicts" ? "contradicts" : "supports",
    by: typeof p.arbitrated_by === "string" ? p.arbitrated_by : "",
    at: typeof p.arbitrated_at === "string" ? p.arbitrated_at : "",
  };
}

export interface StateInput {
  kind: "node" | "link";
  support_family: EvidenceFamily | null;
  contrary_evidence: boolean;
  contradicted_by_link: boolean;
  declared_gap: boolean;
  gap_reason?: GapReason | null;
  /** Links only: worst of source_state and target_state. */
  link_state?: LinkState;
  /** Links only: every end that is not intact is derived with cause code_changed (codeChangedOnly). */
  code_changed?: boolean;
  /** Nodes only: endpoint of an active link of its own graph whose link_state is not intact. */
  fragile: boolean;
  partial_floor: boolean;
  was_confirmed: boolean;
  /** arbitrationOf over the element's evidence; absent means none. */
  arbitration?: Arbitration | null;
  /**
   * Nodes only: "<graph>::<key>" of an element that realises this node (realizerOf), found by instruction. It lifts
   * the level only when canBeRealized holds (realizedBy); otherwise it is ignored.
   */
  realized_by?: string | null;
  /**
   * Nodes only, with realized_by: the best level among the realising links (FRONTEND-ROUND4-BRIEF decision 1b). At
   * hypothesis the realisation is unverified (an agent guessed the link); absent on a node stored before the rule, read
   * as verified until instruction re-derives it.
   */
  realized_link_level?: Confidence | null;
}

/**
 * Decision 1 of docs/TRIAGE-MAPS-BRIEF.md. An element realises the nodes its implements links go to when a
 * deterministic reader asserts it: level asserted or confirmed on a tool or code basis.
 */
export function isRealizer(p: { confidence: Confidence; support_family: EvidenceFamily | null }): boolean {
  return (
    p.confidence !== "hypothesis" &&
    p.support_family !== null &&
    (REALIZING_FAMILIES as readonly EvidenceFamily[]).includes(p.support_family)
  );
}

/** A node that a realisation can lift: its support is document or inference only, and it is not a declared gap. */
export function canBeRealized(p: { support_family: EvidenceFamily | null; declared_gap: boolean }): boolean {
  return (
    !p.declared_gap &&
    p.support_family !== null &&
    (REALIZABLE_FAMILIES as readonly EvidenceFamily[]).includes(p.support_family)
  );
}

/** An implements link realises while it is active and neither a gap (declared or orphaned) nor refuted. */
export function linkRealizes(status: Status | null | undefined): boolean {
  return status !== null && status !== undefined && status !== "gap" && status !== "refuted";
}

/** The realising element that lifts this node's level, or null. */
export function realizedBy(i: StateInput): string | null {
  if (i.kind !== "node" || !i.realized_by) return null;
  return canBeRealized(i) ? i.realized_by : null;
}

/**
 * FRONTEND-ROUND4-BRIEF decision 1b: a realisation is verified when at least one realising link is asserted or better,
 * unverified when every realising link is at hypothesis. The level rises to asserted either way (decision 24.1); the
 * basis says which, and the queue asks an agent to check an unverified one.
 */
export function isRealizationUnverified(i: StateInput): boolean {
  return realizedBy(i) !== null && i.realized_link_level === "hypothesis";
}

/** The level basis of the explanation: the realisation (verified or not) when one lifts the node, else the support. */
export function levelBasis(i: StateInput): Explanation["level_basis"] {
  if (realizedBy(i) === null) return i.support_family;
  return isRealizationUnverified(i) ? REALIZED_UNVERIFIED_BASIS : REALIZED_BASIS;
}

export interface DerivedState {
  confidence: Confidence;
  status: Status;
  was_confirmed: boolean;
  contradicted: boolean;
  /** The input's arbitration, so it is stored with the state it settles. */
  arbitration: Arbitration | null;
  explanation: Explanation;
}

function isContradicted(i: StateInput): boolean {
  return i.contrary_evidence || i.contradicted_by_link;
}

// Each fact is read only for the kind it belongs to (StateInput doc), so a stray value never changes a result.
/** A derived link that changed only because a body changed under it: the case code_changed_link. */
function derivedCase(i: StateInput): CaseId {
  return i.kind === "link" && i.code_changed === true ? "code_changed_link" : "derived_link";
}

/**
 * From a link's stored end states and causes: true when at least one end is not intact and every such end is derived
 * with cause code_changed (KERNEL-FRESHNESS point 1). The value of StateInput.code_changed.
 */
export function codeChangedOnly(p: Readonly<Record<string, unknown>>): boolean {
  const ends = (["source", "target"] as const).filter((e) => (p[`${e}_state`] ?? "intact") !== "intact");
  return (
    ends.length > 0 && ends.every((e) => p[`${e}_state`] === "derived" && p[`${e}_state_cause`] === "code_changed")
  );
}

function linkStateOf(i: StateInput): LinkState {
  return i.kind === "link" ? (i.link_state ?? "intact") : "intact";
}

/** Fragile cap (decision D11): a node relying on a non-intact link of its own graph, or a link that is itself derived or orphaned. */
function isFragile(i: StateInput): boolean {
  return i.kind === "node" ? i.fragile : linkStateOf(i) !== "intact";
}

/**
 * Level (DESIGN.md 4.3). A cap is listed whenever it is in force for the element, including when the level was
 * already at or below its ceiling: the caps say what holds the level down, not only what moved it.
 */
export function computeConfidence(i: StateInput): { confidence: Confidence; caps: Explanation["caps"] } {
  const caps: Explanation["caps"] = [];
  // A realised node starts from asserted: the code shows the step exists. Never confirmed: only a person confirms.
  let lvl: Confidence =
    realizedBy(i) !== null ? "asserted" : i.support_family === null ? "hypothesis" : FAMILY_CAP[i.support_family];
  if (isContradicted(i)) {
    lvl = downOne(lvl); // one level, once, whatever the number of contrary items
    caps.push("contrary");
  }
  if (isFragile(i)) {
    lvl = minConfidence(lvl, "hypothesis");
    caps.push("fragile");
  }
  if (i.partial_floor) {
    lvl = minConfidence(lvl, "asserted");
    caps.push("partial_coverage");
  }
  return { confidence: lvl, caps };
}

type CaseId = ExplanationCase;

/**
 * The fixed next_step sentences of section 4.4, by case id. "<reason>" is replaced by the gap reason, "<realizer>" by
 * the realising element: its key here (explain() reads no other element), its label and its graph's readable name in
 * the read layer (server/src/read/explanation-messages.ts, DECISIONS 25.10).
 */
export const NEXT_STEPS: Readonly<Record<string, string>> = Object.freeze({
  declared_gap:
    "This is a declared gap (<reason>). Submit the missing element or evidence to resolve it, or keep it as a known limit.",
  orphaned_link:
    "The endpoint of this link disappeared. The link's owner re-targets it with a new submission or removes it.",
  refuted:
    "A human arbitration settled the contradiction against this claim: it is false for this revision. Its owner corrects or retires it; only a human evidence that disagrees with the arbitration (it supports the claim, with or without overrules) reopens the contradiction.",
  contradiction:
    "Contrary evidence or a contradicts link exists. An arbitration (human evidence with overrules) settles it.",
  contradiction_after_arbitration:
    "A human arbitration sided with this claim, but contrary evidence it does not overrule, or a contradicts link, remains. Overrule that evidence too, or arbitrate the contradicts link.",
  derived_link:
    "An endpoint changed form or was replaced by a likely successor (see derived_to). The link's owner confirms it by re-submitting the link, re-targeted if needed.",
  code_changed_link:
    "The body of the code at one end of this link changed in a later reading while its key stayed the same. Re-read that code: if the claim still holds, re-submit the link with fresh code evidence; otherwise correct or retire it.",
  fragile_node: "This element relies on a link whose endpoint changed. Confirm or re-target that link.",
  lost_confirmation:
    "The level dropped below confirmed since the last confirmation. Add human evidence to confirm it again.",
  asserted_partial: "The graph it relies on is partially covered. Completing that graph's coverage lifts the cap.",
  realized:
    "The code realises this element: <realizer>, through an implements link. Its level rests on that element and that link, and falls back when either is retired or refuted. Human confirmation (a workshop or an arbitration) would raise it to confirmed.",
  realized_unverified:
    "An element of the code, <realizer>, realises this element through an implements link that is only a hypothesis (an agent's inference): the realisation is to verify. An agent checks the link in the code (the skill kanopai-write) and deposits code or configuration evidence on it, which makes the realisation verified; a refuted or retired link lowers the element back. Human confirmation (a workshop or an arbitration) would raise it to confirmed.",
  asserted: "Human confirmation (a workshop or an arbitration) would raise this element to confirmed.",
  hypothesis:
    "Add supporting evidence of family code, configuration, contract or tool that resolves to an existing element, or human confirmation. A code citation counts only when it resolves to a node whose type lists code in resolves_evidence (technical symbols and files, database code objects).",
});

/** The status_rule sentences by case (English, the canonical form; the read layer renders the hub's language). */
export const STATUS_RULES: Readonly<Record<CaseId, string>> = {
  declared_gap: "gap: declared by the producer (<reason>)",
  orphaned_link: "gap: orphaned link",
  refuted: "refuted: contradicted and settled by a human arbitration",
  contradiction: "contradiction: contrary evidence or contradicts link",
  contradiction_after_arbitration: "contradiction: contrary evidence or contradicts link left by the arbitration",
  derived_link: "to_confirm: derived link",
  code_changed_link: "to_confirm: the code under this link changed",
  fragile_node: "to_confirm: relies on a derived or orphaned link",
  lost_confirmation: "to_confirm: level dropped since last confirmation",
  asserted_partial: "asserted",
  realized: "asserted: realized by <realizer>",
  realized_unverified: "asserted: realized by <realizer> through a hypothesis link (to verify)",
  asserted: "asserted",
  confirmed: "asserted",
  hypothesis: "hypothesis",
};

const STATUS_OF_CASE: Readonly<Record<CaseId, Status>> = {
  declared_gap: "gap",
  orphaned_link: "gap",
  refuted: "refuted",
  contradiction: "contradiction",
  contradiction_after_arbitration: "contradiction",
  derived_link: "to_confirm",
  code_changed_link: "to_confirm",
  fragile_node: "to_confirm",
  lost_confirmation: "to_confirm",
  asserted_partial: "asserted",
  realized: "asserted",
  realized_unverified: "asserted",
  asserted: "asserted",
  confirmed: "asserted",
  hypothesis: "hypothesis",
};

function assertedCase(i: StateInput, confidence: Confidence): CaseId {
  if (confidence === "confirmed") return "confirmed";
  if (i.partial_floor) return "asserted_partial";
  if (realizedBy(i) === null) return "asserted";
  return isRealizationUnverified(i) ? "realized_unverified" : "realized";
}

function contradictionCase(i: StateInput): CaseId {
  return i.arbitration?.polarity === "supports" ? "contradiction_after_arbitration" : "contradiction";
}

/** First matching row of the status table of section 4.4, in VISION 6.4 priority order. */
function statusCase(i: StateInput, confidence: Confidence): CaseId {
  if (i.declared_gap) return "declared_gap";
  if (linkStateOf(i) === "orphaned") return "orphaned_link";
  if (i.arbitration?.polarity === "contradicts") return "refuted";
  if (isContradicted(i)) return contradictionCase(i);
  if (linkStateOf(i) === "derived") return derivedCase(i);
  if (i.kind === "node" && i.fragile) return "fragile_node";
  if (i.was_confirmed && confidence !== "confirmed") return "lost_confirmation";
  if (confidence === "hypothesis") return "hypothesis";
  return assertedCase(i, confidence);
}

// explain() receives the stored status: the case is chosen within that status, so the explanation never contradicts
// what the element shows, even if its stored facts are inconsistent.
function caseWithinStatus(i: StateInput, confidence: Confidence, status: Status): CaseId {
  const derived = statusCase(i, confidence);
  if (STATUS_OF_CASE[derived] === status) return derived;
  switch (status) {
    case "gap":
      return "orphaned_link"; // a declared gap always derives to gap, so it never reaches this fallback
    case "refuted":
      return "refuted";
    case "contradiction":
      return contradictionCase(i);
    case "to_confirm":
      if (linkStateOf(i) === "derived") return derivedCase(i);
      return i.kind === "node" && i.fragile ? "fragile_node" : "lost_confirmation";
    case "asserted":
      return assertedCase(i, confidence);
    default:
      return "hypothesis";
  }
}

function withReason(text: string, i: StateInput): string {
  return text.replace("<reason>", i.gap_reason ?? "other").replace("<realizer>", realizedBy(i) ?? "");
}

export function deriveStatus(i: StateInput, confidence: Confidence): { status: Status; status_rule: string } {
  const c = statusCase(i, confidence);
  return { status: STATUS_OF_CASE[c], status_rule: withReason(STATUS_RULES[c], i) };
}

export function explain(i: StateInput & { confidence: Confidence; status: Status }): Explanation {
  const c = caseWithinStatus(i, i.confidence, i.status);
  const next = NEXT_STEPS[c];
  const realized = realizedBy(i);
  const linkLevel = i.realized_link_level ?? null;
  return {
    level_basis: levelBasis(i),
    ...(realized !== null ? { realized_by: realized } : {}),
    ...(realized !== null && linkLevel !== null ? { realized_link_level: linkLevel } : {}),
    caps: computeConfidence(i).caps,
    case: c,
    ...(c === "declared_gap" ? { reason: i.gap_reason ?? "other" } : {}),
    status_rule: withReason(STATUS_RULES[c], i),
    next_step: next === undefined ? null : withReason(next, i),
  };
}

export function deriveState(i: StateInput): DerivedState {
  const { confidence } = computeConfidence(i);
  const { status } = deriveStatus(i, confidence);
  const was_confirmed = i.was_confirmed || confidence === "confirmed"; // never cleared
  return {
    confidence,
    status,
    was_confirmed,
    contradicted: isContradicted(i),
    arbitration: i.arbitration ?? null,
    explanation: explain({ ...i, was_confirmed, confidence, status }),
  };
}

export function worstLinkState(a: LinkState, b: LinkState): LinkState {
  return LINK_STATES.indexOf(a) >= LINK_STATES.indexOf(b) ? a : b;
}

/**
 * State of one endpoint of a link of another graph after a replacement (DESIGN.md 4.7). For a revived endpoint,
 * form_changed means its form hash differs from its tombstone's. code_changed (a changed body fingerprint, same key and
 * form) comes last. An endpoint none of these is untouched and stays intact (cause reaffirmed).
 */
export function endpointStateAfter(i: {
  retired: boolean;
  revived: boolean;
  form_changed: boolean;
  code_changed: boolean;
  derivation: "declared" | "fallback" | null;
}): { state: LinkState; cause: LinkStateCause } {
  if (i.retired) {
    if (i.derivation === "declared") return { state: "derived", cause: "derivation_declared" };
    if (i.derivation === "fallback") return { state: "derived", cause: "fallback_key_match" };
    return { state: "orphaned", cause: "removed" };
  }
  if (i.revived) return { state: i.form_changed ? "derived" : "intact", cause: "revived" };
  if (i.form_changed) return { state: "derived", cause: "form_changed" };
  if (i.code_changed) return { state: "derived", cause: "code_changed" };
  return { state: "intact", cause: "reaffirmed" };
}

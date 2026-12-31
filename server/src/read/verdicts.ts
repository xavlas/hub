// Verdicts of the second agentic pass (docs/TRIAGE-MAPS-BRIEF.md decision 3), as the reads use them. Instruction writes
// them on the element (agent_verdict, agent_verdict_note, agent_verdict_at, agent_verdict_by) from an add_evidence of
// family inference by a tool principal, and clears them when the element changes or a later supporting evidence
// arrives: a stored verdict is always younger than the element's last change.
import type {
  ElementVerdict,
  GapReason,
  GraphCounts,
  JudgedCounts,
  RealizationBasis,
  Status,
  VerdictFilter,
} from "../contract/index.ts";

type Props = Readonly<Record<string, unknown>>;

const text = (p: Props, k: string): string | null => (typeof p[k] === "string" ? (p[k] as string) : null);

/** The element's current verdict, or null. */
export function storedVerdict(p: Props): ElementVerdict | null {
  const verdict = text(p, "agent_verdict");
  if (verdict !== "unresolvable" && verdict !== "resolved") return null;
  return {
    verdict,
    note: text(p, "agent_verdict_note"),
    at: text(p, "agent_verdict_at") ?? "",
    by: text(p, "agent_verdict_by") ?? "",
  };
}

/** The queue leaves out an element an agent searched and found it cannot settle: a person or nothing settles it. */
export function excludedByVerdict(p: Props): boolean {
  // Either verdict settles the element for the queue: unresolvable (a person would be needed and the agent says why)
  // or resolved (the agent named the target; the producer's link is the next run's, not a question).
  return p.agent_verdict === "unresolvable" || p.agent_verdict === "resolved";
}

/** The same predicate in Cypher, on the alias of a node (n) or a link (r) of the queue's per-element reads. */
export function notUnresolvableCypher(alias: string): string {
  return `NOT coalesce(${alias}.agent_verdict, '') IN ['unresolvable', 'resolved']`;
}

/**
 * The verdict filter of list_gaps and find_elements (R1, bounds.ts verdictFilterValue) as a predicate on the alias of a node (n) or a link (r), null for "any". Evaluated on the rows of the
 * partition index the read seeks, like the other attribute filters.
 */
export function verdictCypher(alias: string, filter: VerdictFilter): string | null {
  if (filter === "any") return null;
  if (filter === "none") return `coalesce(${alias}.agent_verdict, '') = ''`;
  return `${alias}.agent_verdict = '${filter}'`;
}

/**
 * The level_basis filter of find_elements (DECISIONS 25.7) as a predicate on a node alias: the stored realisation
 * (realized_by, realized_link_level, written by instruction with the explanation, DESIGN.md 4.3). A node stored before
 * realized_link_level existed has none and is read as a verified realisation, as its explanation is.
 */
export function realizationCypher(alias: string, basis: RealizationBasis): string {
  const realized = `coalesce(${alias}.realized_by, '') <> ''`;
  return basis === "realized_unverified"
    ? `${realized} AND ${alias}.realized_link_level = 'hypothesis'`
    : `${realized} AND coalesce(${alias}.realized_link_level, '') <> 'hypothesis'`;
}

const subtract = <K extends string>(all: Partial<Record<K, number>>, less: Partial<Record<K, number>>) => {
  const out: Partial<Record<K, number>> = { ...all };
  for (const [k, n] of Object.entries(less) as [K, number][]) {
    const left = (out[k] ?? 0) - n;
    if (left > 0) out[k] = left;
    else delete out[k];
  }
  return out;
};

/**
 * The graph counters without the elements whose verdict is unresolvable or resolved, so that the lots leave them out
 * too (R2: the per-element reads of the queue leave both out, and the lots now count the same elements).
 */
export function countsWithoutJudged(c: GraphCounts): GraphCounts {
  let out = c;
  for (const j of [c.unresolvable, c.resolved]) {
    if (!j || j.total === 0) continue;
    out = {
      ...out,
      by_status: subtract(out.by_status, j.by_status),
      by_gap_reason: subtract(out.by_gap_reason, j.by_gap_reason),
    };
  }
  return out;
}

/** The judged elements of one slice of a graph (a status, or a gap reason) that the graph counters hold. */
export function judgedIn(
  c: GraphCounts,
  slice: { status: Status } | { gap_reason: GapReason },
): { unresolvable: number; resolved: number } {
  const of = (j: JudgedCounts | undefined): number =>
    j === undefined
      ? 0
      : "status" in slice
        ? (j.by_status[slice.status] ?? 0)
        : (j.by_gap_reason[slice.gap_reason] ?? 0);
  return { unresolvable: of(c.unresolvable), resolved: of(c.resolved) };
}

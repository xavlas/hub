// Counters and bounded samples gathered during instruction, assembled into the structural graph diff (DESIGN.md 5.5).
import type {
  CompletenessResult,
  Counts,
  GapReason,
  GraphDiff,
  Impact,
  ProbableDuplicate,
  RelationClass,
  ReviewReason,
  Status,
  ValidationError,
} from "../contract/index.ts";
import { LIMITS } from "../contract/index.ts";
import { duplicateKey, errorKey, impactKey } from "./review.ts";

export type CountKey = keyof Counts;
export type Action = "created" | "updated" | "unchanged" | "reaffirmed" | "revived" | "retired";

/** Keeps the k rows with the smallest keys, so samples are deterministic whatever the streaming order. */
export class BoundedSample<T> {
  private readonly rows: { key: string; row: T }[] = [];
  private readonly k: number;
  private readonly keyOf: (t: T) => string;
  constructor(k: number, keyOf: (t: T) => string) {
    this.k = k;
    this.keyOf = keyOf;
  }
  add(row: T): void {
    const key = this.keyOf(row);
    if (this.rows.length >= this.k) {
      const last = this.rows[this.rows.length - 1];
      if (last !== undefined && key >= last.key) return;
    }
    let lo = 0;
    let hi = this.rows.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const m = this.rows[mid];
      if (m !== undefined && m.key < key) lo = mid + 1;
      else hi = mid;
    }
    this.rows.splice(lo, 0, { key, row });
    if (this.rows.length > this.k) this.rows.pop();
  }
  values(): T[] {
    return this.rows.map((r) => r.row);
  }
}

function bump(target: Partial<Counts>, key: CountKey, n = 1): void {
  target[key] = (target[key] ?? 0) + n;
}

function slot<K extends string, V>(table: Partial<Record<K, V>>, key: K, make: () => V): V {
  const v = table[key];
  if (v !== undefined) return v;
  const made = make();
  table[key] = made;
  return made;
}

const zeroCounts = (): Counts => ({ created: 0, updated: 0, unchanged: 0, reaffirmed: 0, revived: 0, retired: 0 });

const INTRODUCED: readonly Status[] = ["gap", "refuted", "contradiction", "to_confirm", "hypothesis"];
const RESOLVED: readonly Status[] = ["gap", "contradiction", "to_confirm"];

export class DiffCounters {
  nodes = zeroCounts();
  links = zeroCounts();
  evidenceCreated = 0;
  evidenceReresolved = 0;
  readonly byType: Record<string, Partial<Counts>> = {};
  readonly byClass: Partial<Record<RelationClass, Partial<Counts>>> = {};
  readonly byAnchor: Record<string, Partial<Counts>> = {};
  readonly thisGraph: Record<string, number> = {};
  readonly elsewhere: Record<string, number> = {};
  readonly gapsByReason: Partial<Record<GapReason, number>> = {};
  /** Retired elements by their last status, counted as resolved for gap, contradiction and to_confirm. */
  readonly retiredByStatus: Partial<Record<Status, number>> = {};
  /** Elements receiving contrary evidence, and new contradicts links. */
  readonly contradictionIds = new Set<string>();
  /** Elements whose status becomes contradiction. */
  readonly contradictionTransitions = new Set<string>();
  /** Elements whose final status is refuted: a human settled them, they are not a contradiction left to read. */
  readonly refutedFinal = new Set<string>();
  readonly linkStatesElsewhere = { examined: 0, intact: 0, derived: 0, orphaned: 0 };
  breaksTotal = 0;
  readonly breaksByGraph: Record<
    string,
    { owner: string; derived: number; orphaned: number; evidence_unresolved: number }
  > = {};
  readonly impactSample = new BoundedSample<Impact>(LIMITS.diffSamples, impactKey);
  toReviewTotal = 0;
  keptContributions = 0;
  readonly toReviewByGraph: Record<string, { owner: string; links: number }> = {};
  removesOtherContributors = 0;
  readonly unknownAnchors = new Set<string>();
  duplicates = 0;
  readonly duplicateSample = new BoundedSample<ProbableDuplicate>(LIMITS.diffSamples, duplicateKey);
  atypical = 0;
  readonly atypicalByType: Record<string, Record<string, number>> = {};
  errors = 0;
  warnings = 0;
  readonly errorSample = new BoundedSample<ValidationError>(LIMITS.diffSamples, errorKey);

  action(kind: "node" | "link", type: string, cls: RelationClass | null, anchor: string | null, action: Action): void {
    bump(kind === "node" ? this.nodes : this.links, action);
    bump(
      slot(this.byType, type, () => ({})),
      action,
    );
    if (cls !== null)
      bump(
        slot(this.byClass, cls, () => ({})),
        action,
      );
    bump(
      slot(this.byAnchor, anchor ?? "@scope", () => ({})),
      action,
    );
  }

  transition(from: Status | null, to: Status, elsewhere: boolean, id?: string, n = 1): void {
    if (id !== undefined && n > 0) {
      if (to === "refuted") this.refutedFinal.add(id);
      else this.refutedFinal.delete(id);
    }
    if (from === to) return;
    if (to === "contradiction" && id !== undefined) {
      if (n > 0) this.contradictionTransitions.add(id);
      else this.contradictionTransitions.delete(id);
    }
    const key = `${from ?? "new"}->${to}`;
    const target = elsewhere ? this.elsewhere : this.thisGraph;
    const next = (target[key] ?? 0) + n;
    if (next === 0) delete target[key];
    else target[key] = next;
  }

  gap(reason: GapReason | null | undefined): void {
    if (reason) this.gapsByReason[reason] = (this.gapsByReason[reason] ?? 0) + 1;
  }

  breaks(graphId: string, owner: string, kind: "derived" | "orphaned" | "evidence_unresolved"): void {
    this.breaksTotal++;
    const g = slot(this.breaksByGraph, graphId, () => ({ owner, derived: 0, orphaned: 0, evidence_unresolved: 0 }));
    g[kind]++;
  }

  /** A link of another graph newly derived only because the body of its code changed (cause code_changed). */
  toReview(graphId: string, owner: string): void {
    this.toReviewTotal++;
    slot(this.toReviewByGraph, graphId, () => ({ owner, links: 0 })).links++;
  }

  error(e: ValidationError): void {
    this.errors++;
    this.errorSample.add(e);
  }

  atypicalShape(linkType: string, shape: string): void {
    this.atypical++;
    const t = slot(this.atypicalByType, linkType, () => ({}) as Record<string, number>);
    t[shape] = (t[shape] ?? 0) + 1;
  }

  introduced(): Partial<Record<Status, number>> {
    const out: Partial<Record<Status, number>> = {};
    for (const s of INTRODUCED) out[s] = 0;
    for (const table of [this.thisGraph, this.elsewhere]) {
      for (const [key, n] of Object.entries(table)) {
        const to = key.slice(key.indexOf("->") + 2) as Status;
        if (to !== "contradiction" && out[to] !== undefined) out[to] = (out[to] ?? 0) + n;
      }
    }
    const contradicted = new Set([...this.contradictionIds, ...this.contradictionTransitions]);
    for (const id of this.refutedFinal) contradicted.delete(id);
    out.contradiction = contradicted.size;
    return out;
  }

  resolved(): Partial<Record<Status, number>> {
    const out: Partial<Record<Status, number>> = {};
    for (const s of RESOLVED) out[s] = this.retiredByStatus[s] ?? 0;
    for (const table of [this.thisGraph, this.elsewhere]) {
      for (const [key, n] of Object.entries(table)) {
        const from = key.slice(0, key.indexOf("->")) as Status;
        if (out[from] !== undefined) out[from] = (out[from] ?? 0) + n;
      }
    }
    return out;
  }
}

export interface DiffFrame {
  submission_id: string;
  graph_id: string;
  graph_created: boolean;
  ontology: string;
  ontology_version_change: boolean;
  replace_scope: "graph" | string[] | null;
  graph_version_before: number;
  instructed_at_seq: number;
  items: number;
}

export function assembleDiff(
  f: DiffFrame,
  c: DiffCounters,
  completeness: CompletenessResult[],
  review: { required: boolean; reasons: ReviewReason[] },
): GraphDiff {
  return {
    submission_id: f.submission_id,
    graph_id: f.graph_id,
    graph_created: f.graph_created,
    ontology: f.ontology,
    ontology_version_change: f.ontology_version_change,
    replace_scope: f.replace_scope,
    graph_version_before: f.graph_version_before,
    graph_version_after: f.graph_version_before + 1,
    instructed_at_seq: f.instructed_at_seq,
    totals: {
      items: f.items,
      nodes: { ...c.nodes },
      links: { ...c.links },
      evidence: { created: c.evidenceCreated, reresolved: c.evidenceReresolved },
    },
    by_type: c.byType,
    by_class: c.byClass,
    by_anchor: c.byAnchor,
    status_transitions: { this_graph: c.thisGraph, elsewhere: c.elsewhere },
    introduced: c.introduced(),
    resolved: c.resolved(),
    gaps_by_reason: c.gapsByReason,
    link_states_elsewhere: { ...c.linkStatesElsewhere },
    breaks_elsewhere: { total: c.breaksTotal, by_graph: c.breaksByGraph, sample: c.impactSample.values() },
    to_review_elsewhere: { total: c.toReviewTotal, by_graph: c.toReviewByGraph },
    removes_other_contributors: c.removesOtherContributors,
    kept_contributions: c.keptContributions,
    unknown_anchors: [...c.unknownAnchors].sort(),
    probable_duplicates: { count: c.duplicates, sample: c.duplicateSample.values() },
    atypical_endpoints: { count: c.atypical, by_link_type: c.atypicalByType },
    completeness,
    validation: { errors: c.errors, warnings: c.warnings, sample: c.errorSample.values() },
    review,
  };
}

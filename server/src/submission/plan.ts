// Lines of the plan files written by instruction and executed by apply (DESIGN.md 5.2, 5.8).
import type { Confidence, Notification, RelationClass, RetiredCause, Status } from "../contract/index.ts";
import type { EvidenceUpdateRow, GraphRecord } from "../store/index.ts";
import type { Action } from "./diff.ts";

/**
 * Placeholder for "the time of the apply": a plan can wait days for review, and an element enters the hub when it is
 * applied, not when it was instructed. Apply replaces it with one timestamp fixed at its first start.
 */
export const AT = "\u0000@apply_at";

export interface PlanFrom {
  status: Status;
  confidence: Confidence;
}

export interface NodePlanLine {
  id: string;
  anchor: boolean;
  props: Record<string, unknown>;
  /** Not written to Neo4j: used to correct counters and events of staged elements recomputed in pass 3. */
  action: Action;
  from: PlanFrom | null;
  /** Not written to Neo4j: held evidence ids superseded by this replace, left out of the support (pass 3 too). */
  superseded?: string[];
}

export interface LinkPlanLine {
  id: string;
  source_id: string;
  target_id: string;
  props: Record<string, unknown>;
  action: Action;
  from: PlanFrom | null;
  superseded?: string[];
}

export interface EvidencePlanLine {
  id: string;
  props: Record<string, unknown>;
}

export interface RetirePlanLine {
  id: string;
  kind: "node" | "link";
  class: RelationClass | null;
  /** Absent in a plan written before retired_cause existed: the apply writes no cause. */
  cause?: RetiredCause;
}

export interface SetPlanLine {
  id: string;
  set: Record<string, unknown>;
}

export type EvidenceUpdatePlanLine = EvidenceUpdateRow;

export interface EventPlanLine {
  id: string;
  props: Record<string, unknown>;
}

export interface NotificationPlan {
  topic: Notification["topic"];
  audience: string;
  message: string;
  /** The graph the audience answers for (impacted_by), else the submission's graph. */
  graph_id?: string;
  /**
   * Distinguishes repeated notifications of one topic for one submission (a second re-instruction, a new review
   * request after the anchors were created). Apply-time notifications have none, so a resumed apply writes each once.
   */
  occurrence?: string;
}

export interface GraphPlan {
  /** The graph as created when it does not exist yet (startApply MERGE ... ON CREATE), or as it is. */
  graph: GraphRecord;
  /** Properties set at finish (contributors, coverage, perimeter, ontology version, last replace). */
  set: Record<string, unknown>;
  owner: string;
  submitter: string;
  impacted: { graph_id: string; owner: string }[];
}

export function stamp(props: Record<string, unknown>, at: string): Record<string, unknown> {
  let out: Record<string, unknown> | null = null;
  for (const [k, v] of Object.entries(props)) {
    if (v === AT) {
      out ??= { ...props };
      out[k] = at;
    }
  }
  return out ?? props;
}

/** Drops undefined and null: Neo4j stores no null, and SET n = props must not carry them. */
export function clean(props: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(props)) if (v !== undefined && v !== null) out[k] = v;
  return out;
}

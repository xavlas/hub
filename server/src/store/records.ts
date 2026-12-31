// Mapping between the record types (GraphRecord, SubmissionRecord) and the property maps of DESIGN.md 2.2.
// Neo4j drops null properties, so an absent property reads back as null (or [] for lists).
import type { GraphCounts, Perimeter, SubmissionSummary } from "../contract/index.ts";
import type { GraphRecord, SubmissionRecord } from "./types.ts";

export function emptyCounts(): GraphCounts {
  return { nodes: 0, links: 0, by_status: {}, by_type: {}, by_class: {}, by_gap_reason: {} };
}

function str(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}
function num(v: unknown): number | null {
  return typeof v === "number" ? v : null;
}
function bool(v: unknown): boolean | null {
  return typeof v === "boolean" ? v : null;
}
function strList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function parseCounts(v: unknown): GraphCounts {
  if (typeof v !== "string") return emptyCounts();
  try {
    return { ...emptyCounts(), ...(JSON.parse(v) as Partial<GraphCounts>) };
  } catch {
    return emptyCounts();
  }
}

/** Perimeter flattened into perimeter_covers, perimeter_excludes, perimeter_depth (maps cannot be stored). */
export function perimeterProps(p: Perimeter | null | undefined): Record<string, unknown> {
  return {
    perimeter_covers: p?.covers ?? null,
    perimeter_excludes: p?.excludes ?? null,
    perimeter_depth: p?.depth ?? null,
  };
}

/** Graph node properties of a record, as written when apply creates the graph. */
export function graphProps(g: GraphRecord): Record<string, unknown> {
  return {
    id: g.id,
    name: g.name,
    ontology: g.ontology,
    ontology_version: g.ontology_version,
    owner: g.owner,
    contributors: g.contributors,
    scope: g.scope,
    ...perimeterProps(g.perimeter),
    perimeter_by: g.perimeter_by ?? null,
    coverage: g.coverage,
    version: g.version,
    version_at: g.version_at,
    created_at: g.created_at,
    created_in_submission: g.created_in_submission,
    state: g.state,
    applying_submission: g.applying_submission,
    last_replace_submission: g.last_replace_submission,
    last_replace_at: g.last_replace_at,
    node_count: g.counts.nodes,
    link_count: g.counts.links,
    counts_json: JSON.stringify(g.counts),
  };
}

export function toGraphRecord(p: Record<string, unknown>): GraphRecord {
  const coverage = p.coverage === "partial" ? "partial" : "complete";
  const covers = str(p.perimeter_covers);
  let perimeter: Perimeter | null = null;
  if (covers !== null) {
    perimeter = { covers, coverage };
    if (Array.isArray(p.perimeter_excludes)) perimeter.excludes = strList(p.perimeter_excludes);
    const depth = str(p.perimeter_depth);
    if (depth !== null) perimeter.depth = depth;
  }
  return {
    id: str(p.id) ?? "",
    name: str(p.name) ?? str(p.id) ?? "",
    ontology: str(p.ontology) ?? "",
    ontology_version: str(p.ontology_version) ?? "",
    owner: str(p.owner) ?? "",
    contributors: strList(p.contributors),
    scope: strList(p.scope),
    perimeter,
    perimeter_by: str(p.perimeter_by) ?? undefined,
    coverage,
    version: num(p.version) ?? 0,
    version_at: str(p.version_at),
    created_at: str(p.created_at) ?? "",
    created_in_submission: str(p.created_in_submission) ?? "",
    state: p.state === "applying" ? "applying" : "active",
    applying_submission: str(p.applying_submission),
    last_replace_submission: str(p.last_replace_submission),
    last_replace_at: str(p.last_replace_at),
    counts: parseCounts(p.counts_json),
  };
}

/** Keys finishApply sets itself; a graphSet cannot override them. */
const FINISH_OWNED = new Set([
  "id",
  "version",
  "version_at",
  "state",
  "applying_submission",
  "counts",
  "counts_json",
  "node_count",
  "link_count",
]);

/** Normalizes the graphSet of finishApply: perimeter flattened, keys owned by finishApply removed. */
export function graphSetProps(set: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(set)) {
    if (v === undefined || FINISH_OWNED.has(k)) continue;
    if (k === "perimeter") {
      const p = v as Perimeter | null;
      Object.assign(out, perimeterProps(p));
      if (p?.coverage !== undefined && set.coverage === undefined) out.coverage = p.coverage;
      continue;
    }
    out[k] = v;
  }
  return out;
}

type FieldKind = "string" | "string?" | "number" | "number?" | "boolean" | "boolean?" | "list";

/** Every field of SubmissionRecord with its storage kind; the round trip is tested field by field. */
export const SUBMISSION_FIELDS: Readonly<Record<keyof SubmissionRecord, FieldKind>> = {
  id: "string",
  graph_id: "string",
  status: "string",
  principal: "string",
  principal_kind: "string",
  team: "string",
  on_behalf_of_person: "string?",
  on_behalf_of_team: "string?",
  tool: "string?",
  tool_version: "string?",
  tool_run_id: "string?",
  title: "string",
  ontology: "string",
  ontology_version: "string",
  replace_mode: "string",
  replace_scope: "list",
  creates_graph: "boolean",
  keep_contributions: "boolean",
  expected_base_version: "number?",
  base_version: "number?",
  imported_from: "string?",
  created_at: "string",
  closed_at: "string?",
  instructed_at: "string?",
  instructed_at_seq: "number?",
  review_required: "boolean?",
  review_reasons: "list",
  review_mode: "string?",
  decided_by: "string?",
  decided_at: "string?",
  decision_comment: "string?",
  approved_diff_hash: "string?",
  applied_at: "string?",
  graph_version_after: "number?",
  item_count: "number",
  error_count: "number",
  warning_count: "number",
  impacted_graphs: "list",
  shared_evidence_ids: "list",
  diff_json: "string?",
  diff_hash: "string?",
  reinstructed_count: "number",
  apply_step: "string?",
  apply_offset: "number?",
  failure: "string?",
};

/** Submission node properties of a (partial) record: unknown keys refused, undefined dropped, null kept (= remove). */
export function submissionProps(r: Partial<SubmissionRecord>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) {
    if (!(k in SUBMISSION_FIELDS)) throw new Error(`unknown SubmissionRecord field: ${k}`);
    if (v !== undefined) out[k] = v;
  }
  return out;
}

export function toSubmissionRecord(p: Record<string, unknown>): SubmissionRecord {
  const out: Record<string, unknown> = {};
  for (const [k, kind] of Object.entries(SUBMISSION_FIELDS)) {
    const v = p[k];
    switch (kind) {
      case "string":
        out[k] = str(v) ?? "";
        break;
      case "string?":
        out[k] = str(v);
        break;
      case "number":
        out[k] = num(v) ?? 0;
        break;
      case "number?":
        out[k] = num(v);
        break;
      case "boolean":
        out[k] = bool(v) ?? false;
        break;
      case "boolean?":
        out[k] = bool(v);
        break;
      case "list":
        out[k] = strList(v);
        break;
    }
  }
  return out as unknown as SubmissionRecord;
}

export function toSubmissionSummary(r: SubmissionRecord, queuePosition: number | null): SubmissionSummary {
  let onBehalfOf: SubmissionSummary["on_behalf_of"] = null;
  if (r.on_behalf_of_person !== null || r.on_behalf_of_team !== null) {
    onBehalfOf = {};
    if (r.on_behalf_of_person !== null) onBehalfOf.person = r.on_behalf_of_person;
    if (r.on_behalf_of_team !== null) onBehalfOf.team = r.on_behalf_of_team;
  }
  let tool: SubmissionSummary["tool"] = null;
  if (r.tool !== null) {
    tool = { name: r.tool, version: r.tool_version ?? "" };
    if (r.tool_run_id !== null) tool.run_id = r.tool_run_id;
  }
  return {
    id: r.id,
    graph_id: r.graph_id,
    status: r.status,
    title: r.title,
    principal: r.principal,
    team: r.team,
    on_behalf_of: onBehalfOf,
    tool,
    created_at: r.created_at,
    closed_at: r.closed_at,
    instructed_at: r.instructed_at,
    applied_at: r.applied_at,
    item_count: r.item_count,
    error_count: r.error_count,
    warning_count: r.warning_count,
    review: {
      required: r.review_required,
      reasons: [...r.review_reasons],
      mode: r.review_mode,
      decided_by: r.decided_by,
      decided_at: r.decided_at,
      comment: r.decision_comment,
    },
    diff_hash: r.diff_hash,
    graph_version_after: r.graph_version_after,
    reinstructed_count: r.reinstructed_count,
    queue_position: queuePosition,
    failure: r.failure,
  };
}

// Zod 4 schemas of the input and output of the 32 MCP tools (sections 6.4, 6.5, types of section 11.1).
// Inputs are strict at the top level so that a misspelt argument is rejected instead of silently ignored; delta
// items stay loose so that unknown fields reach the ontology validation (M2), which reports them with a hint.
// Outputs are loose objects: the SDK client validates structured content with the JSON Schema we publish, and a
// closed schema would turn any additive field of a view into a client-side failure.
import { z } from "zod";
import {
  AGENT_VERDICTS,
  ANCHOR_TYPES,
  AUDIENCES,
  COMPLETENESS_KINDS,
  CONFIDENCE_LEVELS,
  DIFF_SECTIONS,
  ERROR_CODES,
  EVENT_KINDS,
  EVIDENCE_FAMILIES,
  EXPLANATION_CASES,
  GAP_REASONS,
  LIMITS,
  LINK_STATE_CAUSES,
  LINK_STATES,
  NOTIFICATION_TOPICS,
  PENDING_NATURES,
  PENDING_TRIAGES,
  PRINCIPAL_KINDS,
  REALIZATION_BASES,
  REALIZED_BASIS,
  REALIZED_UNVERIFIED_BASIS,
  RELATION_CLASSES,
  RETIRED_CAUSES,
  REVIEW_REASONS,
  ROLES,
  STATUSES,
  SUBMISSION_STATUSES,
  VERDICT_FILTERS,
  VIEW_PARAMETER_TYPES,
  VIEW_PRESENTATIONS,
} from "../contract/index.ts";

const lo = z.looseObject;
const str = z.string();
const nstr = z.string().nullable();
const num = z.number();
const int = z.number().int();
const bool = z.boolean();
const strs = z.array(z.string());

export const relationClass = z.enum(RELATION_CLASSES);
export const evidenceFamily = z.enum(EVIDENCE_FAMILIES);
export const confidence = z.enum(CONFIDENCE_LEVELS);
export const status = z.enum(STATUSES);
export const linkState = z.enum(LINK_STATES);
export const anchorType = z.enum(ANCHOR_TYPES);
const audience = z.enum(AUDIENCES);
const pendingNature = z.enum(PENDING_NATURES);
const pendingTriage = z.enum(PENDING_TRIAGES);
export const gapReason = z.enum(GAP_REASONS);
export const submissionStatus = z.enum(SUBMISSION_STATUSES);
const reviewReason = z.enum(REVIEW_REASONS);
const polarity = z.enum(["supports", "contradicts"]);
const resolution = z.enum(["resolved", "unresolved", "not_applicable"]);
const agentVerdict = z.enum(AGENT_VERDICTS);
const verdictFilter = z
  .enum(VERDICT_FILTERS)
  .describe(
    "Second agentic pass: none (no verdict yet: what a run starts on), unresolvable, resolved, or any (the default).",
  );

const cursor = z.string().optional().describe("Opaque next_cursor of the previous page; omit for the first page.");
function limit(max: number) {
  return z
    .number()
    .int()
    .min(1)
    .max(max)
    .optional()
    .describe(`Page size, 1 to ${max} (default ${LIMITS.pageDefault}).`);
}

export const attrValue = z.union([z.string(), z.number(), z.boolean(), z.array(z.string()), z.array(z.number())]);
const attributes = z.record(z.string(), attrValue);

// ---------------------------------------------------------------------------------------------------------------
// Delta format (section 5.1)

export const ref = z
  .union([
    z.strictObject({
      key: z.string().min(1),
      graph: z.string().min(1).optional(),
      link_type: z.string().min(1).optional(),
    }),
    z.strictObject({ anchor: z.string().min(1) }),
    z.strictObject({ id: z.string().min(1) }),
  ])
  .describe(
    "An element: {key, graph?, link_type?} by natural key (graph defaults to the submission's graph; a link also needs link_type), {anchor} for an anchor id such as application:pilot, or {id} for a kernel id.",
  );

const evidenceTarget = z.union([
  z.strictObject({ element: ref }),
  z.strictObject({ uri: z.string().min(1), section: z.string().optional() }),
]);

export const evidenceSpec = lo({
  family: evidenceFamily,
  polarity: polarity.optional(),
  target: evidenceTarget,
  citation: z.string().optional(),
  note: z.string().optional(),
  overrules: strs.optional(),
  deposited_by: z.strictObject({ principal: str, team: str }).optional(),
  verdict: agentVerdict
    .optional()
    .describe(
      "Second agentic pass only: on an add_evidence of family inference by a tool principal, unresolvable (nothing settles the element without a person: agent work leaves the queue, a question or a human item stays listed with its verdict) or resolved.",
    ),
  verdict_note: z.string().optional().describe("Why: what was searched, what settled it or why nothing does."),
});

const evidenceInput = z.union([z.strictObject({ ref: z.string().min(1) }), evidenceSpec]);
const evidenceList = z
  .array(evidenceInput)
  .describe("At least one evidence: inline {family, target, ...} or {ref} to a key of header.evidence_catalog.");

const gapDeclaration = lo({ reason: gapReason, detail: z.string().optional() });

const importedOrigin = lo({
  principal: str,
  principal_kind: z.enum(PRINCIPAL_KINDS),
  team: str,
  person: z.string().optional(),
  tool: z.string().optional(),
  tool_version: z.string().optional(),
  submission_id: str,
  at: str,
  instance: str,
});

const upsertNode = lo({
  op: z.literal("upsert_node"),
  key: z.string().min(1),
  type: z.string().min(1),
  label: z.string().optional(),
  anchor_ref: z.string().optional(),
  attributes: attributes.optional(),
  gap: gapDeclaration.optional(),
  previous_keys: strs.optional(),
  evidence: evidenceList,
  origin: importedOrigin.optional(),
});

const upsertLink = lo({
  op: z.literal("upsert_link"),
  key: z.string().min(1).optional(),
  type: z.string().min(1),
  source: ref,
  target: ref,
  attributes: attributes.optional(),
  gap: gapDeclaration.optional(),
  evidence: evidenceList,
  origin: importedOrigin.optional(),
});

const removeItem = lo({ op: z.literal("remove"), ref, reason: z.string().optional() });
const addEvidence = lo({ op: z.literal("add_evidence"), ref, evidence: evidenceList });

export const deltaItem = z.discriminatedUnion("op", [upsertNode, upsertLink, removeItem, addEvidence]);
const items = z
  .array(deltaItem)
  .describe(`Delta items, at most ${LIMITS.appendItems} per call (LIMIT_EXCEEDED above).`);

export const perimeter = z.strictObject({
  covers: str,
  excludes: strs.optional(),
  depth: z.string().optional(),
  coverage: z.enum(["complete", "partial"]),
});

export const submissionHeader = z.strictObject({
  graph: z.string().min(1).describe("Graph id, e.g. technical/pilot (list_graphs)."),
  ontology: z.string().min(1).describe("<ontology>@<version>, e.g. technical@1.0.0 (get_catalog)."),
  title: z.string().min(1),
  scope: strs.optional().describe("Anchor ids; required when the graph does not exist yet."),
  perimeter: perimeter.optional(),
  replace_scope: z
    .union([z.literal("graph"), strs])
    .optional()
    .describe("Absent: pure delta. 'graph': replaces the whole graph. Anchor ids: replaces what is under them."),
  keep_contributions: z
    .boolean()
    .optional()
    .describe(
      "With replace_scope only: the replace keeps the active elements another principal posted (counted in kept_contributions).",
    ),
  on_behalf_of: z.strictObject({ person: z.string().optional(), team: z.string().optional() }).optional(),
  tool: z.strictObject({ name: str, version: str, run_id: z.string().optional() }).optional(),
  evidence_catalog: z.record(z.string(), evidenceSpec).optional(),
  expected_base_version: int.optional(),
  imported_from: z.strictObject({ instance: str, exported_at: str, owner: z.string().min(1).optional() }).optional(),
});

// ---------------------------------------------------------------------------------------------------------------
// Tool inputs (strict objects; null for the tools without arguments)

const graphId = z.string().min(1);
const submissionId = z.string().min(1);
const direction = z.enum(["in", "out", "both"]);

export const INPUTS = {
  describe_contract: null,
  whoami: null,
  get_catalog: null,
  get_ontology: z.strictObject({
    name: z.string().min(1),
    version: z.string().optional().describe("Default: the latest published version."),
    format: z.enum(["json", "yaml"]).optional(),
  }),
  list_graphs: z.strictObject({
    anchor_id: z.string().optional(),
    ontology: z.string().optional(),
    cursor,
    limit: limit(LIMITS.graphsPageMax),
  }),
  get_graph: z.strictObject({ graph_id: graphId }),
  find_anchors: z.strictObject({
    anchor_type: anchorType.optional(),
    text: z.string().optional(),
    cursor,
    limit: limit(LIMITS.graphsPageMax),
  }),
  anchor_neighbourhood: z.strictObject({
    anchor_id: z.string().min(1),
    classes: z.array(relationClass).optional(),
    direction: direction.optional(),
    graphs: strs.optional(),
    cursor,
    limit: limit(LIMITS.pageMax),
  }),
  traverse: z.strictObject({
    start: ref,
    classes: z.array(relationClass).min(1),
    direction,
    depth: z.number().int().min(1).max(LIMITS.traverseDepth),
    graphs: z.array(z.string()).max(LIMITS.traverseGraphs).optional(),
    include_link_types: strs.optional(),
    exclude_link_types: strs.optional(),
    link_types: strs.optional().describe("Former name of include_link_types."),
    limit: z
      .number()
      .int()
      .min(1)
      .max(LIMITS.traverseNodes)
      .optional()
      .describe(`Nodes reached, default ${LIMITS.traverseNodesDefault}.`),
  }),
  find_elements: z.strictObject({
    graph_id: z.string().optional().describe("Required: reads never scan the whole hub (PARTITION_REQUIRED)."),
    kind: z.enum(["node", "link"]).optional(),
    type: z.string().optional(),
    class: relationClass.optional(),
    status: status.optional(),
    confidence: confidence.optional(),
    anchor_ref: z.string().optional(),
    label_contains: z.string().optional(),
    natural_key_prefix: z.string().optional().describe("Nodes; index-backed, pages ordered by natural key."),
    file_path_prefix: z.string().optional().describe("Nodes: file_path of a symbol, path of a file."),
    attributes: z
      .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
      .optional()
      .describe("Equality on scalar ontology attributes."),
    verdict: verdictFilter.optional(),
    level_basis: z
      .enum(REALIZATION_BASES)
      .optional()
      .describe(
        "Nodes a realisation lifts: realized (a realising link at asserted or better) or realized_unverified (every realising link a hypothesis, the class of the queue's realisations to verify).",
      ),
    include_retired: bool.optional(),
    cursor,
    limit: limit(LIMITS.pageMax),
  }),
  get_element: z.strictObject({ ref, include_links_summary: bool.optional() }),
  get_evidence: z.strictObject({ ref, cursor, limit: limit(LIMITS.evidencePageMax) }),
  get_history: z.strictObject({ ref, cursor, limit: limit(LIMITS.historyPageMax) }),
  list_gaps: z.strictObject({
    graph_id: z.string().optional().describe("Exactly one of graph_id and anchor_id."),
    anchor_id: z.string().optional().describe("Exactly one of graph_id and anchor_id."),
    statuses: z.array(status).optional(),
    gap_reasons: z.array(gapReason).optional(),
    type: z.string().optional(),
    kind: z.enum(["node", "link", "both"]).optional(),
    verdict: verdictFilter.optional(),
    cursor,
    limit: limit(LIMITS.pageMax),
  }),
  list_pending_decisions: z.strictObject({
    graph_id: z.string().optional().describe("Exactly one of graph_id and anchor_id."),
    anchor_id: z.string().optional().describe("Exactly one of graph_id and anchor_id."),
    natures: z.array(pendingNature).optional().describe("Keep only these natures."),
    audiences: z.array(audience).optional().describe("Keep only items addressed to one of these audiences."),
    triage: z
      .array(pendingTriage)
      .optional()
      .describe(
        "Keep only these triage classes. Without it, out_of_perimeter items (libraries and platform code) are hidden; name out_of_perimeter to list them.",
      ),
    cursor,
    limit: limit(LIMITS.pendingPageMax),
  }),
  run_view: z.strictObject({
    view: z
      .string()
      .min(1)
      .optional()
      .describe('Kernel id or natural key ("view:<slug>") of a view of graph views. Exactly one of view and draft.'),
    draft: z
      .strictObject({
        cypher: z.string().min(1).max(LIMITS.viewDraftChars),
        parameters: z
          .array(z.string())
          .optional()
          .describe('Declared as in the stored view: "name:type", "name:type?".'),
        presentation: z.enum(VIEW_PRESENTATIONS).optional().describe("table when absent."),
      })
      .optional()
      .describe(
        "A view you have not submitted yet: same checks and limits, nothing stored. Needs the right to propose.",
      ),
    parameters: z
      .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
      .optional()
      .describe("Values of the view's declared parameters, by name; bound as $name, never interpolated."),
    cursor,
    limit: z
      .number()
      .int()
      .min(1)
      .max(LIMITS.viewRows)
      .optional()
      .describe(`Rows per page, 1 to ${LIMITS.viewRows} (default ${LIMITS.viewRows}).`),
  }),
  get_completeness: z.strictObject({ graph_id: graphId }),
  search_existing: z.strictObject({
    anchor_id: z.string().min(1),
    ontology: z.string().optional(),
    type: z.string().optional(),
    types: z.array(z.string()).max(LIMITS.searchTypes).optional(),
    text: z.string().optional(),
    cursor,
    limit: limit(LIMITS.pageMax),
  }),
  list_submissions: z.strictObject({
    graph_id: z.string().optional(),
    impacting_graph: z.string().optional(),
    status: submissionStatus.optional(),
    mine: bool.optional(),
    since: z.string().optional().describe("ISO date-time; submissions created at or after it."),
    cursor,
    limit: limit(LIMITS.submissionsPageMax),
  }),
  get_submission: z.strictObject({ submission_id: submissionId }),
  get_submission_diff: z.strictObject({
    submission_id: submissionId,
    section: z.enum(DIFF_SECTIONS),
    cursor,
    limit: limit(LIMITS.diffSectionPageMax),
  }),
  list_notifications: z.strictObject({
    since: z.string().optional(),
    cursor,
    limit: limit(LIMITS.notificationsPageMax),
  }),
  validate_delta: z.strictObject({ header: submissionHeader, items }),
  submit: z.strictObject({ header: submissionHeader, items }),
  submission_open: z.strictObject({ header: submissionHeader }),
  submission_append: z.strictObject({
    submission_id: submissionId,
    seq: z.number().int().min(0).describe("0 for the first append, then 1, 2, ...; resending a seq is a safe retry."),
    items,
  }),
  submission_close: z.strictObject({ submission_id: submissionId }),
  withdraw_submission: z.strictObject({ submission_id: submissionId }),
  review_submission: z.strictObject({
    submission_id: submissionId,
    decision: z.enum(["approve", "reject"]),
    comment: str,
    diff_hash: z.string().optional().describe("Required to approve: the diff_hash of the diff you reviewed."),
  }),
  propose: z.strictObject({
    title: str,
    why: str,
    missing_today: str,
    proposed_name: str,
    ontology_draft: z.string().describe("Draft ontology YAML (grammar of get_ontology documents)."),
    anchor_types: z.array(anchorType),
    interfaces: str,
    producers: str,
    evidence_families: z.array(evidenceFamily),
    enriches: z.string().optional(),
    anchors: strs.optional(),
  }),
  record_proposal_instruction: z.strictObject({
    proposal: ref,
    verdict: z.enum(["new_graph_type", "enrichment_of_existing", "duplicate", "insufficient"]),
    summary: str,
    enrichment_target: z.string().optional(),
    suggested_ontology: z.string().optional(),
    supersedes: ref
      .optional()
      .describe(
        "The earlier instruction of this proposal that this one replaces. Required when the proposal already has a current instruction.",
      ),
  }),
  decide_proposal: z.strictObject({
    proposal: ref,
    outcome: z.enum(["approved", "rejected", "converted_to_enrichment"]),
    rationale: str,
    commitment: z
      .strictObject({
        producer: str,
        team: str,
        principal: z.string().optional(),
        principals: z.array(str).optional(),
        evidence_families: z.array(evidenceFamily),
      })
      .optional()
      .describe(
        "Required when outcome is approved: the producer committed to fill the new graph type. principal and principals name the principal ids that will submit; each must exist in the principals file and be allowed to deposit evidence_families.",
      ),
  }),
} as const;

// ---------------------------------------------------------------------------------------------------------------
// Views and results (outputs, loose objects)

const refOut = z.union([
  lo({ key: str, graph: z.string().optional(), link_type: z.string().optional() }),
  lo({ anchor: str }),
  lo({ id: str }),
]);
const evidenceTargetOut = z.union([lo({ element: refOut }), lo({ uri: str, section: z.string().optional() })]);

const explanation = lo({
  level_basis: z.union([evidenceFamily, z.literal(REALIZED_BASIS), z.literal(REALIZED_UNVERIFIED_BASIS)]).nullable(),
  realized_by: z.string().optional(),
  realized_link_level: confidence.optional(),
  caps: z.array(z.enum(["contrary", "fragile", "partial_coverage"])),
  case: z.enum(EXPLANATION_CASES).optional(),
  reason: gapReason.optional(),
  status_rule: str,
  next_step: nstr,
});

const origin = lo({
  submission_id: str,
  principal: str,
  team: str,
  person: nstr,
  tool: nstr,
  tool_version: nstr,
  graph_version: num,
  at: str,
  imported_from: nstr,
});

const endpointView = lo({ id: str, graph_id: str, type: str, natural_key: str, label: str, retired: bool });

const elementViewShape = {
  id: str,
  kind: z.enum(["node", "link"]),
  graph_id: str,
  ontology: str,
  type: str,
  class: relationClass.optional(),
  natural_key: str,
  label: str,
  status,
  confidence,
  explanation,
  arbitration: lo({ evidence_id: str, polarity: z.enum(["supports", "contradicts"]), by: str, at: str }).optional(),
  link_state: linkState.optional(),
  source_state: linkState.optional(),
  target_state: linkState.optional(),
  derived_to: lo({ source: z.string().optional(), target: z.string().optional() }).optional(),
  state_causes: lo({
    source: z.enum(LINK_STATE_CAUSES).optional(),
    target: z.enum(LINK_STATE_CAUSES).optional(),
  }).optional(),
  state_since: lo({ submission_id: str, graph_version: num }).optional(),
  retired_cause: z.enum(RETIRED_CAUSES).optional(),
  anchor_ref: z.string().optional(),
  source: endpointView.optional(),
  target: endpointView.optional(),
  gap: gapDeclaration.optional(),
  attributes,
  evidence_count: num,
  origin,
  updated_at: str,
  retired: bool,
  verdict: lo({ verdict: agentVerdict, note: nstr, at: str, by: str }).optional(),
};
const elementView = lo(elementViewShape);

const countMap = z.record(z.string(), num);
const graphCounts = lo({
  nodes: num,
  links: num,
  by_status: countMap,
  by_type: countMap,
  by_class: countMap,
  by_gap_reason: countMap,
});

const perimeterOut = lo({
  covers: str,
  excludes: strs.optional(),
  depth: z.string().optional(),
  coverage: z.enum(["complete", "partial"]),
  declared_by: z.string().optional(),
});

const graphViewShape = {
  id: str,
  ontology: str,
  ontology_version: str,
  owner: str,
  contributors: strs,
  scope: strs,
  perimeter: perimeterOut.nullable(),
  version: num,
  version_at: str,
  state: z.enum(["active", "applying"]),
  counts: graphCounts,
  last_replace: lo({ submission_id: str, at: str }).nullable(),
};
const graphView = lo(graphViewShape);

const readMeta = { applying_graphs: strs };
function page<T extends z.ZodType>(item: T) {
  return { items: z.array(item), next_cursor: nstr };
}

const submissionSummaryShape = {
  id: str,
  graph_id: str,
  status: submissionStatus,
  title: str,
  principal: str,
  team: str,
  on_behalf_of: lo({ person: z.string().optional(), team: z.string().optional() }).nullable(),
  tool: lo({ name: str, version: str, run_id: z.string().optional() }).nullable(),
  created_at: str,
  closed_at: nstr,
  instructed_at: nstr,
  applied_at: nstr,
  item_count: num,
  error_count: num,
  warning_count: num,
  review: lo({
    required: bool.nullable(),
    reasons: z.array(reviewReason),
    mode: z.enum(["auto", "human", "delegated_go"]).nullable(),
    decided_by: nstr,
    decided_at: nstr,
    comment: nstr,
  }),
  diff_hash: nstr,
  graph_version_after: num.nullable(),
  reinstructed_count: num,
  queue_position: num.nullable(),
  failure: nstr,
};
const submissionSummary = lo(submissionSummaryShape);

const counts = lo({ created: num, updated: num, unchanged: num, reaffirmed: num, revived: num, retired: num });
const partialCounts = counts.partial();

const validationError = lo({
  seq: num.nullable(),
  index: num.nullable(),
  key: nstr,
  code: str,
  path: str,
  message: str,
  hint: str,
});
const validationWarning = lo({
  seq: num.nullable(),
  index: num.nullable(),
  key: nstr,
  code: z.enum(["possible_typo", "atypical_endpoint", "probable_duplicate", "ignored"]),
  path: str,
  message: str,
  hint: str,
});

const impact = lo({
  link_id: str,
  link_graph_id: str,
  link_type: str,
  class: relationClass,
  endpoint: z.enum(["source", "target"]),
  from_state: linkState,
  to_state: linkState,
  cause: z.enum(LINK_STATE_CAUSES),
  endpoint_id: str,
  endpoint_key: str,
  derived_to: nstr,
  dependent_ids: strs,
});

const probableDuplicate = lo({
  key: str,
  type: str,
  label: str,
  existing_id: str,
  existing_graph_id: str,
  existing_key: str,
  existing_label: str,
});

const completenessResult = lo({
  constraint: str,
  kind: z.enum(COMPLETENESS_KINDS),
  description: str,
  violations: num,
  violations_before: num.nullable(),
  sample: strs,
});

export const graphDiff = lo({
  submission_id: str,
  graph_id: str,
  graph_created: bool,
  ontology: str,
  ontology_version_change: bool,
  replace_scope: z.union([z.literal("graph"), strs]).nullable(),
  graph_version_before: num,
  graph_version_after: num,
  instructed_at_seq: num,
  totals: lo({ items: num, nodes: counts, links: counts, evidence: lo({ created: num, reresolved: num }) }),
  by_type: z.record(z.string(), partialCounts),
  by_class: z.record(z.string(), partialCounts),
  by_anchor: z.record(z.string(), partialCounts),
  status_transitions: lo({ this_graph: countMap, elsewhere: countMap }),
  introduced: countMap,
  resolved: countMap,
  gaps_by_reason: countMap,
  link_states_elsewhere: lo({ examined: num, intact: num, derived: num, orphaned: num }),
  breaks_elsewhere: lo({
    total: num,
    by_graph: z.record(z.string(), lo({ owner: str, derived: num, orphaned: num, evidence_unresolved: num })),
    sample: z.array(impact),
  }),
  to_review_elsewhere: lo({ total: num, by_graph: z.record(z.string(), lo({ owner: str, links: num })) }),
  removes_other_contributors: num,
  kept_contributions: num,
  unknown_anchors: strs,
  probable_duplicates: lo({ count: num, sample: z.array(probableDuplicate) }),
  atypical_endpoints: lo({ count: num, by_link_type: z.record(z.string(), countMap) }),
  completeness: z.array(completenessResult),
  validation: lo({ errors: num, warnings: num, sample: z.array(validationError) }),
  review: lo({ required: bool, reasons: z.array(reviewReason) }),
});

const evidenceView = lo({
  id: str,
  family: evidenceFamily,
  declared_family: evidenceFamily,
  polarity,
  resolution,
  target: evidenceTargetOut,
  target_element_id: nstr,
  citation: nstr,
  note: nstr,
  overrules: strs,
  overruled_by: nstr,
  shared: bool,
  origin: lo({ submission_id: str, principal: str, team: str, at: str }),
  verdict: agentVerdict.optional(),
  verdict_note: nstr.optional(),
});

const attrOrNull = z.union([attrValue, z.null()]);
const historyEntry = lo({
  at: str,
  kind: z.enum(["created", ...EVENT_KINDS]),
  submission_id: str,
  principal: str,
  reason: str,
  from_status: status.optional(),
  to_status: status.optional(),
  from_confidence: confidence.optional(),
  to_confidence: confidence.optional(),
  from_link_state: linkState.optional(),
  to_link_state: linkState.optional(),
  derived_to: z.string().optional(),
  before: z.record(z.string(), attrOrNull).optional(),
  after: z.record(z.string(), attrOrNull).optional(),
});

const notification = lo({
  id: str,
  at: str,
  topic: z.enum(NOTIFICATION_TOPICS),
  audience: str,
  graph_id: str,
  submission_id: str,
  message: str,
});

export const principalView = lo({
  id: str,
  kind: z.enum(PRINCIPAL_KINDS),
  team: str,
  display_name: z.string().optional(),
  roles: z.array(z.enum(ROLES)),
  evidence_families: z.array(evidenceFamily),
  write: lo({ graphs: strs, anchors: strs }),
  acts_for: strs,
});

const ontologySummary = lo({
  name: str,
  version: str,
  ref: str,
  status: z.enum(["published", "deprecated"]),
  description: str,
  audience: z.array(audience),
  node_types: z.array(lo({ name: str, description: str, natural_key: lo({ template: str, example: str }) })),
  link_types: z.array(lo({ name: str, class: relationClass, description: str })),
});

const neighbourLink = lo({ link: elementView, other_end: endpointView, direction: z.enum(["in", "out"]) });

const existingElement = lo({
  id: str,
  graph_id: str,
  type: str,
  natural_key: str,
  label: str,
  aliases: strs.optional(),
  status,
});

const pendingElementRef = lo({
  id: str,
  kind: z.enum(["node", "link"]),
  graph_id: str,
  type: str,
  natural_key: str,
  label: str,
  status,
});

const pendingDecision = lo({
  id: str,
  nature: pendingNature,
  audience: z.array(audience).min(1).max(2),
  triage: pendingTriage,
  resolve: lo({
    skill: z.literal("kanopai-write"),
    arguments: lo({
      operation: z.enum(["list_gaps", "find_elements"]),
      arguments: z.record(z.string(), z.unknown()),
      cursor: nstr,
      family: lo({
        key: str,
        label: str,
        ontology: str,
        status: status.nullable(),
        gap_reason: gapReason.nullable(),
        kind: z.enum(["node", "link", "both"]),
      }),
      triage: z.literal("agent_resolvable"),
      natural_key: z.string().optional(),
    }),
  }).nullable(),
  triage_text: nstr.optional(),
  score: lo({
    total: num,
    direct_dependants: num,
    chain_dependants: num,
    path_bonus: num,
    truncated: bool,
    explanation: str,
  }),
  element: pendingElementRef.nullable(),
  concerns: pendingElementRef.nullable(),
  lot: lo({
    graph_id: str,
    kind: z.enum(["node", "link", "both"]),
    type: nstr,
    status: status.nullable(),
    gap_reason: gapReason.nullable(),
    state: nstr,
    count: num,
    judged: lo({ unresolvable: num, resolved: num }).optional(),
    samples: z.array(pendingElementRef),
    unfold: lo({
      operation: z.enum(["list_gaps", "find_elements"]),
      arguments: z.record(z.string(), z.unknown()),
      cursor: nstr,
    }),
  }).nullable(),
  submission: lo({
    id: str,
    graph_id: str,
    title: str,
    author: str,
    on_behalf_of: nstr,
    review_reasons: z.array(reviewReason),
    created_at: str,
    item_count: num,
  }).nullable(),
  proposal: lo({
    state: str,
    awaiting: z.enum(["instruction", "decision"]),
    title: str,
    proposed_name: str,
  }).nullable(),
  verdict: lo({ verdict: agentVerdict, note: nstr, at: str, by: str }).nullable().optional(),
  reason: str,
  suggested_action: str,
});

const viewElementRef = lo({
  id: str,
  kind: z.enum(["node", "link"]),
  graph_id: str,
  type: str,
  natural_key: str,
  label: str,
  status: status.nullable(),
  source_id: nstr,
  target_id: nstr,
});

const viewSummary = lo({
  id: str,
  natural_key: str,
  name: str,
  presentation: z.enum(VIEW_PRESENTATIONS),
  scope: str,
  parameters: z.array(lo({ name: str, type: z.enum(VIEW_PARAMETER_TYPES), optional: bool })),
});

const contractDescription = lo({
  meta_ontology_version: num,
  relation_classes: z.array(lo({ name: relationClass, neo4j_type: str, definition: str })),
  evidence_families: z.array(lo({ name: evidenceFamily, cap: confidence, verified_by: str })),
  confidence_levels: z.array(confidence),
  statuses: z.array(lo({ name: status, when: str })),
  link_states: z.array(lo({ name: linkState, when: str })),
  link_state_causes: z.array(z.enum(LINK_STATE_CAUSES)),
  explanation_cases: z.array(z.enum(EXPLANATION_CASES)),
  retired_causes: z.array(z.enum(RETIRED_CAUSES)),
  gap_reasons: z.array(gapReason),
  anchor_types: z.array(anchorType),
  completeness_kinds: z.array(lo({ kind: z.enum(COMPLETENESS_KINDS), parameters: strs, meaning: str })),
  write_contract: z.array(lo({ question: str, answered_by: strs })),
  pending_natures: z.array(lo({ name: pendingNature, meaning: str })),
  pending_triages: z.array(lo({ name: pendingTriage, meaning: str })),
  limits: countMap,
  errors: z.array(lo({ code: z.enum(ERROR_CODES), hint: str })),
  conventions: z.record(z.string(), z.string()),
  read_layer: lo({ bolt_url: str, user: str, documentation: str, read_only: str }),
});

export const OUTPUTS = {
  describe_contract: contractDescription,
  whoami: lo({ principal: principalView }),
  get_catalog: lo({
    ontologies: z.array(ontologySummary),
    relation_classes: z.array(relationClass),
    evidence_families: z.array(evidenceFamily),
    anchor_types: z.array(anchorType),
    statuses: z.array(status),
    confidence_levels: z.array(confidence),
    audiences: z.array(audience),
  }),
  get_ontology: lo({
    ref: str,
    sha256: str,
    status: z.enum(["published", "deprecated"]),
    audience: z.array(audience),
    document: z.unknown().optional(),
    yaml: z.string().optional(),
  }),
  list_graphs: lo({ ...page(graphView), ...readMeta }),
  get_graph: lo({ ...graphViewShape, recent_submissions: z.array(submissionSummary), ...readMeta }),
  find_anchors: lo({ ...page(elementView), ...readMeta }),
  anchor_neighbourhood: lo({
    anchor: elementView,
    graphs_in_scope: z.array(graphView),
    anchored: z.array(lo({ graph_id: str, type: str, count: num })),
    links: lo(page(neighbourLink)),
    ...readMeta,
  }),
  traverse: lo({
    start: elementView,
    nodes: z.array(elementView),
    links: z.array(elementView),
    frontier: z.array(lo({ graph_id: str, links: num })),
    hops: z.array(lo({ hop: num, nodes: num, links: num, frontier_links: num })),
    truncated: bool,
    ...readMeta,
  }),
  find_elements: lo({ ...page(elementView), ...readMeta }),
  get_element: lo({
    ...elementViewShape,
    links_summary: z
      .array(lo({ class: relationClass, direction: z.enum(["in", "out"]), graph_id: str, count: num }))
      .optional(),
    ...readMeta,
  }),
  get_evidence: lo({
    element_id: str,
    locator: attributes,
    supports: z.array(evidenceView),
    contradicts: z.array(evidenceView),
    overruled: z.array(evidenceView),
    last_reaffirmed: lo({
      submission_id: str,
      at: str,
      tool: nstr,
      tool_version: nstr,
      evidence_ids: strs,
    }).nullable(),
    verdict: lo({ verdict: agentVerdict, note: nstr, at: str, by: str }).optional(),
    next_cursor: nstr,
    ...readMeta,
  }),
  get_history: lo({ ...page(historyEntry), ...readMeta }),
  list_gaps: lo({
    items: lo(page(elementView)),
    counts: lo({ by_status: countMap, by_gap_reason: countMap }),
    ...readMeta,
  }),
  list_pending_decisions: lo({
    ...page(pendingDecision),
    counts: lo({ total: num, by_nature: countMap, by_audience: countMap, by_triage: countMap }),
    groups: z.array(lo({ triage: pendingTriage, count: num, text: str })).optional(),
    truncated: bool.optional(),
    contained_left_out: num.optional(),
    ...readMeta,
  }),
  run_view: lo({
    view: viewSummary,
    columns: strs,
    rows: z.array(z.array(z.unknown())),
    elements: lo({ nodes: z.array(viewElementRef), links: z.array(viewElementRef) }).optional(),
    process_ids: strs.optional(),
    truncated: bool,
    next_cursor: nstr,
    elapsed_ms: num,
    ...readMeta,
  }),
  get_completeness: lo({ graph_id: str, results: z.array(completenessResult), ...readMeta }),
  search_existing: lo({ ...page(existingElement), ...readMeta }),
  list_submissions: lo(page(submissionSummary)),
  get_submission: lo({ ...submissionSummaryShape, diff: graphDiff.nullable() }),
  get_submission_diff: lo(page(lo({}))),
  list_notifications: lo(page(notification)),
  validate_delta: lo({
    valid: bool,
    errors: z.array(validationError),
    warnings: z.array(validationWarning),
    unknown_anchors: strs,
    endpoint_resolution: z.array(lo({ index: num, source_id: nstr, target_id: nstr, exists: bool })),
    evidence_resolution: z.array(
      lo({ index: num, declared: evidenceFamily, effective: evidenceFamily, resolution: resolution }),
    ),
  }),
  submit: lo({ ...submissionSummaryShape, diff: graphDiff.nullable() }),
  submission_open: lo({
    submission_id: str,
    limits: lo({ append_items: num, append_bytes: num, submission_items: num }),
  }),
  submission_append: lo({
    seq: num,
    accepted: num,
    total_items: num,
    errors: z.array(validationError),
    error_count: num,
    warnings: z.array(validationWarning),
    warning_count: num,
  }),
  submission_close: submissionSummary,
  withdraw_submission: submissionSummary,
  review_submission: submissionSummary,
  propose: lo({ proposal_id: str, proposal_key: str, submission_id: str, draft_issues: strs }),
  record_proposal_instruction: lo({ instruction_id: str, submission_id: str }),
  decide_proposal: lo({ decision_id: str, submission_id: str, next_step: str }),
} as const;

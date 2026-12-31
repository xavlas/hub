// Shared contract types of KanopAI: the delta format, the views returned by the MCP, and the input and output of
// every MCP tool. Written by the scaffold verbatim from docs/DESIGN.md section 11.1 and frozen.
import type {
  AgentVerdict,
  AnchorType,
  Audience,
  CompletenessKind,
  Confidence,
  DiffSection,
  ErrorCode,
  EventKind,
  EvidenceFamily,
  ExplanationCase,
  GapReason,
  LevelBasis,
  LinkState,
  LinkStateCause,
  NotificationTopic,
  PendingNature,
  PendingTriage,
  PrincipalKind,
  RealizationBasis,
  RelationClass,
  RetiredCause,
  ReviewReason,
  Role,
  Status,
  SubmissionStatus,
  VerdictFilter,
  ViewParameterType,
  ViewPresentation,
} from "./vocabulary.ts";

// ---------------------------------------------------------------------------------------------------------------
// Values and references

/** Attribute values: scalars or homogeneous lists of scalars (Neo4j cannot store maps). */
export type AttrValue = string | number | boolean | string[] | number[];

/**
 * Reference to an element.
 * {key}: an element of the submission's graph (or of the graph given); a link by key also needs link_type.
 * {anchor}: the anchor node with this id ("application:pilot"). {id}: a kernel id (not portable across instances).
 */
export type Ref = { key: string; graph?: string; link_type?: string } | { anchor: string } | { id: string };

// ---------------------------------------------------------------------------------------------------------------
// Delta format (section 5.1)

export type EvidenceTarget = { element: Ref } | { uri: string; section?: string };

export interface EvidenceSpec {
  family: EvidenceFamily;
  polarity?: "supports" | "contradicts";
  target: EvidenceTarget;
  citation?: string;
  note?: string;
  /** Evidence ids overruled by this evidence; honoured only when its effective family is human. */
  overrules?: string[];
  /**
   * Imported evidence: the principal that deposited it on the source instance (section 9). Accepted only from a
   * principal with role importer and header.imported_from; not part of the evidence id.
   */
  deposited_by?: { principal: string; team: string };
  /**
   * The verdict of a second agentic pass (TRIAGE-MAPS-BRIEF decision 3): only on an add_evidence of family inference
   * by a tool principal. The element keeps the newest one until it changes or a later supporting evidence arrives.
   */
  verdict?: AgentVerdict;
  /** Why: what was searched and why nothing settles it (unresolvable), or what settled it (resolved). */
  verdict_note?: string;
}

/** Inline evidence, or a reference to an entry of header.evidence_catalog. */
export type EvidenceInput = EvidenceSpec | { ref: string };

export interface GapDeclaration {
  reason: GapReason;
  detail?: string;
}

/** Original origin of an imported item (section 9); accepted only from principals with role importer. */
export interface ImportedOrigin {
  principal: string;
  principal_kind: PrincipalKind;
  team: string;
  person?: string;
  tool?: string;
  tool_version?: string;
  submission_id: string;
  at: string;
  instance: string;
}

export interface UpsertNodeItem {
  op: "upsert_node";
  key: string;
  type: string;
  label?: string;
  anchor_ref?: string;
  attributes?: Record<string, AttrValue>;
  gap?: GapDeclaration;
  /** Natural keys this node had before a rename declared by the producer (section 4.7). */
  previous_keys?: string[];
  evidence: EvidenceInput[];
  origin?: ImportedOrigin;
}

export interface UpsertLinkItem {
  op: "upsert_link";
  /** Default: `<type>(<canon(source)>-><canon(target)>)` (section 5.1). */
  key?: string;
  type: string;
  source: Ref;
  target: Ref;
  attributes?: Record<string, AttrValue>;
  gap?: GapDeclaration;
  evidence: EvidenceInput[];
  origin?: ImportedOrigin;
}

export interface RemoveItem {
  op: "remove";
  ref: Ref;
  reason?: string;
}

export interface AddEvidenceItem {
  op: "add_evidence";
  ref: Ref;
  evidence: EvidenceInput[];
}

export type DeltaItem = UpsertNodeItem | UpsertLinkItem | RemoveItem | AddEvidenceItem;

export interface Perimeter {
  covers: string;
  excludes?: string[];
  depth?: string;
  coverage: "complete" | "partial";
}

export interface SubmissionHeader {
  graph: string;
  /** "<ontology>@<version>", e.g. "technical@1.0.0". */
  ontology: string;
  title: string;
  /** Anchor ids; required when the graph does not exist yet. */
  scope?: string[];
  perimeter?: Perimeter;
  /** Absent: pure delta. "graph": everything of the graph. List: everything of the graph under these anchors. */
  replace_scope?: "graph" | string[];
  /** With replace_scope only: the replace never retires an active element another principal posted (a contribution). */
  keep_contributions?: boolean;
  on_behalf_of?: { person?: string; team?: string };
  tool?: { name: string; version: string; run_id?: string };
  /** Shared evidence; every target must be a {uri}. */
  evidence_catalog?: Record<string, EvidenceSpec>;
  expected_base_version?: number;
  /** Imports only; owner is the owner the graph has on the source instance, honoured when the import creates the graph. */
  imported_from?: { instance: string; exported_at: string; owner?: string };
}

// ---------------------------------------------------------------------------------------------------------------
// Validation, diff, impacts (sections 3.1, 5.4 to 5.6)

export interface ValidationError {
  seq: number | null;
  index: number | null;
  key: string | null;
  code: string;
  path: string;
  message: string;
  hint: string;
}

export interface ValidationWarning {
  seq: number | null;
  index: number | null;
  key: string | null;
  code: "possible_typo" | "atypical_endpoint" | "probable_duplicate" | "ignored";
  path: string;
  message: string;
  hint: string;
}

export interface Counts {
  created: number;
  updated: number;
  unchanged: number;
  reaffirmed: number;
  revived: number;
  retired: number;
}

export interface Impact {
  link_id: string;
  link_graph_id: string;
  link_type: string;
  class: RelationClass;
  endpoint: "source" | "target";
  from_state: LinkState;
  to_state: LinkState;
  cause: LinkStateCause;
  endpoint_id: string;
  endpoint_key: string;
  derived_to: string | null;
  dependent_ids: string[];
}

export interface ProbableDuplicate {
  key: string;
  type: string;
  label: string;
  existing_id: string;
  existing_graph_id: string;
  existing_key: string;
  existing_label: string;
}

export interface AtypicalEndpoint {
  link_type: string;
  shape: string;
  count: number;
  sample_keys: string[];
}

export interface StatusTransitionRow {
  element_id: string;
  graph_id: string;
  natural_key: string;
  from: Status | null;
  to: Status;
  elsewhere: boolean;
}

export interface RetiredRow {
  element_id: string;
  kind: "node" | "link";
  natural_key: string;
  type: string;
  origin_principal: string;
}

export interface CompletenessResult {
  constraint: string;
  kind: CompletenessKind;
  description: string;
  violations: number;
  violations_before: number | null;
  sample: string[];
}

export interface GraphDiff {
  submission_id: string;
  graph_id: string;
  graph_created: boolean;
  ontology: string;
  ontology_version_change: boolean;
  replace_scope: "graph" | string[] | null;
  graph_version_before: number;
  graph_version_after: number;
  instructed_at_seq: number;
  totals: { items: number; nodes: Counts; links: Counts; evidence: { created: number; reresolved: number } };
  by_type: Record<string, Partial<Counts>>;
  by_class: Partial<Record<RelationClass, Partial<Counts>>>;
  /** Key "@scope" for elements anchored only by the graph scope. */
  by_anchor: Record<string, Partial<Counts>>;
  status_transitions: { this_graph: Record<string, number>; elsewhere: Record<string, number> };
  introduced: Partial<Record<Status, number>>;
  resolved: Partial<Record<Status, number>>;
  gaps_by_reason: Partial<Record<GapReason, number>>;
  link_states_elsewhere: { examined: number; intact: number; derived: number; orphaned: number };
  breaks_elsewhere: {
    total: number;
    by_graph: Record<string, { owner: string; derived: number; orphaned: number; evidence_unresolved: number }>;
    sample: Impact[];
  };
  /** Links of other graphs newly derived only because the body of their code changed: "to review", not breaks. */
  to_review_elsewhere: { total: number; by_graph: Record<string, { owner: string; links: number }> };
  removes_other_contributors: number;
  /** Under keep_contributions: active elements of other principals the replace kept instead of retiring them. */
  kept_contributions: number;
  unknown_anchors: string[];
  probable_duplicates: { count: number; sample: ProbableDuplicate[] };
  atypical_endpoints: { count: number; by_link_type: Record<string, Record<string, number>> };
  completeness: CompletenessResult[];
  validation: { errors: number; warnings: number; sample: ValidationError[] };
  review: { required: boolean; reasons: ReviewReason[] };
}

// ---------------------------------------------------------------------------------------------------------------
// Views (section 6.3)

export interface Explanation {
  /**
   * The strongest supporting family, or "realized" when an implements link from the code lifts the level and at least
   * one realising link is asserted or better, "realized_unverified" when every realising link is at hypothesis.
   */
  level_basis: LevelBasis | null;
  /** With level_basis realized or realized_unverified: the realising element, "<graph>::<natural key>". */
  realized_by?: string;
  /** With realized_by: the best level among the realising links (hypothesis means realized_unverified). */
  realized_link_level?: Confidence;
  caps: Array<"contrary" | "fragile" | "partial_coverage">;
  /**
   * The case of the status table that applies (the key of the sentences below). With `reason` (a declared gap) and
   * `realized_by`, it is what status_rule and next_step are rendered from, in the hub's language (KANOPAI_LANGUAGE).
   * Optional in this type only so that the fixtures built before it still compile; the server always sets it.
   */
  case?: ExplanationCase;
  /** With case declared_gap: the gap reason the sentences name. */
  reason?: GapReason;
  status_rule: string;
  next_step: string | null;
}

/** The newest verdict of a second agentic pass on an element (TRIAGE-MAPS-BRIEF decision 3). */
export interface ElementVerdict {
  verdict: AgentVerdict;
  note: string | null;
  at: string;
  by: string;
}

/** The human arbitration that settles an element (DESIGN.md 4.6, VISION 5.3); the human evidence is evidence_id. */
export interface Arbitration {
  evidence_id: string;
  polarity: "supports" | "contradicts";
  by: string;
  at: string;
}

export interface Origin {
  submission_id: string;
  principal: string;
  team: string;
  person: string | null;
  tool: string | null;
  tool_version: string | null;
  graph_version: number;
  at: string;
  imported_from: string | null;
}

export interface EndpointView {
  id: string;
  graph_id: string;
  type: string;
  natural_key: string;
  label: string;
  retired: boolean;
}

export interface ElementView {
  id: string;
  kind: "node" | "link";
  graph_id: string;
  ontology: string;
  type: string;
  class?: RelationClass;
  natural_key: string;
  label: string;
  status: Status;
  confidence: Confidence;
  explanation: Explanation;
  /** Present when a human arbitration settles the element (status refuted when its polarity is contradicts). */
  arbitration?: Arbitration;
  link_state?: LinkState;
  source_state?: LinkState;
  target_state?: LinkState;
  derived_to?: { source?: string; target?: string };
  /** Links: why each end that is not intact is so (code_changed: its code's body changed, "to review"). */
  state_causes?: { source?: LinkStateCause; target?: LinkStateCause };
  /** Links not intact: the submission, and the replaced graph's version after it, since which they are so. */
  state_since?: { submission_id: string; graph_version: number };
  /** Retired elements (KERNEL-FRESHNESS point 3): why; absent on tombstones written before it existed. */
  retired_cause?: RetiredCause;
  anchor_ref?: string;
  source?: EndpointView;
  target?: EndpointView;
  gap?: GapDeclaration;
  attributes: Record<string, AttrValue>;
  evidence_count: number;
  origin: Origin;
  updated_at: string;
  retired: boolean;
  /** The element's current verdict of a second agentic pass, when it has one (R1: a run starts on elements without). */
  verdict?: ElementVerdict;
}

export interface EvidenceView {
  id: string;
  family: EvidenceFamily;
  declared_family: EvidenceFamily;
  polarity: "supports" | "contradicts";
  resolution: "resolved" | "unresolved" | "not_applicable";
  target: EvidenceTarget;
  target_element_id: string | null;
  citation: string | null;
  note: string | null;
  overrules: string[];
  overruled_by: string | null;
  shared: boolean;
  origin: { submission_id: string; principal: string; team: string; at: string };
  /** Present on the evidence that carried a verdict of a second agentic pass. */
  verdict?: AgentVerdict;
  verdict_note?: string | null;
}

export interface EvidenceResult {
  element_id: string;
  /** The element's own locator attributes (ontology `locator`), e.g. file_path, start_line, end_line. */
  locator: Record<string, AttrValue>;
  supports: EvidenceView[];
  contradicts: EvidenceView[];
  overruled: EvidenceView[];
  last_reaffirmed: {
    submission_id: string;
    at: string;
    tool: string | null;
    tool_version: string | null;
    evidence_ids: string[];
  } | null;
  /** The element's current verdict of a second agentic pass, when it has one. */
  verdict?: ElementVerdict;
  next_cursor: string | null;
}

export interface HistoryEntry {
  at: string;
  kind: "created" | EventKind;
  submission_id: string;
  principal: string;
  reason: string;
  from_status?: Status;
  to_status?: Status;
  from_confidence?: Confidence;
  to_confidence?: Confidence;
  from_link_state?: LinkState;
  to_link_state?: LinkState;
  derived_to?: string;
  before?: Record<string, AttrValue | null>;
  after?: Record<string, AttrValue | null>;
}

export interface GraphCounts {
  nodes: number;
  links: number;
  by_status: Partial<Record<Status, number>>;
  by_type: Record<string, number>;
  by_class: Partial<Record<RelationClass, number>>;
  by_gap_reason: Partial<Record<GapReason, number>>;
  /**
   * The elements counted above whose current verdict is unresolvable (TRIAGE-MAPS-BRIEF decision 3), by status and by
   * gap reason, so that the queue's lots leave them out. Absent when there is none, and on counts written before it.
   */
  unresolvable?: JudgedCounts;
  /**
   * The same for the elements whose current verdict is resolved (FRONTEND-ROUND4-BRIEF decision 3c, R2): a lot counts
   * neither kind, so that its count and its listing with the verdict filter agree.
   */
  resolved?: JudgedCounts;
}

/** The elements of a graph that carry one kind of verdict, by status and by gap reason. */
export interface JudgedCounts {
  total: number;
  by_status: Partial<Record<Status, number>>;
  by_gap_reason: Partial<Record<GapReason, number>>;
}

export interface GraphView {
  id: string;
  ontology: string;
  ontology_version: string;
  owner: string;
  contributors: string[];
  scope: string[];
  /** declared_by: the principal whose submission declared it, absent on a graph from before it was recorded. */
  perimeter: (Perimeter & { declared_by?: string }) | null;
  version: number;
  version_at: string;
  state: "active" | "applying";
  counts: GraphCounts;
  last_replace: { submission_id: string; at: string } | null;
}

export interface Page<T> {
  items: T[];
  next_cursor: string | null;
}

export interface SubmissionSummary {
  id: string;
  graph_id: string;
  status: SubmissionStatus;
  title: string;
  principal: string;
  team: string;
  on_behalf_of: { person?: string; team?: string } | null;
  tool: { name: string; version: string; run_id?: string } | null;
  created_at: string;
  closed_at: string | null;
  instructed_at: string | null;
  applied_at: string | null;
  item_count: number;
  error_count: number;
  warning_count: number;
  review: {
    required: boolean | null;
    reasons: ReviewReason[];
    mode: "auto" | "human" | "delegated_go" | null;
    decided_by: string | null;
    decided_at: string | null;
    comment: string | null;
  };
  diff_hash: string | null;
  graph_version_after: number | null;
  reinstructed_count: number;
  queue_position: number | null;
  failure: string | null;
}

export interface Notification {
  id: string;
  at: string;
  topic: NotificationTopic;
  /** A principal id, a team id, or "role:<role>" for graphs owned by a role (section 2.2). */
  audience: string;
  graph_id: string;
  submission_id: string;
  /** The `reason` property of the notification event (section 2.2). */
  message: string;
}

export interface Principal {
  id: string;
  kind: PrincipalKind;
  team: string;
  display_name?: string;
  roles: Role[];
  evidence_families: EvidenceFamily[];
  write: { graphs: string[]; anchors: string[] };
  acts_for: string[];
}

export type PrincipalView = Principal;

export interface ToolError {
  code: ErrorCode;
  message: string;
  hint: string;
  details?: unknown;
}

/** Every read result carries the graphs it touched that are being applied (section 5.8). */
export interface ReadMeta {
  applying_graphs: string[];
}

export interface OntologySummary {
  name: string;
  version: string;
  ref: string;
  status: "published" | "deprecated";
  description: string;
  /** The ontology's `audience` key, else the server's default table, else [] (FOUNDATIONS-BRIEF 1.ter). */
  audience: Audience[];
  node_types: { name: string; description: string; natural_key: { template: string; example: string } }[];
  link_types: { name: string; class: RelationClass; description: string }[];
}

export interface NeighbourLink {
  link: ElementView;
  other_end: EndpointView;
  direction: "in" | "out";
}

export interface ExistingElement {
  id: string;
  graph_id: string;
  type: string;
  natural_key: string;
  label: string;
  aliases?: string[];
  status: Status;
}

export interface ValidationReport {
  valid: boolean;
  errors: ValidationError[];
  warnings: ValidationWarning[];
  unknown_anchors: string[];
  endpoint_resolution: { index: number; source_id: string | null; target_id: string | null; exists: boolean }[];
  evidence_resolution: {
    index: number;
    declared: EvidenceFamily;
    effective: EvidenceFamily;
    resolution: "resolved" | "unresolved" | "not_applicable";
  }[];
}

export interface AppendResult {
  seq: number;
  accepted: number;
  total_items: number;
  errors: ValidationError[];
  error_count: number;
  warnings: ValidationWarning[];
  warning_count: number;
}

// ---------------------------------------------------------------------------------------------------------------
// Pending decisions (list_pending_decisions, FOUNDATIONS-BRIEF F2)

/** An element named by a queue item: enough to show it and to call get_element with {id}. */
export interface PendingElementRef {
  id: string;
  kind: "node" | "link";
  graph_id: string;
  type: string;
  natural_key: string;
  label: string;
  status: Status;
}

/**
 * Unblock score: a bounded structural count, not a prediction. total = direct_dependants + chain_dependants +
 * path_bonus for an element; for a lot, total is the number of elements of the lot.
 */
export interface PendingScore {
  total: number;
  direct_dependants: number;
  chain_dependants: number;
  path_bonus: number;
  /** The score read hit its link budget: the counts are lower bounds. */
  truncated: boolean;
  explanation: string;
}

/** Elements counted from the graph counters, shown by samples and unfolded by the operation named in unfold. */
export interface PendingLot {
  graph_id: string;
  kind: "node" | "link" | "both";
  /** A node type when the lot is one type (workshop questions and notes); null for lots built from the counters. */
  type: string | null;
  status: Status | null;
  gap_reason: GapReason | null;
  /** The workshop state the lot is filtered on (question to_do or expert_to_find, note open). */
  state: string | null;
  count: number;
  /**
   * The elements of the lot that carry a verdict of a second agentic pass, which `count` leaves out (R2): the lot's
   * listing without the verdict filter reads count + unresolvable + resolved. Absent on workshop lots.
   */
  judged?: { unresolvable: number; resolved: number };
  samples: PendingElementRef[];
  /** Call operation with arguments and cursor to read the elements after the samples. */
  unfold: { operation: "list_gaps" | "find_elements"; arguments: Record<string, unknown>; cursor: string | null };
}

export interface PendingSubmission {
  id: string;
  graph_id: string;
  title: string;
  author: string;
  on_behalf_of: string | null;
  review_reasons: ReviewReason[];
  created_at: string;
  item_count: number;
}

export interface PendingProposal {
  state: string;
  awaiting: "instruction" | "decision";
  title: string;
  proposed_name: string;
}

/**
 * The family of a lot or class of elements of the second pass (docs/ux-review/2026-10-22-results-and-reliability.md,
 * section 3): the lots that share an ontology, a status, a gap reason and a kind, across the graphs of the perimeter.
 * A batch run samples one lot of each family. `key` is "<ontology>:<status>:<gap reason or ->:<kind>" (no slash, so
 * that a run_id "<batch>/<key>/<graph>" splits on its first two slashes); `label` is in the language of the server.
 */
export interface PendingFamily {
  key: string;
  label: string;
  ontology: string;
  status: Status | null;
  gap_reason: GapReason | null;
  kind: "node" | "link" | "both";
}

/**
 * What the second agentic pass is given for an agent_resolvable item: the skill and, in `arguments`, the lot's unfold
 * verbatim (operation, its arguments, and a null cursor: a run starts at the first element, or at the first one without
 * a verdict once it adds verdict: "none") plus the family and the triage, so that a prompt needs no translation. For an
 * element that is not in a lot, the unfold is the class of elements it belongs to (its graph, status and kind); a
 * realisation to verify also names the element (natural_key).
 */
export interface PendingResolve {
  skill: "kanopai-write";
  arguments: {
    operation: "list_gaps" | "find_elements";
    arguments: Record<string, unknown>;
    cursor: string | null;
    family: PendingFamily;
    triage: "agent_resolvable";
    /**
     * @deprecated never set since DECISIONS 25.7: the realisations to verify of a graph are one class unfolded by
     * find_elements with level_basis, and every item of the class carries the same arguments. Kept optional so that the
     * payloads recorded from an earlier hub still type-check.
     */
    natural_key?: string;
  };
}

/** A triage class of the queue with its count and its sentence (list_pending_decisions groups). */
export interface PendingTriageGroup {
  triage: PendingTriage;
  count: number;
  text: string;
}

export interface PendingDecision {
  /** Stable: the element, submission or proposal id, or "lot:<graph>:<nature>:<status|reason|state>[:<kind>]". */
  id: string;
  nature: PendingNature;
  /** One or two audiences. */
  audience: Audience[];
  /**
   * What is worth an agent, a person, or nothing (PENDING_TRIAGES). The server always sets it (the output schema requires
   * it); optional in this type only so that the fixtures built before the triage still compile (make it required once
   * the frontend fixtures carry it).
   */
  triage?: PendingTriage;
  /** Only on agent_resolvable items: the second pass to run on them (null elsewhere; same remark as triage). */
  resolve?: PendingResolve | null;
  score: PendingScore;
  /** The element to decide on (per-element items; the question or note node for workshop items). */
  element: PendingElementRef | null;
  /** For a workshop question or note: the element of another graph it is about, when it resolves. */
  concerns: PendingElementRef | null;
  lot: PendingLot | null;
  submission: PendingSubmission | null;
  proposal: PendingProposal | null;
  /** Why the item is there, in the server's language (the triage sentence is apart, in triage_text). */
  reason: string;
  suggested_action: string;
  /**
   * The triage's sentence for this item, in the server's language (DECISIONS 25.7): what the class means for it, and for
   * reader_to_improve the reading rule the reader lacks; null on a human item, whose reason and action say it all. Shown
   * once per group; no longer appended to the reason. Optional only so that earlier payloads type-check.
   */
  triage_text?: string | null;
  /**
   * Per-element items: the element's verdict of a second agentic pass, or null. A question, a governance decision or a
   * human item stays listed whatever its verdict, so the verdict is shown with it (FRONTEND-ROUND4-BRIEF decision 1a).
   */
  verdict?: ElementVerdict | null;
}

// ---------------------------------------------------------------------------------------------------------------
// Stored views (run_view, FOUNDATIONS-BRIEF F3)

/** A node or a link a view returned, enough to show it and to call get_element with {id}. */
export interface ViewElementRef {
  id: string;
  kind: "node" | "link";
  graph_id: string;
  /** Node type, or link type for a link. */
  type: string;
  natural_key: string;
  label: string;
  status: Status | null;
  /** Links only: kernel ids of the endpoints (null when they could not be read). */
  source_id: string | null;
  target_id: string | null;
}

/** A cell of a view row: a JSON scalar, a list, a map, or an element reference (a path is a list of references). */
export type ViewCell = null | boolean | number | string | ViewCell[] | ViewElementRef | { [key: string]: ViewCell };

export interface ViewParameter {
  name: string;
  type: ViewParameterType;
  optional: boolean;
}

/** The part of a view that runs, as its submission would carry it. */
export interface ViewDraft {
  cypher: string;
  /** "name:type" or "name:type?", as in the stored view. */
  parameters?: string[];
  /** table when absent. */
  presentation?: ViewPresentation;
}

export interface ViewSummary {
  id: string;
  natural_key: string;
  name: string;
  presentation: ViewPresentation;
  scope: string;
  parameters: ViewParameter[];
}

export interface ContractDescription {
  meta_ontology_version: number;
  relation_classes: { name: RelationClass; neo4j_type: string; definition: string }[];
  evidence_families: { name: EvidenceFamily; cap: Confidence; verified_by: string }[];
  confidence_levels: Confidence[];
  statuses: { name: Status; when: string }[];
  link_states: { name: LinkState; when: string }[];
  /** Why an end of a link is in its state (source_state_cause, target_state_cause). */
  link_state_causes: LinkStateCause[];
  /** The cases of an element's explanation (explanation.case). */
  explanation_cases: ExplanationCase[];
  /** Why a tombstone was retired (retired_cause). */
  retired_causes: RetiredCause[];
  gap_reasons: GapReason[];
  anchor_types: AnchorType[];
  completeness_kinds: { kind: CompletenessKind; parameters: string[]; meaning: string }[];
  write_contract: { question: string; answered_by: string[] }[];
  pending_natures: { name: PendingNature; meaning: string }[];
  pending_triages: { name: PendingTriage; meaning: string }[];
  limits: Record<string, number>;
  errors: { code: ErrorCode; hint: string }[];
  conventions: Record<string, string>;
  read_layer: { bolt_url: string; user: string; documentation: string; read_only: string };
}

export interface Traversal {
  start: ElementView;
  nodes: ElementView[];
  links: ElementView[];
  frontier: { graph_id: string; links: number }[];
  /** One entry per hop run: nodes reached for the first time, links returned, links counted in frontier. */
  hops: { hop: number; nodes: number; links: number; frontier_links: number }[];
  truncated: boolean;
}

// ---------------------------------------------------------------------------------------------------------------
// MCP tools: input and output of each of the 32 tools (sections 6.4, 6.5). Read outputs also carry ReadMeta.

export interface ToolInputs {
  describe_contract: Record<string, never>;
  whoami: Record<string, never>;
  get_catalog: Record<string, never>;
  get_ontology: { name: string; version?: string; format?: "json" | "yaml" };
  list_graphs: { anchor_id?: string; ontology?: string; cursor?: string; limit?: number };
  get_graph: { graph_id: string };
  find_anchors: { anchor_type?: AnchorType; text?: string; cursor?: string; limit?: number };
  anchor_neighbourhood: {
    anchor_id: string;
    classes?: RelationClass[];
    direction?: "in" | "out" | "both";
    graphs?: string[];
    cursor?: string;
    limit?: number;
  };
  traverse: {
    start: Ref;
    classes: RelationClass[];
    direction: "in" | "out" | "both";
    depth: number;
    graphs?: string[];
    include_link_types?: string[];
    exclude_link_types?: string[];
    /** Deprecated alias of include_link_types. */
    link_types?: string[];
    limit?: number;
  };
  find_elements: {
    graph_id: string;
    kind?: "node" | "link";
    type?: string;
    class?: RelationClass;
    status?: Status;
    confidence?: Confidence;
    anchor_ref?: string;
    label_contains?: string;
    natural_key_prefix?: string;
    file_path_prefix?: string;
    attributes?: Record<string, string | number | boolean>;
    /** Elements by their verdict of a second agentic pass: none, unresolvable, resolved or any (the default). */
    verdict?: VerdictFilter;
    /**
     * Nodes only: the nodes a realisation lifts (DECISIONS 25.7), realized (a realising link at asserted or better) or
     * realized_unverified (every realising link at hypothesis). Add status asserted on a large graph to read through the
     * status index.
     */
    level_basis?: RealizationBasis;
    include_retired?: boolean;
    cursor?: string;
    limit?: number;
  };
  get_element: { ref: Ref; include_links_summary?: boolean };
  get_evidence: { ref: Ref; cursor?: string; limit?: number };
  get_history: { ref: Ref; cursor?: string; limit?: number };
  list_gaps: {
    graph_id?: string;
    anchor_id?: string;
    statuses?: Status[];
    gap_reasons?: GapReason[];
    type?: string;
    kind?: "node" | "link" | "both";
    /** Elements by their verdict of a second agentic pass: none, unresolvable, resolved or any (the default). */
    verdict?: VerdictFilter;
    cursor?: string;
    limit?: number;
  };
  list_pending_decisions: {
    graph_id?: string;
    anchor_id?: string;
    natures?: PendingNature[];
    audiences?: Audience[];
    /** Keep only these triage classes; without it out_of_perimeter items are hidden. */
    triage?: PendingTriage[];
    cursor?: string;
    limit?: number;
  };
  run_view: {
    /** Kernel id or natural key ("view:<slug>") of a view of graph views; exactly one of view and draft. */
    view?: string;
    /** A view not submitted yet, run once to see its rows: nothing is stored. */
    draft?: ViewDraft;
    parameters?: Record<string, string | number | boolean>;
    cursor?: string;
    limit?: number;
  };
  get_completeness: { graph_id: string };
  search_existing: {
    anchor_id: string;
    ontology?: string;
    type?: string;
    types?: string[];
    text?: string;
    cursor?: string;
    limit?: number;
  };
  list_submissions: {
    graph_id?: string;
    impacting_graph?: string;
    status?: SubmissionStatus;
    mine?: boolean;
    since?: string;
    cursor?: string;
    limit?: number;
  };
  get_submission: { submission_id: string };
  get_submission_diff: { submission_id: string; section: DiffSection; cursor?: string; limit?: number };
  list_notifications: { since?: string; cursor?: string; limit?: number };
  validate_delta: { header: SubmissionHeader; items: DeltaItem[] };
  submit: { header: SubmissionHeader; items: DeltaItem[] };
  submission_open: { header: SubmissionHeader };
  submission_append: { submission_id: string; seq: number; items: DeltaItem[] };
  submission_close: { submission_id: string };
  withdraw_submission: { submission_id: string };
  review_submission: { submission_id: string; decision: "approve" | "reject"; comment: string; diff_hash?: string };
  propose: {
    title: string;
    why: string;
    missing_today: string;
    proposed_name: string;
    ontology_draft: string;
    anchor_types: AnchorType[];
    interfaces: string;
    producers: string;
    evidence_families: EvidenceFamily[];
    enriches?: string;
    anchors?: string[];
  };
  record_proposal_instruction: {
    proposal: Ref;
    verdict: "new_graph_type" | "enrichment_of_existing" | "duplicate" | "insufficient";
    summary: string;
    enrichment_target?: string;
    suggested_ontology?: string;
    /** The earlier instruction of the same proposal this one replaces; required once the proposal has a current instruction. */
    supersedes?: Ref;
  };
  decide_proposal: {
    proposal: Ref;
    outcome: "approved" | "rejected" | "converted_to_enrichment";
    rationale: string;
    /** `principal` and `principals` together name the principals committed; each must exist and may deposit `evidence_families`. */
    commitment?: {
      producer: string;
      team: string;
      principal?: string;
      principals?: string[];
      evidence_families: EvidenceFamily[];
    };
  };
}

export interface ToolOutputs {
  describe_contract: ContractDescription;
  whoami: { principal: PrincipalView };
  get_catalog: {
    ontologies: OntologySummary[];
    relation_classes: RelationClass[];
    evidence_families: EvidenceFamily[];
    anchor_types: AnchorType[];
    statuses: Status[];
    confidence_levels: Confidence[];
    audiences: Audience[];
  };
  get_ontology: {
    ref: string;
    sha256: string;
    status: "published" | "deprecated";
    audience: Audience[];
    document?: unknown;
    yaml?: string;
  };
  list_graphs: Page<GraphView> & ReadMeta;
  get_graph: GraphView & { recent_submissions: SubmissionSummary[] } & ReadMeta;
  find_anchors: Page<ElementView> & ReadMeta;
  anchor_neighbourhood: {
    anchor: ElementView;
    graphs_in_scope: GraphView[];
    anchored: { graph_id: string; type: string; count: number }[];
    links: Page<NeighbourLink>;
  } & ReadMeta;
  traverse: Traversal & ReadMeta;
  find_elements: Page<ElementView> & ReadMeta;
  get_element: ElementView & {
    links_summary?: { class: RelationClass; direction: "in" | "out"; graph_id: string; count: number }[];
  } & ReadMeta;
  get_evidence: EvidenceResult & ReadMeta;
  get_history: Page<HistoryEntry> & ReadMeta;
  list_gaps: {
    items: Page<ElementView>;
    counts: { by_status: Partial<Record<Status, number>>; by_gap_reason: Partial<Record<GapReason, number>> };
  } & ReadMeta;
  list_pending_decisions: Page<PendingDecision> & {
    counts: {
      total: number;
      by_nature: Partial<Record<PendingNature, number>>;
      by_audience: Partial<Record<Audience, number>>;
      /** The whole queue, out_of_perimeter included although those items are hidden unless the triage filter names them. */
      by_triage?: Partial<Record<PendingTriage, number>>;
    };
    /**
     * One group per triage class of the whole queue, in the order of PENDING_TRIAGES: its count (counts.by_triage) and
     * the class's sentence in the server's language, said once for the group (DECISIONS 25.7). Optional only so that
     * earlier payloads type-check.
     */
    groups?: PendingTriageGroup[];
    /** Only on a platform that holds more applications than CONTAINED_MAX: the queue omits the rest (a lower bound once the link budget is hit). */
    truncated?: boolean;
    contained_left_out?: number;
  } & ReadMeta;
  run_view: {
    view: ViewSummary;
    columns: string[];
    rows: ViewCell[][];
    /** paths and map presentations: the nodes (at most 200) and links the rows hold. */
    elements?: { nodes: ViewElementRef[]; links: ViewElementRef[] };
    /** bpmn presentation: the process ids to draw with the process producer's export. */
    process_ids?: string[];
    /** Rows remain after this page, or elements were cut at 200 nodes. */
    truncated: boolean;
    next_cursor: string | null;
    elapsed_ms: number;
  } & ReadMeta;
  get_completeness: { graph_id: string; results: CompletenessResult[] } & ReadMeta;
  search_existing: Page<ExistingElement> & ReadMeta;
  list_submissions: Page<SubmissionSummary>;
  get_submission: SubmissionSummary & { diff: GraphDiff | null };
  get_submission_diff: Page<
    Impact | ValidationError | ValidationWarning | ProbableDuplicate | AtypicalEndpoint | RetiredRow | StatusTransitionRow
  >;
  list_notifications: Page<Notification>;
  validate_delta: ValidationReport;
  submit: SubmissionSummary & { diff: GraphDiff | null };
  submission_open: {
    submission_id: string;
    limits: { append_items: number; append_bytes: number; submission_items: number };
  };
  submission_append: AppendResult;
  submission_close: SubmissionSummary;
  withdraw_submission: SubmissionSummary;
  review_submission: SubmissionSummary;
  propose: { proposal_id: string; proposal_key: string; submission_id: string; draft_issues: string[] };
  record_proposal_instruction: { instruction_id: string; submission_id: string };
  decide_proposal: { decision_id: string; submission_id: string; next_step: string };
}

export type ToolName = keyof ToolInputs;

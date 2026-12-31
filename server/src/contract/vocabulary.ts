// Shared vocabulary of the KanopAI meta-ontology (VISION chapter 6). Written by the scaffold verbatim from
// docs/DESIGN.md section 11.1 and frozen: a change goes through the orchestrator.

export const RELATION_CLASSES = [
  "contains",
  "precedes",
  "depends_on",
  "implements",
  "concerns",
  "decides",
  "contradicts",
  "same_as",
  "derives_from",
  "denotes",
] as const;
export type RelationClass = (typeof RELATION_CLASSES)[number];

/** Neo4j relationship type of each relation class: the only relationship types in the database. */
export const REL_TYPE = {
  contains: "CONTAINS",
  precedes: "PRECEDES",
  depends_on: "DEPENDS_ON",
  implements: "IMPLEMENTS",
  concerns: "CONCERNS",
  decides: "DECIDES",
  contradicts: "CONTRADICTS",
  same_as: "SAME_AS",
  derives_from: "DERIVES_FROM",
  denotes: "DENOTES",
} as const satisfies Record<RelationClass, string>;
export type RelType = (typeof REL_TYPE)[RelationClass];

export const RELATION_CLASS_DEFINITIONS: Readonly<Record<RelationClass, string>> = {
  contains: "A is composed of B",
  precedes: "A comes before B",
  depends_on: "A does not work without B",
  implements: "A realises B",
  concerns: "A talks about B without changing it",
  decides: "A settles the fate of B",
  contradicts: "A and B cannot both be true",
  same_as: "A and B designate one object",
  derives_from: "A is a version or a transformation of B",
  denotes: "A is a name for B",
};

export const EVIDENCE_FAMILIES = ["code", "configuration", "contract", "document", "human", "inference", "tool"] as const;
export type EvidenceFamily = (typeof EVIDENCE_FAMILIES)[number];

/** Ordered from lowest to highest. */
export const CONFIDENCE_LEVELS = ["hypothesis", "asserted", "confirmed"] as const;
export type Confidence = (typeof CONFIDENCE_LEVELS)[number];

/** VISION 6.3: the level is capped by the strongest effective family present. */
export const FAMILY_CAP = {
  document: "hypothesis",
  inference: "hypothesis",
  code: "asserted",
  configuration: "asserted",
  contract: "asserted",
  tool: "asserted",
  human: "confirmed",
} as const satisfies Record<EvidenceFamily, Confidence>;

/** How each family is verified (VISION 6.2), as served by describe_contract. */
export const FAMILY_VERIFICATION: Readonly<Record<EvidenceFamily, string>> = {
  code: "must resolve to a node whose type resolves code evidence (technical symbols and files, and every type listing code in resolves_evidence) and that is not a missing_source gap; otherwise demoted to inference",
  configuration: "must resolve to a node whose type resolves configuration evidence; otherwise demoted to inference",
  contract: "accepted as declared until an ontology resolves contract evidence; then must resolve",
  document: "accepted as declared until an ontology resolves document evidence; then must resolve",
  human: "allowed only for principals whose evidence_families include human (persons and teams by default)",
  inference: "always accepted",
  tool: "allowed only for principals whose evidence_families include tool (tool principals by default)",
};

/**
 * TRIAGE-MAPS-BRIEF decision 1: a node whose support is document or inference only rises to asserted when an active,
 * non-refuted link of class implements goes to it from an element these families assert (a deterministic reader's
 * element, at asserted or confirmed). Its level basis is then REALIZED_BASIS when at least one such realising link is
 * itself asserted or better, REALIZED_UNVERIFIED_BASIS when every one is at hypothesis (an agent's inference;
 * FRONTEND-ROUND4-BRIEF decision 1b).
 */
export const REALIZING_FAMILIES = ["tool", "code"] as const satisfies readonly EvidenceFamily[];
/** The supporting families a realisation lifts: their cap is hypothesis. */
export const REALIZABLE_FAMILIES = ["document", "inference"] as const satisfies readonly EvidenceFamily[];
export const REALIZED_BASIS = "realized";
export const REALIZED_UNVERIFIED_BASIS = "realized_unverified";
export type LevelBasis = EvidenceFamily | typeof REALIZED_BASIS | typeof REALIZED_UNVERIFIED_BASIS;
/**
 * The level_basis filter of find_elements (DECISIONS 25.7): the nodes a realisation lifts, verified or not. A realised
 * node stores realized_by and realized_link_level; the support families have no such property and are not filtered.
 */
export const REALIZATION_BASES = [REALIZED_BASIS, REALIZED_UNVERIFIED_BASIS] as const;
export type RealizationBasis = (typeof REALIZATION_BASES)[number];

/**
 * The cases of the status table (DESIGN.md 4.4): the explanation names the one that applies, and the read layer renders
 * its sentences in the hub's language (FRONTEND-ROUND4-BRIEF decision 3d).
 */
export const EXPLANATION_CASES = [
  "declared_gap",
  "orphaned_link",
  "refuted",
  "contradiction",
  "contradiction_after_arbitration",
  "derived_link",
  "code_changed_link",
  "fragile_node",
  "lost_confirmation",
  "asserted_partial",
  "realized",
  "realized_unverified",
  "asserted",
  "confirmed",
  "hypothesis",
] as const;
export type ExplanationCase = (typeof EXPLANATION_CASES)[number];

/**
 * TRIAGE-MAPS-BRIEF decision 3: the verdict of a second agentic pass, carried by an add_evidence of family inference
 * from a tool principal. unresolvable: the agent searched and nothing settles the element without a person;
 * resolved: the agent settled it (and deposits the evidence that settles it).
 */
export const AGENT_VERDICTS = ["unresolvable", "resolved"] as const;
export type AgentVerdict = (typeof AGENT_VERDICTS)[number];

/**
 * The verdict filter of list_gaps and find_elements (FRONTEND-ROUND4-BRIEF decision 3c, R1): none (no verdict: what a
 * run starts on), unresolvable, resolved, or any (the default: judged or not).
 */
export const VERDICT_FILTERS = ["none", ...AGENT_VERDICTS, "any"] as const;
export type VerdictFilter = (typeof VERDICT_FILTERS)[number];

/** In priority order (VISION 6.4). */
export const STATUSES = ["gap", "refuted", "contradiction", "to_confirm", "asserted", "hypothesis"] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_CONDITIONS: Readonly<Record<Status, string>> = {
  gap: "declared gap (unresolved endpoint, missing source, format not read, ...), or link whose endpoint disappeared (orphaned)",
  refuted: "contradicted and settled by a human: a non-overruled human evidence contradicts the claim (usually overruling its supporting evidence) and no non-overruled human evidence supports it; the claim is false for this revision",
  contradiction: "non-overruled contrary evidence, or endpoint of an active non-overruled contradicts link, not settled against the claim by a human arbitration",
  to_confirm: "link in state derived, node relying on a derived or orphaned link of its own graph, or level below confirmed after a confirmation",
  asserted: "level asserted or confirmed, without contradiction or fragile dependency",
  hypothesis: "every other case",
};

/** Ordered from best to worst. */
export const LINK_STATES = ["intact", "derived", "orphaned"] as const;
export type LinkState = (typeof LINK_STATES)[number];

export const LINK_STATE_CONDITIONS: Readonly<Record<LinkState, string>> = {
  intact: "both endpoints exist with the form the link was asserted against",
  derived:
    "an endpoint in another graph changed form, was retired with a likely successor (derived_to), or its code's body changed under the same key (cause code_changed: to review, not a break); never re-pointed",
  orphaned: "an endpoint in another graph was retired without a successor; the link is a gap",
};

export const LINK_STATE_CAUSES = [
  "created",
  "reaffirmed",
  "removed",
  "form_changed",
  "derivation_declared",
  "fallback_key_match",
  "revived",
  "code_changed",
] as const;
export type LinkStateCause = (typeof LINK_STATE_CAUSES)[number];

/**
 * Why an element was retired (property retired_cause, the reason of its retired event): replace_scope the replace did
 * not re-submit it, removed a principal's explicit remove, endpoint_removed it followed an endpoint that was retired.
 */
export const RETIRED_CAUSES = ["replace_scope", "removed", "endpoint_removed"] as const;
export type RetiredCause = (typeof RETIRED_CAUSES)[number];

export const ANCHOR_TYPES = ["application", "repository", "external_system", "project", "workshop", "team"] as const;
export type AnchorType = (typeof ANCHOR_TYPES)[number];

/** Who can unblock an element of an ontology: the `audience` key of its header, or the server's default table. */
export const AUDIENCES = ["business", "technical", "governance"] as const;
export type Audience = (typeof AUDIENCES)[number];

/** Nature of a pending decision of list_pending_decisions (FOUNDATIONS-BRIEF F2), in the order of the queue. */
export const PENDING_NATURES = ["question_to_ask", "material_to_provide", "agent_work", "governance_decision"] as const;
export type PendingNature = (typeof PENDING_NATURES)[number];

export const PENDING_NATURE_MEANINGS: Readonly<Record<PendingNature, string>> = {
  question_to_ask: "a person must answer: a workshop question, a contradiction to arbitrate, an initiative's impact, anchoring point or epic, or what an agent searched and judged unresolvable in a process, functional or initiative graph (its reason is the agent's note); never what an agent can settle (DECISIONS 25.10)",
  material_to_provide: "a source is missing: DDL, code, a document or a sub-process to model, then the producer is replayed",
  agent_work: "an agent can act without a person: raise hypotheses with code evidence (every agent_resolvable item: a process element at hypothesis, a realisation to verify), replay a producer, handle an open workshop note",
  governance_decision: "a submission waiting for review or an ontology proposal waiting for its instruction or decision",
};

/**
 * Triage of a pending item (docs/TRIAGE-MAPS-BRIEF.md decision 2): what is worth an agent, a person, or nothing. The
 * nature follows it for agent_resolvable (DECISIONS 25.10): such an item is agent_work, never a question to ask; what
 * the agent then judges unresolvable comes back as a human question.
 */
export const PENDING_TRIAGES = [
  "human",
  "agent_resolvable",
  "reader_to_improve",
  "reader_to_add",
  "out_of_perimeter",
] as const;
export type PendingTriage = (typeof PENDING_TRIAGES)[number];

export const PENDING_TRIAGE_MEANINGS: Readonly<Record<PendingTriage, string>> = {
  human: "only a person settles it: a question, a contradiction, material to provide, a decision",
  agent_resolvable: "what needs an agent's judgment: the hypotheses of a process, functional or initiative graph and the realisations to verify, always of nature agent_work; an agent can probably settle them by reading the code or the documents again (resolve names the skill and its arguments: one unfold per class, never one per element); a verdict takes them out of the queue, and an element the agent judged unresolvable comes back as a question_to_ask for a person (triage human, audience business, the verdict's note as its reason)",
  reader_to_improve:
    "a deterministic reader of the code wrote these elements on a guess (a hypothesis) or could not resolve them (unresolved_target of a technical or data_access graph), although it reads the source: a reading rule to add to that reader (triage_text names it), which settles the whole lot at once; not a pass of an agent",
  reader_to_add: "the source is there but no reader reads its language or format: a reader to add or extend in a producer",
  out_of_perimeter: "libraries and platform code outside the analysed system: nothing to do; hidden from the queue unless the triage filter names it",
};

/** The skill that plays the second agentic pass on an agent_resolvable item (skills/kanopai-write). */
export const RESOLVE_SKILL = "kanopai-write";
/** The elements a run of the second pass reads at most, per lot (skills/kanopai-write, references/rules-process-workshop.md). */
export const RESOLVE_BUDGET = 50;

/** Presentation of a stored view (view@1.0.0, FOUNDATIONS-BRIEF F3; diagram since view@1.1.0): what run_view returns besides the rows. */
export const VIEW_PRESENTATIONS = ["table", "paths", "map", "diagram", "bpmn"] as const;
export type ViewPresentation = (typeof VIEW_PRESENTATIONS)[number];

/** Types of a stored view's parameters, declared "name:type" (or "name:type?" when optional). */
export const VIEW_PARAMETER_TYPES = ["string", "integer", "boolean", "anchor", "graph"] as const;
export type ViewParameterType = (typeof VIEW_PARAMETER_TYPES)[number];

/** Why run_view refuses a view, in the order the checks run (details.refusal of the error). */
export const VIEW_REFUSALS = [
  "view_not_found",
  "view_retired",
  "views_applying",
  "invalid_declaration",
  "missing_parameter",
  "undeclared_parameter",
  "parameter_type",
  "plan_unavailable",
  "writing_operator",
  "load_csv",
  "procedure_call",
  "partition_scan",
  "timeout",
  "write_refused",
  "memory",
  "draft_right",
  "beyond_read_layer",
] as const;
export type ViewRefusal = (typeof VIEW_REFUSALS)[number];

export const GAP_REASONS = [
  "unresolved_target",
  "external_dependency",
  "missing_source",
  "unsupported_format",
  "parse_failure",
  "ambiguity",
  "unresolved_anchor",
  "below_threshold",
  "other",
] as const;
export type GapReason = (typeof GAP_REASONS)[number];

export const COMPLETENESS_KINDS = [
  "node_has_link_of_class",
  "node_has_anchor_ref",
  "link_target_resolved_or_gap",
  "node_has_attribute",
] as const;
export type CompletenessKind = (typeof COMPLETENESS_KINDS)[number];

export const COMPLETENESS_MEANINGS: Readonly<Record<CompletenessKind, { parameters: readonly string[]; meaning: string }>> = {
  node_has_link_of_class: {
    parameters: ["node_types", "class", "direction"],
    meaning: "every node of these types has at least one active link of this class in this direction",
  },
  node_has_anchor_ref: {
    parameters: ["node_types", "anchor_type"],
    meaning: "every node of these types carries an anchor_ref to an existing anchor of this type",
  },
  link_target_resolved_or_gap: {
    parameters: ["link_types"],
    meaning: "every link of these types targets an active non-gap node, or is itself a declared gap",
  },
  node_has_attribute: {
    parameters: ["node_types", "attribute"],
    meaning: "every node of these types has this attribute set",
  },
};

export const PRINCIPAL_KINDS = ["person", "team", "tool"] as const;
export type PrincipalKind = (typeof PRINCIPAL_KINDS)[number];

export const ROLES = ["steward", "importer"] as const;
export type Role = (typeof ROLES)[number];

/** Evidence families a principal may declare when the principals file does not list them (VISION 6.2). */
export const DEFAULT_FAMILIES_BY_KIND = {
  person: ["code", "configuration", "contract", "document", "human", "inference"],
  team: ["code", "configuration", "contract", "document", "human", "inference"],
  tool: ["tool", "inference"],
} as const satisfies Record<PrincipalKind, readonly EvidenceFamily[]>;

export const SUBMISSION_STATUSES = [
  "open",
  "instructing",
  "invalid",
  "pending_review",
  "approved",
  "applying",
  "applied",
  "rejected",
  "withdrawn",
  "failed",
] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

export const REVIEW_REASONS = [
  "validation_errors",
  "always_review",
  "unknown_anchors",
  "breaks_elsewhere",
  "introduces_contradiction",
  "removes_other_contributors",
  "ontology_version_change",
] as const;
export type ReviewReason = (typeof REVIEW_REASONS)[number];

export const EVENT_KINDS = [
  "updated",
  "status_changed",
  "level_changed",
  "link_state_changed",
  "retired",
  "revived",
  "evidence_added",
  "evidence_reresolved",
  "notification",
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const NOTIFICATION_TOPICS = ["auto_approved", "review_requested", "applied", "rejected", "impacted_by", "reinstructed"] as const;
export type NotificationTopic = (typeof NOTIFICATION_TOPICS)[number];

export const DIFF_SECTIONS = [
  "impacts",
  "validation_errors",
  "warnings",
  "probable_duplicates",
  "atypical_endpoints",
  "retired",
  "status_transitions",
] as const;
export type DiffSection = (typeof DIFF_SECTIONS)[number];

export const ERROR_CODES = [
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "INVALID_ARGUMENT",
  "VALIDATION_FAILED",
  "LIMIT_EXCEEDED",
  "PARTITION_REQUIRED",
  "CONFLICT",
  "STALE_DIFF",
  "INVALID_STATE",
  "UNKNOWN_ANCHORS",
  "INTERNAL",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const DEFAULT_HINTS: Readonly<Record<ErrorCode, string>> = {
  UNAUTHENTICATED: "Send Authorization: Bearer <key> with a key from the principals file.",
  FORBIDDEN: "Call whoami to see your write rights and roles; ask the graph owner or a steward.",
  NOT_FOUND: "Check the id or natural key; find_elements and search_existing list what exists.",
  INVALID_ARGUMENT: "Check the operation's input schema in tools/list and describe_contract.",
  VALIDATION_FAILED: "Fix the listed items; validate_delta checks a batch without creating anything.",
  LIMIT_EXCEEDED: "Split the request: describe_contract lists the limits of every operation.",
  PARTITION_REQUIRED: "Give graph_id or anchor_id: reads never scan the whole hub.",
  CONFLICT: "The state changed since you read it; read it again and retry.",
  STALE_DIFF: "The diff changed since you reviewed it; read get_submission again and review the new diff_hash.",
  INVALID_STATE: "The submission is not in a state that allows this; get_submission shows its status.",
  UNKNOWN_ANCHORS: "Create the missing anchors in graph anchors first, or declare unresolved_anchor gaps.",
  INTERNAL: "Unexpected server error; the server log has the details.",
};

export const LIMITS = {
  appendItems: 5000,
  appendBytes: 8 * 1024 * 1024,
  httpBodyBytes: 16 * 1024 * 1024,
  submissionItems: 2_000_000,
  validateItems: 5000,
  naturalKeyLength: 2048,
  textLength: 100_000,
  pageDefault: 50,
  pageMax: 200,
  graphsPageMax: 100,
  submissionsPageMax: 100,
  notificationsPageMax: 100,
  historyPageMax: 100,
  diffSectionPageMax: 500,
  evidencePageMax: 500,
  traverseDepth: 4,
  traverseNodes: 2000,
  traverseNodesDefault: 500,
  traverseLinks: 5000,
  traverseGraphs: 100,
  pendingPageMax: 100,
  pendingSamples: 20,
  pendingElementsPerSource: 50,
  pendingScoreDepth: 2,
  pendingScoreLinks: 5000,
  viewRows: 1000,
  viewDraftChars: 20_000,
  viewTimeoutMs: 10_000,
  viewNodes: 200,
  viewOffsetMax: 9000,
  attributeFilters: 8,
  searchTypes: 20,
  fulltextOffsetMax: 1000,
  diffSamples: 50,
  completenessSamples: 20,
  appendFeedback: 100,
  linksSummaryMax: 10_000,
  submitWaitMs: 30_000,
  lookupBatch: 5000,
  writeBatch: 2000,
} as const;

/** Property names written by the kernel; ontology attributes may not use them (nor names starting with "_"). */
export const RESERVED_PROPERTIES = [
  "id",
  "graph_id",
  "natural_key",
  "type",
  "link_type",
  "ontology",
  "ontology_version",
  "label",
  "label_key",
  "anchor_ref",
  "anchor_type",
  "confidence",
  "status",
  "support_family",
  "contrary_evidence",
  "contradicted",
  "fragile",
  "partial_floor",
  "was_confirmed",
  "realized_by",
  "realized_link_level",
  "agent_verdict",
  "agent_verdict_note",
  "agent_verdict_at",
  "agent_verdict_by",
  "arbitrated",
  "arbitrated_by",
  "arbitrated_at",
  "arbitration_evidence_id",
  "arbitration_polarity",
  "declared_gap",
  "gap_reason",
  "gap_detail",
  "link_state",
  "source_state",
  "target_state",
  "source_state_cause",
  "target_state_cause",
  "source_derived_to",
  "target_derived_to",
  "link_state_since",
  "link_state_since_version",
  "cross_graph_source",
  "cross_graph_target",
  "overruled",
  "evidence_ids",
  "previous_keys",
  "origin_submission",
  "origin_principal",
  "origin_team",
  "origin_person",
  "origin_tool",
  "origin_tool_version",
  "origin_graph_version",
  "origin_imported_from",
  "origin_imported_by",
  "created_at",
  "updated_in_submission",
  "updated_by",
  "updated_at",
  "retired",
  "retired_in_submission",
  "retired_at",
  "retired_cause",
] as const;

/** VISION 8.1, with the operations that answer each question (served by describe_contract). */
export const WRITE_CONTRACT_QUESTIONS: readonly { question: string; answered_by: readonly string[] }[] = [
  { question: "In which graph do you write, and with which ontology?", answered_by: ["get_catalog", "get_ontology", "list_graphs"] },
  { question: "Which anchors do you attach to?", answered_by: ["find_anchors", "anchor_neighbourhood"] },
  { question: "What do you consume from other graphs, and how do you react when it is missing?", answered_by: ["traverse", "find_elements", "list_gaps"] },
  { question: "Which node and link types do you produce, and to which relation class does each link belong?", answered_by: ["get_ontology", "describe_contract"] },
  { question: "Which evidence families do you deposit, and so how high can your claims go?", answered_by: ["whoami", "describe_contract"] },
  { question: "What do you do when you do not know? Deposit a gap, never an invention.", answered_by: ["describe_contract", "validate_delta", "list_pending_decisions"] },
  { question: "What do you replace when replayed: your whole graph, or a bounded part?", answered_by: ["get_ontology", "submission_open"] },
  { question: "On behalf of whom do you write?", answered_by: ["whoami", "submission_open"] },
  { question: "How do you find what already exists before creating it?", answered_by: ["search_existing", "find_anchors"] },
];

export const META_ONTOLOGY_VERSION = 1;
export const ANCHORS_GRAPH_ID = "anchors";
export const GOVERNANCE_GRAPH_ID = "governance";

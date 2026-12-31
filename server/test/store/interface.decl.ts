// Verbatim copy of the M3 interface (docs/MODULES.json), type-checked against the implementation by
// interface.test.ts. Type-only: never imported at run time.
// M3 store: Neo4j drivers, schema, reader user, row types, apply writes, instruction lookups, submission records.
import type { Driver, ManagedTransaction } from "neo4j-driver";
import type {
  EvidenceFamily,
  GraphCounts,
  LinkState,
  Perimeter,
  PrincipalKind,
  ProbableDuplicate,
  RelationClass,
  ReviewReason,
  Status,
  SubmissionStatus,
  SubmissionSummary,
} from "../../src/contract/index.ts";

export interface StoreConfig {
  uri: string;
  user: string;
  password: string;
  readerUser: string;
  readerPassword: string;
  database?: string;
  /** Default 60 attempts, 2000 ms apart. */
  connectRetries?: number;
  retryDelayMs?: number;
}
export interface Store {
  readonly writer: Driver;
  readonly reader: Driver;
  readonly database: string;
  close(): Promise<void>;
}
/** Connects both drivers (the reader driver only after ensureReaderUser has run once, lazily). */
export declare function connect(c: StoreConfig): Promise<Store>;
export interface SchemaReport {
  constraints: string[];
  indexes: string[];
}
/** Section 2.3, idempotent, then db.awaitIndexes(300). */
export declare function ensureSchema(s: Store): Promise<SchemaReport>;
export declare function ensureReaderUser(s: Store, user: string, password: string): Promise<"created" | "exists">;
export declare function ensureHub(s: Store): Promise<void>;
export declare function hubSeq(s: Store): Promise<number>;
/** Writer driver, READ access mode: the kernel's own lookups. */
export declare function readKernel<T>(s: Store, work: (tx: ManagedTransaction) => Promise<T>): Promise<T>;
/** Reader driver (kanopai_reader), READ access mode: every MCP read. */
export declare function readLayer<T>(s: Store, work: (tx: ManagedTransaction) => Promise<T>): Promise<T>;
export declare function writeTx<T>(s: Store, work: (tx: ManagedTransaction) => Promise<T>): Promise<T>;
/** Runs one query and returns plain records (neo4j Integer -> number, temporal -> ISO string). */
export declare function runRead(
  s: Store,
  mode: "kernel" | "layer",
  query: string,
  params?: Record<string, unknown>,
): Promise<Record<string, unknown>[]>;
/** Converts driver values recursively: Integer -> number, temporal -> ISO string, Node/Relationship -> properties. */
export declare function toPlain(value: unknown): unknown;
// run_view (FOUNDATIONS-BRIEF F3), added after docs/MODULES.json: EXPLAIN and a bounded run on the reader driver.
export interface PlanOperator {
  operatorType: string;
  details: string;
  children: PlanOperator[];
}
export type LayerValue =
  | null
  | boolean
  | number
  | string
  | LayerValue[]
  | { $node: { element_id: string; props: Record<string, unknown> } }
  | { $rel: { element_id: string; type: string; start: string; end: string; props: Record<string, unknown> } }
  | { $path: LayerValue[] }
  | { [key: string]: LayerValue };
export interface BoundedRows {
  columns: string[];
  rows: LayerValue[][];
  more: boolean;
}
export declare function explainLayer(
  s: Store,
  query: string,
  params?: Record<string, unknown>,
): Promise<PlanOperator | null>;
export declare function runLayerBounded(
  s: Store,
  query: string,
  params: Record<string, unknown>,
  bounds: { timeoutMs: number; skip: number; take: number },
): Promise<BoundedRows>;

// Rows written by apply: property maps of section 2.2.
export interface NodeRow {
  id: string;
  anchor: boolean;
  props: Record<string, unknown>;
}
export interface LinkRow {
  id: string;
  source_id: string;
  target_id: string;
  props: Record<string, unknown>;
}
export interface EvidenceRow {
  id: string;
  props: Record<string, unknown>;
}
export interface EventRow {
  id: string;
  props: Record<string, unknown>;
}
export interface SetRow {
  id: string;
  set: Record<string, unknown>;
}
export interface EvidenceUpdateRow {
  id: string;
  family: EvidenceFamily;
  resolution: "resolved" | "unresolved" | "not_applicable";
  overruled_by?: string | null;
}
export interface GraphRecord {
  id: string;
  name: string;
  ontology: string;
  ontology_version: string;
  owner: string;
  contributors: string[];
  scope: string[];
  perimeter: Perimeter | null;
  coverage: "complete" | "partial";
  version: number;
  version_at: string | null;
  created_at: string;
  created_in_submission: string;
  state: "active" | "applying";
  applying_submission: string | null;
  last_replace_submission: string | null;
  last_replace_at: string | null;
  counts: GraphCounts;
}
export interface SubmissionRecord {
  id: string;
  graph_id: string;
  status: SubmissionStatus;
  principal: string;
  principal_kind: PrincipalKind;
  team: string;
  on_behalf_of_person: string | null;
  on_behalf_of_team: string | null;
  tool: string | null;
  tool_version: string | null;
  tool_run_id: string | null;
  title: string;
  ontology: string;
  ontology_version: string;
  replace_mode: "graph" | "anchors" | "none";
  replace_scope: string[];
  creates_graph: boolean;
  keep_contributions: boolean;
  expected_base_version: number | null;
  base_version: number | null;
  imported_from: string | null;
  created_at: string;
  closed_at: string | null;
  instructed_at: string | null;
  instructed_at_seq: number | null;
  review_required: boolean | null;
  review_reasons: ReviewReason[];
  review_mode: "auto" | "human" | "delegated_go" | null;
  decided_by: string | null;
  decided_at: string | null;
  decision_comment: string | null;
  approved_diff_hash: string | null;
  applied_at: string | null;
  graph_version_after: number | null;
  item_count: number;
  error_count: number;
  warning_count: number;
  impacted_graphs: string[];
  shared_evidence_ids: string[];
  diff_json: string | null;
  diff_hash: string | null;
  reinstructed_count: number;
  apply_step: string | null;
  apply_offset: number | null;
  failure: string | null;
}
/** Every property of the element as plain values; class, endpoints for links. */
export interface StoredElement {
  id: string;
  kind: "node" | "link";
  class: RelationClass | null;
  source_id: string | null;
  target_id: string | null;
  props: Record<string, unknown>;
}
export interface NodeBrief {
  id: string;
  graph_id: string;
  ontology: string;
  type: string;
  natural_key: string;
  retired: boolean;
  status: Status;
  anchor_type: string | null;
  origin_principal: string | null;
}
export interface ForeignLink {
  id: string;
  class: RelationClass;
  graph_id: string;
  link_type: string;
  source_id: string;
  target_id: string;
  /** Which endpoint lies in the graph being replaced. */
  end_in_graph: "source" | "target" | "both";
  props: Record<string, unknown>;
}

// Instruction lookups (at most LIMITS.lookupBatch ids per call).
export declare function lookupElements(s: Store, ids: readonly string[]): Promise<Map<string, StoredElement>>;
export declare function lookupNodeBriefs(s: Store, ids: readonly string[]): Promise<Map<string, NodeBrief>>;
/** Active elements of the graph under the replace scope (section 5.1), streamed in constant memory. */
export declare function streamScopeIds(
  s: Store,
  graphId: string,
  scope: "graph" | readonly string[],
  graphScope: readonly string[],
): AsyncIterable<{ id: string; kind: "node" | "link"; natural_key: string; type: string; origin_principal: string }>;
/** Number of active links of other graphs that touch this graph (cross_graph indexes). */
export declare function countForeignLinks(s: Store, graphId: string): Promise<number>;
export declare function streamForeignLinks(s: Store, graphId: string): AsyncIterable<ForeignLink>;
export declare function findEvidenceTargeting(
  s: Store,
  elementIds: readonly string[],
): Promise<
  {
    evidence_id: string;
    target_element_id: string;
    holder_id: string;
    holder_graph_id: string;
    declared_family: EvidenceFamily;
    family: EvidenceFamily;
    resolution: "resolved" | "unresolved" | "not_applicable";
  }[]
>;
export declare function loadEvidenceFacts(
  s: Store,
  evidenceIds: readonly string[],
): Promise<Map<string, { family: EvidenceFamily; polarity: "supports" | "contradicts"; overruled: boolean }>>;
export declare function findProbableDuplicates(
  s: Store,
  rows: readonly {
    id: string;
    key: string;
    type: string;
    ontology: string;
    label: string;
    label_keys: string[];
    anchor_ref: string | null;
    scope_graphs: string[];
  }[],
): Promise<ProbableDuplicate[]>;
/** For each node, the active links of its own graph that touch it and are not intact or carry partial_floor. */
export declare function fragileFacts(
  s: Store,
  nodeIds: readonly string[],
): Promise<Map<string, { id: string; link_state: LinkState; partial_floor: boolean }[]>>;
/** For each node: is it an endpoint of an active, non-overruled CONTRADICTS link? */
export declare function contradictsFacts(s: Store, nodeIds: readonly string[]): Promise<Map<string, boolean>>;
export declare function graphsScopedOn(s: Store, anchorId: string): Promise<string[]>;
export declare function graphsWithScope(s: Store, ontology: string, scope: readonly string[]): Promise<string[]>;
export declare function getGraph(s: Store, id: string): Promise<GraphRecord | null>;
export declare function getGraphs(s: Store, ids: readonly string[]): Promise<Map<string, GraphRecord>>;

// Apply (section 5.8): every function taking a transaction writes at most LIMITS.writeBatch rows.
export interface ApplyProgress {
  submissionId: string;
  step: string;
  offset: number;
}
/** Runs write() and records progress on the Submission node in the same transaction. */
export declare function applyBatch(
  s: Store,
  progress: ApplyProgress,
  write: (tx: ManagedTransaction) => Promise<void>,
): Promise<void>;
export declare function startApply(tx: ManagedTransaction, graph: GraphRecord, submissionId: string): Promise<void>;
export declare function writeEvidence(tx: ManagedTransaction, rows: readonly EvidenceRow[]): Promise<void>;
export declare function writeNodes(tx: ManagedTransaction, rows: readonly NodeRow[]): Promise<void>;
export declare function writeLinks(tx: ManagedTransaction, cls: RelationClass, rows: readonly LinkRow[]): Promise<void>;
export declare function retireNodes(
  tx: ManagedTransaction,
  ids: readonly string[],
  submissionId: string,
  at: string,
  causes?: readonly (string | null)[],
): Promise<void>;
export declare function retireLinks(
  tx: ManagedTransaction,
  cls: RelationClass,
  ids: readonly string[],
  submissionId: string,
  at: string,
  causes?: readonly (string | null)[],
): Promise<void>;
export declare function setNodeProps(tx: ManagedTransaction, rows: readonly SetRow[]): Promise<void>;
export declare function setLinkProps(
  tx: ManagedTransaction,
  cls: RelationClass,
  rows: readonly SetRow[],
): Promise<void>;
export declare function updateEvidence(tx: ManagedTransaction, rows: readonly EvidenceUpdateRow[]): Promise<void>;
export declare function writeEvents(tx: ManagedTransaction, rows: readonly EventRow[]): Promise<void>;
/** Index-backed recount of nodes, links, statuses, types, classes and gap reasons of a graph. */
export declare function recountGraph(s: Store, graphId: string): Promise<GraphCounts>;
/** Graph version + 1, state active, counts, hub seq + 1, submission applied; one transaction. */
export declare function finishApply(
  tx: ManagedTransaction,
  f: { graphId: string; graphSet: Record<string, unknown>; counts: GraphCounts; submissionId: string; at: string },
): Promise<{ version: number; seq: number }>;

// Submission records.
export declare function saveSubmission(s: Store, r: SubmissionRecord): Promise<void>;
export declare function patchSubmission(s: Store, id: string, set: Partial<SubmissionRecord>): Promise<void>;
export declare function getSubmission(s: Store, id: string): Promise<SubmissionRecord | null>;
export declare function listSubmissionRecords(
  s: Store,
  f: {
    graph_id?: string;
    impacting_graph?: string;
    status?: string;
    principal?: string;
    since?: string;
    after?: string;
    limit: number;
  },
): Promise<SubmissionRecord[]>;
export declare function submissionsByStatus(
  s: Store,
  statuses: readonly SubmissionStatus[],
): Promise<SubmissionRecord[]>;
/** Latest applied submission of the graph whose replace scope covers one of these anchors (or the whole graph). */
export declare function lastReplaceSubmission(
  s: Store,
  graphId: string,
  anchors: readonly string[],
): Promise<SubmissionRecord | null>;
export declare function toSubmissionSummary(r: SubmissionRecord, queuePosition: number | null): SubmissionSummary;

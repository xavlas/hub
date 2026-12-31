// Types of the M3 store interface (DESIGN.md 11.2), verbatim; re-exported by index.ts.
import type { Driver } from "neo4j-driver";
import type {
  EvidenceFamily,
  GraphCounts,
  LinkState,
  Perimeter,
  PrincipalKind,
  RelationClass,
  ReviewReason,
  Status,
  SubmissionStatus,
} from "../contract/index.ts";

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
export interface SchemaReport {
  constraints: string[];
  indexes: string[];
}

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
  /** Principal whose submission declared the current perimeter; null on a graph from before it was recorded. */
  perimeter_by?: string | null;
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
export interface ApplyProgress {
  submissionId: string;
  step: string;
  offset: number;
}

/** Returned by findEvidenceTargeting. */
export interface EvidenceTargeting {
  evidence_id: string;
  target_element_id: string;
  holder_id: string;
  holder_graph_id: string;
  declared_family: EvidenceFamily;
  family: EvidenceFamily;
  resolution: "resolved" | "unresolved" | "not_applicable";
}
/** Input row of findProbableDuplicates. */
export interface DuplicateProbe {
  id: string;
  key: string;
  type: string;
  ontology: string;
  label: string;
  label_keys: string[];
  anchor_ref: string | null;
  scope_graphs: string[];
}
/** Returned by fragileFacts, per node. */
export interface FragileFact {
  id: string;
  link_state: LinkState;
  partial_floor: boolean;
}
/** Yielded by streamScopeIds. */
export interface ScopeEntry {
  id: string;
  kind: "node" | "link";
  natural_key: string;
  type: string;
  origin_principal: string;
}

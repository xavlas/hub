// Public types of M2, verbatim from docs/DESIGN.md section 11.2.
import type { AnchorType, Audience, CompletenessKind, EvidenceFamily, RelationClass } from "../contract/index.ts";

export type AttributeType =
  | "string"
  | "text"
  | "integer"
  | "number"
  | "boolean"
  | "date"
  | "enum"
  | "string[]"
  | "integer[]";
export interface AttributeDef {
  type: AttributeType;
  required: boolean;
  volatile: boolean;
  values?: string[];
  max_length?: number;
  description?: string;
}
export type EndpointSpec =
  | { scope: "same_graph"; types: ReadonlySet<string> }
  | { scope: "any_graph"; ontology: string; types: ReadonlySet<string> | "*" };
export interface NodeTypeDef {
  name: string;
  description: string;
  natural_key: { template: string; example: string; pattern?: string };
  label_attribute?: string;
  anchor: "inherit" | "required" | "optional" | "self";
  anchor_types: AnchorType[];
  gap: "never" | "allowed" | "always";
  resolves_evidence: EvidenceFamily[];
  writers: string[];
  duplicate_check: boolean;
  form: string[];
  /** A string attribute fingerprinting the body: a change flags the cross-graph links (code_changed). */
  fingerprint?: string;
  fallback_keys: string[][];
  locator: string[];
  attributes: Record<string, AttributeDef>;
  builtin: boolean;
}
export interface LinkTypeDef {
  name: string;
  description: string;
  class: RelationClass;
  source: EndpointSpec[];
  target: EndpointSpec[];
  gap: "never" | "allowed" | "always";
  /** Expanded "source->target" type pairs; empty means every shape is typical. */
  typical: ReadonlySet<string>;
  writers: string[];
  locator: string[];
  attributes: Record<string, AttributeDef>;
}
export interface ConstraintDef {
  id: string;
  kind: CompletenessKind;
  description: string;
  /** Groups expanded. */
  node_types: string[];
  link_types: string[];
  class?: RelationClass;
  direction?: "out" | "in" | "any";
  anchor_type?: AnchorType;
  attribute?: string;
}
export interface GraphRules {
  scope_anchor_types: AnchorType[];
  cardinality: "single" | "one_per_scope" | "many_per_scope" | "many";
  id_pattern: string;
  default_owner: "submitter_team" | "role:steward";
  always_review: boolean;
  replace: "graph" | "anchors" | "none";
}
export interface Ontology {
  name: string;
  version: string;
  /** "<name>@<version>". */
  ref: string;
  status: "published" | "deprecated";
  description: string;
  proposal: string | null;
  /** The header's `audience` key as a list; empty when the document has none (the default table then applies). */
  audience: Audience[];
  graph: GraphRules;
  type_groups: Record<string, string[]>;
  node_types: Record<string, NodeTypeDef>;
  link_types: Record<string, LinkTypeDef>;
  constraints: ConstraintDef[];
  file: string;
  source: string;
  sha256: string;
  /** The expanded document (merge keys resolved, x- keys dropped), served by get_ontology. */
  expanded: unknown;
}
export interface Catalog {
  list(): readonly Ontology[];
  /** Latest published version when version is omitted; throws KanopaiError NOT_FOUND. */
  get(name: string, version?: string): Ontology;
  has(name: string, version?: string): boolean;
  /** "technical@1.0.0" -> { name, version }; throws KanopaiError INVALID_ARGUMENT. */
  parseRef(ref: string): { name: string; version: string };
  isResolvable(f: EvidenceFamily): boolean;
  typeResolves(ontology: string, nodeType: string, f: EvidenceFamily): boolean;
  expandedYaml(name: string, version: string): string;
}
export interface Issue {
  file: string;
  path: string;
  message: string;
}

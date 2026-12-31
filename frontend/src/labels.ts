// The one table of the words a person reads: statuses, element types, link types, evidence families, view columns. The
// hub speaks its own terms (`asserted`, `entry_point`, `ui_realizes`, `inference`); a screen written for a client says
// them in French, and keeps the hub's term in a tooltip (`title`) or a mono line, never as the text. A word the table
// does not know is shown as the hub wrote it, so that a type added by a hub is visible before it is translated. The API,
// the skills and the exports (CSV, Mermaid, BPMN) keep the hub's terms: nothing here changes what is sent or exported.
import { ontologyName } from "./components/explorer/ontologies.ts";

/** Statuses, and `confirmed` (an asserted element whose level is confirmed). */
export const STATUS_LABELS: Readonly<Record<string, string>> = {
  asserted: "affirmé",
  hypothesis: "hypothèse",
  gap: "trou",
  confirmed: "confirmé",
  contradiction: "contredit",
  refuted: "réfuté",
  to_confirm: "à confirmer",
  retired: "retiré",
};

export const statusLabel = (status: string): string => STATUS_LABELS[status] ?? status;

/** « 4 trous », « 259 hypothèses »: a count of elements by status (a status in `-er` does not take the s). */
export function statusCount(status: string, n: number): string {
  const word = statusLabel(status);
  return `${n} ${n > 1 && !word.endsWith("r") ? `${word}s` : word}`;
}

/** Node types of every ontology of the catalog (the toy and OFBiz included), singular. */
export const NODE_TYPE_LABELS: Readonly<Record<string, string>> = {
  // anchors
  application: "application",
  repository: "dépôt",
  external_system: "système externe",
  project: "projet",
  workshop: "atelier",
  team: "équipe",
  // technical (code)
  file: "fichier",
  module: "module",
  class: "classe",
  struct: "structure",
  interface: "interface",
  trait: "trait",
  protocol: "protocole",
  function: "fonction",
  method: "méthode",
  property: "propriété",
  field: "champ",
  variable: "variable",
  constant: "constante",
  enum: "énumération",
  enum_member: "valeur d'énumération",
  type_alias: "alias de type",
  namespace: "espace de noms",
  parameter: "paramètre",
  import: "import",
  export: "export",
  route: "route",
  component: "composant",
  union: "union",
  // web_ui
  template: "écran",
  entry_point: "URL",
  // transaction_engine
  transaction: "service",
  step: "étape",
  check: "contrôle",
  action: "action",
  // data_access
  unindexed_file: "fichier non indexé",
  unresolved_object: "objet non résolu",
  descriptor: "descripteur",
  // chain
  chain_run: "calcul de la chaîne",
  // database
  schema: "schéma",
  table: "table",
  column: "colonne",
  view: "vue",
  materialized_view: "vue matérialisée",
  sequence: "séquence",
  synonym: "synonyme",
  index: "index",
  object_type: "type d'objet",
  trigger: "déclencheur",
  procedure: "procédure",
  package: "paquetage",
  package_body: "corps de paquetage",
  scheduler_job: "tâche planifiée",
  sql_file: "fichier SQL",
  undefined_object: "objet non défini",
  // process
  process: "processus",
  lane: "couloir",
  task: "tâche",
  event: "événement",
  gateway: "passerelle",
  data_object: "objet de données",
  // functional
  document: "document",
  change: "changement",
  requirement: "exigence",
  business_rule: "règle métier",
  screen: "écran",
  treatment: "traitement",
  webservice: "service web",
  // initiative
  initiative: "initiative",
  brief: "brief",
  need: "besoin",
  impact: "impact",
  gate: "gate",
  anchoring_point: "point d'ancrage",
  epic: "EPIC",
  user_story: "US",
  // workshop and governance
  session: "séance",
  question: "question",
  answer: "réponse",
  note: "note",
  proposal: "proposition",
  proposal_instruction: "instruction de proposition",
  decision: "décision",
  production_commitment: "engagement de production",
  ontology_release: "version d'ontologie",
  // landscape
  part: "partie",
  // starts that are not HTTP requests (batch)
  start_point: "point de départ",
  channel: "file de messages",
  // what no reader resolved
  unresolved_reference: "référence non résolue",
  unresolved_anchor: "ancre non résolue",
};

/** Link types of every ontology, as the name of the relation (the arrow beside it says which way). */
export const LINK_TYPE_LABELS: Readonly<Record<string, string>> = {
  // what realises what
  ui_realizes: "réalisé par l'écran",
  engine_realizes: "réalisé par le service",
  implemented_by: "implémenté par",
  realizes: "réalisé par",
  uses_data: "utilise la table",
  derives_from: "dérivé de",
  // process
  sequence_flow: "suivi de",
  message_flow: "message vers",
  lane_member: "dans le couloir",
  process_contains: "contient",
  starts_with: "commence par",
  ends: "se termine par",
  // code
  contains: "contient",
  calls: "appelle",
  imports: "importe",
  exports: "exporte",
  extends: "étend",
  implements: "implémente",
  references: "référence",
  type_of: "a pour type",
  returns: "retourne",
  instantiates: "instancie",
  overrides: "surcharge",
  decorates: "décore",
  navigates: "navigue vers",
  unresolved_calls: "appel non résolu",
  unresolved_imports: "import non résolu",
  unresolved_exports: "export non résolu",
  unresolved_extends: "héritage non résolu",
  unresolved_implements: "implémentation non résolue",
  unresolved_references: "référence non résolue",
  unresolved_type_of: "type non résolu",
  unresolved_returns: "retour non résolu",
  unresolved_instantiates: "instanciation non résolue",
  unresolved_overrides: "surcharge non résolue",
  unresolved_decorates: "décorateur non résolu",
  unresolved_navigates: "navigation non résolue",
  unresolved_function_ref: "fonction non résolue",
  unresolved_contains: "contenu non résolu",
  // web_ui and services
  includes: "inclut",
  submits_to: "envoie vers",
  calls_ajax: "appelle en ajax",
  calls_remote: "appelle à distance",
  routes_to: "redirige vers",
  calls_code: "appelle le code",
  renders: "affiche",
  dispatches: "aiguille vers",
  code_implements: "implémenté par le code",
  reaches_data: "peut atteindre la donnée",
  has_step: "a pour étape",
  next_step: "étape suivante",
  has_check: "a pour contrôle",
  has_action: "a pour action",
  uses_code: "utilise le code",
  runs_transaction: "lance le service",
  runs_service: "exécute le service",
  listens_to: "écoute",
  publishes_to: "publie dans",
  // data
  embedded_sql: "lit ou écrit (SQL)",
  header_constant: "constante d'en-tête",
  row_mapping: "mappe",
  declares: "déclare",
  descriptor_binding: "lié au descripteur",
  descriptor_declares: "déclaré par le descripteur",
  manages_entity: "gère l'entité",
  calls_repository: "appelle le dépôt",
  defines: "définit",
  implements_package: "implémente le paquetage",
  indexes: "indexe",
  indexes_column: "indexe la colonne",
  trigger_on: "se déclenche sur",
  column_references: "référence la colonne",
  synonym_for: "synonyme de",
  touches: "touche",
  derived_column: "colonne dérivée de",
  variant_of: "variante de",
  // functional, initiative, workshop, governance, anchors
  document_part: "partie de",
  module_member: "membre du module",
  concerns: "concerne",
  rule_derives_from: "règle issue de",
  refines: "précise",
  realizes_rule: "réalise la règle",
  launches: "lance",
  contradicts: "contredit",
  serves: "sert",
  impact_on: "impacte",
  examines: "examine",
  gate_order: "gate avant",
  targets: "vise",
  discussed_in: "discuté dans",
  anchors_on: "s'ancre sur",
  equivalent_to: "équivalent à",
  concerns_step: "concerne l'étape",
  groups: "regroupe",
  breaks_down: "se découpe en",
  delivers: "livre",
  decides: "décide",
  instructs: "instruit",
  supersedes: "remplace",
  decides_proposal: "décide de la proposition",
  commits_to: "engage",
  released_from: "publié depuis",
  enriches: "enrichit",
  proposal_concerns: "proposition sur",
  application_has_repository: "a pour dépôt",
  application_contains: "contient",
  project_has_workshop: "a pour atelier",
  project_concerns: "concerne",
  workshop_concerns: "concerne",
  team_responsible_for: "responsable de",
  same_anchor: "même ancre que",
  // landscape
  uses_library: "utilise la bibliothèque",
  talks_to: "échange avec",
};

/** The same relations read from the element that is their source, where the table above reads from the target. */
const FROM_SOURCE: Readonly<Record<string, string>> = {
  ui_realizes: "réalise (écran)",
  engine_realizes: "réalise (service)",
  implemented_by: "implémente",
  realizes: "réalise",
};

/** A link type as a person reads it; with `direction`, the realising types are said from the side the element is on. */
export function linkTypeLabel(type: string, direction?: "in" | "out"): string {
  const fromSource = FROM_SOURCE[type];
  if (direction === "out" && fromSource !== undefined) return fromSource;
  return LINK_TYPE_LABELS[type] ?? type;
}

/** An element type as a person reads it, in the singular; a link type is read through its own table. */
export const typeLabel = (type: string): string => NODE_TYPE_LABELS[type] ?? LINK_TYPE_LABELS[type] ?? type;

/** A type the readers could not resolve: the explorer folds them under « Références non résolues ». */
export const isUnresolvedType = (type: string): boolean => type.startsWith("unresolved_");

/** The relation classes of the kernel: the groups of the links of an element. */
export const CLASS_LABELS: Readonly<Record<string, string>> = {
  contains: "contenance",
  precedes: "enchaînement",
  depends_on: "dépendance",
  implements: "réalisation",
  concerns: "concerne",
  decides: "décision",
  contradicts: "contradiction",
  same_as: "équivalence",
  derives_from: "dérivation",
  denotes: "désigne",
};

export const classLabel = (c: string): string => CLASS_LABELS[c] ?? c;

/** The families of evidence. */
export const FAMILY_LABELS: Readonly<Record<string, string>> = {
  document: "document",
  inference: "déduction",
  code: "code",
  configuration: "configuration",
  contract: "contrat",
  tool: "outil",
  human: "humain",
};

export const familyLabel = (family: string): string => FAMILY_LABELS[family] ?? family;

const MEMBER_TYPES = new Set(["method", "function", "field", "property", "constant", "variable", "enum_member"]);
const CONTAINER_TYPES = new Set([
  "class",
  "interface",
  "struct",
  "trait",
  "enum",
  "module",
  "namespace",
  "type_alias",
  "union",
]);

/**
 * An element's label as a person reads it. A code element of the hub is named by its qualified name
 * (`org.apache.ofbiz.order.order::OrderServices::createOrder`): the person reads `OrderServices.createOrder`, the
 * qualified name stays in the tooltip. Any other element keeps its label.
 */
export function elementName(e: { type: string; label: string }): string {
  if (!e.label.includes("::")) return e.label;
  const parts = e.label.split("::").filter((p) => p !== "");
  if (MEMBER_TYPES.has(e.type)) {
    // the owner of a member is a class; a package (« org.apache.ofbiz.product::createFeature », a function) is not a name
    const owner = parts.at(-2);
    const last = parts.at(-1) ?? e.label;
    return owner === undefined || /[./]/.test(owner) ? last : `${owner}.${last}`;
  }
  if (CONTAINER_TYPES.has(e.type)) return parts.at(-1) ?? e.label;
  return e.label;
}

/** The tooltip of an element: its kind in French, the qualified name when the label was shortened, then what identifies it. */
export function elementTitle(e: { type: string; label: string; graph_id: string; natural_key: string }): string {
  const qualified = elementName(e) === e.label ? [] : [e.label];
  return [typeLabel(e.type), ...qualified, e.graph_id, e.natural_key].join(" · ");
}

/** What a table column is called when a view returns it under the hub's name (a column the table does not know keeps it). */
export const COLUMN_LABELS: Readonly<Record<string, string>> = {
  hops: "distance",
  via: "par",
  graph: "graphe",
  type: "type",
  key: "clé",
  label: "élément",
  status: "statut",
  confidence: "confiance",
  name: "nom",
  path: "chemin",
  datum: "donnée",
  datum_graph: "graphe de la donnée",
  used_by: "utilisé par",
  user_type: "type de l'utilisateur",
  user_graph: "graphe de l'utilisateur",
  serves: "sert",
  users: "utilisateurs",
  gap_reason: "raison du trou",
  kind: "nature",
  reason: "raison",
  extension: "extension",
  gap_nodes: "nœuds non résolus",
  gap_links: "liens non résolus",
  examples: "exemples",
  coverage: "couverture",
  perimeter_covers: "périmètre couvert",
  perimeter_excludes: "périmètre exclu",
  impact: "impact",
  title: "titre",
  change_kind: "nature du changement",
  layer: "couche",
  application: "application",
  needs: "besoins",
  elements: "éléments",
  gaps: "trous",
  on_elements: "sur les éléments",
  anchoring_point: "point d'ancrage",
  equivalents: "équivalents",
  equivalent_gaps: "équivalents non résolus",
  legacy_elements: "éléments existants",
  legacy_gaps: "trous existants",
  steps: "étapes",
  scenario: "scénario",
  epic: "EPIC",
  epic_order: "ordre",
  epic_title: "titre de l'EPIC",
  epic_status: "statut de l'EPIC",
  epic_confidence: "confiance de l'EPIC",
  acceptance_criteria: "critères d'acceptation",
  user_story: "US",
  story_title: "titre de la US",
  complexity: "complexité",
  flow_node: "élément du processus",
  derives_from: "dérivé de",
  as_is_process: "processus actuel",
  change: "changement",
  as_is_realized: "réalisé aujourd'hui",
  target_realized: "réalisé dans la cible",
  process_id: "processus",
  process: "processus",
};

export const columnLabel = (name: string): string => COLUMN_LABELS[name] ?? name;

type ValueKind = "type" | "link" | "status" | "confidence" | "graph" | "gap";

/** The columns whose values are types, link types, statuses, confidences or graphs. */
const COLUMN_VALUE_KIND: Readonly<Record<string, ValueKind>> = {
  type: "type",
  user_type: "type",
  via: "link",
  status: "status",
  epic_status: "status",
  confidence: "confidence",
  epic_confidence: "confidence",
  graph: "graph",
  datum_graph: "graph",
  user_graph: "graph",
  gap_reason: "gap",
};

const CONFIDENCE_LABELS: Readonly<Record<string, string>> = {
  hypothesis: "hypothèse",
  asserted: "affirmé",
  confirmed: "confirmé",
};

export interface NamedApplication {
  natural_key: string;
  label: string;
}

/**
 * A graph id as a person reads it: the ontology's French name and the application's label (« Code · Apache OFBiz »).
 * The application is the one whose key ends the graph id (`technical/ofbiz` is `application:ofbiz`); when the hub has no
 * such application, the name that ends the id.
 */
export function graphName(graphId: string, applications: readonly NamedApplication[] = []): string {
  const [ontology = "", ...rest] = graphId.split("/");
  const name = rest.join("/");
  if (name === "") return ontologyName(ontology);
  const found = applications.find((a) => a.natural_key === `application:${name}`);
  return `${ontologyName(ontology)} · ${found?.label ?? name}`;
}

/** The text of a table cell that holds a type, a link type, a status or a graph, through the tables above; else null. */
export function cellLabel(
  column: string,
  value: string,
  applications: readonly NamedApplication[] = [],
): string | null {
  switch (COLUMN_VALUE_KIND[column]) {
    case "type":
      return typeLabel(value);
    case "link":
      return linkTypeLabel(value);
    case "status":
      return statusLabel(value);
    case "confidence":
      return CONFIDENCE_LABELS[value] ?? statusLabel(value);
    case "graph":
      return graphName(value, applications);
    case "gap":
      return gapReasonLabel(value);
    default:
      return null;
  }
}

/** Why a reader left a name unresolved. */
export const GAP_REASON_LABELS: Readonly<Record<string, string>> = {
  unresolved_target: "cible non résolue",
  external_dependency: "dépendance externe",
  missing_source: "source manquante",
  unsupported_format: "format non pris en charge",
  parse_failure: "lecture impossible",
  ambiguity: "ambiguïté",
  unresolved_anchor: "ancre non résolue",
  below_threshold: "sous le seuil",
  other: "autre raison",
};

export const gapReasonLabel = (reason: string): string => GAP_REASON_LABELS[reason] ?? reason;

/** Where a submission stands (the hub's lifecycle), and what a proposal awaits. */
export const SUBMISSION_STATUS_LABELS: Readonly<Record<string, string>> = {
  open: "ouverte",
  instructing: "en instruction",
  invalid: "invalide",
  pending_review: "en attente de revue",
  approved: "approuvée",
  applying: "en cours d'application",
  applied: "appliquée",
  rejected: "refusée",
  withdrawn: "retirée",
  failed: "en échec",
  instruction: "instruction",
  decision: "décision",
};

export const submissionStatusLabel = (status: string): string => SUBMISSION_STATUS_LABELS[status] ?? status;

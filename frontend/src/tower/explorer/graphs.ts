// How the Explorer names and colours what the ontologies hold. The only table of the page about them: an ontology or a
// kind it does not know still gets a colour and its own name.

interface GraphStyle {
  name: string;
  color: string;
  /** Order of the chips. */
  rank: number;
}

const KNOWN: Readonly<Record<string, readonly [string, string]>> = {
  technical: ["Code", "#1f4fa3"],
  web_ui: ["Écrans", "#2a9fe0"],
  database: ["Base de données", "#d99a00"],
  data_access: ["Accès aux données", "#8a7a55"],
  batch: ["Traitements par lots", "#7a4b2a"],
  transaction_engine: ["Moteur de transactions", "#4f6d1f"],
  process: ["Processus", "#00875f"],
  initiative: ["Tickets", "#a24fb8"],
  functional: ["Règles et documents", "#c4560a"],
  chain: ["Chemins", "#8592b3"],
};
const FREE = ["#2b8a94", "#b0447a", "#6a5acd", "#7d8a1e", "#a8763e", "#4a7f9e"];

/** `unknown` collects the ontologies the table does not hold, so that each takes its own colour. */
export function graphStyle(ontology: string, unknown: string[]): GraphStyle {
  const names = Object.keys(KNOWN);
  const known = KNOWN[ontology];
  if (known !== undefined) return { name: known[0], color: known[1], rank: names.indexOf(ontology) };
  if (!unknown.includes(ontology)) unknown.push(ontology);
  const i = unknown.indexOf(ontology);
  const words = ontology.replace(/_/g, " ");
  return {
    name: words.charAt(0).toUpperCase() + words.slice(1),
    color: FREE[i % FREE.length] as string,
    rank: names.length + i,
  };
}

/** What a graph is searched for, the ones people name first ahead; the field has room for few. */
const ASKED: readonly (readonly [string, string])[] = [
  ["initiative", "un ticket"],
  ["web_ui", "un écran"],
  ["database", "une table"],
  ["process", "une étape"],
  ["batch", "un traitement"],
  ["functional", "une règle"],
  ["technical", "une classe"],
];
/** « Chercher un écran, une table, un mot… », from the graphs of the hub. */
export function searchHint(ontologies: readonly string[]): string {
  const all = ASKED.filter(([o]) => ontologies.includes(o));
  const named = all.slice(0, all[0]?.[0] === "initiative" ? 3 : 2);
  return `Chercher ${[...named.map(([, w]) => w), "un mot"].join(", ")}…`;
}

/** « une classe, une table ou un écran », of the graphs whose elements hold something. */
export function heldBy(ontologies: readonly string[]): string {
  const words = [...ASKED].reverse().flatMap(([o, w]) => (ontologies.includes(o) ? [w] : []));
  if (words.length === 0) return "un élément";
  return words.length === 1 ? (words[0] as string) : `${words.slice(0, -1).join(", ")} ou ${words.at(-1)}`;
}

/** What an element holds, whose links count as its own; null when it holds nothing that has links. */
export function heldWord(ontology: string, kind: string): string {
  if (ontology === "technical") return kind === "file" ? "de ses fonctions" : "de ses méthodes";
  if (ontology === "database" && kind === "table") return "de ses colonnes";
  if (ontology === "web_ui" && kind === "template") return "de ses zones et de ses boutons";
  return "de ce qu'il contient";
}

/** The graphs whose elements close into families: they link to each other enough. */
export const FAMILIES: ReadonlySet<string> = new Set(["technical", "web_ui", "database"]);
/** « 3 de code », after a number of families. */
export const FAMILY_OF: Readonly<Record<string, string>> = {
  technical: "de code",
  web_ui: "d'écrans",
  database: "de base",
};
export const CODE = "technical";
export const DATABASE = "database";
export const SCREENS = "web_ui";
export const PROCESS = "process";
/** The graphs people read one by one: levels say nothing about them. */
export const UNRANKED: ReadonlySet<string> = new Set(["initiative", "functional"]);
/** Opened by kind first: their elements hardly link to each other. */
export const byKind = (ontology: string): boolean => UNRANKED.has(ontology) || KNOWN[ontology] === undefined;

/**
 * Links written from what serves to what needs it: a method « implements » an entry point, a step « precedes » the
 * next. The map turns them round, so that every line goes from what needs to what is needed.
 */
export const TURNED: ReadonlySet<string> = new Set([
  "code_implements",
  "realizes",
  "ui_realizes",
  "engine_realizes",
  "sequence_flow",
  "starts_with",
  "ends",
]);

/** Singular and plural of the kinds of elements. */
const KINDS: Readonly<Record<string, readonly [string, string]>> = {
  class: ["classe", "Classes"],
  struct: ["structure", "Structures"],
  interface: ["interface", "Interfaces"],
  trait: ["trait", "Traits"],
  protocol: ["protocole", "Protocoles"],
  file: ["fichier", "Fichiers"],
  method: ["méthode", "Méthodes"],
  function: ["fonction", "Fonctions"],
  property: ["propriété", "Propriétés"],
  field: ["champ", "Champs"],
  constant: ["constante", "Constantes"],
  variable: ["variable", "Variables"],
  enum: ["énumération", "Énumérations"],
  enum_member: ["valeur d'énumération", "Valeurs d'énumération"],
  type_alias: ["alias de type", "Alias de type"],
  union: ["union", "Unions"],
  route: ["route", "Routes"],
  template: ["écran", "Écrans"],
  entry_point: ["point d'entrée", "Points d'entrée"],
  table: ["table", "Tables"],
  view: ["vue", "Vues"],
  materialized_view: ["vue matérialisée", "Vues matérialisées"],
  column: ["colonne", "Colonnes"],
  index: ["index", "Index"],
  synonym: ["synonyme", "Synonymes"],
  sequence: ["séquence", "Séquences"],
  trigger: ["déclencheur", "Déclencheurs"],
  procedure: ["procédure", "Procédures"],
  package: ["paquet", "Paquets"],
  package_body: ["corps de paquet", "Corps de paquets"],
  object_type: ["type d'objet", "Types d'objets"],
  scheduler_job: ["travail planifié", "Travaux planifiés"],
  start_point: ["lancement", "Lancements"],
  channel: ["file de messages", "Files de messages"],
  job_request: ["demande de traitement", "Demandes de traitement"],
  transaction: ["transaction", "Transactions"],
  step: ["étape", "Étapes"],
  task: ["étape", "Étapes"],
  event: ["événement", "Événements"],
  gateway: ["choix", "Choix"],
  data_object: ["donnée", "Données"],
  document: ["document", "Documents"],
  requirement: ["exigence", "Exigences"],
  business_rule: ["règle de gestion", "Règles de gestion"],
  epic: ["epic", "Epics"],
  brief: ["cadrage", "Cadrages"],
  need: ["besoin", "Besoins"],
  impact: ["impact", "Impacts"],
  gate: ["jalon", "Jalons"],
  anchoring_point: ["point d'ancrage", "Points d'ancrage"],
  change: ["évolution", "Évolutions"],
  screen: ["écran", "Écrans"],
  treatment: ["traitement", "Traitements"],
  webservice: ["service web", "Services web"],
  check: ["contrôle", "Contrôles"],
  action: ["action", "Actions"],
  descriptor: ["descripteur", "Descripteurs"],
  component: ["composant", "Composants"],
  user_story: ["ticket", "Tickets"],
  module: ["module", "Modules"],
  namespace: ["espace de noms", "Espaces de noms"],
  parameter: ["paramètre", "Paramètres"],
  import: ["import", "Imports"],
  export: ["export", "Exports"],
  schema: ["schéma", "Schémas"],
  sql_file: ["script SQL", "Scripts SQL"],
  undefined_object: ["objet sans définition", "Objets sans définition"],
  unresolved_reference: ["référence non résolue", "Références non résolues"],
  unresolved_object: ["objet non résolu", "Objets non résolus"],
  unindexed_file: ["fichier non indexé", "Fichiers non indexés"],
  lane: ["couloir", "Couloirs"],
  part: ["partie", "Parties"],
  chain_run: ["calcul des chemins", "Calculs des chemins"],
};
/**
 * The kind an element shows as. A channel of no message broker is the queue an application keeps itself for its jobs,
 * one per job (producers/batch, « <queue table>/<job> »): what is put there is a request.
 */
export const shownKind = (kind: string, key: string): string =>
  kind === "channel" && key.startsWith("channel:other:") ? "job_request" : kind;

const words = (k: string) => k.replace(/_/g, " ");
export const elementKind = (k: string): string => KINDS[k]?.[0] ?? words(k);
export const elementKinds = (k: string): string => KINDS[k]?.[1] ?? words(k).replace(/^./, (c) => c.toUpperCase());

/**
 * The words of a kind of link, from the element that needs to the one that is needed (TURNED links are turned), then the
 * other way round. The ontologies name a link one way only.
 */
const RELATIONS: Readonly<Record<string, readonly [string, string]>> = {
  depends_on: ["dépend de", "utilisé par"],
  calls: ["appelle", "appelé par"],
  references: ["mentionne", "mentionné par"],
  extends: ["hérite de", "hérité par"],
  implements: ["réalise", "réalisé par"],
  instantiates: ["crée", "créé par"],
  decorates: ["décore", "décoré par"],
  calls_repository: ["accède par", "sert d'accès à"],
  manages_entity: ["gère", "géré par"],
  calls_remote: ["appelle à distance", "appelé à distance par"],
  calls_ajax: ["appelle à distance", "appelé à distance par"],
  routes_to: ["route vers", "route venue de"],
  queue: ["file", "file venue de"],
  talks_to: ["échange avec", "échange avec"],
  embedded_sql: ["lit ou écrit", "lu ou écrit par"],
  sql_reads: ["lit", "lu par"],
  sql_writes: ["modifie", "modifié par"],
  row_mapping: ["lit ou écrit", "lu ou écrit par"],
  header_constant: ["nomme", "nommé par"],
  reaches_data: ["peut atteindre", "atteignable par"],
  code_implements: ["est réalisé par", "réalise"],
  calls_code: ["lance", "lancé par"],
  navigates: ["ouvre", "ouvert par"],
  submits_to: ["envoie à", "reçoit de"],
  renders: ["affiche", "affiché par"],
  trigger_on: ["se déclenche sur", "déclenche"],
  column_references: ["renvoie à", "visé par"],
  derived_column: ["se calcule de", "sert à calculer"],
  listens_to: ["écoute", "écouté par"],
  publishes_to: ["écrit dans", "rempli par"],
  sequence_flow: ["vient après", "vient avant"],
  starts_with: ["vient après", "vient avant"],
  ends: ["vient après", "vient avant"],
  message_flow: ["envoie à", "reçoit de"],
  implemented_by: ["est réalisé par", "réalise"],
  implements_package: ["réalise", "réalisé par"],
  realizes: ["est réalisé par", "réalise"],
  ui_realizes: ["est réalisé par", "réalise"],
  engine_realizes: ["est réalisé par", "réalise"],
  overrides: ["redéfinit", "redéfini par"],
  type_of: ["est du type", "type de"],
  returns: ["renvoie", "renvoyé par"],
  uses_code: ["utilise", "utilisé par"],
  runs_transaction: ["lance", "lancé par"],
  launches: ["lance", "lancé par"],
  uses_data: ["lit ou écrit", "lu ou écrit par"],
  declares: ["déclare", "déclaré par"],
  descriptor_binding: ["est relié à", "relié à"],
  descriptor_declares: ["déclare", "déclaré par"],
  variant_of: ["est une variante de", "a pour variante"],
  next_step: ["vient avant", "vient après"],
  gate_order: ["vient avant", "vient après"],
  concerns: ["concerne", "concerné par"],
  impact_on: ["change", "changé par"],
  examines: ["examine", "examiné par"],
  targets: ["vise", "visé par"],
  discussed_in: ["discuté dans", "a discuté"],
  anchors_on: ["s'appuie sur", "sert d'appui à"],
  equivalent_to: ["a pour équivalent", "équivaut à"],
  concerns_step: ["sert à", "servi par"],
  serves: ["répond à", "couvert par"],
  delivers: ["livre", "livré par"],
  derives_from: ["vient de", "a donné"],
  rule_derives_from: ["vient de", "a donné"],
  refines: ["précise", "précisé par"],
  realizes_rule: ["applique", "appliqué par"],
  contradicts: ["contredit", "contredit par"],
  code: ["appelle", "appelé par"],
  contains: ["contient", "contenu dans"],
  imports: ["importe", "importé par"],
  exports: ["exporte", "exporté par"],
  defines: ["définit", "défini par"],
  indexes: ["indexe", "indexé par"],
  indexes_column: ["indexe la colonne", "indexée par"],
  synonym_for: ["est un synonyme de", "a pour synonyme"],
  touches: ["modifie ou remplit", "modifié ou rempli par"],
  includes: ["inclut", "inclus par"],
  dispatches: ["dirige vers", "atteint depuis"],
  has_step: ["a pour étape", "étape de"],
  has_check: ["a pour contrôle", "contrôle de"],
  has_action: ["a pour action", "action de"],
  function_ref: ["cite la fonction", "fonction citée par"],
  uses_library: ["utilise la bibliothèque", "bibliothèque utilisée par"],
  document_part: ["contient", "contenu dans"],
  module_member: ["contient", "contenu dans"],
  groups: ["regroupe", "regroupé par"],
  breaks_down: ["se découpe en", "vient de"],
  process_contains: ["contient", "contenu dans"],
  lane_member: ["contient", "contenu dans"],
};
export const relationWord = (k: string): string => RELATIONS[k]?.[0] ?? words(k);
/** A path from a screen or a job down to a table, not a link written in the code. */
export const isPath = (word: string | null): boolean =>
  word !== null && (RELATIONS.reaches_data as readonly string[]).includes(word);
export const inverseWord = (k: string): string => RELATIONS[k]?.[1] ?? `${words(k)}, venu de`;

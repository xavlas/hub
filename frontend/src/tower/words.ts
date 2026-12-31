// The words of the tower (one French term per concept, SPEC 3.6 of the tower mockups) and its dates. The hub keeps its
// own terms; a term this table does not know is shown as the hub wrote it, so that something new stays visible.

const word =
  (table: Readonly<Record<string, string>>) =>
  (term: string | null | undefined): string =>
    term == null ? "" : (table[term] ?? term);

/** Kinds of a landscape part, singular. */
export const KIND_WORDS: Readonly<Record<string, string>> = {
  service: "service",
  front: "écran",
  batch: "traitement par lots",
  worker: "tâche de fond",
  function: "fonction",
  cli: "outil",
  server: "serveur",
  library: "bibliothèque",
  external_system: "système externe",
};
export const kindWord = word(KIND_WORDS);

/** The state of a version of a graph model. */
export const statusWord = word({ published: "publiée", deprecated: "dépréciée" });

/** The groups of the Genre grouping. */
export const KIND_GROUPS: Readonly<Record<string, string>> = {
  service: "Services",
  front: "Écrans",
  batch: "Traitements par lots",
  worker: "Tâches de fond",
  function: "Fonctions",
  cli: "Outils",
  server: "Serveurs",
  library: "Bibliothèques",
  external_system: "Systèmes externes",
};
export const kindGroup = word(KIND_GROUPS);

/** Link types of view:parts_map (« appel », « route », « file », « utilise ») and of view:part_components (« code »). */
export const LINK_WORDS: Readonly<Record<string, string>> = {
  calls_remote: "appel",
  calls_ajax: "appel",
  routes_to: "route",
  queue: "file",
  uses_library: "utilise",
  talks_to: "échange",
  code: "code",
};
export const linkWord = word(LINK_WORDS);

/** Said once on a screen that counts what leads to a table: a path is a possibility, not a run. */
/** Added to an absence: the hub reads the names in the code of the database, not who runs it nor what it does there. */
export const CITED = "Du code de la base la cite : à vérifier.";
/** The programs of the database whose code names a table (link « references »). */
export const DATABASE_CODE: ReadonlySet<string> = new Set([
  "procedure",
  "function",
  "package",
  "package_body",
  "trigger",
]);
export const CALLS_ONLY = "Le hub suit les appels du code, pas les conditions qui les déclenchent.";

export const LEVEL_WORDS: Readonly<Record<string, string>> = {
  hypothesis: "hypothèse",
  asserted: "affirmé",
  confirmed: "confirmé",
  gap: "non résolu",
};
export const levelWord = word(LEVEL_WORDS);

/** Forms of a stored view. */
export const PRESENTATION_WORDS: Readonly<Record<string, string>> = {
  map: "carte",
  diagram: "schéma",
  table: "tableau",
  paths: "chemins",
  bpmn: "processus",
};
export const presentationWord = word(PRESENTATION_WORDS);

export const COVERAGE_WORDS: Readonly<Record<string, string>> = { complete: "complet", partial: "partiel" };
export const coverageWord = word(COVERAGE_WORDS);

/** Natures of what is pending (list_pending_decisions). */
export const NATURE_WORDS: Readonly<Record<string, string>> = {
  question_to_ask: "question à poser",
  material_to_provide: "pièce à fournir",
  agent_work: "travail d'agent",
  governance_decision: "décision",
};
export const natureWord = word(NATURE_WORDS);

/** What a key allows. */
export const RIGHTS_WORDS: Readonly<Record<string, string>> = {
  read: "lit les graphes",
  read_propose: "lit et propose des écritures",
  grant: "lit, écrit et accorde",
};
export const rightsWord = word(RIGHTS_WORDS);

/** « 1 graphe », « 2 graphes »; `many` when the plural is not singular + s. */
export function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n > 1 ? many : one}`;
}

const grouped = new Intl.NumberFormat("fr-FR");
/** « 1 200 fichiers », thin spaces between the thousands; 0 and 1 are singular. */
export function plural(n: number, one: string, many = one === "" ? "" : `${one}s`): string {
  return `${grouped.format(n)} ${n > 1 ? many : one}`;
}
export const number = (n: number): string => grouped.format(n);

const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

/** « 11 h 15 », local time. */
export function clock(iso: string): string {
  const d = new Date(iso);
  return `${d.getHours()} h ${String(d.getMinutes()).padStart(2, "0")}`;
}

/** « 17 déc. », with the year when it is not the current one. */
export function day(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const y = d.getFullYear() === now.getFullYear() ? "" : ` ${d.getFullYear()}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${y}`;
}

/** « à l'instant », « il y a 5 min », « il y a 2 h » under 24 h, else « le 17 déc. ». */
export function since(iso: string | null, now: Date = new Date()): string {
  if (iso === null) return "jamais";
  const ms = now.getTime() - new Date(iso).getTime();
  if (Number.isNaN(ms)) return iso;
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  if (min < 24 * 60) return `il y a ${Math.floor(min / 60)} h`;
  return `le ${day(iso, now)}`;
}

/** How recent a date is, from 1 (now) to 0 (30 days ago or more): the arc of « relu ». */
export function freshness(iso: string, now: Date = new Date()): number {
  const days = (now.getTime() - new Date(iso).getTime()) / 86_400_000;
  return Number.isNaN(days) ? 0 : Math.min(1, Math.max(0, 1 - days / 30));
}

/** « 11 h 15 » the same day, else « 17 déc. » (meta lines of cards and rows). */
export function when(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const today =
    d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  return today ? clock(iso) : day(iso, now);
}

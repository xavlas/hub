// What realises a task of a process, in the client's words: the screens, URLs, services, code and tables that the
// links ui_realizes, engine_realizes, implemented_by and uses_data (and the paths of view:task_code_paths) lead to.
// Pure functions shared by the diagram's overlays, the « Réalisé par » section of the panel and the grouped paths.
// The kind of an element comes from its node type; nothing is counted that the hub does not hold as a link.
import type { ElementView, EndpointView } from "@kanopai/server/contract";
import { typeLabel } from "../labels.ts";

/** What the hub's `realized_unverified` says to a person: the task is realised, but only through a guessed link. */
export const UNVERIFIED_LINE = "réalisation à vérifier : le lien est une hypothèse";

/** The second sentence of the realisation when every realising link is a guess. */
export const UNVERIFIED_SENTENCE = "Le lien est une hypothèse : à vérifier par la seconde passe.";

export type RealiserKind = "screen" | "url" | "service" | "code" | "table";

/** The kinds in the order they are said: the screens first, the data last. */
export const REALISER_KINDS = ["screen", "url", "service", "code", "table"] as const satisfies readonly RealiserKind[];

const KIND_OF_NODE_TYPE: Record<string, RealiserKind> = {
  template: "screen",
  entry_point: "url",
  transaction: "service",
  action: "service",
  step: "service",
  check: "service",
  method: "code",
  class: "code",
  file: "code",
  function: "code",
  table: "table",
  view: "table",
  materialized_view: "table",
  column: "table",
};

const KIND_OF_LINK_TYPE: Record<string, RealiserKind> = {
  ui_realizes: "screen",
  engine_realizes: "service",
  implemented_by: "code",
  uses_data: "table",
};

/** The links that say what realises a task: the realising element is the source of the first three, the target of the last. */
export const REALISING_LINK_TYPES = Object.keys(KIND_OF_LINK_TYPE);

export const KIND_TITLE: Record<RealiserKind, string> = {
  screen: "Écrans",
  url: "URL",
  service: "Services",
  code: "Code",
  table: "Tables",
};

const UNIT: Record<RealiserKind, readonly [string, string]> = {
  screen: ["écran", "écrans"],
  url: ["URL", "URL"],
  service: ["service", "services"],
  code: ["méthode", "méthodes"],
  table: ["table", "tables"],
};

/** Kinds of a node type; the link type decides for a type the table does not know. */
export function kindOf(nodeType: string, linkType?: string): RealiserKind | null {
  return KIND_OF_NODE_TYPE[nodeType] ?? (linkType === undefined ? null : (KIND_OF_LINK_TYPE[linkType] ?? null));
}

/** The node type that a kind is mostly made of: a list tags the elements of any other type. */
export const TYPICAL_TYPE: Record<RealiserKind, string> = {
  screen: "template",
  url: "entry_point",
  service: "transaction",
  code: "method",
  table: "table",
};

/** The type of a node, in French, for the tag of a list item (« écran », « URL », « méthode »). */
export const typeWord = (nodeType: string): string => typeLabel(nodeType);

export interface Realiser {
  id: string;
  label: string;
  type: string;
  graph_id: string;
  natural_key: string;
  /** The type of the link that realises, or uses data. */
  linkType: string;
  /** The status of that link. */
  linkStatus: ElementView["status"];
}

export type Realisation = Partial<Record<RealiserKind, Realiser[]>>;

const endOf = (link: ElementView, taskId: string): EndpointView | undefined => {
  if (link.type === "uses_data") return link.source?.id === taskId ? link.target : undefined;
  return link.target?.id === taskId ? link.source : undefined;
};

/**
 * What realises an element, grouped by kind, from links that touch it: the elements that implement it (ui_realizes,
 * engine_realizes, implemented_by, towards it) and the tables it uses (uses_data, away from it). A link that is a gap or
 * leads to an unresolved reference realises nothing and is not counted; an element that several links name counts once.
 */
export function realisationOf(links: readonly ElementView[], taskId: string): Realisation {
  const out: Realisation = {};
  const seen = new Set<string>();
  for (const l of links) {
    if (l.retired || l.status === "gap" || !REALISING_LINK_TYPES.includes(l.type)) continue;
    const end = endOf(l, taskId);
    if (end === undefined || end.retired || end.type === "unresolved_reference") continue;
    const kind = kindOf(end.type, l.type);
    if (kind === null || seen.has(`${kind}:${end.id}`)) continue;
    seen.add(`${kind}:${end.id}`);
    out[kind] = [
      ...(out[kind] ?? []),
      {
        id: end.id,
        label: end.label,
        type: end.type,
        graph_id: end.graph_id,
        natural_key: end.natural_key,
        linkType: l.type,
        linkStatus: l.status,
      },
    ];
  }
  return out;
}

/** The ends the realising links name but the hub could not resolve (a link that is a gap, an unresolved reference). */
export function unresolvedOf(links: readonly ElementView[], taskId: string): EndpointView[] {
  const out: EndpointView[] = [];
  for (const l of links) {
    if (l.retired || !REALISING_LINK_TYPES.includes(l.type)) continue;
    const end = endOf(l, taskId);
    if (end === undefined || end.retired) continue;
    if ((l.status === "gap" || end.type === "unresolved_reference") && !out.some((o) => o.id === end.id)) out.push(end);
  }
  return out;
}

export const isEmpty = (r: Realisation): boolean => REALISER_KINDS.every((k) => (r[k]?.length ?? 0) === 0);

type Kinds = Partial<Record<RealiserKind, readonly { type: string }[]>>;

/** The count of each kind with its unit: « 2 écrans », « 1 service », « 3 éléments de code », the empty kinds left out. */
function partsOf(r: Kinds): string[] {
  return REALISER_KINDS.flatMap((k) => {
    const items = r[k] ?? [];
    if (items.length === 0) return [];
    const onlyMethods = k !== "code" || items.every((i) => i.type === "method");
    if (!onlyMethods) return [`${items.length} ${items.length === 1 ? "élément" : "éléments"} de code`];
    const [one, many] = UNIT[k];
    return [`${items.length} ${items.length === 1 ? one : many}`];
  });
}

/** « 2 écrans · 1 service · 9 tables »: the count of each kind, in the order of REALISER_KINDS, the empty ones left out. */
export const summaryOf = (r: Kinds): string => partsOf(r).join(" · ");

/**
 * What realises an element in one short sentence: « Réalisé par 2 services, 2 méthodes et 9 tables. », and, when the hub
 * says every realising link is a guess, « Le lien est une hypothèse : à vérifier par la seconde passe. ». Empty when
 * nothing realises it.
 */
export function sentenceOf(r: Kinds, unverified: boolean): string {
  const parts = partsOf(r);
  if (parts.length === 0) return "";
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} et ${parts.at(-1)}`;
  return `Réalisé par ${list}.${unverified ? ` ${UNVERIFIED_SENTENCE}` : ""}`;
}

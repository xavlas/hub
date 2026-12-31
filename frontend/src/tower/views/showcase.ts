// The showcase views of the Vues screen (VIEWS-BRIEF 8.4): what each answers, where it opens, the delivered
// views it reads, and why a hub cannot fill one (decision 11: a card the hub cannot fill stays, greyed, with its
// reason). Also DRAWN_BY: which drawing draws a view's rows. Nothing in the hub names a drawing in lot 1.
import type { HubStatus } from "../api/types.ts";
import { changePath, mapPath, processPath, sequencePath, towerViewPath } from "../paths.ts";

export type ShowcaseId = "sequence" | "map" | "process" | "change" | "reach";
export type Drawing = "sequence" | "map" | "process" | "change";

export interface Showcase {
  id: ShowcaseId;
  name: string;
  question: string;
  /** What the view opens on, in words that hold on every hub (the subject itself is read when the view opens). */
  opensOn: string;
  path: string;
  /** Delivered views it reads: one missing from the hub greys the card. */
  views: readonly string[];
}

export const SHOWCASES: readonly Showcase[] = [
  {
    id: "sequence",
    name: "Séquence d'un parcours",
    question: "Qui appelle qui, dans quel ordre.",
    opensOn: "le point d'entrée qui appelle le plus",
    path: sequencePath(),
    views: ["view:sequence_entries", "view:remote_sequence", "view:code_sequence"],
  },
  {
    id: "map",
    name: "Qui appelle qui",
    question: "Les applications et leurs appels, par étages.",
    opensOn: "toute la plateforme",
    path: mapPath(),
    views: ["view:parts_map", "view:part_components"],
  },
  {
    id: "change",
    name: "Ce qu'un changement touche",
    question: "Écrans, code et données atteints depuis une table.",
    opensOn: "la table la plus atteinte",
    path: changePath(),
    views: ["view:tables_reached", "view:table_use", "view:table_reach"],
  },
  {
    // a stored view opened like any other: its columns choose the drawing (form.ts)
    id: "reach",
    name: "Ce que touche un écran ou un traitement",
    question: "Les tables qu'il peut écrire ou lire, et par quel code.",
    opensOn: "celui qui atteint le plus de tables",
    path: towerViewPath("view:screen_reach"),
    views: ["view:screen_reach"],
  },
  {
    id: "process",
    name: "Schéma d'un processus",
    question: "Les tâches d'un processus et le code qui les réalise.",
    opensOn: "le premier processus lu",
    path: processPath(),
    views: ["view:process_flow", "view:process_bpmn", "view:task_code_paths"],
  },
];

export const DRAWN_BY: Readonly<Record<string, Drawing>> = {
  "view:remote_sequence": "sequence",
  "view:code_sequence": "sequence",
  "view:parts_map": "map",
  "view:part_components": "map",
  "view:process_flow": "process",
  "view:table_reach": "change",
  "view:table_use": "change",
};

/** Every delivered view a showcase reads: the others serve the agent and are not listed on Vues. */
export const SHOWCASE_VIEWS: ReadonlySet<string> = new Set(SHOWCASES.flatMap((s) => s.views));

const GRAPH_REASONS: Readonly<Record<ShowcaseId, { needs: readonly string[]; reason: string }>> = {
  sequence: { needs: ["web_ui", "technical"], reason: "aucun point d'entrée lu dans ce hub" },
  map: { needs: ["landscape"], reason: "aucune carte des applications dans ce hub" },
  process: { needs: ["process"], reason: "aucun processus lu dans ce hub" },
  change: { needs: ["database"], reason: "aucune base de données lue dans ce hub" },
  reach: { needs: ["database"], reason: "aucune base de données lue dans ce hub" },
};

export const MISSING_VIEW = "vue absente de ce hub : mettre le hub à jour";

/**
 * Why the hub cannot fill a showcase, in one sentence; null when it can. A missing graph is said first: updating the
 * hub would not bring it. `held` is the set of view keys of /app/api/views; null while it is read.
 */
export function showcaseReason(
  id: ShowcaseId,
  status: Pick<HubStatus, "graphs"> | undefined,
  held: ReadonlySet<string> | null,
): string | null {
  const { needs, reason } = GRAPH_REASONS[id];
  if (status !== undefined) {
    const ontologies = new Set(status.graphs.map((g) => g.ontology));
    if (needs.some((o) => !ontologies.has(o))) return reason;
  }
  const showcase = SHOWCASES.find((s) => s.id === id);
  if (held !== null && showcase?.views.some((v) => !held.has(v))) return MISSING_VIEW;
  return null;
}

/** « 22 autres vues servent à l'agent ; elles ne s'affichent pas ici. » */
export function othersLine(shipped: readonly { key: string }[]): string | null {
  const n = shipped.filter((v) => !SHOWCASE_VIEWS.has(v.key)).length;
  if (n === 0) return null;
  return n === 1
    ? "Une autre vue sert à l'agent ; elle ne s'affiche pas ici."
    : `${n} autres vues servent à l'agent ; elles ne s'affichent pas ici.`;
}

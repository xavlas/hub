// What the Views screens say about a stored view: its French title (the shipped views keep English names in the hub,
// SPEC 2.4), who wrote it and when, its declared parameters and the values an opened view runs with.
import type { TowerView } from "../api/types.ts";
import { when } from "../words.ts";

/** French titles of the views shipped with the hub, keyed by view key. A view not listed keeps the name it was given. */
export const VIEW_TITLES: Readonly<Record<string, string>> = {
  "view:parts_map": "Carte des applications",
  "view:parts_status": "État des applications",
  "view:unread_material": "Ce que le hub n'a pas lu",
  "view:system_map": "Carte du système",
  "view:application_layers": "Strates du code d'une application",
  "view:component_map": "Code le plus relié d'une application",
  "view:entry_point_chain": "Chaîne d'un point d'entrée",
  "view:table_writers": "Qui peut atteindre une table",
  "view:chain_coverage": "Couverture de la chaîne",
  "view:code_reach_up": "Ce qui atteint ce code",
  "view:datum_whereabouts": "Où vit une donnée",
  "view:tables_without_ddl": "Tables sans schéma",
  "view:to_review": "À revoir",
  "view:rules_coverage": "Règles sans parcours",
  "view:rule_map": "Carte d'une règle",
  "view:rule_perimeter": "Périmètre d'une règle",
  "view:task_code_paths": "Ce qui réalise chaque tâche",
  "view:process_bpmn": "Schéma d'un processus",
  "view:process_target_coverage": "Couverture d'un processus cible",
  "view:perimeter_resources": "Ressources d'un périmètre",
  "view:initiative_impacts": "Impacts d'une initiative",
  "view:initiative_impact_perimeter": "Périmètre d'un impact",
  "view:initiative_anchoring": "Points d'ancrage d'une initiative",
  "view:initiative_epics": "Épopées d'une initiative",
  "view:part_components": "Composants d'une application",
  "view:part_types": "Types d'une application",
  "view:type_methods": "Méthodes d'un type",
  "view:remote_sequence": "Appels entre applications depuis un point d'entrée",
  "view:code_sequence": "Appels dans une application depuis un point d'entrée",
  "view:sequence_entries": "Points d'entrée dont le hub a le code",
  "view:process_flow": "Éléments d'un processus",
  "view:tables_reached": "Tables atteintes par le code",
  "view:table_reach": "Ce qui peut atteindre une table",
  "view:table_use": "Qui peut écrire ou lire une table",
  "view:screen_reach": "Ce que touche un écran ou un traitement",
  "view:map_elements": "Éléments de tous les graphes d'une plateforme",
  "view:map_links": "Liens d'un graphe entre ces éléments",
  "view:map_members": "Membres d'éléments choisis",
  "view:map_search": "Noms d'une plateforme qui contiennent un mot",
  "view:map_thread": "Liens d'une méthode, d'une colonne ou d'un bouton",
  "view:map_points": "Noms de ce que contient chaque élément d'un graphe",
};

export function viewTitle(v: Pick<TowerView, "key" | "name">): string {
  return VIEW_TITLES[v.key] ?? v.name;
}

/** « agent · 11 h 15 » on a card. */
export function authorLine(v: Pick<TowerView, "author" | "created_at">, now: Date = new Date()): string {
  return `${v.author} · ${when(v.created_at, now)}`;
}

/** The blue line under an opened view's title: « par l'agent, 11 h 15 », « livrée avec le hub ». */
export function byLine(v: Pick<TowerView, "author" | "created_at" | "shipped">, now: Date = new Date()): string {
  if (v.shipped) return "livrée avec le hub";
  const who = v.author === "agent" ? "l'agent" : v.author;
  return `par ${who}, ${when(v.created_at, now)}`;
}

export interface Parameter {
  name: string;
  type: string;
  optional: boolean;
}

/** "name:type" or "name:type?". */
export function parseParameters(declared: readonly string[]): Parameter[] {
  return declared.map((d) => {
    const optional = d.endsWith("?");
    const [name = "", type = "string"] = (optional ? d.slice(0, -1) : d).split(":");
    return { name, type, optional };
  });
}

export type Values = Record<string, string | number | boolean>;

/**
 * The values the view runs with: those of the address, typed as the view declares them, and the current platform for
 * an application parameter left out (the gallery opens a view without values). `missing` names the required
 * parameters still without a value: the view waits for them.
 */
export function runValues(
  parameters: readonly Parameter[],
  query: URLSearchParams,
  platformKey: string | null,
): { values: Values; missing: string[] } {
  const values: Values = {};
  const missing: string[] = [];
  for (const p of parameters) {
    let raw = query.get(p.name);
    if ((raw === null || raw === "") && p.name === "application" && platformKey !== null) raw = platformKey;
    if (raw === null || raw === "") {
      if (!p.optional) missing.push(p.name);
      continue;
    }
    if (p.type === "integer") {
      const n = Number(raw);
      if (Number.isInteger(n)) values[p.name] = n;
      else if (!p.optional) missing.push(p.name);
    } else if (p.type === "boolean") values[p.name] = raw === "true";
    else values[p.name] = raw;
  }
  return { values, missing };
}

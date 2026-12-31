// The routes of the tower, under the router basename /app: /app opens the Explorer.
export const TOWER_PATHS = {
  explorer: "/",
  views: "/vues",
  /** The four showcase views: static paths, ranked by the router above the slug of any view. */
  sequence: "/vues/parcours",
  map: "/vues/appels",
  process: "/vues/processus",
  change: "/vues/changement",
  /** One view opened, by its slug (the natural key without "view:"). */
  view: "/vues/:slug",
  catalog: "/catalogue",
  hub: "/hub",
} as const;

export type TowerEntry = "explorer" | "views" | "catalog" | "hub";

/**
 * The Explorer, centred on an application when one is given (any application name anywhere opens it this way):
 * `?application=<slug>`, and `&depth=` when deeper than 1.
 */
export function explorerPath(
  application?: string,
  depth?: 1 | 2 | 3,
  by: "application" | "component" = "application",
): string {
  if (application === undefined) return TOWER_PATHS.explorer;
  // the Explorer of a monolith whose survey declared components chooses a component, not the application
  const q = new URLSearchParams({ [by]: application });
  if (depth !== undefined && depth > 1) q.set("depth", String(depth));
  return `/?${q}`;
}

/** An opened view, with parameter values for it to run with. */
export function towerViewPath(view: string, parameters: Readonly<Record<string, string>> = {}): string {
  const slug = view.startsWith("view:") ? view.slice(5) : view;
  const q = new URLSearchParams(parameters).toString();
  return `/vues/${encodeURIComponent(slug)}${q === "" ? "" : `?${q}`}`;
}

/** Catalog with one ontology chosen. */
export function catalogPath(ontology?: string): string {
  return ontology === undefined ? TOWER_PATHS.catalog : `/catalogue?${new URLSearchParams({ ontologie: ontology })}`;
}

function withQuery(path: string, q: Readonly<Record<string, string | undefined>>): string {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== "") s.set(k, v);
  const t = s.toString();
  return t === "" ? path : `${path}?${t}`;
}

/** Séquence d'un parcours, from an entry point. */
export function sequencePath(q: { point?: string; niveau?: "classes" } = {}): string {
  return withQuery(TOWER_PATHS.sequence, q);
}

/** Qui appelle qui. */
export function mapPath(q: { liens?: "tous" } = {}): string {
  return withQuery(TOWER_PATHS.map, q);
}

/** Schéma d'un processus. */
export function processPath(q: { processus?: string } = {}): string {
  return withQuery(TOWER_PATHS.process, q);
}

/** Ce qu'un changement touche, from a table. */
export function changePath(q: { table?: string } = {}): string {
  return withQuery(TOWER_PATHS.change, q);
}

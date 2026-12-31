// What the Explorer draws, computed on screen from the rows of view:parts_map (SPEC 2.3 of the tower mockups): the
// applications as nodes sized by their neighbours, one edge per ordered pair, the floors (« étages ») and the loops
// (« boucles », strongly connected components). Nothing here is stored in the hub; every value comes from the rows.
import type { Level, LinkType, MapLink, PartsMap } from "../api/mcp.ts";
import { appRadius } from "../graph/draw.ts";
import { stronglyConnected } from "./structure.ts";

export interface AppNode {
  id: string;
  label: string;
  kind: string;
  /** Read in part by the web reader (hub status): drawn dashed, no floor. */
  partial: boolean;
  /** Distinct applications it depends on. */
  deps: number;
  /** Distinct applications that depend on it (« utilisée par n »). */
  used: number;
  r: number;
  /** null: read in part, its floor is not known. */
  floor: number | null;
  /** Index in ExplorerModel.loops, or null. */
  loop: number | null;
}

/** One edge per ordered pair of drawn nodes, summing the links of every type and level between them. */
export interface PairEdge {
  source: string;
  target: string;
  /** The link types it sums, in the order met. */
  links: LinkType[];
  /** hypothesis or confirmed only when every link is; else asserted. */
  level: Level;
  count: number;
  /** Only gateway routes: drawn as the background line. */
  route: boolean;
  /** A link also runs the other way: both edges bow. */
  two: boolean;
}

export interface Library {
  slug: string;
  label: string;
  /** Applications that use it. */
  users: number;
}

export interface ExplorerModel {
  apps: AppNode[];
  byId: ReadonlyMap<string, AppNode>;
  edges: PairEdge[];
  /** Strongly connected components of two members or more, largest first; members by name. */
  loops: string[][];
  maxFloor: number;
  /** Pairs whose link runs from a floor to a higher one: against the main direction the floors follow. */
  upward: number;
  /** The twelve most used: their labels show at rest. */
  top: ReadonlySet<string>;
  /** Not drawn: they link to nearly every application; the sheet names them. */
  libraries: Library[];
  notDrawn: string | null;
}

const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The loops: components of two members or more, largest first, members by name. */
export function loopsOf(ids: readonly string[], edges: readonly { source: string; target: string }[]): string[][] {
  return stronglyConnected(ids, edges)
    .filter((c) => c.length > 1)
    .map((c) => [...c].sort(byName))
    .sort((a, b) => b.length - a.length || byName(a[0] as string, b[0] as string));
}

/** A link that may carry how many calls it stands for (one when it does not say). */
export interface CountedEdge {
  source: string;
  target: string;
  count?: number;
}

/**
 * The links the floors follow. In a monolith nearly every component calls every other, so one loop holds them all and
 * would put them on one floor. Between two nodes that call each other, only the direction with more links counts; a
 * loop still closed loses its weakest links until it opens. Links of equal strength leave the loop on one floor.
 */
export function mainDirection<E extends CountedEdge>(ids: readonly string[], edges: readonly E[]): E[] {
  const weight = (e: CountedEdge) => e.count ?? 1;
  const byPair = new Map(edges.map((e) => [`${e.source}\u0000${e.target}`, weight(e)]));
  let kept = edges.filter((e) => weight(e) >= (byPair.get(`${e.target}\u0000${e.source}`) ?? 0));
  for (;;) {
    const loopOf = new Map<string, number>();
    stronglyConnected(ids, kept).forEach((c, i) => {
      if (c.length > 1) for (const id of c) loopOf.set(id, i);
    });
    const within = new Map<number, E[]>();
    for (const e of kept) {
      const l = loopOf.get(e.source);
      if (l === undefined || l !== loopOf.get(e.target) || e.source === e.target) continue;
      const list = within.get(l);
      if (list === undefined) within.set(l, [e]);
      else list.push(e);
    }
    const drop = new Set<E>();
    for (const own of within.values()) {
      const weights = own.map(weight);
      const least = Math.min(...weights);
      if (least < Math.max(...weights)) for (const e of own) if (weight(e) === least) drop.add(e);
    }
    if (drop.size === 0) return kept;
    kept = kept.filter((e) => !drop.has(e));
  }
}

/**
 * The floor of each node: 0 when it depends on nothing, else one above the highest floor it depends on, following the
 * main direction of the links; the members of a loop of equal links share one floor. A node read in part has no floor
 * (null): what it depends on is not known; another node that depends on it counts it as floor 0.
 */
export function floorsOf(
  ids: readonly string[],
  all: readonly CountedEdge[],
  partial: ReadonlySet<string> = new Set(),
): Map<string, number | null> {
  const edges = mainDirection(ids, all);
  const comps = stronglyConnected(ids, edges);
  const compOf = new Map<string, number>();
  comps.forEach((c, i) => {
    for (const id of c) compOf.set(id, i);
  });
  const out = new Map<number, Set<number>>(comps.map((_, i) => [i, new Set()]));
  for (const e of edges) {
    const a = compOf.get(e.source);
    const b = compOf.get(e.target);
    if (a === undefined || b === undefined || a === b) continue;
    // what a node read in part depends on is not known: its own edges do not place it
    if (comps[a]?.every((id) => partial.has(id))) continue;
    out.get(a)?.add(b);
  }
  // Tarjan emits a component after every component it reaches: one pass in emission order settles every floor
  const floor: number[] = [];
  comps.forEach((_, i) => {
    let f = 0;
    for (const b of out.get(i) ?? []) {
      const below = comps[b]?.every((id) => partial.has(id)) ? 0 : (floor[b] as number);
      f = Math.max(f, below + 1);
    }
    floor[i] = f;
  });
  return new Map(ids.map((id) => [id, partial.has(id) ? null : (floor[compOf.get(id) as number] as number)]));
}

const LEVEL_ORDER: Readonly<Record<Level, number>> = { hypothesis: 0, asserted: 1, confirmed: 2 };

/** Sums the links of a platform's map into one edge per ordered pair of drawn nodes. */
export function pairEdges(links: readonly MapLink[], drawn: ReadonlySet<string>): PairEdge[] {
  const pairs = new Map<string, PairEdge & { levels: Set<Level> }>();
  for (const l of links) {
    if (l.link === "uses_library" || !drawn.has(l.source) || !drawn.has(l.target) || l.source === l.target) continue;
    const key = `${l.source}\u0000${l.target}`;
    let p = pairs.get(key);
    if (p === undefined) {
      p = {
        source: l.source,
        target: l.target,
        links: [],
        level: l.level,
        count: 0,
        route: true,
        two: false,
        levels: new Set(),
      };
      pairs.set(key, p);
    }
    if (!p.links.includes(l.link)) p.links.push(l.link);
    p.levels.add(l.level);
    p.count += l.count;
    if (l.link !== "routes_to") p.route = false;
  }
  const out: PairEdge[] = [];
  for (const p of pairs.values()) {
    const { levels, ...edge } = p;
    // one level for the drawing: a dashed hypothesis line only when every link between them is one
    const lowest = [...levels].sort((a, b) => LEVEL_ORDER[a] - LEVEL_ORDER[b]);
    edge.level = levels.size === 1 ? (lowest[0] as Level) : "asserted";
    edge.two = pairs.has(`${p.target}\u0000${p.source}`);
    out.push(edge);
  }
  return out;
}

/** The model of the Explorer from a platform's map and the applications read in part. */
export function buildModel(map: PartsMap, readInPart: ReadonlySet<string> = new Set()): ExplorerModel {
  const shown = map.parts.filter((p) => p.kind !== "library");
  const ids = shown.map((p) => p.slug);
  const drawn = new Set(ids);
  const edges = pairEdges(map.links, drawn);
  const deps = new Map<string, Set<string>>();
  const users = new Map<string, Set<string>>();
  for (const e of edges) {
    if (!deps.has(e.source)) deps.set(e.source, new Set());
    if (!users.has(e.target)) users.set(e.target, new Set());
    deps.get(e.source)?.add(e.target);
    users.get(e.target)?.add(e.source);
  }
  const partial = new Set(ids.filter((id) => readInPart.has(id)));
  const floors = floorsOf(ids, edges, partial);
  const loops = loopsOf(ids, edges);
  const loopOf = new Map<string, number>();
  loops.forEach((l, i) => {
    for (const id of l) loopOf.set(id, i);
  });
  const apps: AppNode[] = shown.map((p) => {
    const d = deps.get(p.slug)?.size ?? 0;
    const u = users.get(p.slug)?.size ?? 0;
    return {
      id: p.slug,
      label: p.label,
      kind: p.kind,
      partial: partial.has(p.slug),
      deps: d,
      used: u,
      r: appRadius(d + u),
      floor: floors.get(p.slug) ?? null,
      loop: loopOf.get(p.slug) ?? null,
    };
  });
  const top = new Set(
    [...apps]
      // the largest discs first: a big dot with no name is the first thing a reader asks about
      .sort((a, b) => b.deps + b.used - (a.deps + a.used) || b.used - a.used || byName(a.id, b.id))
      .slice(0, 12)
      .map((a) => a.id),
  );
  const libraries = map.parts
    .filter((p) => p.kind === "library")
    .map((p) => ({
      slug: p.slug,
      label: p.label,
      users: new Set(map.links.filter((l) => l.link === "uses_library" && l.target === p.slug).map((l) => l.source))
        .size,
    }))
    .sort((a, b) => b.users - a.users || byName(a.slug, b.slug));
  const maxFloor = Math.max(0, ...apps.map((a) => a.floor ?? 0));
  const upward = edges.filter((e) => {
    const from = floors.get(e.source) ?? null;
    const to = floors.get(e.target) ?? null;
    return from !== null && to !== null && from < to;
  }).length;
  return {
    apps,
    byId: new Map(apps.map((a) => [a.id, a])),
    edges,
    loops,
    maxFloor,
    upward,
    top,
    libraries,
    notDrawn: map.notDrawn,
  };
}

/**
 * The edges drawn by default on a dense map: the `k` strongest edges of each node (by count, either direction), so that
 * every linked node keeps a line. Floors and loops stay computed on every edge; only the drawing is thinned.
 */
export function strongestEdges<E extends { source: string; target: string; count: number; two: boolean }>(
  edges: readonly E[],
  k: number,
): E[] {
  const byNode = new Map<string, E[]>();
  for (const e of edges)
    for (const id of [e.source, e.target]) {
      if (!byNode.has(id)) byNode.set(id, []);
      byNode.get(id)?.push(e);
    }
  const keep = new Set<E>();
  for (const own of byNode.values())
    for (const e of [...own]
      .sort((a, b) => b.count - a.count || byName(a.source, b.source) || byName(a.target, b.target))
      .slice(0, k))
      keep.add(e);
  const kept = edges.filter((e) => keep.has(e));
  const pairs = new Set(kept.map((e) => `${e.source}\u0000${e.target}`));
  return kept.map((e) => ({ ...e, two: pairs.has(`${e.target}\u0000${e.source}`) }));
}

/** One row per neighbour, the link types and level of the pair; most links first. */
export interface Neighbour {
  id: string;
  links: LinkType[];
  level: Level;
  count: number;
}

export function neighbours(model: ExplorerModel, id: string): { deps: Neighbour[]; users: Neighbour[] } {
  const row = (e: PairEdge, other: string): Neighbour => ({
    id: other,
    links: e.links,
    level: e.level,
    count: e.count,
  });
  const order = (a: Neighbour, b: Neighbour) => b.count - a.count || byName(a.id, b.id);
  return {
    deps: model.edges
      .filter((e) => e.source === id)
      .map((e) => row(e, e.target))
      .sort(order),
    users: model.edges
      .filter((e) => e.target === id)
      .map((e) => row(e, e.source))
      .sort(order),
  };
}

/**
 * Distance of every node from the chosen one, up to `depth`, following edges both ways and the extra links (an
 * application to its types, a type to its methods, an application to its ghost). A gateway route is followed only from
 * or to the chosen node itself: otherwise the gateway would put every application at distance 2.
 */
export function distancesFrom(
  chosen: string,
  edges: readonly { source: string; target: string; route: boolean }[],
  depth: number,
  extra: readonly { source: string; target: string }[] = [],
): Map<string, number> {
  const next = new Map<string, [string, boolean][]>();
  const add = (a: string, b: string, route: boolean) => {
    if (!next.has(a)) next.set(a, []);
    if (!next.has(b)) next.set(b, []);
    next.get(a)?.push([b, route]);
    next.get(b)?.push([a, route]);
  };
  for (const e of edges) add(e.source, e.target, e.route);
  for (const e of extra) add(e.source, e.target, false);
  const out = new Map<string, number>([[chosen, 0]]);
  let ring = [chosen];
  for (let d = 1; d <= depth && ring.length > 0; d++) {
    const following: string[] = [];
    for (const u of ring) {
      for (const [v, route] of next.get(u) ?? []) {
        if (route && u !== chosen && v !== chosen) continue;
        if (out.has(v)) continue;
        out.set(v, d);
        following.push(v);
      }
    }
    ring = following;
  }
  return out;
}

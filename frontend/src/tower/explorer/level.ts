// One level of the Explorer: the circles a place shows, the links between them, and what the groupings make of them.
// Every calculation is on all the circles of the level, before Largeur keeps the largest ones, and never counts
// « + n autres » as a circle. Pure: the same graph and the same settings give the same level.
import type { Level as LinkLevel } from "../api/mcp.ts";
import { kindGroup } from "../words.ts";
import { CODE, DATABASE, elementKinds, FAMILIES, PROCESS, SCREENS, UNRANKED } from "./graphs.ts";
import { floorsOf } from "./model.ts";
import { type Atlas, isLarge, type Place, type PlaceKind } from "./places.ts";
import { levelsOf, structureOf } from "./structure.ts";
import type { Certainty, Element, World, WorldLink } from "./world.ts";

export type Breadth = 5 | 10 | 20 | "all";
export type Certain = "all" | "sure" | "hypothesis";
export type GroupBy = "none" | "families" | "floors" | "loops" | "kind";

/** The links between two circles, in one direction: the source needs the target. */
export interface Edge {
  source: string;
  target: string;
  kinds: string[];
  /** hypothesis or confirmed only when every link is; else asserted. */
  level: LinkLevel;
  count: number;
  hypotheses: number;
  confirmed: number;
  /** Only gateway routes: the background line. */
  route: boolean;
  two: boolean;
}

/** Past this many, « Tous » still keeps a circle for the others. */
export const ALL_MAX = 1000;
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export const keeps = (certain: Certain, level: Certainty): boolean =>
  certain === "all" || (certain === "hypothesis") === (level === "hypothesis" || level === "shared");

/** The links that count under Certitude, and how many other elements each element is linked to. */
export interface Links {
  list: readonly WorldLink[];
  /** Those only a shared program carries: to confirm, never drawn nor counted with the others. */
  shared: readonly WorldLink[];
  degree: Int32Array;
}

export function linksUnder(
  world: World,
  all: readonly WorldLink[],
  certain: Certain,
  hidden: ReadonlySet<number>,
): Links {
  const shown = (at: number) => !hidden.has(world.elements[at]?.graph ?? -1);
  const kept = all.filter((l) => keeps(certain, l.level) && shown(l.source) && shown(l.target));
  const list = kept.filter((l) => l.level !== "shared");
  const shared = kept.filter((l) => l.level === "shared");
  const size = world.elements.length;
  const seen = new Set<number>();
  const degree = new Int32Array(size);
  for (const l of list) {
    const pair = Math.min(l.source, l.target) * size + Math.max(l.source, l.target);
    if (seen.has(pair)) continue;
    seen.add(pair);
    degree[l.source] = (degree[l.source] as number) + 1;
    degree[l.target] = (degree[l.target] as number) + 1;
  }
  return { list, shared, degree };
}

/** One edge per ordered pair of circles. An element in two circles counts for the last one. */
export function edgesBetween(world: World, links: Links, circles: readonly Place[]): Edge[] {
  const owner = new Int32Array(world.elements.length).fill(-1);
  circles.forEach((c, i) => {
    for (const x of c.items) owner[x] = i;
  });
  const n = circles.length;
  const pairs = new Map<number, Edge>();
  for (const l of links.list) {
    const a = owner[l.source] as number;
    const b = owner[l.target] as number;
    if (a < 0 || b < 0 || a === b) continue;
    let e = pairs.get(a * n + b);
    if (e === undefined) {
      e = {
        source: (circles[a] as Place).id,
        target: (circles[b] as Place).id,
        kinds: [],
        level: "asserted",
        count: 0,
        hypotheses: 0,
        confirmed: 0,
        route: false,
        two: false,
      };
      pairs.set(a * n + b, e);
    }
    if (!e.kinds.includes(l.kind)) e.kinds.push(l.kind);
    e.count += l.count;
    if (l.level === "hypothesis") e.hypotheses += l.count;
    if (l.level === "confirmed") e.confirmed += l.count;
  }
  for (const [k, e] of pairs) {
    e.two = pairs.has((k % n) * n + Math.floor(k / n));
    e.level = e.hypotheses === e.count ? "hypothesis" : e.confirmed === e.count ? "confirmed" : "asserted";
  }
  return [...pairs.values()].sort((a, b) => byText(a.source, b.source) || byText(a.target, b.target));
}

/** The circles of a place without the hidden graphs; a circle left empty goes, unless it never held anything. */
export function visible(world: World, circles: readonly Place[], hidden: ReadonlySet<number>): Place[] {
  if (hidden.size === 0) return [...circles];
  const shown = (at: number) => !hidden.has(world.elements[at]?.graph ?? -1);
  return circles.flatMap((c) => {
    if (c.graph !== null) return hidden.has(c.graph) ? [] : [c];
    const items = c.items.filter(shown);
    return items.length === 0 && c.items.length > 0 ? [] : [items.length === c.items.length ? c : { ...c, items }];
  });
}

/** A graph other than the code, next to components: always drawn, whatever Largeur says. */
export const fixed = (c: Place): boolean => c.kind === "graph" && c.folder === undefined;

/**
 * The largest circles, and one for the others. A quarter more than Largeur is kept rather than a circle for two or
 * three. A screen or a command without a name in words comes after the others. Large circles rank by what they hold, elements by the elements they are linked to, members by their links.
 */
export function largest(
  world: World,
  place: Place,
  circles: readonly Place[],
  breadth: Breadth,
  degree: Int32Array,
): { shown: Place[]; rest: Place | null } {
  const limit = breadth === "all" ? ALL_MAX : breadth;
  const kept = circles.filter(fixed);
  const ranked = circles.filter((c) => !fixed(c));
  const weight = (c: Place) =>
    c.kind === "element"
      ? (degree[c.items[0] as number] ?? 0)
      : c.member !== undefined
        ? c.member.uses + c.member.usedBy
        : c.items.length;
  const order = new Map(ranked.map((c) => [c.id, weight(c)]));
  const coded = (c: Place) => c.kind === "element" && world.elements[c.items[0] as number]?.coded === true;
  ranked.sort(
    (a, b) =>
      Number(isLarge(b)) - Number(isLarge(a)) ||
      Number(coded(a)) - Number(coded(b)) ||
      (order.get(b.id) as number) - (order.get(a.id) as number) ||
      byText(a.name, b.name) ||
      byText(a.id, b.id),
  );
  if (ranked.length <= Math.max(limit * 1.25, limit + 1)) return { shown: [...ranked, ...kept], rest: null };
  const others = ranked.slice(limit);
  const one = new Set(others.map((o) => o.graph));
  return {
    shown: [...ranked.slice(0, limit), ...kept],
    rest: {
      id: `rest:${place.id}`,
      kind: "rest",
      name: others.length > 1 ? `+ ${others.length} autres` : "+ 1 autre",
      graph: one.size === 1 ? (others[0]?.graph ?? null) : null,
      items: [...new Set(others.flatMap((o) => o.items))],
      app: place.app,
      others,
    },
  };
}

// --- families ------------------------------------------------------------------------------------------------------

const DATA = "data";

export interface FamilySet {
  circles: Place[];
  /** Elements linked too little to belong to a family. */
  loose: number;
}

/** « Socle commun (base) »: the graph by the start of its own name. */
const commonBase = (graph: string): string =>
  `Socle commun (${(graph.split(" de ")[0] as string).replace(/^./, (c) => c.toLowerCase())})`;

const familyName = (area: string | null, head: string): string =>
  area === null ? `Autour de ${head}` : `${area}, autour de ${head}`;

/**
 * The component a family is named after: the one more than half of its elements belong to; else « Surtout X » for one
 * that holds a third of them and half as many again as the next; else none.
 */
export function areaOf(items: readonly number[], componentAt: (at: number) => string | null): string | null {
  const n = new Map<string | null, number>();
  for (const at of items) n.set(componentAt(at), (n.get(componentAt(at)) ?? 0) + 1);
  const [first, second] = [...n].sort((a, b) => b[1] - a[1]);
  if (first === undefined || first[0] === null) return null;
  if (first[1] > items.length / 2) return first[0];
  return first[1] >= items.length / 3 && first[1] >= 1.5 * (second?.[1] ?? 0) ? `Surtout ${first[0]}` : null;
}

/**
 * Test code by its folder, its file or its class, as projects name it (TU: « test unitaire » in French ones): no graph
 * records it. It names no family.
 */
export const isTest = (e: Pick<Element, "file" | "name">): boolean =>
  /(^|\/)(tests?|__tests__|specs?)\//i.test(e.file ?? "") ||
  /(^|\/)test_[^/]*$|[._-](test|spec)\.[^/]*$/i.test(e.file ?? "") ||
  /(^|\/)(TU|unittests?)\//.test(e.file ?? "") ||
  /^[CI]?(Test(?=[A-Z_])|TU(?=[A-Z][a-z]))|[a-z0-9_]Tests?$/.test(e.name);

/**
 * The families of a place, graph by graph: what nearly everything uses set apart, then the groups of elements that link
 * mostly to each other. A graph without families keeps one circle.
 */
export function familiesIn(atlas: Atlas, place: Place, links: Links, hidden: ReadonlySet<number>): FamilySet {
  const { world } = atlas;
  const byGraph = new Map<number, number[]>();
  for (const at of place.items) {
    const g = world.elements[at]?.graph as number;
    if (hidden.has(g)) continue;
    const list = byGraph.get(g);
    if (list === undefined) byGraph.set(g, [at]);
    else list.push(at);
  }
  const touches = new Set<number>();
  const isTable = (at: number) => world.graphs[world.elements[at]?.graph as number]?.ontology === DATABASE;
  for (const l of links.list) if (isTable(l.target) && !isTable(l.source)) touches.add(l.source);
  const circles: Place[] = [];
  let loose = 0;
  for (const [g, items] of [...byGraph].sort((a, b) => a[0] - b[0])) {
    const graph = world.graphs[g] as World["graphs"][number];
    const whole: Place = {
      id: `graph:${graph.id}@${place.app ?? ""}`,
      kind: "graph",
      name: graph.name,
      graph: g,
      items,
      app: place.app,
      ...(graph.ontology === CODE ? { folder: "" } : {}),
    };
    if (!FAMILIES.has(graph.ontology)) {
      circles.push(whole);
      continue;
    }
    const mine = new Set(items);
    const linked = new Set<number>();
    const own = links.list.filter((l) => mine.has(l.source) && mine.has(l.target));
    for (const l of own) linked.add(l.source).add(l.target);
    const code = graph.ontology === CODE;
    const s = structureOf(
      [...linked].map((at) => ({ id: String(at), group: code && touches.has(at) ? DATA : undefined })),
      own.map((l) => ({ source: String(l.source), target: String(l.target), weight: l.count })),
    );
    if (s.families.length === 0) {
      circles.push(whole);
      continue;
    }
    const split = s.transverse.some((t) => t.group === DATA) && s.transverse.some((t) => t.group === null);
    for (const t of s.transverse)
      circles.push({
        id: `base:${t.group ?? "all"}:${graph.id}@${place.id}`,
        kind: "base",
        name: !split ? commonBase(graph.name) : t.group === DATA ? "Objets métier partagés" : "Socle technique",
        graph: g,
        items: t.members.map(Number),
        app: place.app,
      });
    const spans = new Set(items.map((at) => atlas.componentAt(at))).size > 1;
    const heads = s.families.map((f) => {
      const members = f.map(Number);
      const fit = (at: number) => world.elements[at]?.coded !== true && !isTest(world.elements[at] as Element);
      return { members, area: spans ? areaOf(members, atlas.componentAt) : null, named: members.filter(fit) };
    });
    // two families around namesakes: a second element tells them apart
    const nameOf = (at: number | undefined) => (at === undefined ? "" : (world.elements[at]?.name ?? ""));
    const titles = heads.map((h) => familyName(h.area, nameOf(h.named[0] ?? h.members[0])));
    const seconds = new Set<string>();
    heads.forEach((h, i) => {
      const title = titles[i] as string;
      const second =
        titles.indexOf(title) === titles.lastIndexOf(title)
          ? undefined
          : h.named
              .slice(1)
              .map(nameOf)
              .find((n) => !title.endsWith(` ${n}`) && !seconds.has(`${title}\n${n}`));
      if (second !== undefined) seconds.add(`${title}\n${second}`);
      circles.push({
        id: `fam:${world.elements[h.members[0] as number]?.id}@${place.id}`,
        kind: "family",
        name: second === undefined ? title : `${title}, ${second}`,
        graph: g,
        items: h.members,
        app: place.app,
      });
    });
    loose += items.length - linked.size + s.loose.length;
  }
  return { circles, loose };
}

// --- levels, loops, kinds ------------------------------------------------------------------------------------------

export interface Band {
  key: string;
  title: string;
  sub: string | null;
  /** The circles on it, loops apart. */
  ids: string[];
  /** Each loop is one block on the band. */
  loops: Loop[];
}

export interface Loop {
  /** Members, most linked first. */
  ids: string[];
  /** The rows of a loop that holds more than half of the level, the ones that lean on the others first; else null. */
  rows: string[][] | null;
}

export interface Bands {
  bands: Band[];
  note: string | null;
}

export type Reading = "floors" | "clicks" | "steps";

/** How levels read here: screens in clicks from the way in, a process in steps, the rest in floors. */
export function readingOf(world: World, circles: readonly Place[]): Reading {
  const only = (ontology: string) =>
    circles.length > 0 && circles.every((c) => c.graph !== null && world.graphs[c.graph]?.ontology === ontology);
  return only(SCREENS) ? "clicks" : only(PROCESS) ? "steps" : "floors";
}

const BANDS_MAX = 7;

function loopsWith(ids: readonly string[], loops: readonly string[][], edges: readonly Edge[]): Loop[] {
  return loops.map((members) => {
    if (members.length <= ids.length / 2 || members.length < 6) return { ids: members, rows: null };
    const inside = new Set(members);
    const own = edges.filter((e) => inside.has(e.source) && inside.has(e.target));
    const floor = floorsOf(members, own);
    const rows = new Map<number, string[]>();
    for (const m of members) {
      const f = floor.get(m) ?? 0;
      rows.set(f, [...(rows.get(f) ?? []), m]);
    }
    return { ids: members, rows: [...rows].sort((a, b) => b[0] - a[0]).map(([, r]) => r) };
  });
}

/** The clicks from the way in: a screen nothing leads to, else the one that leads to the most. */
function clicks(ids: readonly string[], edges: readonly Edge[]): Map<string, number> {
  const next = new Map<string, string[]>(ids.map((id) => [id, []]));
  const led = new Set<string>();
  for (const e of edges) {
    next.get(e.source)?.push(e.target);
    led.add(e.target);
  }
  const out = new Map<string, number>();
  const walk = (starts: string[]) => {
    let ring = starts;
    for (const s of starts) out.set(s, 0);
    for (let d = 1; ring.length > 0; d++) {
      const following: string[] = [];
      for (const a of ring)
        for (const b of next.get(a) ?? [])
          if (!out.has(b)) {
            out.set(b, d);
            following.push(b);
          }
      ring = following;
    }
  };
  const ways = (id: string) => next.get(id)?.length ?? 0;
  walk(ids.filter((id) => !led.has(id) && ways(id) > 0));
  for (const id of [...ids].filter((x) => ways(x) > 0).sort((a, b) => ways(b) - ways(a) || byText(a, b)))
    if (!out.has(id)) walk([id]);
  for (const id of ids) if (!out.has(id)) out.set(id, 0);
  return out;
}

const s = (n: number) => (n > 1 ? "s" : "");

/** The circles that have a level: not the external places people read one by one. */
export const ranks = (world: World, c: Place): boolean =>
  c.graph === null || !UNRANKED.has(world.graphs[c.graph]?.ontology ?? "");

export interface Floors {
  rows: FloorRow[];
  /** The drawn level of each circle; a circle read in part, or one read alone, has none. */
  levelOf: ReadonlyMap<string, number>;
  /** Every loop, whole. */
  loops: string[][];
  /** What the loops mean, when every member is ringed in red, then when only the one looked at is. */
  ringed: { all: string; one: string } | null;
  notes: string[];
}

/** One level: a thin line with its circles on it. */
export interface FloorRow {
  key: string;
  title: string;
  ids: string[];
}

/**
 * A row per level, from those that lean on the others down to those that lean on nothing. Inside a loop, the strongest
 * links say the order (mainDirection), and the note says how many weaker ones go up.
 */
export function floorRows(
  world: World,
  circles: readonly Place[],
  edges: readonly Edge[],
  partial: ReadonlySet<string> = new Set(),
): Floors {
  const ranked = circles.filter((c) => ranks(world, c));
  const left = circles.length - ranked.length;
  const ids = ranked.map((c) => c.id);
  const reading = readingOf(world, ranked);
  // what a circle read in part needs is not known: its own links do not place it
  const own = edges.filter((e) => !partial.has(e.source));
  const lean = levelsOf(
    ids,
    own.map((e) => ({ source: e.source, target: e.target, weight: e.count })),
  );
  const { loops } = lean;
  const found =
    reading === "clicks" ? clicks(ids, own) : reading === "steps" ? lean.levelOf : floorsOf(ids, own, partial);
  const levelOf = new Map<string, number>();
  for (const id of ids) {
    const l = found.get(id);
    if (l != null && !partial.has(id)) levelOf.set(id, l);
  }
  const byLevel = new Map<number, string[]>();
  for (const [id, l] of levelOf) {
    const row = byLevel.get(l);
    if (row === undefined) byLevel.set(l, [id]);
    else row.push(id);
  }
  const title = (l: number): string =>
    reading === "clicks"
      ? l === 0
        ? "entrée"
        : `${l} clic${s(l)}`
      : reading === "steps"
        ? `étape ${l + 1}`
        : `étage ${l}`;
  const rows: FloorRow[] = [...byLevel]
    .sort((a, b) => (reading === "floors" ? b[0] - a[0] : a[0] - b[0]))
    .map(([l, on]) => ({ key: `level:${l}`, title: title(l), ids: on }));
  const unknown = ids.filter((id) => partial.has(id));
  if (unknown.length > 0) rows.push({ key: "level:partial", title: "lues en partie", ids: unknown });
  const notes: string[] = [];
  if (reading === "floors") {
    const upward = own.filter((e) => (levelOf.get(e.source) ?? 0) < (levelOf.get(e.target) ?? 0)).length;
    if (upward > 0)
      notes.push(
        `Étages dans le sens des liens les plus forts ; ${upward.toLocaleString("fr-FR")} ${upward > 1 ? "liens plus faibles remontent" : "lien plus faible remonte"}.`,
      );
  }
  if (reading === "clicks" && loops.length > 0) notes.push("Nombre de clics depuis l'entrée.");
  const looped = loops.reduce((n, l) => n + l.length, 0);
  const ringed =
    loops.length === 0 || reading === "steps"
      ? null
      : reading === "clicks"
        ? {
            all: "Cerclés de rouge : des écrans qui ramènent l'un à l'autre, ce qui est normal.",
            one: "Beaucoup d'écrans ramènent l'un à l'autre, ce qui est normal : cliquez sur l'un d'eux pour cercler les siens.",
          }
        : loops.length === 1
          ? {
              all: `Cerclés de rouge : ${looped} éléments qui dépendent les uns des autres.`,
              one: `${looped} éléments dépendent les uns des autres : cliquez sur l'un d'eux pour les cercler.`,
            }
          : {
              all: `Cerclés de rouge : ${looped} éléments pris dans ${loops.length} boucles, où ils dépendent les uns des autres.`,
              one: `${looped} éléments sont pris dans ${loops.length} boucles, où ils dépendent les uns des autres : cliquez sur l'un d'eux pour cercler la sienne.`,
            };
  if (left > 0) notes.push(`${left} rond${s(left)} sans étage : des documents ou des tickets se lisent un par un.`);
  return { rows, levelOf, loops, ringed, notes };
}

const LOOPS_MAX = 5;

export function loopBands(world: World, circles: readonly Place[], edges: readonly Edge[]): Bands {
  const ids = circles.map((c) => c.id);
  const { loops } = levelsOf(
    ids,
    edges.map((e) => ({ source: e.source, target: e.target, weight: e.count })),
  );
  if (loops.length === 0) return { bands: [], note: "Aucune boucle vue entre ces éléments." };
  const all = loopsWith(ids, loops, edges);
  const inLoop = new Set(loops.flat());
  const more = loops.length - LOOPS_MAX;
  const bands: Band[] = all
    .slice(0, LOOPS_MAX)
    .map((l, i) => ({ key: `loop:${i}`, title: `Boucle de ${l.ids.length}`, sub: null, ids: [], loops: [l] }));
  const out = ids.filter((id) => !inLoop.has(id));
  if (out.length > 0) bands.push({ key: "loop:none", title: "Hors boucle", sub: null, ids: out, loops: [] });
  const notes = [
    more > 0 ? `Les ${LOOPS_MAX} plus grandes boucles sur ${loops.length}.` : null,
    readingOf(world, circles) === "clicks"
      ? "Entre écrans, une boucle est normale : une liste mène à un détail, qui ramène à la liste."
      : null,
  ].filter((x) => x !== null);
  return { bands, note: notes.length === 0 ? null : notes.join(" ") };
}

const PLACE_KINDS: Readonly<Record<PlaceKind, string>> = {
  hub: "Hub",
  app: "Applications",
  external: "Systèmes externes",
  component: "Composants",
  graph: "Graphes",
  folder: "Dossiers",
  kind: "Genres",
  schema: "Schémas",
  family: "Familles",
  base: "Socles",
  element: "Éléments",
  member: "Membres",
  rest: "Autres",
};

export function kindOf(world: World, c: Place): string {
  if (c.appKind !== undefined) return kindGroup(c.appKind);
  if (c.kind === "element") return elementKinds(world.elements[c.items[0] as number]?.kind ?? "");
  if (c.member !== undefined) return elementKinds(c.member.kind);
  return PLACE_KINDS[c.kind];
}

export function kindBands(world: World, circles: readonly Place[]): Bands {
  const groups = new Map<string, string[]>();
  for (const c of circles) {
    const k = kindOf(world, c);
    const list = groups.get(k);
    if (list === undefined) groups.set(k, [c.id]);
    else list.push(c.id);
  }
  const ordered = [...groups].sort((a, b) => b[1].length - a[1].length || byText(a[0], b[0]));
  const bands: Band[] = ordered
    .slice(0, ordered.length > BANDS_MAX ? BANDS_MAX - 1 : BANDS_MAX)
    .map(([k, ids]) => ({ key: `kind:${k}`, title: k, sub: ids.length.toLocaleString("fr-FR"), ids, loops: [] }));
  const more = ordered.slice(bands.length);
  if (more.length > 0)
    bands.push({
      key: "kind:more",
      title: "Autres genres",
      sub: `${more.length} genres`,
      ids: more.flatMap(([, ids]) => ids),
      loops: [],
    });
  return { bands, note: null };
}

// --- what can be asked here ----------------------------------------------------------------------------------------

/** Why a grouping says nothing here; null when it can be chosen. */
export function refusals(
  atlas: Atlas,
  place: Place,
  circles: readonly Place[],
  /** Why the links are not all there; null when they are. */
  missing: string | null = null,
): Readonly<Record<GroupBy, string | null>> {
  const { world } = atlas;
  const members = place.kind === "element";
  const few = circles.length < 2 ? "Il faut deux ronds au moins." : null;
  const hasFamilies = place.items.some((at) =>
    FAMILIES.has(world.graphs[world.elements[at]?.graph ?? -1]?.ontology ?? ""),
  );
  return {
    none: null,
    families:
      place.kind === "hub" && atlas.several
        ? "Ouvrez une application pour voir ses familles."
        : place.kind === "family" || place.kind === "base" || members
          ? "Les familles se voient un niveau plus haut : ici, ce sont déjà leurs éléments."
          : hasFamilies
            ? missing
            : "Pas de familles ici : elles se calculent sur le code, les écrans et la base.",
    floors: members
      ? "Pas d'étages dans un élément : ses membres ne sont pas liés entre eux ici."
      : (few ??
        (circles.some((c) => ranks(world, c)) ? missing : "Pas d'étages ici : ces éléments se lisent un par un.")),
    loops: members ? "Pas de boucles dans un élément : ses membres ne sont pas liés entre eux ici." : (few ?? missing),
    kind: few ?? (new Set(circles.map((c) => kindOf(world, c))).size < 2 ? "Un seul genre ici." : null),
  };
}

const joined = (edges: readonly Edge[], a: string, b: string): number =>
  edges.reduce(
    (sum, e) => ((e.source === a && e.target === b) || (e.source === b && e.target === a) ? sum + e.count : sum),
    0,
  );

// --- around an opened place ----------------------------------------------------------------------------------------

/**
 * The circles outside an opened place that are linked to what it holds: its neighbours at every step of the path, the
 * most linked first. One that also has a part inside is « X, le reste ». Around an element, the elements themselves.
 */
export function around(
  atlas: Atlas,
  path: readonly Place[],
  links: Links,
  hidden: ReadonlySet<number>,
  most: number,
  /** The links between applications, when the hub holds several. */
  apps: readonly Edge[] = [],
): { shown: Place[]; more: number } {
  const here = path.at(-1);
  if (here === undefined) return { shown: [], more: 0 };
  const inside = new Set(here.items);
  const linked = new Map<number, number>();
  for (const l of links.list) {
    const a = inside.has(l.source);
    if (a === inside.has(l.target)) continue;
    const o = a ? l.target : l.source;
    linked.set(o, (linked.get(o) ?? 0) + l.count);
  }
  const taken = new Set<number>(inside);
  const found: { place: Place; weight: number }[] = [];
  if (here.kind === "element") {
    for (const [at, weight] of linked) found.push({ place: atlas.element(at), weight });
  } else {
    for (let i = path.length - 1; i >= 0; i--) {
      const parent = i === 0 ? atlas.hub : (path[i - 1] as Place);
      const opened = path[i] as Place;
      for (const c of visible(atlas.world, atlas.contents(parent), hidden)) {
        if (c.id === opened.id) continue;
        const items = c.items.filter((x) => !taken.has(x));
        const weight =
          items.reduce((sum, x) => sum + (linked.get(x) ?? 0), 0) +
          (i === 0 && path.length === 1 ? joined(apps, c.id, opened.id) : 0);
        for (const x of items) taken.add(x);
        if (weight === 0) continue;
        const cut = items.length < c.items.length && c.items.some((x) => inside.has(x));
        found.push({ place: cut ? { ...c, name: `${c.name}, le reste`, items } : { ...c, items }, weight });
      }
    }
  }
  // what has no name in words comes after what has one
  const coded = (p: Place) => p.kind === "element" && atlas.world.elements[p.items[0] as number]?.coded === true;
  found.sort(
    (a, b) => Number(coded(a.place)) - Number(coded(b.place)) || b.weight - a.weight || byText(a.place.id, b.place.id),
  );
  return { shown: found.slice(0, most).map((f) => f.place), more: Math.max(0, found.length - most) };
}

// From a place and the settings to everything the map draws: which circles, how large, what is in them, the links, where
// it all stands, and the sentences that say what is not drawn. Pure; the choice and the hover only change the colours
// (scene.ts), never this.
import { appRadius } from "../graph/draw.ts";
import { type Board, type Body, bandBoard, floorBoard, freeBoard, innerSpots, openBoard } from "./board.ts";
import { labelWidth } from "./geometry.ts";
import { FAMILY_OF } from "./graphs.ts";
import {
  around,
  type Bands,
  type Breadth,
  type Edge,
  edgesBetween,
  type Floors,
  familiesIn,
  fixed,
  floorRows,
  type GroupBy,
  kindBands,
  type Links,
  largest,
  loopBands,
  refusals,
  visible,
} from "./level.ts";
import { strongestEdges } from "./model.ts";
import { type Bounds, spotsAround } from "./physics.ts";
import { type Atlas, type Contents, isLarge, type Place } from "./places.ts";
import type { World } from "./world.ts";

export interface Settings {
  depth: 1 | 2 | 3;
  breadth: Breadth;
  /** Forts: the two strongest links of each circle. */
  strong: boolean;
  grouping: GroupBy;
}

/** A circle in a blob; its own contents are dots on its rim. */
export interface Inner {
  place: Place;
  r: number;
  x: number;
  y: number;
  dots: number;
}

export interface Disc {
  place: Place;
  r: number;
  /** Name lines, then what it holds. */
  lines: string[];
  /** Its name on one line, for beside it. */
  side: string;
  sub: string | null;
  mono: boolean;
  /** Drawn in a blob, the name above. */
  inner: Inner[] | null;
  /** A family: a white circle with every element as a dot, and the web of their links in one path. */
  swarm: { web: string; base: boolean } | null;
  /** Around an opened place. */
  outside: boolean;
  /** Names are placed where there is room, not reserved: too many circles. */
  loose: boolean;
  /** Its name stands beside it on one line: 1 at its right, -1 at its left. */
  beside: 1 | -1 | null;
}

export interface Composition {
  place: Place;
  /** Every circle of the level, before Largeur. */
  circles: Place[];
  discs: Disc[];
  /** Every link between the circles of the level and with its neighbours. */
  edges: Edge[];
  drawn: Edge[];
  /** Links between the dots of the families, lit around the one looked at. */
  near: Edge[];
  /** Links between drawn circles left out by « Forts »; 0 while links are missing, the number would be wrong. */
  undrawn: number;
  board: Board;
  bands: Bands | null;
  /** The levels, of every circle, when they are drawn. */
  floors: Floors | null;
  /** Most of the drawn circles are in a loop: ringing them all would say nothing, only the loop looked at is ringed. */
  ringOne: boolean;
  notes: string[];
  refused: Readonly<Record<GroupBy, string | null>>;
  /** The grouping drawn: Aucun when the one asked says nothing here. */
  grouping: GroupBy;
  /** By id: every circle a click may choose here, drawn or in a list. */
  places: ReadonlyMap<string, Place>;
  /** The elements whose members the map draws or asks for. */
  wanted: string[];
}

export interface ComposeInput {
  atlas: Atlas;
  /** The opened places, the hub left out. */
  path: readonly Place[];
  links: Links;
  hidden: ReadonlySet<number>;
  settings: Settings;
  bounds: Bounds;
  /** Members read so far, by element id. */
  members: ReadonlyMap<string, Contents>;
  /** The links between applications (view:parts_map), when the hub holds several. */
  apps: readonly Edge[];
  /** Applications read in part, by circle id. */
  partial: ReadonlySet<string>;
  /** Why the links are not all there: nothing counted on every link is said then. Null when they are. */
  missing?: string | null;
  /** A circle to draw even when it is not one of the largest: the one asked to be shown on the map. */
  keep?: string | null;
}

const STRONGEST = 2;
const NEIGHBOURS = 10;
/** Past this many circles, the names are placed where there is room. */
const NAMED = 60;
/** Elements whose members are read for depth 3. */
export const MEMBERS_MAX = 100;

const number = (n: number): string => n.toLocaleString("fr-FR").replace(/\u202f/g, " ");
export const count = (n: number): string => number(n);
export const plural = (n: number, one: string, many = `${one}s`): string => `${number(n)} ${n > 1 ? many : one}`;

/** Grows slowly: a graph of thousands stays a circle one reads next to one of ten. */
export const largeRadius = (items: number): number => 10 + 2.6 * Math.log2(1 + items);

/**
 * A name too long for its room loses its beginning: names of one family of screens or classes start alike, and their
 * end tells them apart. The whole name is under the pointer and in the sheet.
 */
export function tail(name: string, most: number): string {
  if (name.length <= most) return name;
  const end = name.slice(name.length - most + 1);
  // between words when one ends near
  const word = end.search(/[ _\-./:]/);
  return `…${word >= 0 && word < Math.min(12, end.length / 2) ? end.slice(word + 1) : end}`;
}

/**
 * A name too long for its room keeps its beginning and its end, cut between words when one is near: « Recherche… de
 * bourse ». Side by side, names differ by their first words as much as by their last ones.
 */
export function ends(name: string, most: number): string {
  if (name.length <= most) return name;
  const room = most - 1;
  let first = name.slice(0, Math.ceil(room / 2));
  if (/\S/.test(name[first.length] ?? "")) {
    const word = first.search(/\s\S*$/);
    if (word >= first.length / 2) first = first.slice(0, word);
  }
  first = first.trimEnd();
  let last = name.slice(name.length - (room - first.length));
  if (/\S/.test(name[name.length - last.length - 1] ?? "")) {
    const word = last.search(/\s/);
    if (word >= 0 && word < last.length / 2) last = last.slice(word);
  } else last = ` ${last}`;
  return `${first}…${last.replace(/^\s+/, " ")}`;
}

/** A name on two lines at most, cut between its words, or between the capitals of an identifier. */
export function wrapped(name: string, width = 19): string[] {
  const most = width + 2;
  if (name.length <= most) return [name];
  const words = name.split(/(?<=[ _\-./:])|(?<=[a-z0-9])(?=[A-Z])/);
  let first = "";
  while (words.length > 0 && (first + (words[0] as string)).trimEnd().length <= width) first += words.shift();
  const rest = words.join("").trim();
  if (first !== "" && rest.length <= most) return [first.trimEnd(), rest];
  // the end is kept: it fills the second line, what is left of the beginning the first
  const back = name.split(/(?<=[ _\-./:])|(?<=[a-z0-9])(?=[A-Z])/);
  let second = "";
  while (back.length > 0 && ((back.at(-1) as string) + second).length <= width) second = back.pop() + second;
  if (second === "") return [tail(name, most)];
  return [tail(back.join("").trimEnd(), most), second].filter((l) => l !== "");
}

/** A name beside its circle, on one line. */
const BESIDE = 38;

const CODE_KINDS = new Set(["element", "member"]);

/** The circle asked for, drawn next to the largest when « + n autres » held it. */
function keeping(id: string | null, { shown, rest }: ReturnType<typeof largest>): ReturnType<typeof largest> {
  const one = rest?.others?.find((o) => o.id === id);
  if (one === undefined || rest === null) return { shown, rest };
  const others = (rest.others ?? []).filter((o) => o !== one);
  const items = [...new Set(others.flatMap((o) => o.items))];
  return {
    shown: [...shown, one],
    rest: { ...rest, name: others.length > 1 ? `+ ${others.length} autres` : "+ 1 autre", items, others },
  };
}

export function compose(input: ComposeInput): Composition {
  const { atlas, path, links, hidden, settings, bounds, members } = input;
  const { world } = atlas;
  const place = path.at(-1) ?? atlas.hub;
  const everything = visible(world, contentsOf(atlas, place, members), hidden);
  const refused = refusals(atlas, place, everything, input.missing ?? null);
  const grouping: GroupBy = refused[settings.grouping] === null ? settings.grouping : "none";
  const notes: string[] = [];
  const places = new Map<string, Place>();

  const families = grouping === "families" ? familiesIn(atlas, place, links, hidden) : null;
  const circles = families?.circles ?? everything;
  if (families !== null) {
    const open =
      everything.filter((c) => c.kind === "component" && c.items.length > 0).length > 1
        ? " : ouvrez un composant pour mieux les lire"
        : "";
    if (!circles.some((c) => c.kind === "family"))
      notes.push("Aucune famille ici : trop peu de liens entre les éléments.");
    else {
      // refused while a read of the links is missing: these numbers are never partial
      notes.push(
        ...familyNotes(world, circles, pickFamilies(place, circles, settings.breadth).shown, families.loose),
        `Des pistes à discuter${open}.`,
      );
    }
  }
  const hubOfApps = place.kind === "hub" && atlas.several;
  const banded = grouping === "floors" || grouping === "loops" || grouping === "kind";

  if (banded && settings.depth > 1)
    notes.push("En bandes, les ronds ne montrent pas leur contenu : ouvrez-en un pour le voir.");
  // --- the links between the circles of the level
  const own = edgesBetween(world, links, circles);
  const isApp = (id: string) => id.startsWith("app:") || id.startsWith("ext:");
  // between applications the landscape speaks: remote calls, routes, queues
  const level: Edge[] = hubOfApps ? [...input.apps, ...own.filter((e) => !isApp(e.source) || !isApp(e.target))] : own;

  // --- which circles
  let bands: Bands | null = null;
  const floors = grouping === "floors" ? floorRows(world, circles, level, input.partial) : null;
  if (floors !== null) notes.push(...floors.notes);
  if (grouping === "loops") bands = loopBands(world, circles, level);
  if (grouping === "kind") bands = kindBands(world, circles);
  if (bands?.note != null) notes.push(bands.note);
  if (bands !== null && bands.bands.length === 0) bands = null;
  const { shown, rest } =
    families !== null
      ? pickFamilies(place, circles, settings.breadth)
      : keeping(input.keep ?? null, largest(world, place, circles, settings.breadth, links.degree));
  const beside =
    path.length > 0 && !banded && grouping !== "families"
      ? around(atlas, path, links, hidden, NEIGHBOURS, input.apps)
      : { shown: [], more: 0 };
  const incomplete = (input.missing ?? null) !== null;
  if (beside.more > 0 && !incomplete)
    notes.push(`${plural(beside.more, "autre voisin moins lié", "autres voisins moins liés")}.`);

  // --- their contents
  const blobs = !banded && (grouping === "families" || settings.depth >= 2);
  const deep = settings.depth === 3;
  const cap = settings.breadth === "all" ? 40 : settings.breadth;
  const wanted = new Set<string>();
  const inside = (p: Place): Place[] => {
    if (p.kind === "rest" || p.kind === "external" || p.kind === "member") return [];
    if (p.kind === "element") wanted.add(p.id);
    return visible(world, contentsOf(atlas, p, members), hidden);
  };
  const radiusOf = (p: Place): number => {
    if (p.kind === "rest") return 15;
    if (p.member !== undefined) return Math.min(14, 4.5 + Math.sqrt(p.member.uses + p.member.usedBy) * 1.3);
    if (p.kind === "element") return Math.min(24, appRadius(links.degree[p.items[0] as number] ?? 0));
    if (p.kind === "external") return 12;
    return largeRadius(p.items.length);
  };
  const discs: Disc[] = [];
  const drawnCircles = rest === null ? shown : [...shown, rest];
  const crowd = drawnCircles.length > NAMED;
  // the blobs share the frame
  const reach = Math.max(
    44,
    Math.min(
      118,
      Math.sqrt(
        (bounds.width * bounds.height * (path.length > 0 ? 0.2 : 0.33)) / (Math.PI * Math.max(1, drawnCircles.length)),
      ),
    ),
  );
  const swarms = families === null ? null : swarmsOf(atlas, drawnCircles, links, bounds);
  if (swarms?.cut === true) notes.push("Les plus grandes ne montrent que leurs éléments les plus liés.");
  const make = (p: Place, outside: boolean): Disc => {
    places.set(p.id, p);
    let inner: Inner[] | null = null;
    const swarm = swarms?.by.get(p.id);
    if (swarm !== undefined) {
      inner = swarm.inner;
      for (const i of inner) places.set(i.place.id, i.place);
    } else if (blobs && grouping !== "families" && !outside && !crowd) {
      const all = inside(p);
      if (all.length > 0) {
        const { shown: kept, rest: left } = largest(world, p, all, Math.min(cap, 10) as Breadth, links.degree);
        const both = left === null ? kept : [...kept, left];
        const natural = both.map((x) =>
          x.kind === "rest" ? 7 : Math.max(5, radiusOf(x) * (isLarge(x) ? 0.42 : 0.62)),
        );
        // side by side around the first, none over another
        const fit = Math.min(1, ((reach - 16) * 0.23) / Math.max(...natural));
        const radii = natural.map((r) => Math.max(4, r * fit));
        const spots = innerSpots(radii, reach - 16);
        inner = both.map((x, i) => {
          places.set(x.id, x);
          return {
            place: x,
            r: radii[i] as number,
            ...(spots[i] as { x: number; y: number }),
            dots: deep ? Math.min(cap, inside(x).length) : 0,
          };
        });
      }
    }
    const large = isLarge(p) || p.kind === "rest";
    return {
      place: p,
      r: swarm !== undefined ? swarm.r : inner !== null ? reach : outside ? radiusOf(p) * 0.7 : radiusOf(p),
      lines: swarm !== undefined ? familyLines(p.name) : inner !== null ? [tail(p.name, 30)] : wrapped(p.name),
      side: tail(p.name, BESIDE),
      sub: large && p.kind !== "rest" && p.kind !== "external" ? number(p.items.length) : null,
      mono: CODE_KINDS.has(p.kind),
      inner,
      swarm: swarm === undefined ? null : { web: swarm.web, base: p.kind === "base" },
      outside,
      loose: crowd && !outside,
      beside: null,
    };
  };
  const bodyOf = (d: Disc): Body => ({
    id: d.place.id,
    r: d.r,
    label: labelOf(d),
    wide: labelWidth(d.side, d.mono, d.sub ?? ""),
  });

  // --- where
  const boardEdges = [...level];
  let board: Board;
  let edges = level;
  if (bands !== null || floors !== null) {
    const byId = new Map(circles.map((c) => [c.id, c]));
    // the bands choose among all the circles, largest first, and say what they leave
    const order = largest(world, place, circles, "all", links.degree);
    const ranked = [...order.shown, ...(order.rest?.others ?? [])];
    // the other graphs are never the ones left out
    const all = [...ranked.filter(fixed), ...ranked.filter((c) => !fixed(c))];
    const made = new Map<string, Disc>();
    const discOf = (p: Place) => {
      const d = make(p, false);
      made.set(p.id, d);
      return d;
    };
    const most = settings.breadth === "all" ? (circles.length > 400 ? 60 : Number.POSITIVE_INFINITY) : settings.breadth;
    const more = (id: string, n: number) =>
      bodyOf(
        discOf({
          id,
          kind: "rest",
          name: `+ ${number(n)} autre${n > 1 ? "s" : ""}`,
          graph: null,
          items: [],
          app: place.app,
        }),
      );
    const bodies = all.map((c) => bodyOf(discOf(c)));
    board =
      floors !== null
        ? floorBoard(floors.rows, bodies, boardEdges, bounds, most, more)
        : bandBoard((bands as Bands).bands, bodies, boardEdges, bounds, most, more);
    for (const [id, ids] of board.cut) {
      const others = ids.map((x) => byId.get(x) as Place);
      const p: Place = { ...(made.get(id) as Disc).place, others, items: [...new Set(others.flatMap((o) => o.items))] };
      (made.get(id) as Disc).place = p;
      places.set(id, p);
    }
    for (const [id, d] of made)
      if (board.at.has(id))
        discs.push(
          d.place.kind === "rest" && floors === null
            ? d
            : {
                ...d,
                r: d.r * board.shrink,
                beside: board.beside.get(id) ?? null,
                loose: d.loose && !board.beside.has(id),
              },
        );
    const ringed = board.loops.find((l) => l.rows !== null);
    if (ringed !== undefined)
      notes.push(
        `Dans le cadre rouge, ${ringed.title.replace("boucle de ", "")} éléments qui dépendent tous les uns des autres. Leur ordre, de haut en bas, suit les liens les plus forts.`,
      );
  } else {
    for (const c of drawnCircles) discs.push(make(c, false));
    const outer = beside.shown.map((c) => make(c, true));
    if (path.length > 0 && grouping !== "families") {
      const ends = [...drawnCircles.filter((c) => c.kind !== "rest"), ...beside.shown];
      edges = place.kind === "element" ? [] : edgesBetween(world, links, [...circles, ...beside.shown]);
      // links the contents do not carry: those of an element's members, those only the landscape knows
      const linked = new Set(edges.flatMap((e) => (ends.length > 0 ? [e.source, e.target] : [])));
      const loose = beside.shown.filter((c) => !linked.has(c.id));
      edges = [...edges, ...edgesBetween(world, links, [place, ...loose])];
      if (path.length === 1 && place.kind === "app")
        for (const e of input.apps)
          if (
            loose.some(
              (c) => (c.id === e.source && e.target === place.id) || (c.id === e.target && e.source === place.id),
            )
          )
            if (!edges.some((x) => x.source === e.source && x.target === e.target)) edges.push(e);
      board = openBoard(discs.map(bodyOf), outer.map(bodyOf), edges, bounds);
      discs.push(...outer);
    } else board = freeBoard(discs.map(bodyOf), boardEdges, bounds);
  }

  const inLoop = new Set(floors?.loops.flat() ?? []);
  const ringOne = discs.filter((d) => inLoop.has(d.place.id)).length > discs.length / 2;
  if (floors?.ringed != null) notes.push(ringOne ? floors.ringed.one : floors.ringed.all);
  for (const c of circles) if (!places.has(c.id)) places.set(c.id, c);
  if (rest !== null) places.set(rest.id, rest);

  // --- which links
  const ends = new Set(discs.map((d) => d.place.id));
  if (path.length > 0) ends.add(place.id);
  const between = edges.filter((e) => ends.has(e.source) && ends.has(e.target));
  // two neighbours of an opened place are not its subject
  const out = new Set(beside.shown.map((c) => c.id));
  const about = between.filter((e) => !out.has(e.source) || !out.has(e.target));
  const drawn = settings.strong ? strongestEdges(about, STRONGEST) : about;
  const near =
    swarms === null
      ? []
      : edgesBetween(
          world,
          links,
          discs.flatMap((d) => (d.inner ?? []).map((i) => i.place)),
        );
  if (blobs && swarms === null) {
    const small = discs.flatMap((d) => (d.inner ?? []).map((i) => ({ at: d.place.id, place: i.place })));
    const home = new Map(small.map((x) => [x.place.id, x.at]));
    const within = edgesBetween(
      world,
      links,
      small.map((x) => x.place).filter((p) => p.kind !== "rest"),
    ).filter((e) => home.get(e.source) === home.get(e.target));
    drawn.push(...(settings.strong ? strongestEdges(within, 1) : within));
  }
  return {
    place,
    circles,
    discs,
    edges,
    drawn,
    near,
    undrawn: incomplete ? 0 : about.length - drawn.filter((e) => ends.has(e.source) && ends.has(e.target)).length,
    board,
    bands,
    floors,
    ringOne,
    notes,
    refused,
    grouping,
    places,
    wanted: [...(place.kind === "element" ? [place.id] : []), ...wanted].slice(0, MEMBERS_MAX),
  };
}

/** Dots drawn at most in all the families together. */
const DOTS_MAX = 2400;

interface Swarm {
  r: number;
  inner: Inner[];
  web: string;
}

/** Each family as a white circle of dots, the most linked at the centre, all sized together to share the frame. */
function swarmsOf(
  atlas: Atlas,
  circles: readonly Place[],
  links: Links,
  bounds: Bounds,
): { by: Map<string, Swarm>; cut: boolean } {
  const families = circles.filter((c) => c.kind === "family" || c.kind === "base");
  const most = Math.max(40, Math.floor(DOTS_MAX / Math.max(1, families.length)));
  const packed = families.map((c) => {
    const items = [...c.items].sort((a, b) => (links.degree[b] ?? 0) - (links.degree[a] ?? 0) || a - b).slice(0, most);
    const radii = items.map((at) => Math.min(9, 2.4 + Math.sqrt(links.degree[at] ?? 0) * 0.42));
    const spots =
      items.length < 7
        ? innerSpots(radii, Math.max(...radii) * 2.6 + 8)
        : (() => {
            const own = spotsAround(radii.slice(1), radii[0] as number, 0, 3.2).spots;
            return [
              { x: 0, y: 0 },
              ...own.map((s) => ({ x: Math.cos(s.angle) * s.distance, y: Math.sin(s.angle) * s.distance })),
            ];
          })();
    const r = Math.max(...spots.map((s, i) => Math.hypot(s.x, s.y) + (radii[i] as number))) + 9;
    return { c, items, radii, spots, r };
  });
  const room = packed.reduce((sum, f) => sum + (2 * f.r + 16) * (2 * f.r + 34), 0);
  const k = Math.max(0.4, Math.min(1.5, Math.sqrt((0.72 * bounds.width * bounds.height) / Math.max(1, room))));
  const home = new Map(packed.flatMap((f, i) => f.items.map((at, j) => [at, [i, j]] as const)));
  const webs = packed.map((): { count: number; d: string }[] => []);
  for (const l of links.list) {
    const a = home.get(l.source);
    const b = home.get(l.target);
    if (a === undefined || b === undefined || a[0] !== b[0] || l.source === l.target) continue;
    const spots = (packed[a[0]] as (typeof packed)[number]).spots;
    const [p, q] = [spots[a[1]] as { x: number; y: number }, spots[b[1]] as { x: number; y: number }];
    const at = (v: number) => (v * k).toFixed(1);
    webs[a[0]]?.push({ count: l.count, d: `M${at(p.x)},${at(p.y)}L${at(q.x)},${at(q.y)}` });
  }
  return {
    cut: packed.some((f) => f.items.length < f.c.items.length),
    by: new Map(
      packed.map((f, i) => [
        f.c.id,
        {
          r: Math.max(20, f.r * k),
          inner: f.items.map((at, j) => ({
            place: atlas.element(at),
            r: Math.max(1.7, (f.radii[j] as number) * k),
            x: (f.spots[j] as { x: number }).x * k,
            y: (f.spots[j] as { y: number }).y * k,
            dots: 0,
          })),
          web: (webs[i] ?? [])
            .sort((a, b) => b.count - a.count)
            .slice(0, 700)
            .map((w) => w.d)
            .join(""),
        },
      ]),
    ),
  };
}

/** « Billing, autour de Invoice » on two lines. A name too long loses its start, never « Surtout » nor « Autour de ». */
function familyLines(name: string): string[] {
  const cut = name.indexOf(", autour de ");
  if (cut < 0) return name.startsWith("Autour de ") ? ["Autour de", tail(name.slice(10), 28)] : [tail(name, 28)];
  const area = name.slice(0, cut);
  const mostly = area.startsWith("Surtout ") ? "Surtout " : "";
  return [
    mostly + tail(area.slice(mostly.length), 28 - mostly.length / 2),
    `autour de ${tail(name.slice(cut + 12), 22)}`,
  ];
}

function labelOf(d: Disc): Body["label"] {
  if (d.loose) return { width: 0, height: 0, above: false };
  const width = Math.max(...d.lines.map((l) => labelWidth(l, d.mono)), d.sub === null ? 0 : labelWidth(d.sub, false));
  if (d.inner !== null) return { width: width + 30, height: 2 + d.lines.length * 13, above: true };
  return { width, height: d.lines.length * 13 + (d.sub === null ? 0 : 13), above: false };
}

/** What a place holds; for an element, the members read so far. */
export function contentsOf(atlas: Atlas, p: Place, members: ReadonlyMap<string, Contents>): Place[] {
  if (p.kind !== "element") return atlas.contents(p);
  return (members.get(p.id)?.members ?? []).map(
    (m): Place => ({
      id: `mem:${p.id}|${m.key}`,
      kind: "member",
      name: m.name,
      graph: p.graph,
      items: [],
      app: p.app,
      member: m,
    }),
  );
}

/** « 6 familles, dont 3 dessinées : 3 de code, 2 d'écrans, 1 de base. », then what is in none. Two lines at 1440. */
export function familyNotes(world: World, circles: readonly Place[], shown: readonly Place[], loose = 0): string[] {
  const families = circles.filter((c) => c.kind === "family");
  if (families.length === 0) return [];
  const by = new Map<string, number>();
  for (const f of families) {
    const of = FAMILY_OF[world.graphs[f.graph ?? -1]?.ontology ?? ""];
    if (of !== undefined) by.set(of, (by.get(of) ?? 0) + 1);
  }
  const total = plural(families.length, "famille");
  const words = [...by].map(([of, n]) => `${number(n)} ${of}`);
  const drawn = shown.filter((c) => c.kind === "family").length;
  const of = drawn === families.length ? "" : `, dont ${number(drawn)} ${drawn > 1 ? "dessinées" : "dessinée"}`;
  const notes = [by.size === 1 ? `${total} ${[...by.keys()][0]}${of}.` : `${total}${of} : ${words.join(", ")}.`];
  // by the names written on the drawing; the common bases of several graphs go together
  const names = circles.filter((c) => c.kind !== "family").map((c) => c.name);
  const bases = names.filter((n) => n.startsWith("Socle "));
  const others = names.filter((n) => bases.length < 2 || !bases.includes(n)).map((n) => `«\u00a0${n}\u00a0»`);
  const apart = [
    ...(bases.length < 2
      ? []
      : [bases.every((n) => n.startsWith("Socle commun")) ? "les socles communs" : "les socles"]),
    ...(others.length > 4 ? [...others.slice(0, 3), `${number(others.length - 3)} autres ronds`] : others),
    ...(loose > 0 ? [plural(loose, "élément trop peu lié", "éléments trop peu liés")] : []),
  ];
  if (apart.length > 0)
    notes.push(
      `Hors familles : ${apart.length === 1 ? apart[0] : `${apart.slice(0, -1).join(", ")} et ${apart.at(-1)}`}.`,
    );
  return notes;
}

/** What nearly everything uses, two families of each graph, then the largest ones. */
function pickFamilies(
  place: Place,
  circles: readonly Place[],
  breadth: Breadth,
): { shown: Place[]; rest: Place | null } {
  const limit = breadth === "all" ? 60 : breadth;
  const apart = circles.filter((c) => c.kind !== "family");
  const families = circles.filter((c) => c.kind === "family");
  if (families.length <= Math.max(limit * 1.25, limit + 1)) return { shown: [...circles], rest: null };
  const seen = new Map<number | null, number>();
  const first = families.filter((f) => {
    const n = seen.get(f.graph) ?? 0;
    seen.set(f.graph, n + 1);
    return n < 2;
  });
  const bySize = [...families].sort((a, b) => b.items.length - a.items.length);
  const kept = new Set([...first, ...bySize.filter((f) => !first.includes(f))].slice(0, limit));
  const others = families.filter((f) => !kept.has(f));
  return {
    shown: [...apart, ...families.filter((f) => kept.has(f))],
    rest: {
      id: `rest:fam:${place.id}`,
      kind: "rest",
      name: `+ ${plural(others.length, "famille")}`,
      graph: null,
      items: others.flatMap((o) => [...o.items]),
      app: place.app,
      others,
    },
  };
}

/** Opens the places named in an address one after the other; stops at the first that is not there any more. */
export function resolve(
  atlas: Atlas,
  ids: readonly string[],
  links: Links,
  hidden: ReadonlySet<number>,
  breadth: Breadth,
): Place[] {
  const path: Place[] = [];
  for (const id of ids) {
    const here = path.at(-1) ?? atlas.hub;
    const find = (list: readonly Place[]) => list.find((p) => p.id === id);
    let next: Place | undefined;
    if (id.startsWith("fam:") || id.startsWith("base:")) next = find(familiesIn(atlas, here, links, hidden).circles);
    else if (id.startsWith("rest:fam:"))
      next = pickFamilies(here, familiesIn(atlas, here, links, hidden).circles, breadth).rest ?? undefined;
    else if (id.startsWith("rest:"))
      next =
        largest(atlas.world, here, visible(atlas.world, atlas.contents(here), hidden), breadth, links.degree).rest ??
        undefined;
    else if (id.startsWith("app:"))
      next = find(atlas.contents(atlas.hub)) ?? atlas.application(id.slice(4)) ?? undefined;
    else if (id.startsWith("el:")) {
      const at = atlas.world.byId.get(id.slice(3))?.at;
      next = at === undefined ? undefined : atlas.element(at);
    } else next = find(atlas.contents(here));
    if (next === undefined) return path;
    path.push(next);
  }
  return path;
}

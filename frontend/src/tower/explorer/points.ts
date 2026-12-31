// « Tout voir »: one point for each thing the hub holds, inside its circle of the map (docs/EXPLORER-BRIEF.md). Where a
// point stands comes from the elements alone, which are read first: not from the links, the settings or the window, so
// it is the same at each opening. The names come after and say which point is which.
import type { ViewResult } from "../api/mcp.ts";
import { ends, wrapped } from "./compose.ts";
import { CODE } from "./graphs.ts";
import type { Atlas, Place } from "./places.ts";
import { askedOf, fold, holds } from "./search.ts";
import { isLink, type Thread } from "./thread.ts";
import { elementIn, type World, type WorldLink } from "./world.ts";

/** Beyond this many things, a point stands for several. */
export const POINTS_MAX = 200_000;

/** A circle of the map with its points; one unit is the distance between two points. */
export interface CloudCircle {
  place: Place;
  x: number;
  y: number;
  r: number;
  /** Its points: from `first`, `count` of them. */
  first: number;
  count: number;
  /** The things they stand for. */
  things: number;
}

/** An element with what it holds: a small disc of points. */
export interface Packet {
  at: number;
  x: number;
  y: number;
  r: number;
  /** Its points: from `first`, `count` of them. */
  first: number;
  count: number;
}

export interface Cloud {
  circles: CloudCircle[];
  /** The largest first. */
  packets: Packet[];
  /** Every thing of the hub. */
  things: number;
  /** Things one point stands for. */
  step: number;
  /** By point, from the centre of the drawing. */
  x: Float32Array;
  y: Float32Array;
  /** By point, the first thing it stands for: its element, then its rank in it, 0 for the element itself. */
  owner: Int32Array;
  rank: Int32Array;
  /** By element, its circle and how many things of the circle come before it. */
  circleOf: Int32Array;
  before: Int32Array;
  width: number;
  height: number;
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
/** A sunflower of points one unit apart: the k-th at SEED * sqrt(k). */
const SEED = 0.6;
const GAP = 0.7;
/** Discs at the centre of a circle that are checked against each other. */
const CENTRAL = 80;
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The circles of the first map, and the shared libraries it leaves out: every element is in one. */
function circlesOf(atlas: Atlas): Place[] {
  const { elements } = atlas.world;
  const out = atlas.contents(atlas.hub).filter((p) => p.items.length > 0);
  const seen = new Set(out.flatMap((p) => p.items));
  const left = new Set(elements.filter((e) => !seen.has(e.at)).map((e) => e.part));
  for (const part of left) {
    const library = part === null ? null : atlas.application(part);
    if (library !== null) out.push(library);
  }
  return out;
}

/** What the smallest usual frame leaves to the drawing, in pixels: the room of the names is reckoned for it. */
const FRAME = { width: 848, height: 487 };

interface Disc {
  r: number;
  /** The name under it, in pixels. */
  label: { width: number; height: number };
}
/** The room of a name on its lines, with the number under it. */
function labelOf(name: string): Disc["label"] {
  const lines = wrapped(name);
  return { width: Math.max(...lines.map((l) => l.length)) * 6.2 + 8, height: lines.length * 13 + 20 };
}

/**
 * Circles one after the other, each at the free spot nearest to the centre, with room for its name under it: `unit` is
 * one pixel of a name, `wide` stretches the whole.
 */
function packed(discs: readonly Disc[], gap: number, wide: number, unit: number): { x: number; y: number }[] {
  type Spot = { x: number; y: number; r: number; half: number; tall: number };
  const under = (a: Spot, q: Spot): boolean => {
    // the name of a over the circle of q, or over its name
    const x = Math.max(0, Math.abs(a.x - q.x) - a.half);
    const y = Math.max(a.y + a.r - q.y, 0, q.y - (a.y + a.r + a.tall));
    if (Math.hypot(x, y) < q.r) return true;
    const [top, other] = [a.y + a.r, q.y + q.r];
    return Math.abs(a.x - q.x) < a.half + q.half && top < other + q.tall && other < top + a.tall;
  };
  const free = (a: Spot, q: Spot): boolean =>
    Math.hypot(a.x - q.x, a.y - q.y) >= a.r + q.r + gap - 1e-6 && !under(a, q) && !under(q, a);
  const out: Spot[] = [];
  for (const { r, label } of discs) {
    const own = { r, half: (label.width * unit) / 2, tall: label.height * unit };
    let best: (Spot & { d: number }) | null = out.length === 0 ? { x: 0, y: 0, ...own, d: 0 } : null;
    for (const o of out)
      for (const far of [0, own.tall / 2, own.tall, o.tall, o.half + own.half])
        for (let i = 0; i < 48; i++) {
          const x = o.x + Math.cos((i * Math.PI) / 24) * (o.r + r + gap + far);
          const y = o.y + Math.sin((i * Math.PI) / 24) * (o.r + r + gap + far);
          const d = Math.hypot(x / wide, y);
          if (best !== null && d >= best.d - 1e-6) continue;
          if (out.every((q) => free({ x, y, ...own }, q))) best = { x, y, ...own, d };
        }
    // nothing free around the others: further than all of them
    out.push(best ?? { x: Math.max(...out.map((q) => q.x + q.r + q.half)) + r + own.half + gap, y: 0, ...own });
  }
  return out;
}
/** The box of the circles, and across of their names. */
function extent(discs: readonly Disc[], spots: readonly { x: number; y: number }[], unit: number) {
  const box = { x1: 0, x2: 0, y1: 0, y2: 0 };
  for (const [i, { x, y }] of spots.entries()) {
    const { r, label } = discs[i] as Disc;
    const half = Math.max(r, (label.width * unit) / 2);
    box.x1 = Math.min(box.x1, x - half);
    box.x2 = Math.max(box.x2, x + half);
    box.y1 = Math.min(box.y1, y - r);
    box.y2 = Math.max(box.y2, y + r);
  }
  return box;
}
/** The names keep their size when the whole shrinks to fit: their room grows until it is enough at that scale. */
function placed(discs: readonly Disc[], gap: number, wide: number) {
  let unit = 0;
  for (let turn = 0; ; turn++) {
    const spots = packed(discs, gap, wide, unit);
    const e = extent(discs, spots, unit);
    const needed = Math.max((e.x2 - e.x1) / FRAME.width, (e.y2 - e.y1) / FRAME.height);
    if (needed <= unit * 1.02 || turn === 12) return { spots, ...e };
    unit = needed;
  }
}

export function buildCloud(atlas: Atlas, most = POINTS_MAX): Cloud {
  const { elements } = atlas.world;
  const size = (at: number): number => 1 + (elements[at]?.members ?? 0);
  const places = circlesOf(atlas);
  const things = places.reduce((s, p) => s + p.items.reduce((n, at) => n + size(at), 0), 0);
  const step = Math.max(1, Math.ceil(things / most));
  const sized = places
    .map((place) => ({ place, things: place.items.reduce((n, at) => n + size(at), 0) }))
    .sort((a, b) => b.things - a.things || byText(a.place.id, b.place.id));
  const total = sized.reduce((s, c) => s + Math.ceil(c.things / step), 0);
  const cloud: Cloud = {
    circles: [],
    packets: [],
    things,
    step,
    x: new Float32Array(total),
    y: new Float32Array(total),
    owner: new Int32Array(total),
    rank: new Int32Array(total),
    circleOf: new Int32Array(elements.length).fill(-1),
    before: new Int32Array(elements.length),
    width: 0,
    height: 0,
  };
  let next = 0;
  const radii: number[] = [];
  for (const [c, { place, things }] of sized.entries()) {
    const first = next;
    // the largest elements at the centre, and what one element holds side by side
    const inside = [...place.items].sort(
      (a, b) => size(b) - size(a) || byText(elements[a]?.id ?? "", elements[b]?.id ?? ""),
    );
    let before = 0;
    let area = 0;
    let reach = 0;
    let turn = 0;
    const central: { x: number; y: number; r: number }[] = [];
    for (const at of inside) {
      const n = size(at);
      cloud.circleOf[at] = c;
      cloud.before[at] = before;
      // the points whose first thing is in this element
      const from = Math.ceil(before / step);
      const own = Math.ceil((before + n) / step) - from;
      if (own > 0) {
        const r = own === 1 ? 0.5 : SEED * Math.sqrt(own);
        const room = 1.35 * (r + GAP / 2) ** 2;
        let far = turn === 0 ? 0 : Math.sqrt(area + room / 2);
        const [ux, uy] = [Math.cos(turn * GOLDEN), Math.sin(turn * GOLDEN)];
        // near the centre the discs are of very different sizes: each is pushed out until it covers no other
        if (turn < CENTRAL)
          while (central.some((q) => Math.hypot(q.x - ux * far, q.y - uy * far) < q.r + r + GAP / 2)) far += 0.5;
        if (turn < CENTRAL) central.push({ x: ux * far, y: uy * far, r });
        const [cx, cy] = [ux * far, uy * far];
        cloud.packets.push({ at, x: cx, y: cy, r, first: next, count: own });
        for (let k = 0; k < own; k++) {
          const d = own === 1 ? 0 : SEED * Math.sqrt(k + 0.5);
          cloud.x[next] = cx + Math.cos(k * GOLDEN) * d;
          cloud.y[next] = cy + Math.sin(k * GOLDEN) * d;
          cloud.owner[next] = at;
          cloud.rank[next] = (from + k) * step - before;
          next++;
        }
        area = Math.max(area + room, far ** 2 + room / 2);
        reach = Math.max(reach, far + r);
        turn++;
      }
      before += n;
    }
    const r = reach + 2;
    radii.push(r);
    cloud.circles.push({ place, x: 0, y: 0, r, first, count: next - first, things });
  }
  // room between the circles for their names and their links
  const widest = radii[0] ?? 1;
  const discs = cloud.circles.map((c) => ({ r: c.r, label: labelOf(c.place.name) }));
  const { spots, x1, x2, y1, y2 } = placed(discs, widest * 0.22, 1.7);
  cloud.width = x2 - x1;
  cloud.height = y2 - y1;
  for (const [i, c] of cloud.circles.entries()) {
    c.x = (spots[i]?.x ?? 0) - (x1 + x2) / 2;
    c.y = (spots[i]?.y ?? 0) - (y1 + y2) / 2;
    for (let k = c.first; k < c.first + c.count; k++) {
      cloud.x[k] = (cloud.x[k] as number) + c.x;
      cloud.y[k] = (cloud.y[k] as number) + c.y;
    }
  }
  for (const p of cloud.packets) {
    const c = cloud.circles[cloud.circleOf[p.at] as number] as CloudCircle;
    p.x += c.x;
    p.y += c.y;
  }
  cloud.packets.sort((a, b) => b.count - a.count || a.first - b.first);
  return cloud;
}

/** The point that stands for a thing; -1 when its element is in no circle. */
export function pointOf(cloud: Cloud, at: number, rank: number): number {
  const c = cloud.circles[cloud.circleOf[at] as number];
  return c === undefined ? -1 : c.first + Math.floor(((cloud.before[at] as number) + rank) / cloud.step);
}

/** The name of a packet, over it: its middle and its foot from the centre of the drawing, its width in pixels. */
export interface PacketName {
  packet: Packet;
  text: string;
  x: number;
  y: number;
  width: number;
}
/** The size of a name of the points, and the width of a letter of the fixed-width font at that size. */
export const NAME = { size: 11, letter: 6.65, height: 13 };
/** From this radius on screen, a packet is large enough to carry its name. */
const NAMED = 11;

/**
 * The names that fit when one unit is `k` pixels: the largest packets first, none over another. They depend on the zoom
 * alone, so that sliding the drawing neither moves nor changes a name.
 */
export function packetNames(cloud: Cloud, world: World, k: number, hidden: ReadonlySet<number>): PacketName[] {
  const out: PacketName[] = [];
  const cell = { x: 90, y: NAME.height };
  const taken = new Map<string, { x1: number; x2: number; y1: number; y2: number }[]>();
  for (const packet of cloud.packets) {
    const r = packet.r * k;
    if (r < NAMED) break;
    const e = world.elements[packet.at];
    if (e === undefined || hidden.has(e.graph)) continue;
    const most = Math.max(22, Math.min(28, Math.round((2.4 * r) / NAME.letter)));
    const text = ends(e.name, most);
    const width = text.length * NAME.letter;
    const [x, y] = [packet.x * k, packet.y * k - r - 4];
    const box = { x1: x - width / 2 - 4, x2: x + width / 2 + 4, y1: y - NAME.height, y2: y + 2 };
    const cells: string[] = [];
    for (let i = Math.floor(box.x1 / cell.x); i <= Math.floor(box.x2 / cell.x); i++)
      for (let j = Math.floor(box.y1 / cell.y); j <= Math.floor(box.y2 / cell.y); j++) cells.push(`${i}/${j}`);
    if (cells.some((c) => taken.get(c)?.some((o) => o.x1 < box.x2 && box.x1 < o.x2 && o.y1 < box.y2 && box.y1 < o.y2)))
      continue;
    for (const c of cells) {
      const own = taken.get(c);
      if (own === undefined) taken.set(c, [box]);
      else own.push(box);
    }
    out.push({ packet, text, x: packet.x, y: y / k, width });
  }
  return out;
}

/** How many things the choice is linked to, circle by circle. */
export interface Linked {
  /** By rank of the circle. */
  by: ReadonlyMap<number, number>;
  /** Circles where only the first of them are known. */
  least: ReadonlySet<number>;
}

/** The elements linked to an element, once each: together, the number its sheet gives. */
export function linkedElements(cloud: Cloud, links: readonly WorldLink[], at: number): Linked {
  const others = new Set<number>();
  for (const l of links)
    if (l.source === at) others.add(l.target);
    else if (l.target === at) others.add(l.source);
  others.delete(at);
  const by = new Map<number, number>();
  for (const o of others) {
    const c = cloud.circleOf[o] as number;
    if (c >= 0) by.set(c, (by.get(c) ?? 0) + 1);
  }
  return { by, least: new Set() };
}

/** What a method, a column or a button is linked to; past the first ones, only their number by graph is known. */
export function linkedMembers(cloud: Cloud, world: World, thread: Pick<Thread, "packets">): Linked {
  const direct = thread.packets.filter((p) => p.step === 1 && !p.shared && isLink(p));
  const whole = direct.every((p) => p.rows.length >= p.total);
  const by = new Map<number, number>();
  const least = new Set<number>();
  const add = (c: number, n: number) => by.set(c, (by.get(c) ?? 0) + n);
  const met = new Set<string>();
  for (const p of direct) {
    const own = cloud.circles.flatMap((c, i) =>
      c.place.items.some((at) => world.elements[at]?.graph === p.graph) ? [i] : [],
    );
    const cut = p.rows.length < p.total;
    // one circle holds the whole graph: their number is enough
    if (cut && own.length === 1) {
      add(own[0] as number, p.total);
      continue;
    }
    if (cut) for (const c of own) least.add(c);
    for (const { id } of p.rows) {
      if (id === null || (whole && met.has(id))) continue;
      met.add(id);
      const e = world.byId.get((id.startsWith("mem:") ? (elementIn(world, id.slice(4)) ?? "") : id).slice(3));
      const c = e === undefined ? -1 : (cloud.circleOf[e.at] as number);
      if (c >= 0) add(c, 1);
    }
  }
  return { by, least };
}

/** What an element holds, by rank from 1; fewer or more than its count when the hub was written in between. */
export interface Held {
  name: string;
  /** What the search of the hub reads: « Basket::total » for a method. */
  label: string;
  /** Its natural key. */
  key: string;
}
/** By element; an element left out holds nothing, or its graph is not read. */
export type Names = ReadonlyMap<number, readonly Held[]>;

const list = (v: unknown): unknown[][] => (Array.isArray(v) ? v.filter((x): x is unknown[] => Array.isArray(x)) : []);

/** The rows of view:map_points for one graph, in the order they come. */
export function readNames(world: World, graph: string, result: Pick<ViewResult, "columns" | "rows">): Names {
  const [folder, items] = [result.columns.indexOf("folder"), result.columns.indexOf("items")];
  if (folder < 0 || items < 0) throw new Error("view:map_points does not give the columns the Explorer reads");
  const code = world.graphs.find((g) => g.id === graph)?.ontology === CODE;
  const out = new Map<number, Held[]>();
  const add = (at: number, names: unknown, plain: string, holder = "") => {
    let held = out.get(at);
    if (held === undefined) {
      held = [];
      out.set(at, held);
    }
    for (const n of Array.isArray(names) ? names : []) {
      const name = String(Array.isArray(n) ? n[0] : n);
      held.push({ name, label: holder + name, key: Array.isArray(n) ? String(n[1]) : plain + name });
    }
  };
  for (const r of result.rows)
    for (const item of list(r[items])) {
      if (code) {
        const [file, owner, type, bare, names] = item;
        const path = `${String(r[folder])}${String(file)}`;
        const o = typeof owner === "string" ? owner : null;
        const e = world.find(graph, path, o, type === "method");
        if (e !== null)
          add(e.at, names, `${String(type)}:${path}#${o === null ? "" : `${o}::`}`, bare === true ? "" : `${o}::`);
      } else {
        const e = world.byId.get(`${graph}|${String(item[0])}`);
        if (e !== undefined) add(e.at, item[1], `${String(r[folder])}:`);
      }
    }
  return out;
}

/** The circle id of what a point stands for: of its element as long as its name is not known. */
export function thingId(world: World, names: Names, at: number, rank: number): string {
  const e = world.elements[at];
  const held = rank === 0 ? undefined : names.get(at)?.[rank - 1];
  return held === undefined ? `el:${e?.id}` : `mem:el:${e?.id}|${held.key}`;
}

/** The things a point stands for. */
export function thingsAt(cloud: Cloud, world: World, point: number): { at: number; rank: number }[] {
  const c = cloud.circles.find((x) => point >= x.first && point < x.first + x.count);
  if (c === undefined) return [];
  const out: { at: number; rank: number }[] = [];
  let at = cloud.owner[point] as number;
  let rank = cloud.rank[point] as number;
  // the element after this one in the circle, when a point stands for the end of one and the start of the next
  const after = new Map(c.place.items.map((x) => [cloud.before[x] as number, x]));
  while (out.length < cloud.step) {
    out.push({ at, rank });
    if (++rank <= (world.elements[at]?.members ?? 0)) continue;
    const next = after.get((cloud.before[at] as number) + rank);
    if (next === undefined) break;
    at = next;
    rank = 0;
  }
  return out;
}

/** The points whose name holds the words; all those of an element that holds some, while its names are not read. */
export function lit(
  cloud: Cloud,
  world: World,
  names: Names,
  words: string,
  by: Int32Array,
  hidden: ReadonlySet<number>,
): Uint8Array {
  const out = new Uint8Array(cloud.x.length);
  const asked = askedOf(words);
  const light = (at: number, rank: number) => {
    const p = pointOf(cloud, at, rank);
    if (p >= 0) out[p] = 1;
  };
  for (const e of world.elements) {
    if ((by[e.at] as number) === 0 || hidden.has(e.graph)) continue;
    const held = names.get(e.at);
    if (held === undefined && e.members > 0) {
      for (let k = 0; k <= e.members; k++) light(e.at, k);
      continue;
    }
    let own = by[e.at] as number;
    held?.forEach((h, i) => {
      if (i >= e.members || !holds(fold(h.label), asked)) return;
      own--;
      light(e.at, i + 1);
    });
    // what the hub counts here beyond what the element holds is the element itself
    if (own > 0) light(e.at, 0);
  }
  return out;
}

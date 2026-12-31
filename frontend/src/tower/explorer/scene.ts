// How the Explorer's map looks for a choice and a hover: the state and colour of every circle, the style of every line,
// which numbers show. The look is that of v0.29 (SPEC 3.5 of the tower mockups), a circle at rest wearing the colour of
// its graph. Positions are not here (board.ts), nor what is drawn (compose.ts).
import { edgeWidth, LABEL_COLOR, type NodeState } from "../graph/draw.ts";
import { HYPOTHESIS, INK } from "../ui/text.tsx";
import { type Composition, count, type Disc } from "./compose.ts";
import type { Edge } from "./level.ts";
import { distancesFrom } from "./model.ts";
import type { World } from "./world.ts";

/** Several graphs in one circle: the light grey of v0.29's hulls, with a ring in their colours. */
const MIXED = "#e6eaf2";

/** A colour mixed with white: `share` of white. */
export function pale(color: string, share: number): string {
  const n = Number.parseInt(color.slice(1), 16);
  const mix = (v: number) => Math.round(v + (255 - v) * share);
  return `#${[n >> 16, (n >> 8) & 255, n & 255].map((v) => mix(v).toString(16).padStart(2, "0")).join("")}`;
}

export interface Look {
  state: NodeState;
  fill: string;
  stroke: string;
  strokeWidth: number;
  dash: string | null;
  opacity: number;
  text: string;
  /** On the levels, a circle that is part of a loop: ringed in red. */
  loop: boolean;
  /** Names a search found in it; null without a search. */
  found: number | null;
  /** The graphs a circle holds: a ring in their colours, by share. */
  ring: { color: string; share: number }[];
}

export interface Line {
  key: string;
  edge: Edge;
  color: string;
  dash: string | null;
  width: number;
  opacity: number;
  arrow: boolean;
  /** Both ends lie in one blob, or on the rim of the opened place. */
  label: string | null;
  z: number;
}

export interface Scene {
  looks: ReadonlyMap<string, Look>;
  lines: Line[];
  /** Too many lines to tell apart: they are pale until something is looked at. */
  hazy: boolean;
}

const RING_COLOR = ["#121a38", "#121a38", "#4a5a85", "#8592b3"];
const RING_OPACITY = [0.85, 0.85, 0.38, 0.28];
const DASH = "5 4";
/** Past this many drawn lines, they are a haze at rest: only those of the circle or the line looked at are strong. */
export const CROWDED = 100;
const HAZE = 0.12;

export function colorOf(world: World, graph: number | null): string | null {
  return graph === null ? null : (world.graphs[graph]?.color ?? null);
}

export interface SceneInput {
  world: World;
  drawing: Composition;
  /** The chosen circle; the one under the pointer when nothing is chosen. */
  focus: string | null;
  chosen: string | null;
  /** The chosen line, « source>target ». */
  line: string | null;
  depth: number;
  partial: ReadonlySet<string>;
  /** Some links are not read: a line says neither how many it stands for nor how sure, the others may change both. */
  incomplete?: boolean;
  /** What a search found in a circle; null without one. */
  found?: ((place: Disc["place"]) => number) | null;
}

export const lineKey = (e: { source: string; target: string }): string => `${e.source}>${e.target}`;

export function buildScene(input: SceneInput): Scene {
  const { world, drawing, depth, partial } = input;
  const ids = new Set(drawing.discs.flatMap((d) => [d.place.id, ...(d.inner ?? []).map((i) => i.place.id)]));
  const home = new Map(drawing.discs.flatMap((d) => (d.inner ?? []).map((i) => [i.place.id, d.place.id] as const)));
  const focus = input.focus !== null && ids.has(input.focus) ? input.focus : null;
  // around the circle looked at, every link counts, also those « Forts » leaves out
  const all = drawing.edges
    .filter((e) => ids.has(e.source) || e.source === drawing.place.id)
    .filter((e) => ids.has(e.target) || e.target === drawing.place.id);
  const inner = drawing.drawn.filter((e) => home.has(e.source));
  const dot = focus !== null && home.has(focus) && drawing.near.length > 0;
  const distance =
    focus === null ? new Map<string, number>() : distancesFrom(focus, dot ? drawing.near : [...all, ...inner], depth);
  const inLoop = new Set(drawing.grouping === "loops" ? drawing.board.loops.flatMap((l) => l.ids) : []);
  const looped = new Set(
    drawing.floors?.loops.filter((l) => !drawing.ringOne || (focus !== null && l.includes(focus))).flat() ?? [],
  );
  const line = input.line === null ? null : (all.find((e) => lineKey(e) === input.line) ?? null);
  const state = (id: string): NodeState => {
    if (id === input.chosen) return "chosen";
    if (line !== null) return id === line.source || id === line.target ? "d1" : "faded";
    if (focus === null) return "rest";
    if (id === focus) return "d1";
    const near = home.get(id);
    // what a circle holds follows it
    if (near !== undefined && !home.has(focus)) return near === focus ? "rest" : distance.has(near) ? "rest" : "faded";
    const d = distance.get(id);
    if (d === undefined) return home.has(focus) && id === home.get(focus) ? "rest" : "faded";
    return d === 1 ? "d1" : d === 2 ? "d2" : "d3";
  };

  const found = input.found ?? null;
  const looks = new Map<string, Look>();
  const look = (d: { place: Disc["place"]; swarm?: Disc["swarm"] }, blob: boolean) => {
    const { place } = d;
    const hits = found === null ? null : found(place);
    const calm = state(place.id);
    const s = hits === 0 && calm === "rest" ? "faded" : calm;
    const own = colorOf(world, place.graph);
    const base = own ?? (place.kind === "external" ? "#8592b3" : MIXED);
    const read = partial.has(place.id);
    const rest = place.kind === "rest";
    const gap = place.kind === "element" && world.elements[place.items[0] as number]?.gap === true;
    const open = rest || read || gap;
    const swarm = d.swarm ?? null;
    const fill =
      swarm !== null
        ? swarm.base
          ? pale(own ?? "#5a6b8c", s === "faded" ? 0.95 : 0.88)
          : "#ffffff"
        : blob
          ? pale(own ?? "#5a6b8c", s === "faded" ? 0.95 : 0.87)
          : open
            ? "#ffffff"
            : s === "chosen"
              ? "#e9041e"
              : s === "faded"
                ? own === null
                  ? "#f0f2f7"
                  : pale(own, 0.8)
                : s === "d2"
                  ? pale(base, 0.25)
                  : s === "d3"
                    ? pale(base, 0.45)
                    : base;
    looks.set(place.id, {
      state: s,
      fill,
      stroke:
        s === "chosen" && (open || blob)
          ? "#e9041e"
          : gap
            ? "#e9041e"
            : rest
              ? "#8592b3"
              : read
                ? "#b9c3da"
                : "#ffffff",
      strokeWidth: open || blob ? 1.5 : 0.8,
      dash: open ? "3 2" : null,
      opacity: open && s === "faded" ? 0.6 : 1,
      text: LABEL_COLOR[s],
      loop: looped.has(place.id),
      found: hits,
      ring: place.graph === null && place.kind === "app" ? ringOf(world, place.items) : [],
    });
  };
  for (const d of drawing.discs) {
    look(d, d.inner !== null);
    for (const i of d.inner ?? []) look(i, false);
  }

  const said = (e: Edge) => (input.incomplete === true ? null : count(e.count));
  const families = drawing.grouping === "families";
  const drawn = new Set(drawing.drawn.map(lineKey));
  const touching =
    focus === null
      ? []
      : (dot ? drawing.near : all).filter((e) => (e.source === focus || e.target === focus) && !drawn.has(lineKey(e)));
  const told = line !== null && !drawn.has(lineKey(line)) ? [line] : [];
  const hazy = focus === null && line === null && drawing.drawn.length > CROWDED;
  const loopOf = new Map(drawing.board.loops.flatMap((l) => l.ids.map((id) => [id, l.key] as const)));
  const lines = [...drawing.drawn, ...touching, ...told.filter((e) => !touching.includes(e))].map((e): Line => {
    const hyp = e.level === "hypothesis" && input.incomplete !== true;
    const small = home.has(e.source);
    const width = Math.min(edgeWidth(e.count), dot ? 1.6 : 99) * (small ? 0.55 : families ? 0.6 : 1);
    const key = lineKey(e);
    const one = (x: Omit<Line, "key" | "edge" | "label">, label: string | null = null): Line => ({
      key,
      edge: e,
      label,
      ...x,
    });
    if (line !== null && key === lineKey(line))
      return one(
        { color: "#e9041e", dash: hyp ? DASH : null, width: width + 1, opacity: 1, arrow: true, z: 4 },
        said(e),
      );
    if (line !== null)
      return one({ color: "#8a94ad", dash: hyp ? DASH : null, width, opacity: 0.08, arrow: false, z: 0 });
    if (focus !== null) {
      const a = distance.get(e.source);
      const b = distance.get(e.target);
      const direct = e.source === focus || e.target === focus;
      const r =
        a === undefined || b === undefined || Math.abs(a - b) !== 1 || (e.route && !direct) ? null : Math.max(a, b);
      if (r !== null)
        return one(
          {
            color: hyp ? HYPOTHESIS : (RING_COLOR[r] as string),
            dash: hyp ? DASH : null,
            width: width + (r === 1 ? 0.4 : 0),
            opacity: RING_OPACITY[r] as number,
            arrow: true,
            z: r === 1 ? 3 : 2,
          },
          direct && !dot ? (e.kinds.includes("queue") ? "file" : said(e)) : null,
        );
      return one({
        color: "#8a94ad",
        dash: hyp ? DASH : null,
        width,
        opacity: e.route ? 0.04 : 0.07,
        arrow: false,
        z: 0,
      });
    }
    if (loopOf.has(e.source) && loopOf.get(e.source) === loopOf.get(e.target))
      return one({
        color: "#e9041e",
        dash: hyp ? DASH : null,
        width,
        opacity: hazy ? HAZE : 0.75,
        arrow: true,
        z: 3,
      });
    const dim = hazy ? HAZE / 0.6 : inLoop.size > 0 || found !== null ? 0.2 : 1;
    if (e.route) return one({ color: "#cfd6e4", dash: null, width: 0.6, opacity: 0.45 * dim, arrow: false, z: 0 });
    if (hyp) return one({ color: HYPOTHESIS, dash: DASH, width, opacity: 0.6 * dim, arrow: !small, z: 1 });
    if (e.level === "confirmed" && input.incomplete !== true)
      return one({ color: INK, dash: null, width: width + 0.6, opacity: 0.65 * dim, arrow: !small, z: 1 });
    return one({ color: "#8a94ad", dash: null, width, opacity: 0.6 * dim, arrow: !small, z: 1 });
  });
  lines.sort((a, b) => a.z - b.z);
  return { looks, lines, hazy };
}

function ringOf(world: World, items: readonly number[]): Look["ring"] {
  const count = new Map<number, number>();
  for (const at of items) {
    const g = world.elements[at]?.graph as number;
    count.set(g, (count.get(g) ?? 0) + 1);
  }
  return [...count]
    .sort((a, b) => a[0] - b[0])
    .map(([g, n]) => ({ color: colorOf(world, g) as string, share: n / items.length }));
}

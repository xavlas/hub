// « Qui appelle qui » (VIEWS-BRIEF 8.4): where each application or component stands and how each link runs, computed
// on screen from the Explorer's model (explorer/model.ts), so that both screens agree on floors and loops. A platform of
// applications is laid by floors, one column per floor from the highest to floor 0, the parts read in part on a band
// at the bottom; a monolith puts its shared component on a base band and the others by floors, or on a « rang » of
// two rows when one loop holds more than half of them. Lines are right-angled and run in the gutters between columns
// and in the channels between rows, never over a box. Pure functions: MapDrawing draws what they return.
import type { ExplorerModel, PairEdge } from "../../explorer/model.ts";

export type Point = readonly [number, number];

export interface MapBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Floors: index of the (sub-)column; rank: 0 top row, 1 bottom row. */
  col: number;
  row: number;
  /** Read in part: on the bottom band, without a floor. */
  partial: boolean;
}

export interface FloorColumn {
  floor: number;
  /** x of its first sub-column, and of the last one's right edge. */
  x: number;
  right: number;
  count: number;
}

export interface SharedBand {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** One stub per component that calls it: from the box down to the band. */
  stubs: { id: string; points: Point[]; count: number }[];
}

export interface MapLayout {
  mode: "floors" | "rank";
  boxes: Map<string, MapBox>;
  columns: FloorColumn[];
  /** The band of the parts read in part: its title's y, and the boxes on it. */
  partial: { y: number; ids: string[] } | null;
  shared: SharedBand | null;
  width: number;
  height: number;
  /** Floors: y of the first row and the pitch between rows. */
  y0: number;
  pitch: number;
  rows: number;
  /** Rank: the channel between the two rows. */
  channel: { top: number; bottom: number } | null;
  /** Gutter between two floors (lines run in it). */
  gutter: number;
}

export interface Route {
  edge: PairEdge;
  points: Point[];
  /** Direction of the arrow head at the last point. */
  head: "right" | "down" | "up" | "left";
}

/** Box of the floors layout (Appels.logic.js). */
export const BOX_W = 112;
export const BOX_H = 44;
/** Box of the rank: component names are words, wrapped on two lines. */
export const RANK_W = 152;
export const RANK_H = 48;
/** Many components on a row: narrower boxes, smaller names on up to four lines, and always a gap between two boxes. */
const RANK_MIN_W = 100;
const RANK_NARROW_H = 72;
const RANK_GAP = 12;
const MAX_ROWS = 8;
const HEAD = 40;

const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The chip a link type falls under: « appel », « route », « file », « utilise », « échange ». */
export type LinkFamily = "appel" | "route" | "file" | "utilise" | "échange" | "code";

export function familyOf(link: string): LinkFamily {
  if (link === "routes_to") return "route";
  if (link === "queue") return "file";
  if (link === "uses_library") return "utilise";
  if (link === "talks_to") return "échange";
  if (link === "code") return "code";
  return "appel";
}

/** Width of a line that carries `count` links: a hairline for one, at most 4 px for thousands. */
export function edgeWidth(count: number): number {
  return 1 + Math.min(3, Math.log10(Math.max(1, count)) * 0.8);
}

/**
 * The shared component of a monolith: every other component that calls anything calls it (three at least), and what
 * it calls itself is under 5 % of what it receives (on OFBiz the Technical platform: 84 links out, 22,709 in).
 */
export function sharedOf(edges: readonly Pick<PairEdge, "source" | "target" | "count">[]): string | null {
  const ids = new Set<string>();
  const callers = new Map<string, Set<string>>();
  const out = new Map<string, number>();
  const inn = new Map<string, number>();
  for (const e of edges) {
    if (e.source === e.target) continue;
    ids.add(e.source);
    ids.add(e.target);
    if (!callers.has(e.target)) callers.set(e.target, new Set());
    callers.get(e.target)?.add(e.source);
    out.set(e.source, (out.get(e.source) ?? 0) + e.count);
    inn.set(e.target, (inn.get(e.target) ?? 0) + e.count);
  }
  const calling = new Set(edges.filter((e) => e.source !== e.target).map((e) => e.source));
  let best: string | null = null;
  for (const id of [...ids].sort(byName)) {
    const who = callers.get(id) ?? new Set<string>();
    if (who.size < 3) continue;
    if (![...calling].every((c) => c === id || who.has(c))) continue;
    if ((out.get(id) ?? 0) >= 0.05 * (inn.get(id) ?? 0)) continue;
    if (best === null || (inn.get(id) ?? 0) > (inn.get(best) ?? 0)) best = id;
  }
  return best;
}

/**
 * The rank is taken when one loop holds more than half of the components: links run both ways between most of them,
 * and columns by floors would send half of the lines backwards. The floors still say who stands on the upper row.
 */
export function rankNeeded(model: ExplorerModel, shared: string | null): boolean {
  const ids = model.apps.filter((a) => a.id !== shared && !a.partial).map((a) => a.id);
  if (ids.length < 3) return false;
  const largest = Math.max(0, ...model.loops.map((l) => l.filter((id) => id !== shared).length));
  return largest > ids.length / 2;
}

interface Node {
  id: string;
  ins: string[];
  outs: string[];
  col: number;
  row: number;
  key: number;
}

function neighbourLists(ids: readonly string[], edges: readonly PairEdge[]) {
  const known = new Set(ids);
  const nodes = new Map<string, Node>(ids.map((id) => [id, { id, ins: [], outs: [], col: 0, row: 0, key: 0 }]));
  for (const e of edges) {
    if (!known.has(e.source) || !known.has(e.target) || e.source === e.target) continue;
    nodes.get(e.source)?.outs.push(e.target);
    nodes.get(e.target)?.ins.push(e.source);
  }
  return nodes;
}

export interface MapSize {
  width: number;
  height: number;
  shared: string | null;
}

/** Where every box stands: by floors, or on a rank when one loop holds most of them. */
export function mapLayout(model: ExplorerModel, size: MapSize): MapLayout {
  return rankNeeded(model, size.shared) ? rankLayout(model, size) : floorsLayout(model, size);
}

/**
 * One column per floor, highest at the left; a floor of more than eight boxes takes sub-columns; boxes in a column
 * ordered by six barycentre sweeps on the rows of their neighbours; the parts read in part on a band at the bottom.
 */
export function floorsLayout(model: ExplorerModel, size: MapSize): MapLayout {
  const placed = model.apps.filter((a) => !a.partial && a.id !== size.shared);
  const partials = model.apps.filter((a) => a.partial && a.id !== size.shared);
  const floors = [...new Set(placed.map((a) => a.floor ?? 0))].sort((a, b) => b - a);
  const perFloor = floors.map((f) =>
    placed
      .filter((a) => (a.floor ?? 0) === f)
      .map((a) => a.id)
      .sort(byName),
  );
  const rows = Math.max(1, Math.min(MAX_ROWS, Math.max(0, ...perFloor.map((c) => c.length))));
  const subs = perFloor.map((c) => Math.max(1, Math.ceil(c.length / rows)));
  const nSub = subs.reduce((s, n) => s + n, 0);

  // gutters: 21 px between floors, half that between sub-columns, narrowed to fit the width (14 px at least)
  const units = Math.max(1, floors.length - 1 + (nSub - floors.length) / 2);
  const gutter = Math.max(14, Math.min(21, (size.width - nSub * BOX_W) / units));
  const subGap = gutter / 2;
  const contentW = nSub * BOX_W + (floors.length - 1) * gutter + (nSub - floors.length) * subGap;
  const left = Math.max(0, (size.width - contentW) / 2);

  const nodes = neighbourLists(
    placed.map((a) => a.id),
    model.edges,
  );
  const colX: number[] = [];
  const columns: FloorColumn[] = [];
  let x = left;
  let colBase = 0;
  const firstSub: number[] = [];
  floors.forEach((f, i) => {
    firstSub.push(colBase);
    const start = x;
    for (let s = 0; s < (subs[i] as number); s++) {
      colX.push(x);
      x += BOX_W + (s < (subs[i] as number) - 1 ? subGap : gutter);
    }
    columns.push({ floor: f, x: start, right: x - gutter, count: (perFloor[i] as string[]).length });
    colBase += subs[i] as number;
  });

  const cols = perFloor.map((ids) => ids.map((id) => nodes.get(id) as Node));
  const place = () => {
    cols.forEach((c, ci) => {
      const n = subs[ci] as number;
      const used = Math.ceil(c.length / n);
      const s = Math.floor((rows - used) / 2);
      c.forEach((a, i) => {
        a.col = (firstSub[ci] as number) + (i % n);
        a.row = s + Math.floor(i / n);
      });
    });
  };
  place();
  const bary = (a: Node, side: "in" | "out") => {
    const ns = (side === "in" ? a.ins : a.outs).map((id) => nodes.get(id)).filter((n) => n !== undefined);
    if (ns.length === 0) return a.row;
    return ns.reduce((s, n) => s + n.row, 0) / ns.length;
  };
  const sortCol = (c: Node[]) => c.sort((p, q) => p.key - q.key || byName(p.id, q.id));
  for (let it = 0; it < 6; it++) {
    for (let ci = 1; ci < cols.length; ci++) {
      for (const a of cols[ci] as Node[]) a.key = bary(a, "in") * 0.7 + bary(a, "out") * 0.3;
      sortCol(cols[ci] as Node[]);
      place();
    }
    for (let ci = cols.length - 2; ci >= 0; ci--) {
      for (const a of cols[ci] as Node[]) a.key = bary(a, "out") * 0.7 + bary(a, "in") * 0.3;
      sortCol(cols[ci] as Node[]);
      place();
    }
  }

  // the pitch between rows: 68 px as on the artboard, less when the height asks for it (60 at least)
  // the band of the parts read in part takes a whole box and its title, with some room so that no border is cut
  const below = (partials.length > 0 ? 40 + 24 + BOX_H + 12 : 0) + (size.shared !== null ? 96 : 0);
  const avail = size.height - HEAD - below;
  const pitch = rows > 1 ? Math.max(BOX_H + 16, Math.min(68, (avail - BOX_H) / (rows - 1))) : 68;
  const boxes = new Map<string, MapBox>();
  for (const c of cols)
    for (const a of c)
      boxes.set(a.id, {
        id: a.id,
        x: colX[a.col] as number,
        y: HEAD + a.row * pitch,
        w: BOX_W,
        h: BOX_H,
        col: a.col,
        row: a.row,
        partial: false,
      });
  let y = HEAD + (rows - 1) * pitch + BOX_H;
  let partial: MapLayout["partial"] = null;
  if (partials.length > 0) {
    const top = y + 40;
    partial = { y: top, ids: partials.map((a) => a.id).sort(byName) };
    partial.ids.forEach((id, i) => {
      boxes.set(id, {
        id,
        x: colX[i] ?? left + i * (BOX_W + gutter),
        y: top + 24,
        w: BOX_W,
        h: BOX_H,
        col: i,
        row: rows,
        partial: true,
      });
    });
    y = top + 24 + BOX_H;
  }
  let shared: SharedBand | null = null;
  if (size.shared !== null) {
    const bandY = y + 48;
    shared = { id: size.shared, x: left, y: bandY, w: Math.max(contentW, 200), h: 44, stubs: [] };
    // from the right edge of a box into the gutter at its right, then down to the band: never over a box below
    for (const e of model.edges) {
      if (e.target !== size.shared || e.source === size.shared) continue;
      const b = boxes.get(e.source);
      if (b === undefined) continue;
      const free = ![...boxes.values()].some((o) => o !== b && o.col === b.col && o.y > b.y);
      const cx = b.x + b.w / 2;
      const points: Point[] = free
        ? [
            [cx, b.y + b.h],
            [cx, bandY],
          ]
        : [
            [b.x + b.w, b.y + b.h - 10],
            [b.x + b.w + gutter / 2, b.y + b.h - 10],
            [b.x + b.w + gutter / 2, bandY],
          ];
      shared.stubs.push({ id: e.source, points, count: e.count });
    }
    y = bandY + 44;
  }
  return {
    mode: "floors",
    boxes,
    columns,
    partial,
    shared,
    width: Math.max(size.width, left + contentW),
    height: y + 4,
    y0: HEAD,
    pitch,
    rows,
    channel: null,
    gutter,
  };
}

/**
 * The rank: two rows, the second offset by half a step so that a line from the first row down to the base band runs
 * between two boxes of the second. The upper half of the floors stands on the first row, so that the strongest links
 * run down, as in the Explorer; then four barycentre sweeps on the x of their neighbours weighted by the counts.
 */
export function rankLayout(model: ExplorerModel, size: MapSize): MapLayout {
  const ids = model.apps
    .filter((a) => a.id !== size.shared && !a.partial)
    .map((a) => a.id)
    .sort(byName);
  const edges = model.edges.filter(
    (e) => e.source !== size.shared && e.target !== size.shared && ids.includes(e.source) && ids.includes(e.target),
  );
  const weight = new Map<string, number>(ids.map((id) => [id, 0]));
  for (const e of edges) {
    weight.set(e.source, (weight.get(e.source) ?? 0) + e.count);
    weight.set(e.target, (weight.get(e.target) ?? 0) + e.count);
  }
  const byLinks = [...ids].sort((a, b) => (weight.get(b) ?? 0) - (weight.get(a) ?? 0) || byName(a, b));
  const topN = Math.ceil(byLinks.length / 2);
  const bottomN = byLinks.length - topN;
  const floorOf = (id: string) => model.byId.get(id)?.floor ?? 0;
  const upper = new Set([...byLinks].sort((a, b) => floorOf(b) - floorOf(a)).slice(0, topN));
  // the most linked in the middle of each row, the others outward
  const rowsOf: string[][] = [byLinks.filter((id) => upper.has(id)), byLinks.filter((id) => !upper.has(id))];
  const centreOut = (list: string[]) => {
    const out: string[] = [];
    list.forEach((id, i) => {
      if (i % 2 === 0) out.push(id);
      else out.unshift(id);
    });
    return out;
  };
  rowsOf[0] = centreOut(rowsOf[0] as string[]);
  rowsOf[1] = centreOut(rowsOf[1] as string[]);

  // few boxes: they grow with the card (wider, taller, larger names) rather than float small in its middle
  const margin = 20;
  const span = topN + (bottomN === topN ? 0.5 : 0);
  const step = Math.max(RANK_MIN_W + RANK_GAP, Math.min(320, (size.width - 2 * margin) / Math.max(1, span)));
  const contentW = span * step;
  const left = Math.max(margin, (size.width - contentW) / 2);
  const bw = Math.min(step - RANK_GAP, Math.max(RANK_W, Math.min(250, step * 0.8)));
  const bh = bw < RANK_W ? RANK_NARROW_H : Math.round(Math.max(RANK_H, Math.min(72, size.height * 0.1)));
  // the second row sits half a step to the right: each box of the first row faces the gap between two of the second
  const xOf = (row: number, i: number) => left + (i + (row === 0 ? 0 : 0.5)) * step + (step - bw) / 2;
  const pos = new Map<string, number>();
  const placeAll = () => {
    rowsOf.forEach((r, ri) => {
      r.forEach((id, i) => {
        pos.set(id, xOf(ri, i) + bw / 2);
      });
    });
  };
  placeAll();
  const neighbours = new Map<string, { id: string; w: number }[]>(ids.map((id) => [id, []]));
  for (const e of edges) {
    neighbours.get(e.source)?.push({ id: e.target, w: Math.log10(1 + e.count) });
    neighbours.get(e.target)?.push({ id: e.source, w: Math.log10(1 + e.count) });
  }
  for (let it = 0; it < 4; it++) {
    for (const ri of [0, 1, 1, 0]) {
      const r = rowsOf[ri] as string[];
      const key = new Map(
        r.map((id) => {
          const ns = neighbours.get(id) ?? [];
          const tw = ns.reduce((s, n) => s + n.w, 0);
          return [id, tw === 0 ? (pos.get(id) ?? 0) : ns.reduce((s, n) => s + n.w * (pos.get(n.id) ?? 0), 0) / tw];
        }),
      );
      r.sort((a, b) => (key.get(a) ?? 0) - (key.get(b) ?? 0) || byName(a, b));
      placeAll();
    }
  }

  // the channel between the rows holds one lane per link drawn, at most every link
  // and the channel takes the height left, so that the drawing fills the card
  const lanes = edges.length;
  const bandH = size.shared !== null ? Math.round(bh * 0.85) : 0;
  const bandGap = size.shared !== null ? Math.round(Math.max(56, size.height * 0.09)) : 0;
  const room = size.height - 2 * 24 - 2 * bh - bandGap - bandH - 8;
  const channelH = Math.max(Math.max(120, Math.min(260, 32 + lanes * 8)), Math.min(room, 420));
  const contentH = 2 * bh + channelH + bandGap + bandH;
  const top = Math.max(24, Math.floor((size.height - contentH) / 2));
  const channel = { top: top + bh, bottom: top + bh + channelH };
  const boxes = new Map<string, MapBox>();
  rowsOf.forEach((r, ri) => {
    r.forEach((id, i) => {
      boxes.set(id, {
        id,
        x: xOf(ri, i),
        y: ri === 0 ? top : channel.bottom,
        w: bw,
        h: bh,
        col: ri,
        row: i,
        partial: false,
      });
    });
  });
  let y = channel.bottom + bh;
  let shared: SharedBand | null = null;
  if (size.shared !== null) {
    const bandY = y + bandGap;
    shared = { id: size.shared, x: left, y: bandY, w: contentW, h: bandH, stubs: [] };
    for (const e of model.edges) {
      if (e.target !== size.shared || e.source === size.shared) continue;
      const b = boxes.get(e.source);
      if (b === undefined) continue;
      // a box of the first row sends its stub between two boxes of the second (they are offset by half a step)
      const cx = b.x + b.w / 2;
      shared.stubs.push({
        id: e.source,
        points: [
          [cx, b.y + b.h],
          [cx, bandY],
        ],
        count: e.count,
      });
    }
    y = bandY + bandH;
  }
  return {
    mode: "rank",
    boxes,
    columns: [],
    partial: null,
    shared,
    width: Math.max(size.width, left + contentW + margin),
    height: y + 4,
    y0: top,
    pitch: 0,
    rows: 2,
    channel,
    gutter: step - bw,
  };
}

/**
 * The right-angled route of each link. Floors: from the right edge of the source, along the gutter at its right, the
 * channel between two rows next to its row, the gutter before the target's column, into its left edge (two adjacent
 * columns go straight across the gutter). Rank: from the box's edge facing the channel down or up to a lane of its own
 * in the channel, along it, then into the facing edge of the target; the ends on one side are spread along it.
 */
export function routeEdges(layout: MapLayout, edges: readonly PairEdge[]): Route[] {
  return layout.mode === "rank" ? rankRoutes(layout, edges) : floorRoutes(layout, edges);
}

function floorRoutes(layout: MapLayout, edges: readonly PairEdge[]): Route[] {
  const out: Route[] = [];
  const lane = layout.gutter / 3;
  const channelY = (row: number) => layout.y0 + row * layout.pitch - (layout.pitch - BOX_H) / 2;
  const sameFloorSub = (a: MapBox, b: MapBox) =>
    layout.columns.some((c) => a.x >= c.x && a.x <= c.right && b.x >= c.x && b.x <= c.right);
  for (const e of edges) {
    const a = layout.boxes.get(e.source);
    const b = layout.boxes.get(e.target);
    if (a === undefined || b === undefined || a === b) continue;
    if (b.partial || a.partial) {
      // to the band of the parts read in part: along the gutter, then above the band, into the box's top edge
      const bandTop = (layout.partial?.y ?? b.y) - 14;
      if (a.partial) continue;
      const xe = a.x + a.w + lane;
      const xc = b.x + b.w / 2;
      out.push({
        edge: e,
        points: [
          [a.x + a.w, a.y + a.h / 2],
          [xe, a.y + a.h / 2],
          [xe, bandTop],
          [xc, bandTop],
          [xc, b.y],
        ],
        head: "down",
      });
      continue;
    }
    const ya = a.y + a.h / 2;
    const yb = b.y + b.h / 2;
    const xa = a.x + a.w;
    const xb = b.x;
    // the lane before the target: in a narrow gap between two sub-columns of one floor, its middle
    const prevGap = sameFloorSub(a, b) || isSubColumn(layout, b) ? layout.gutter / 4 : lane;
    const xi = xb - prevGap;
    if (b.x > a.x && b.col === a.col + 1 && Math.abs(xb - xa) <= layout.gutter + 1) {
      out.push({
        edge: e,
        points: [
          [xa, ya],
          [xi, ya],
          [xi, yb],
          [xb, yb],
        ],
        head: "right",
      });
      continue;
    }
    const xe = xa + lane;
    const ch = b.row > a.row ? a.row + 1 : a.row;
    const yc = channelY(ch);
    out.push({
      edge: e,
      points: [
        [xa, ya],
        [xe, ya],
        [xe, yc],
        [xi, yc],
        [xi, yb],
        [xb, yb],
      ],
      head: "right",
    });
  }
  return out;
}

/** A box in the second (or later) sub-column of its floor: the gap before it is the narrow one. */
function isSubColumn(layout: MapLayout, b: MapBox): boolean {
  return layout.columns.some((c) => b.x > c.x + 1 && b.x <= c.right);
}

function rankRoutes(layout: MapLayout, edges: readonly PairEdge[]): Route[] {
  const ch = layout.channel;
  if (ch === null) return [];
  const drawn = edges.filter((e) => {
    const a = layout.boxes.get(e.source);
    const b = layout.boxes.get(e.target);
    return a !== undefined && b !== undefined && a !== b;
  });
  // the side of each box facing the channel: the bottom of the first row, the top of the second
  const sideY = (b: MapBox) => (b.col === 0 ? b.y + b.h : b.y);
  const ends = new Map<string, { edge: PairEdge; other: MapBox }[]>();
  for (const e of drawn) {
    const a = layout.boxes.get(e.source) as MapBox;
    const b = layout.boxes.get(e.target) as MapBox;
    ends.set(a.id, [...(ends.get(a.id) ?? []), { edge: e, other: b }]);
    ends.set(b.id, [...(ends.get(b.id) ?? []), { edge: e, other: a }]);
  }
  const stubbed = new Set(layout.shared?.stubs.map((s) => s.id) ?? []);
  const port = new Map<string, number>();
  for (const [id, list] of ends) {
    const box = layout.boxes.get(id) as MapBox;
    list.sort((p, q) => p.other.x - q.other.x || byName(p.edge.source, q.edge.source));
    // the first row keeps the middle of its bottom edge for the stub to the base band
    const skip = box.col === 0 && stubbed.has(id);
    const slots = list.length + (skip ? 1 : 0);
    const mid = Math.floor(slots / 2);
    let j = 0;
    for (const it of list) {
      if (skip && j === mid) j++;
      port.set(`${id}\u0000${it.edge.source}\u0000${it.edge.target}`, box.x + 12 + ((box.w - 24) * (j + 0.5)) / slots);
      j++;
    }
  }
  const at = (box: MapBox, e: PairEdge) => port.get(`${box.id}\u0000${e.source}\u0000${e.target}`) ?? box.x + box.w / 2;
  // lanes: the longest links nearest the middle of the channel, the short ones near the rows they join
  const spans = drawn
    .map((e) => {
      const a = layout.boxes.get(e.source) as MapBox;
      const b = layout.boxes.get(e.target) as MapBox;
      return { e, a, b, span: Math.abs(at(a, e) - at(b, e)) };
    })
    .sort((p, q) => q.span - p.span || byName(p.e.source, q.e.source) || byName(p.e.target, q.e.target));
  const usable = ch.bottom - ch.top - 24;
  const gap = spans.length > 1 ? Math.min(8, usable / (spans.length - 1)) : 0;
  const mid = (ch.top + ch.bottom) / 2;
  return spans.map(({ e, a, b }, i) => {
    const offset = (i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2) * gap;
    const yl = mid + offset;
    const xa = at(a, e);
    const xb = at(b, e);
    return {
      edge: e,
      points: [
        [xa, sideY(a)],
        [xa, yl],
        [xb, yl],
        [xb, sideY(b)],
      ],
      head: b.col === 0 ? "up" : "down",
    };
  });
}

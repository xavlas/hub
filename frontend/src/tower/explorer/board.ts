// Where everything stands on the Explorer's map, for one level: circles spread freely (with the pale ellipse of an
// opened place and its neighbours around it), or on bands for the levels, the loops and the kinds. Pure: the map only
// moves the circles to the places given here. Nothing overlaps, names included; when the frame is too small the world
// grows and the view zooms out.
import type { Band, Edge, FloorRow } from "./level.ts";
import { strongestEdges } from "./model.ts";
import { type Bounds, initialLayout, type SimNode, spotsAround } from "./physics.ts";

export interface Body {
  id: string;
  /** Radius of the circle, or of the blob when its contents are drawn in it. */
  r: number;
  /** The room of its name: under a circle, above a blob. */
  label: { width: number; height: number; above: boolean };
  /** The room of its name written on one line, beside the circle. */
  wide: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface BandBox {
  key: string;
  title: string;
  sub: string | null;
  y: number;
  height: number;
}

/** A loop: one framed block. */
export interface LoopBox {
  key: string;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  ids: string[];
  /**
   * The rows of a loop that holds most of the level, from those that lean on the others down to those the others lean
   * on: the height of each. Null for a loop drawn in lines.
   */
  rows: { y: number; ids: string[] }[] | null;
  /** Where the circles of its rows stand, from left to right. */
  inside: [number, number];
}

/** A level: a thin line with its circles on it, or several when they are many. */
export interface FloorLine {
  key: string;
  title: string;
  ys: number[];
}

export interface Board {
  at: Map<string, Point>;
  /** The world is the frame grown by this much around its centre. */
  spread: number;
  region: { x: number; y: number; rx: number; ry: number } | null;
  bands: BandBox[];
  loops: LoopBox[];
  floors: FloorLine[];
  /** The circles named beside, not under: 1 at the right, -1 at the left. */
  beside: Map<string, 1 | -1>;
  /** Circles a band had no room for, by the id of the « + n autres » that stands for them. */
  cut: Map<string, string[]>;
  /** The circles of bands that would not fit are drawn this much smaller. */
  shrink: number;
}

const GAP = 14;

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * What a body takes around its centre. A name keeps its size on screen: in a world `scale` times larger than the frame
 * it takes that much more of it.
 */
export function boxOf(b: Body, scale = 1): Box {
  const w = Math.max(b.r, (b.label.width * scale) / 2);
  const text = b.label.height === 0 ? 0 : (b.label.height + 5) * scale;
  return { left: w, right: w, top: b.r + (b.label.above ? text : 0), bottom: b.r + (b.label.above ? 0 : text) };
}

/** Pushes the boxes apart along the shorter way, keeping each where `hold` allows. */
function separate(
  bodies: readonly Body[],
  at: Map<string, Point>,
  scale: number,
  hold: (b: Body, p: Point) => void,
): boolean {
  const boxes = bodies.map((b) => ({ b, box: boxOf(b, scale), p: at.get(b.id) as Point }));
  for (let round = 0; round < 400; round++) {
    let moved = false;
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i] as (typeof boxes)[number];
      for (let j = i + 1; j < boxes.length; j++) {
        const c = boxes[j] as (typeof boxes)[number];
        const dx = c.p.x - a.p.x;
        const dy = c.p.y + (c.box.bottom - c.box.top) / 2 - (a.p.y + (a.box.bottom - a.box.top) / 2);
        const ox = a.box.right + c.box.left + GAP - Math.abs(dx);
        const oy = (a.box.top + a.box.bottom + c.box.top + c.box.bottom) / 2 + GAP - Math.abs(dy);
        if (ox <= 0.5 || oy <= 0.5) continue;
        moved = true;
        if (ox < oy) {
          const s = ((dx < 0 || (dx === 0 && i % 2 === 1) ? -1 : 1) * ox) / 2;
          a.p.x -= s;
          c.p.x += s;
        } else {
          const s = ((dy < 0 || (dy === 0 && i % 2 === 1) ? -1 : 1) * oy) / 2;
          a.p.y -= s;
          c.p.y += s;
        }
      }
    }
    for (const { b, p } of boxes) hold(b, p);
    if (!moved) return true;
  }
  return false;
}

const clamp = (v: number, lo: number, hi: number): number => (lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)));

/** Past this many circles, they pack into a disc, the largest at the centre. */
const FORCED = 60;

/** Spread by their links in a box around the origin; `round` keeps them in the ellipse that fills it. */
function spreadOut(
  bodies: readonly Body[],
  edges: readonly Edge[],
  width: number,
  height: number,
  round: boolean,
  scale: number,
): { at: Map<string, Point>; clear: boolean } {
  const at = new Map<string, Point>();
  if (bodies.length > FORCED) {
    const { spots, reach } = spotsAround(
      bodies.map((b) => b.r),
      0,
      0,
      5,
    );
    const kx = width / 2 / reach;
    const ky = height / 2 / reach;
    bodies.forEach((b, i) => {
      const s = spots[i] as (typeof spots)[number];
      // the disc widens to the frame, never tighter than its circles
      at.set(b.id, {
        x: Math.cos(s.angle) * s.distance * Math.max(1, kx * 0.97),
        y: Math.sin(s.angle) * s.distance * Math.max(1, ky * 0.97),
      });
    });
    return { at, clear: Math.min(kx, ky) >= 1 };
  }
  const nodes = bodies.map((b): SimNode => ({ id: b.id, x: 0, y: 0, vx: 0, vy: 0, r: b.r, x0: 0, y0: 0 }));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const linked = new Set<string>();
  const pull = [...edges]
    .filter((e) => byId.has(e.source) && byId.has(e.target))
    .sort((a, b) => b.count - a.count)
    .slice(0, bodies.length * 3)
    .map((e) => {
      linked.add(e.source).add(e.target);
      return { a: byId.get(e.source) as SimNode, b: byId.get(e.target) as SimNode, route: e.route };
    });
  initialLayout(
    nodes,
    pull,
    { width: 1000, height: 700 },
    new Set(bodies.map((b) => b.id).filter((id) => !linked.has(id))),
  );
  const span = (f: (n: SimNode) => number) => {
    const v = nodes.map(f);
    return { mid: (Math.min(...v) + Math.max(...v)) / 2, half: Math.max(1, (Math.max(...v) - Math.min(...v)) / 2) };
  };
  const sx = span((n) => n.x);
  const sy = span((n) => n.y);
  // each axis fills the frame, so that the width is used
  const fill = round ? 0.8 : 0.96;
  const hx = Math.max(0, width / 2 - Math.max(0, ...bodies.map((b) => boxOf(b, scale).left))) * fill;
  const hy = Math.max(0, height / 2 - Math.max(0, ...bodies.map((b) => boxOf(b, scale).bottom))) * fill;
  const grow = nodes.length < 4 ? 0.55 : 1;
  for (const n of nodes)
    at.set(n.id, {
      x: nodes.length === 1 ? 0 : ((n.x - sx.mid) / sx.half) * hx * grow,
      y: nodes.length === 1 ? 0 : ((n.y - sy.mid) / sy.half) * hy * grow,
    });
  const clear = separate(bodies, at, scale, (b, p) => {
    const box = boxOf(b, scale);
    if (round) {
      // the far corner of the box stays within the ellipse
      const mid = (box.bottom - box.top) / 2;
      const halfH = (box.top + box.bottom) / 2;
      const u = (Math.abs(p.x) + box.right * 0.8) / (width / 2);
      const v = (Math.abs(p.y + mid) + halfH * 0.8) / (height / 2);
      const d = Math.hypot(u, v);
      if (d > 1) {
        p.x -= Math.sign(p.x) * Math.min(Math.abs(p.x), (d - 1) * (width / 2) * (u / d));
        p.y -= Math.sign(p.y + mid) * Math.min(Math.abs(p.y + mid), (d - 1) * (height / 2) * (v / d));
      }
    }
    p.x = clamp(p.x, -width / 2 + box.left, width / 2 - box.right);
    p.y = clamp(p.y, -height / 2 + box.top, height / 2 - box.bottom);
  });
  return { at, clear };
}

/** Grows the world until everything holds. */
function grown<T extends { clear: boolean }>(make: (spread: number) => T): T & { spread: number } {
  let spread = 1;
  for (;;) {
    const made = make(spread);
    if (made.clear || spread > 12) return { ...made, spread };
    spread *= 1.12;
  }
}

const EDGE = { x: 6, y: 10 };

/** Circles spread by their links over the whole frame. */
export function freeBoard(bodies: readonly Body[], edges: readonly Edge[], bounds: Bounds): Board {
  const { at, spread } = grown((s) =>
    spreadOut(bodies, edges, (bounds.width - 2 * EDGE.x) * s, (bounds.height - 2 * EDGE.y) * s, false, s),
  );
  for (const p of at.values()) {
    p.x += bounds.width / 2;
    p.y += bounds.height / 2;
  }
  return { at, spread, region: null, bands: [], loops: [], floors: [], beside: new Map(), cut: new Map(), shrink: 1 };
}

/** An opened place: its contents in a large ellipse, its neighbours around, at the side of what they are linked to. */
export function openBoard(
  bodies: readonly Body[],
  neighbours: readonly Body[],
  edges: readonly Edge[],
  bounds: Bounds,
): Board {
  const beside = neighbours.length > 0;
  const { at, spread, rx, ry } = grown((s) => {
    const widest = Math.max(0, ...neighbours.map((n) => boxOf(n, s).left * 2));
    const tallest = Math.max(0, ...neighbours.map((n) => boxOf(n, s).top + boxOf(n, s).bottom));
    const rx = (bounds.width * s) / 2 - (beside ? widest + 16 : 10);
    const ry = (bounds.height * s) / 2 - (beside ? tallest + 14 : 24);
    return { ...spreadOut(bodies, edges, rx * 2, ry * 2, true, s), rx, ry };
  });
  const cx = bounds.width / 2;
  const cy = bounds.height / 2;
  for (const p of at.values()) {
    p.x += cx;
    p.y += cy;
  }
  // around: the angle of what they are linked to, then each pushed along the rim until it is clear
  const inside = new Set(bodies.map((b) => b.id));
  const wanted = neighbours.map((n, i) => {
    let x = 0;
    let y = 0;
    for (const e of edges) {
      const o = e.source === n.id ? e.target : e.target === n.id ? e.source : null;
      if (o === null || !inside.has(o)) continue;
      const p = at.get(o) as Point;
      x += ((p.x - cx) / rx) * Math.log2(1 + e.count);
      y += ((p.y - cy) / ry) * Math.log2(1 + e.count);
    }
    const angle =
      Math.hypot(x, y) < 1e-6 ? -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(1, neighbours.length) : Math.atan2(y, x);
    return { n, angle: (angle + 2 * Math.PI) % (2 * Math.PI) };
  });
  wanted.sort((a, b) => a.angle - b.angle || (a.n.id < b.n.id ? -1 : 1));
  const W = (bounds.width * spread) / 2;
  const H = (bounds.height * spread) / 2;
  const spot = (n: Body, angle: number): Point => {
    const box = boxOf(n, spread);
    const x = Math.cos(angle) * (rx + box.left + 8);
    const y = Math.sin(angle) * (ry + (Math.sin(angle) > 0 ? box.top : box.bottom) + 6);
    return {
      x: cx + clamp(x, -W + box.left + 2, W - box.right - 2),
      y: cy + clamp(y, -H + box.top + 2, H - box.bottom - 2),
    };
  };
  const angles = settle(wanted, spot, spread);
  wanted.forEach(({ n }, i) => {
    at.set(n.id, spot(n, angles[i] as number));
  });
  return {
    at,
    spread,
    region: { x: cx, y: cy, rx, ry },
    bands: [],
    loops: [],
    floors: [],
    beside: new Map(),
    cut: new Map(),
    shrink: 1,
  };
}

const over = (a: Body, p: Point, b: Body, q: Point, scale: number): boolean => {
  const x = boxOf(a, scale);
  const y = boxOf(b, scale);
  return (
    p.x - x.left < q.x + y.right + 4 &&
    p.x + x.right + 4 > q.x - y.left &&
    p.y - x.top < q.y + y.bottom + 4 &&
    p.y + x.bottom + 4 > q.y - y.top
  );
};

/** Slides the neighbours along the rim, in their order, until none covers another. */
function settle(
  wanted: readonly { n: Body; angle: number }[],
  spot: (n: Body, a: number) => Point,
  scale: number,
): number[] {
  const angles = wanted.map((w) => w.angle);
  const n = angles.length;
  const step = Math.PI / 180;
  for (let round = 0; round < 500; round++) {
    let moved = false;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const a = (wanted[i] as (typeof wanted)[number]).n;
        const b = (wanted[j] as (typeof wanted)[number]).n;
        if (!over(a, spot(a, angles[i] as number), b, spot(b, angles[j] as number), scale)) continue;
        moved = true;
        let gap = (angles[j] as number) - (angles[i] as number);
        gap -= 2 * Math.PI * Math.round(gap / (2 * Math.PI));
        const s = gap < 0 ? -step : step;
        angles[i] = (angles[i] as number) - s;
        angles[j] = (angles[j] as number) + s;
      }
    if (!moved) return angles;
  }
  // too crowded to slide: evenly around, in order
  return angles.map((_, i) => -Math.PI / 2 + (i * 2 * Math.PI) / n);
}

// --- bands ---------------------------------------------------------------------------------------------------------

/** The titles of the bands stand at the left of the frame. */
export const GUTTER = 136;
const PAD = 9;
const LOOP_TITLE = 17;

/**
 * Bands from top to bottom, each with its loops framed and its circles in lines. A band shows its `most` largest
 * circles at most, and what fits; the others become one « + n autres » on the band, or in the frame of their loop.
 * `bodies` come largest first; `more` makes the body of a « + n autres ».
 */
export function bandBoard(
  bands: readonly Band[],
  bodies: readonly Body[],
  edges: readonly Edge[],
  bounds: Bounds,
  most: number,
  more: (id: string, n: number) => Body,
): Board {
  const byId = new Map(bodies.map((b, i) => [b.id, { b, rank: i }]));
  const rank = (id: string) => byId.get(id)?.rank ?? 1e9;
  const near = new Map<string, string[]>();
  for (const e of edges)
    for (const [a, b] of [
      [e.source, e.target],
      [e.target, e.source],
    ] as const) {
      const list = near.get(a);
      if (list === undefined) near.set(a, [b]);
      else list.push(b);
    }

  const loopsInRows = bands.flatMap((b) => b.loops).filter((l) => l.rows !== null);
  const keptOf = (ids: readonly string[]) => {
    const ranked = [...ids].sort((a, b) => rank(a) - rank(b));
    return ranked.length <= most * 1.25 ? ranked : ranked.slice(0, most);
  };
  const inRows = loopsInRows.length > 0 && loopsInRows.every((l) => keptOf(l.ids).length <= ROWED_MAX);

  /** `dense`: everything of a band on one line, the loops at the left and what has no room in « + n autres ». */
  /** `tall`: the most rows of a loop drawn in rows, 0 for lines; `air` is added to each row. */
  const lay = (lines: number, loopLines: number, scale = 1, shrink = 1, dense = false, tall = 0, air = 0) => {
    const sized = (b: Body): Body => (shrink === 1 ? b : { ...b, r: b.r * shrink });
    const cellW = (b: Body) => boxOf(b, scale).left * 2 + GAP * (dense ? 0.7 : 1);
    const cellH = (b: Body) => boxOf(b, scale).top + boxOf(b, scale).bottom + (dense ? 2 : 6);
    // the world grows around the centre of the frame: the titles stay at its left, the lines take its whole width
    const west = (bounds.width * (1 - scale)) / 2;
    const gutter = west + GUTTER * scale;
    const width = bounds.width * scale - (GUTTER + 8) * scale;
    const loopTitle = (dense ? 13 : LOOP_TITLE) * scale;
    const pad = dense ? 4 : PAD;
    const at = new Map<string, Point>();
    const cut = new Map<string, string[]>();
    const boxes: BandBox[] = [];
    const loops: LoopBox[] = [];
    /**
     * The largest that fit in `lines` lines of `room`, in the order given, with the « + n » when some are left;
     * `left` are left out whatever the room.
     */
    const fit = (
      key: string,
      ids: readonly string[],
      room: number,
      order: (kept: string[]) => string[],
      lines: number,
      left: readonly string[] = [],
    ): Body[][] => {
      const ranked = [...ids].sort((a, b) => rank(a) - rank(b));
      let n = Math.min(ranked.length, ranked.length <= most * 1.25 ? ranked.length : most);
      for (;;) {
        const kept = order(ranked.slice(0, n)).map((id) => sized((byId.get(id) as { b: Body }).b));
        const out = [...ranked.slice(n), ...left];
        if (out.length > 0) kept.push(more(`cut:${key}`, out.length));
        const rows: Body[][] = [[]];
        let used = 0;
        for (const b of kept) {
          if (used + cellW(b) > room && used > 0) {
            rows.push([]);
            used = 0;
          }
          (rows.at(-1) as Body[]).push(b);
          used += cellW(b);
        }
        if (rows.length <= lines || n <= (dense ? 0 : 1)) {
          if (out.length > 0) cut.set(`cut:${key}`, out);
          return rows;
        }
        n -= Math.max(1, Math.floor((n * (rows.length - lines)) / rows.length / 2));
      }
    };
    /** Near what it is linked to on the bands already placed. */
    const across = (kept: string[]) => {
      const x = (id: string) => {
        const p = (near.get(id) ?? []).flatMap((o) => at.get(o) ?? []);
        return p.length === 0 ? null : p.reduce((sum, q) => sum + q.x, 0) / p.length;
      };
      const mid = gutter + width / 2;
      return [...kept].sort((a, b) => (x(a) ?? mid) - (x(b) ?? mid) || rank(a) - rank(b));
    };
    const place = (rows: Body[][], left: number, room: number, top: number): number => {
      let y = top;
      for (const row of rows) {
        const h = Math.max(...row.map(cellH));
        const up = Math.max(...row.map((b) => boxOf(b, scale).top));
        const total = row.reduce((sum, b) => sum + cellW(b), 0);
        // a line spreads over its room, not further than three times its own width
        const air = Math.max(0, Math.min((room - total) / (row.length + 1), total));
        let x = left + (room - total - air * (row.length - 1)) / 2;
        for (const b of row) {
          at.set(b.id, { x: x + cellW(b) / 2, y: y + up + (dense ? 1 : 3) });
          x += cellW(b) + air;
        }
        y += h;
      }
      return y;
    };
    let y = (dense ? 1 : 4) * scale;
    for (const band of bands) {
      const top = y;
      y += pad;
      // loops side by side while they hold on a line
      let x = gutter;
      let lineEnd = y;
      const large = [...band.loops].sort((a, b) => b.ids.length - a.ids.length);
      const alone = large.length === 1 && band.ids.length === 0;
      // on one line, the loops leave a good third to the other circles
      const share = dense && !alone ? width * 0.62 : width;
      let framed = 0;
      for (const [i, loop] of large.entries()) {
        if (!dense && i >= Math.max(1, lines) * 3) break;
        const key = `${band.key}:${i}`;
        if (loop.rows !== null && tall > 0) {
          const kept = new Set(keptOf(loop.ids));
          const out = loop.ids.filter((id) => !kept.has(id));
          const rest = out.length === 0 ? null : sized(more(`cut:${key}`, out.length));
          if (rest !== null) cut.set(`cut:${key}`, out);
          const inside: [number, number] = [gutter + pad + ENDS, gutter + width - pad - (rest ? cellW(rest) : 0)];
          const room = inside[1] - inside[0];
          const takes = (id: string) => {
            const { b } = byId.get(id) as { b: Body };
            return 2 * b.r * shrink + b.wide + GAP;
          };
          const rows = merged(
            loop.rows.map((r) => r.filter((id) => kept.has(id))).filter((r) => r.length > 0),
            tall,
            takes,
            room,
          );
          let at_ = y + loopTitle;
          const placed = rows.map((ids) => {
            const h = Math.max(18, ...ids.map((id) => 2 * shrink * (byId.get(id) as { b: Body }).b.r)) + 8 + air;
            const row = { y: at_ + h / 2, ids };
            for (const id of ids) at.set(id, { x: (inside[0] + inside[1]) / 2, y: row.y });
            at_ += h;
            return row;
          });
          if (rest !== null) {
            const box = boxOf(rest);
            at_ = Math.max(at_, y + loopTitle + box.top + box.bottom);
            at.set(rest.id, { x: gutter + width - pad - cellW(rest) / 2, y: at_ - box.bottom });
          }
          const end = at_ + 5;
          loops.push({
            key,
            title: `boucle de ${loop.ids.length}`,
            x: gutter,
            y,
            width,
            height: end - y,
            ids: [...rows.flat(), ...(rest === null ? [] : [rest.id])],
            rows: placed,
            inside,
          });
          x = gutter + width + 10;
          lineEnd = Math.max(lineEnd, end);
          framed = i + 1;
          continue;
        }
        const rowOf = new Map(loop.rows?.flatMap((r, k) => r.map((id) => [id, k] as const)) ?? []);
        const order =
          loop.rows === null
            ? (kept: string[]) => kept
            : (kept: string[]) =>
                [...kept].sort((a, b) => (rowOf.get(a) ?? 0) - (rowOf.get(b) ?? 0) || rank(a) - rank(b));
        const rows = fit(key, loop.ids, share - 2 * pad, order, loopLines);
        const own = Math.max(...rows.map((r) => r.reduce((sum, b) => sum + cellW(b), 0)));
        const w = Math.min(width, Math.max(alone ? Math.min(width, own * 1.5) : own, 78 * scale) + 2 * pad);
        if (x > gutter && x + w > gutter + share) {
          if (dense) {
            cut.delete(`cut:${key}`);
            break;
          }
          x = gutter;
          y = lineEnd + 8;
        }
        const left = alone ? gutter + (width - w) / 2 : x;
        const end = place(rows, left + pad, w - 2 * pad, y + loopTitle) + (dense ? 2 : 5);
        loops.push({
          key,
          title: `boucle de ${loop.ids.length}`,
          x: left,
          y,
          width: w,
          height: end - y,
          ids: rows.flat().map((b) => b.id),
          rows: null,
          inside: [left, left + w],
        });
        x += w + 10;
        lineEnd = Math.max(lineEnd, end);
        framed = i + 1;
      }
      if (framed > 0) y = lineEnd + (dense ? 0 : 4);
      const unframed = large.slice(framed).flatMap((l) => l.ids);
      const ids = dense ? band.ids : [...band.ids, ...unframed];
      const left = dense ? unframed : [];
      if (ids.length + left.length > 0) {
        // beside the loops when they leave room on their line, else under them
        const side = framed > 0 && (dense || (gutter + width - x > 260 * scale && loops.at(-1)?.y === top + pad));
        const room = side ? gutter + width - x : width;
        const rows = fit(band.key, ids, room, across, lines, left);
        const end = place(rows, side ? x : gutter, room, side ? top + pad + loopTitle : y);
        y = Math.max(y, end);
      }
      y += pad;
      const least = (dense ? 34 : 44) * scale;
      boxes.push({ key: band.key, title: band.title, sub: band.sub, y: top, height: Math.max(y - top, least) });
      y = top + Math.max(y - top, least) + (dense ? 3 : 6);
    }
    return { at, cut, boxes, loops, height: y, shrink };
  };

  const all = most === Number.POSITIVE_INFINITY;
  let spread = 1;
  let made: ReturnType<typeof lay> | null = null;
  if (inRows) {
    // the circles shrink first, then rows next to each other join
    const most = Math.max(...loopsInRows.map((l) => l.rows?.length ?? 0));
    const tries: [number, number][] = [1, 0.8, 0.65, 0.55].map((shrink) => [shrink, most]);
    for (const shrink of [0.55, 0.45, 0.38])
      for (let n = most - 1; n >= Math.min(shrink === 0.55 ? 5 : 4, most); n--) tries.push([shrink, n]);
    for (const [shrink, tall] of tries) {
      const lines = all ? 1e6 : shrink < 0.8 ? 1 : 2;
      const got = lay(lines, 1, 1, shrink, false, tall);
      if (got.height > bounds.height) continue;
      const count = got.loops.reduce((sum, l) => sum + (l.rows?.length ?? 0), 0);
      const air = Math.min(34, (0.85 * (bounds.height - got.height)) / Math.max(1, count));
      made = lay(lines, 1, 1, shrink, false, tall, air);
      break;
    }
  }
  if (made !== null) {
    // it holds
  } else if (all) {
    made = lay(1e6, 1e6);
    while (made.height > bounds.height * spread + 1 && spread < 12) {
      spread *= 1.12;
      made = lay(1e6, 1e6, spread);
    }
  } else {
    made = lay(3, 3);
    // the lines of the other circles go first, then those of the loops, then the circles shrink
    const tries: [number, number, number, boolean][] = [
      [2, 3, 1, false],
      [1, 3, 1, false],
      [1, 2, 1, false],
      [1, 2, 0.75, false],
      [1, 1, 0.8, true],
      [1, 1, 0.6, true],
      [1, 1, 0.42, true],
    ];
    for (const [lines, loopLines, shrink, dense] of tries)
      if (made.height > bounds.height) made = lay(lines, loopLines, 1, shrink, dense);
    while (made.height > bounds.height * spread + 1 && spread < 12) {
      spread *= 1.06;
      made = lay(1, 1, spread, 0.42, true);
    }
  }
  // room left over goes between the bands; a world taller than the frame is centred on it, as the view is
  const extra = Math.max(0, bounds.height * spread - made.height);
  const each = Math.min(46, extra / Math.max(1, made.boxes.length));
  const start = (bounds.height * (1 - spread) + extra - each * made.boxes.length) / 2;
  const shift = new Map<string, number>();
  made.boxes.forEach((b, i) => {
    shift.set(b.key, start + i * each);
  });
  const bandOf = (y: number) => made.boxes.find((b) => y >= b.y && y <= b.y + b.height) as BandBox;
  for (const p of made.at.values()) p.y += (shift.get(bandOf(p.y).key) as number) + each / 2;
  for (const l of made.loops) {
    const by = (shift.get(bandOf(l.y).key) as number) + each / 2;
    l.y += by;
    for (const r of l.rows ?? []) r.y += by;
  }
  for (const b of made.boxes) {
    b.y += shift.get(b.key) as number;
    b.height += each;
  }
  const beside = new Map<string, 1 | -1>();
  if (made.loops.some((l) => l.rows !== null)) {
    // circles alone on their band do not stand under each other, or the lines to the lowest cross the others
    let k = 0;
    for (const band of bands)
      if (band.loops.length === 0 && band.ids.length === 1) {
        const p = made.at.get(band.ids[0] as string);
        if (p !== undefined) p.x += (k++ % 2 === 0 ? 0.1 : -0.1) * bounds.width;
      }
  }
  for (const l of made.loops)
    if (l.rows !== null) alongRows({ ...l, rows: l.rows }, made.at, byId, edges, made.shrink, beside);
  return {
    at: made.at,
    beside,
    spread,
    region: null,
    bands: made.boxes,
    loops: made.loops,
    floors: [],
    cut: made.cut,
    shrink: made.shrink,
  };
}

/** Beyond, the circles of a loop fill lines, in the same order. */
const ROWED_MAX = 30;
/** Room for « plutôt en haut » and « plutôt en bas » at the left of the rows. */
const ENDS = 96;

/**
 * Parts the rows wider than `room`, then joins neighbours that hold together, the emptiest first, until `most` are left
 * or none can be joined.
 */
function merged(rows: readonly string[][], most: number, takes: (id: string) => number, room: number): string[][] {
  const wide = (r: readonly string[]) => r.reduce((sum, id) => sum + takes(id), 0);
  const out: string[][] = [];
  for (const row of rows) {
    out.push([]);
    for (const id of row) {
      const last = out.at(-1) as string[];
      if (last.length > 0 && wide(last) + takes(id) > room) out.push([id]);
      else last.push(id);
    }
  }
  while (out.length > most) {
    let best = -1;
    let least = room;
    for (let i = 0; i < out.length - 1; i++) {
      const w = wide(out[i] as string[]) + wide(out[i + 1] as string[]);
      if (w <= least) {
        least = w;
        best = i;
      }
    }
    if (best < 0) break;
    out.splice(best, 2, [...(out[best] as string[]), ...(out[best + 1] as string[])]);
  }
  return out;
}

/** True when the segment from `a` to `b` enters the box. */
function enters(a: Point, b: Point, left: number, top: number, right: number, bottom: number): boolean {
  let [from, to] = [0, 1];
  for (const [p, d, lo, hi] of [
    [a.x, b.x - a.x, left, right],
    [a.y, b.y - a.y, top, bottom],
  ] as const) {
    if (d === 0) {
      if (p < lo || p > hi) return false;
      continue;
    }
    const [t, u] = [(lo - p) / d, (hi - p) / d];
    from = Math.max(from, Math.min(t, u));
    to = Math.min(to, Math.max(t, u));
  }
  return from < to;
}

/**
 * Where the circles of a loop in rows stand along their row, each in a column of its own, its name at its right or its
 * left: so that names hold, and the strongest lines cross as few circles and names as possible. Swaps two columns or
 * turns a name while it helps; the same loop gives the same places.
 */
function alongRows(
  loop: { rows: readonly { y: number; ids: string[] }[]; x: number; width: number; inside: [number, number] },
  at: Map<string, Point>,
  byId: ReadonlyMap<string, { b: Body }>,
  edges: readonly Edge[],
  shrink: number,
  beside: Map<string, 1 | -1>,
  scale = 1,
): boolean {
  const items = loop.rows.flatMap((r, row) =>
    r.ids.map((id) => {
      const b = (byId.get(id) as { b: Body }).b;
      return { id, row, y: r.y, r: b.r * shrink, wide: b.wide * scale };
    }),
  );
  const n = items.length;
  const [x0, x1] = loop.inside;
  const index = new Map(items.map((x, i) => [x.id, i]));
  const lines = strongestEdges(
    edges.filter((e) => at.has(e.source) && at.has(e.target) && (index.has(e.source) || index.has(e.target))),
    2,
  );
  const columnX = (c: number) => x0 + ((c + 0.5) * (x1 - x0)) / n;
  const cost = (column: readonly number[], side: readonly (1 | -1)[]): number => {
    const spots = items.map((x, i) => ({ x: columnX(column[i] as number), y: x.y }));
    const names = items.map((x, i) => {
      const p = spots[i] as Point;
      return side[i] === 1 ? [p.x + x.r + 4, p.x + x.r + 4 + x.wide] : [p.x - x.r - 4 - x.wide, p.x - x.r - 4];
    }) as [number, number][];
    let sum = 0;
    for (const [i, x] of items.entries()) {
      const [left, right] = names[i] as [number, number];
      sum += 20 * (Math.max(0, x0 - left) + Math.max(0, right - loop.x - loop.width + 6));
      if (right > x1 && x.row === loop.rows.length - 1) sum += 20 * (right - x1);
      for (let j = i + 1; j < n; j++) {
        const o = items[j] as (typeof items)[number];
        if (o.row !== x.row) break;
        const [a, b] = [spots[i] as Point, spots[j] as Point];
        const [l, r] = names[j] as [number, number];
        const over =
          Math.min(Math.max(a.x + x.r, right), Math.max(b.x + o.r, r)) -
          Math.max(Math.min(a.x - x.r, left), Math.min(b.x - o.r, l));
        if (over > -8) sum += 400 + 10 * (over + 8);
      }
    }
    for (const e of lines) {
      const [s, t] = [index.get(e.source), index.get(e.target)];
      const a = s === undefined ? (at.get(e.source) as Point) : (spots[s] as Point);
      const b = t === undefined ? (at.get(e.target) as Point) : (spots[t] as Point);
      sum += Math.abs(a.x - b.x) * 0.01;
      for (const [i, x] of items.entries()) {
        const p = spots[i] as Point;
        const [left, right] = names[i] as [number, number];
        if (i !== s && i !== t && enters(a, b, p.x - x.r - 3, p.y - x.r - 3, p.x + x.r + 3, p.y + x.r + 3)) sum += 40;
        if (enters(a, b, left, p.y - 7, right, p.y + 7)) sum += 5;
      }
    }
    return sum;
  };
  let best: { cost: number; column: number[]; side: (1 | -1)[] } | null = null;
  for (const step of [0.618, 0.382, 0.764]) {
    // columns far from each other for circles near each other
    const order = items.map((_, i) => ({ i, at: ((i + 1) * step) % 1 })).sort((a, b) => a.at - b.at);
    const column: number[] = new Array(n).fill(0);
    order.forEach((o, c) => {
      column[o.i] = c;
    });
    const side = column.map((c): 1 | -1 => (c < n * 0.7 ? 1 : -1));
    let now = cost(column, side);
    for (let pass = 0; pass < 10; pass++) {
      const before = now;
      for (let i = 0; i < n; i++) {
        side[i] = -(side[i] as 1 | -1) as 1 | -1;
        const turned = cost(column, side);
        if (turned < now) now = turned;
        else side[i] = -(side[i] as 1 | -1) as 1 | -1;
        for (let j = i + 1; j < n; j++) {
          [column[i], column[j]] = [column[j] as number, column[i] as number];
          const swapped = cost(column, side);
          if (swapped < now) now = swapped;
          else [column[i], column[j]] = [column[j] as number, column[i] as number];
        }
      }
      if (now >= before) break;
    }
    if (best === null || now < best.cost) best = { cost: now, column, side };
  }
  for (const [i, x] of items.entries()) {
    at.set(x.id, { x: columnX(best?.column[i] ?? i), y: x.y });
    beside.set(x.id, best?.side[i] ?? 1);
  }
  // a name over another, or out of the room, costs far more than any number of crossed lines on a small map
  const reach = (x: (typeof items)[number]): [number, number] => {
    const p = at.get(x.id) as Point;
    return beside.get(x.id) === 1 ? [p.x - x.r, p.x + x.r + 4 + x.wide] : [p.x - x.r - 4 - x.wide, p.x + x.r];
  };
  return items.every((x, i) => {
    const [l, r] = reach(x);
    if (l < x0 - 1 || r > loop.x + loop.width + 1) return false;
    return items.slice(i + 1).every((o) => {
      if (o.row !== x.row) return true;
      const [p, q] = reach(o);
      return q < l || p > r;
    });
  });
}

// --- levels --------------------------------------------------------------------------------------------------------

/** The titles of the levels, at the left of their line. */
const FLOOR_TITLE = 74;
/** The least height of a line, its name included. */
const FLOOR_LINE = 17;
const FLOOR_MOST = 84;

/**
 * One row per level, as thin lines from the top of the frame to its bottom, the names beside the circles. A level keeps
 * its `most` largest circles, and what holds on its lines; the others become one « + n autres » on it. Levels are
 * never joined: when one line each is too much for the frame, the world grows and the view zooms out.
 */
export function floorBoard(
  levels: readonly FloorRow[],
  bodies: readonly Body[],
  edges: readonly Edge[],
  bounds: Bounds,
  most: number,
  more: (id: string, n: number) => Body,
): Board {
  const byId = new Map(bodies.map((b, i) => [b.id, { b, rank: i }]));
  const rank = (id: string) => byId.get(id)?.rank ?? 1e9;
  const near = new Map<string, string[]>();
  for (const e of edges)
    for (const [a, b] of [
      [e.source, e.target],
      [e.target, e.source],
    ] as const) {
      const list = near.get(a);
      if (list === undefined) near.set(a, [b]);
      else list.push(b);
    }

  /** Each level in its `share` of lines at most, its circles `shrink` times their size, the world `scale` times the frame. */
  const lay = (share: readonly number[], shrink: number, scale: number) => {
    const room = (bounds.width - FLOOR_TITLE - 14) * scale;
    const takes = (b: Body) => 2 * b.r * shrink + (b.wide + 4 + 14) * scale;
    const cut = new Map<string, string[]>();
    const rows = levels.map((level, at) => {
      const lines = share[at] as number;
      const ranked = [...level.ids].sort((a, b) => rank(a) - rank(b));
      let n = ranked.length <= most * 1.25 ? ranked.length : most;
      for (;;) {
        const out = ranked.slice(n);
        const kept = ranked.slice(0, n).map((id) => (byId.get(id) as { b: Body }).b);
        if (out.length > 0) {
          const rest = more(`cut:${level.key}`, out.length);
          byId.set(rest.id, { b: rest, rank: 1e9 });
          kept.push(rest);
        }
        const on: Body[][] = [[]];
        let used = 0;
        for (const b of kept) {
          if (used + takes(b) > room && used > 0) {
            on.push([]);
            used = 0;
          }
          (on.at(-1) as Body[]).push(b);
          used += takes(b);
        }
        if (on.length <= lines || n <= 1) {
          if (out.length > 0) cut.set(`cut:${level.key}`, out);
          return { level, on };
        }
        n -= Math.max(1, Math.floor((n * (on.length - lines)) / on.length / 2));
      }
    });
    const heights = rows.map(({ on }) =>
      on.map((line) => Math.max(FLOOR_LINE * scale, ...line.map((b) => 2 * b.r * shrink + 5))),
    );
    // one line per level: all of one height when they fit, as the rungs of a ladder
    const tallest = Math.max(...heights.flat());
    if (tallest * heights.flat().length <= (bounds.height - 12) * scale) for (const h of heights) h.fill(tallest);
    return { rows, cut, heights, height: heights.flat().reduce((a, b) => a + b, 0), shrink, scale, takes, room };
  };

  // « Tous » takes as many lines as there are; names keep their size when the view zooms out, so that a frame has room
  // for so many lines and no more: they go to the fullest levels first, the rest of a level into « + n autres »
  const high = bounds.height - 12;
  const cap = most === Number.POSITIVE_INFINITY ? 1e6 : 3;
  const share = levels.map((): number => cap);
  let made = lay(share, 1, 1);
  if (made.height > high) made = lay(share, 0.8, 1);
  if (made.height > high) {
    share.fill(1);
    // small circles leave room for more names, which is what « Tous » asks
    let shrink = cap > 3 ? 0.5 : 1;
    for (const s of cap > 3 ? [] : [0.8, 0.65, 0.5]) {
      if (lay(share, shrink, 1).height <= high) break;
      shrink = s;
    }
    made = lay(share, shrink, 1);
    for (let s = 1.08; made.height > high * made.scale && s < 14; s *= 1.08) made = lay(share, shrink, s);
    const full = new Set<number>();
    while (made.height <= high * made.scale) {
      const left = levels.map((l, i) =>
        full.has(i) || (share[i] as number) >= cap ? 0 : (made.cut.get(`cut:${l.key}`)?.length ?? 0),
      );
      const i = left.indexOf(Math.max(...left));
      if ((left[i] ?? 0) === 0) break;
      share[i] = (share[i] as number) + 1;
      const next = lay(share, shrink, made.scale);
      if (next.height > high * made.scale || next.cut.get(`cut:${levels[i]?.key}`)?.length === left[i]) {
        share[i] = (share[i] as number) - 1;
        full.add(i);
      } else made = next;
    }
  }
  const { scale, shrink, takes, room } = made;
  const west = (bounds.width * (1 - scale)) / 2;
  const x0 = west + FLOOR_TITLE * scale;
  const count = made.heights.flat().length;
  const air = Math.min(
    Math.max(0, (FLOOR_MOST * scale * count - made.height) / count),
    (bounds.height * scale - 12 - made.height) / count,
  );
  let y = (bounds.height - (made.height + air * count)) / 2;
  const at = new Map<string, Point>();
  const beside = new Map<string, 1 | -1>();
  const floors: FloorLine[] = [];
  const lined: { y: number; ids: string[] }[] = [];
  made.rows.forEach(({ level, on }, i) => {
    const ys = on.map((line, j) => {
      const h = (made.heights[i]?.[j] as number) + air;
      y += h;
      lined.push({ y: y - h / 2, ids: line.map((b) => b.id) });
      return y - h / 2;
    });
    floors.push({ key: level.key, title: level.title, ys });
  });
  const drawn = lined.reduce((n, l) => n + l.ids.length, 0);
  for (const l of lined) for (const id of l.ids) at.set(id, { x: x0 + room / 2, y: l.y });
  const along =
    drawn <= ROWED_MAX &&
    alongRows(
      { rows: lined, x: x0, width: room + 8 * scale, inside: [x0, x0 + room] },
      at,
      byId,
      edges,
      shrink,
      beside,
      scale,
    );
  if (!along) {
    // side by side on each line, near what they are linked to on the lines above
    const placed = new Map<string, number>();
    lined.forEach((l, i) => {
      const mid = (id: string) => {
        const xs = (near.get(id) ?? []).flatMap((o) => placed.get(o) ?? []);
        return xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0) / xs.length;
      };
      const order = l.ids.map((id) => ({ id, b: (byId.get(id) as { b: Body }).b, mid: mid(id) }));
      const centre = x0 + room / 2;
      order.sort((a, b) => (a.mid ?? centre) - (b.mid ?? centre) || rank(a.id) - rank(b.id));
      const total = order.reduce((sum, o) => sum + takes(o.b), 0);
      const free = Math.max(0, room - total) / (order.length + 1);
      // one circle after another on a line, the lines of a level shifted so that their circles do not stand in columns
      let x = x0 + free * (i % 2 === 0 ? 0.6 : 1.4);
      for (const o of order) {
        at.set(o.id, { x: x + o.b.r * shrink, y: l.y });
        placed.set(o.id, x + o.b.r * shrink);
        beside.set(o.id, 1);
        x += takes(o.b) + free * (order.length > 1 ? 1 - 0.4 / (order.length - 1) : 0);
      }
    });
  }
  return { at, spread: scale, region: null, bands: [], loops: [], floors, beside, cut: made.cut, shrink };
}

/** Where the contents of a blob stand: the first at its centre, the others around it, within `reach`. */
export function innerSpots(radii: readonly number[], reach: number): Point[] {
  const first = radii[0];
  if (first === undefined) return [];
  if (radii.length === 1) return [{ x: 0, y: 0 }];
  const n = radii.length - 1;
  const widest = Math.max(...radii.slice(1));
  const rim = reach - widest;
  if (n <= 9)
    return radii.map((_, i) => {
      if (i === 0) return { x: 0, y: 0 };
      const a = -Math.PI / 2 + ((i - 0.5) * 2 * Math.PI) / n;
      // every other one a little nearer, so that names find room
      const d = rim * (n > 5 && i % 2 === 0 ? 0.72 : 0.94);
      return { x: Math.cos(a) * d, y: Math.sin(a) * d };
    });
  const { spots, reach: own } = spotsAround(radii.slice(1), first, first + 14, 3);
  const k = reach / own;
  return [
    { x: 0, y: 0 },
    ...spots.map((s) => ({ x: Math.cos(s.angle) * s.distance * k, y: Math.sin(s.angle) * s.distance * k })),
  ];
}

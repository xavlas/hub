// The geometry of the Explorer's SVG: curved edges that stop on the target's rim (the arrowhead marker sits on it),
// the hulls behind a group, and where each label goes so that it does not cover another label or a node.

export interface Disc {
  x: number;
  y: number;
  r: number;
}

/**
 * The path of an edge from a to b: a straight line, or a quadratic curve bowed to its left when a link also runs the
 * other way (both edges bow, so they do not overlap). It starts on a's rim and ends on b's rim, where the arrowhead
 * marker puts its tip. Empty when the two nodes overlap.
 */
export function edgePath(a: Disc, b: Disc, bow = 0): string {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const L = Math.hypot(dx, dy);
  if (L < a.r + b.r + 4) return "";
  const cx = (a.x + b.x) / 2 - (dy / L) * bow;
  const cy = (a.y + b.y) / 2 + (dx / L) * bow;
  const fromX = bow ? cx : b.x;
  const fromY = bow ? cy : b.y;
  const u = Math.atan2(fromY - a.y, fromX - a.x);
  const sx = a.x + Math.cos(u) * (a.r + 1);
  const sy = a.y + Math.sin(u) * (a.r + 1);
  const toX = bow ? cx : a.x;
  const toY = bow ? cy : a.y;
  const v = Math.atan2(b.y - toY, b.x - toX);
  const ex = b.x - Math.cos(v) * (b.r + 1.5);
  const ey = b.y - Math.sin(v) * (b.r + 1.5);
  const f = (n: number) => n.toFixed(1);
  return bow ? `M${f(sx)},${f(sy)} Q${f(cx)},${f(cy)} ${f(ex)},${f(ey)}` : `M${f(sx)},${f(sy)} L${f(ex)},${f(ey)}`;
}

/** A point of an edge's curve, `t` of the way from a to b. */
export function edgeAt(a: Disc, b: Disc, bow: number, t: number): { x: number; y: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const L = Math.hypot(dx, dy) || 1;
  const off = 2 * t * (1 - t) * bow;
  return { x: a.x + dx * t - (dy / L) * off, y: a.y + dy * t + (dx / L) * off };
}

/** Convex hull (monotone chain), counter-clockwise. */
export function convexHull(points: readonly { x: number; y: number }[]): { x: number; y: number }[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length <= 2) return p;
  type Q = { x: number; y: number };
  const cross = (o: Q, a: Q, b: Q) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const bendsRight = (chain: Q[], q: Q) =>
    chain.length >= 2 && cross(chain[chain.length - 2] as Q, chain[chain.length - 1] as Q, q) <= 0;
  const lower: Q[] = [];
  for (const q of p) {
    while (bendsRight(lower, q)) lower.pop();
    lower.push(q);
  }
  const upper: Q[] = [];
  for (const q of [...p].reverse()) {
    while (bendsRight(upper, q)) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/**
 * The outline of a group: the hull of its members' discs (eight points on each rim). Drawn with a 52 px round-joined
 * stroke of the fill's colour, it becomes a soft blob 26 px around the members.
 */
export function hullPath(members: readonly Disc[]): string {
  if (members.length === 0) return "";
  const pts: { x: number; y: number }[] = [];
  for (const m of members) {
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      pts.push({ x: m.x + Math.cos(a) * m.r, y: m.y + Math.sin(a) * m.r });
    }
  }
  const h = convexHull(pts);
  return `M${h.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(" L")} Z`;
}

export interface LabelAsk extends Disc {
  id: string;
  /** Estimated text width, px. */
  width: number;
  /** 0 first; up to 3 a label is placed even when it overlaps something, beyond only when it fits. */
  priority: number;
  /** Placed only clear of the other labels, but it may lie over a node (the most used types of a packed disc). */
  over?: boolean;
}

export interface LabelSpot {
  /** Left of the text box. */
  x: number;
  /** Baseline. */
  y: number;
  anchor: "start" | "end" | "middle";
}

/**
 * Places labels by priority: right of the node, else left, else above or below; a spot that covers a label already
 * placed counts double a spot that covers a node. Labels of priority 3 or less take their least covered spot; the
 * others are dropped unless a spot is free. `scale` is the size of the text in the map's own units: more than 1 when
 * the view is zoomed out and the names keep their size on screen (the widths asked are then already scaled).
 */
export function placeLabels(
  asks: readonly LabelAsk[],
  nodes: readonly Disc[],
  width: number,
  scale = 1,
  /** Boxes already written on: left, top, right, bottom. */
  taken: readonly [number, number, number, number][] = [],
  /** What the frame shows of the map, names kept inside it: left, right, top. */
  frame: readonly [number, number, number] | null = scale === 1 ? [0, width, -2] : null,
): Map<string, LabelSpot> {
  const h = 7 * scale;
  const gap = 5 * scale;
  const boxes: [number, number, number, number][] = [...taken];
  const out = new Map<string, LabelSpot>();
  const ordered = [...asks].sort((a, b) => a.priority - b.priority || b.r - a.r);
  for (const a of ordered) {
    const w = a.width;
    const tries: [number, number, number, number, LabelSpot["anchor"]][] = [
      [a.x + a.r + gap, a.y - h, a.x + a.r + gap + w, a.y + h, "start"],
      [a.x - a.r - gap - w, a.y - h, a.x - a.r - gap, a.y + h, "end"],
    ];
    for (const sg of [-1, 1]) {
      const dy = sg * (a.r + h);
      tries.push([a.x + a.r * 0.4, a.y - h + dy, a.x + a.r * 0.4 + w, a.y + h + dy, "start"]);
      tries.push([a.x - a.r * 0.4 - w, a.y - h + dy, a.x - a.r * 0.4, a.y + h + dy, "end"]);
      tries.push([a.x - w / 2, a.y - h + dy, a.x + w / 2, a.y + h + dy, "middle"]);
    }
    let best = Infinity;
    let covers = false;
    let chosen: (typeof tries)[number] | null = null;
    for (const t of tries) {
      if (frame !== null && (t[0] < frame[0] + 2 || t[2] > frame[1] - 2 || t[1] < frame[2] + 2)) continue;
      let score = 0;
      for (const b of boxes) if (t[0] < b[2] && t[2] > b[0] && t[1] < b[3] && t[3] > b[1]) score += a.over ? 1000 : 2;
      const onLabel = score > 0;
      for (const n of nodes) {
        if (n.x === a.x && n.y === a.y) continue;
        if (t[0] < n.x + n.r && t[2] > n.x - n.r && t[1] < n.y + n.r && t[3] > n.y - n.r) score += 1;
      }
      if (score < best) {
        best = score;
        chosen = t;
        covers = onLabel;
      }
      if (score === 0) break;
    }
    if (chosen === null || (a.over ? covers : best > 0 && a.priority > 3)) continue;
    boxes.push([chosen[0], chosen[1], chosen[2], chosen[3]]);
    const x = chosen[4] === "start" ? chosen[0] : chosen[4] === "end" ? chosen[2] : (chosen[0] + chosen[2]) / 2;
    out.set(a.id, { x, y: chosen[1] + 11 * scale, anchor: chosen[4] });
  }
  return out;
}

/** Estimated width of a label: 5.9 px a character at 11.5 px, 7.4 a capital, 6.6 in mono at 10.5 px. */
export const labelWidth = (text: string, mono: boolean, suffix = ""): number =>
  text.length * (mono ? 6.6 : 5.9) +
  (mono ? 0 : (text.match(/\p{Lu}/gu)?.length ?? 0) * 1.5) +
  (suffix ? 10 + suffix.length * 6 : 0) +
  4;

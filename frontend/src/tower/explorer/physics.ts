// The seeded layout of the Explorer: linked circles near each other. The formulas are d3-force's (charge, link,
// collision, velocity decay 0.6, alpha decay 0.0228), written out here: a level draws some tens of circles, so the
// pairwise loop stays well under a millisecond a round. board.ts then clears the overlaps and fills the frame.

export interface SimNode {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  /** The spot of the initial layout (Aucun pulls back to it). */
  x0: number;
  y0: number;
  /** Charge and collision padding of its own, when not the grouping's. */
  charge?: number;
  pad?: number;
  /** A type or method: its parent node; an application does not push its own children away. */
  parent?: string;
  /** The application a child belongs to. */
  app?: string;
}

export interface SimLink {
  a: SimNode;
  b: SimNode;
  distance: number;
  strength: number;
  /** An edge between applications: its strength follows the grouping. */
  edge?: boolean;
}

export interface Bounds {
  width: number;
  height: number;
}

/** Charge, link and collision forces on velocities (one tick of d3-force's formulas). */
export function applyForces(
  nodes: readonly SimNode[],
  links: readonly SimLink[],
  alpha: number,
  charge: number,
  pad: number,
) {
  const n = nodes.length;
  for (let i = 0; i < n; i++) {
    const p = nodes[i] as SimNode;
    for (let j = i + 1; j < n; j++) {
      const q = nodes[j] as SimNode;
      let dx = q.x - p.x;
      let dy = q.y - p.y;
      if (dx === 0 && dy === 0) {
        dx = 1e-3 * (i % 2 ? 1 : -1);
        dy = 1e-3;
      }
      let d2 = dx * dx + dy * dy;
      // collision: an application does not push its own types and methods away
      const family = q.app === p.id || p.app === q.id || q.parent === p.id || p.parent === q.id;
      if (!family) {
        const rr = p.r + q.r + (p.pad ?? pad) + (q.pad ?? pad);
        if (d2 < rr * rr) {
          const d = Math.sqrt(d2) || 0.01;
          const f = ((rr - d) / d) * 0.35;
          p.vx -= dx * f;
          p.vy -= dy * f;
          q.vx += dx * f;
          q.vy += dy * f;
        }
      }
      if (d2 < 1) d2 = 1;
      const cp = p.charge ?? charge;
      const cq = q.charge ?? charge;
      p.vx += (dx * cq * alpha) / d2;
      p.vy += (dy * cq * alpha) / d2;
      q.vx -= (dx * cp * alpha) / d2;
      q.vy -= (dy * cp * alpha) / d2;
    }
  }
  for (const l of links) {
    const x = l.b.x + l.b.vx - l.a.x - l.a.vx;
    const y = l.b.y + l.b.vy - l.a.y - l.a.vy;
    const len = Math.sqrt(x * x + y * y) || 1;
    const k = ((len - l.distance) / len) * alpha * l.strength;
    l.b.vx -= x * k * 0.5;
    l.b.vy -= y * k * 0.5;
    l.a.vx += x * k * 0.5;
    l.a.vy += y * k * 0.5;
  }
}

/**
 * The initial layout: nodes on a sunflower spiral, 320 ticks (fewer on a large map) with link 120 / 0.25 (routes
 * 0.005: the gateway would pull every node), charge −280, x 0.05, y 0.08, collision r + 26; then fit into the canvas
 * with margins 120 / 46 and a scale of 2.6 at most. Deterministic: the same map lays out the same way.
 */
export function initialLayout(
  nodes: SimNode[],
  links: readonly { a: SimNode; b: SimNode; route?: boolean; ghost?: boolean }[],
  bounds: Bounds,
  isolated: ReadonlySet<string> = new Set(),
): void {
  nodes.forEach((n, i) => {
    const rad = 10 * Math.sqrt(0.5 + i);
    const ang = i * Math.PI * (3 - Math.sqrt(5));
    n.x = rad * Math.cos(ang);
    n.y = rad * Math.sin(ang);
    n.vx = 0;
    n.vy = 0;
  });
  const L: SimLink[] = links.map((l) => ({
    a: l.a,
    b: l.b,
    distance: l.ghost ? 50 : 120,
    strength: l.ghost ? 0.5 : l.route ? 0.005 : 0.25,
  }));
  const ticks = nodes.length > 150 ? 160 : 320;
  let alpha = 1;
  const decay = 1 - 0.001 ** (1 / ticks);
  for (let t = 0; t < ticks; t++) {
    applyForces(nodes, L, alpha, -280, 26);
    for (const n of nodes) {
      // nodes with no link read are held closer, otherwise they stretch the fit
      const c = isolated.has(n.id) ? 4 : 1;
      n.vx += -n.x * 0.05 * c * alpha;
      n.vy += -n.y * 0.08 * c * alpha;
      n.vx *= 0.6;
      n.vy *= 0.6;
      n.x += n.vx;
      n.y += n.vy;
    }
    alpha -= alpha * decay;
  }
  fit(nodes, bounds);
}

/** Scales and centres the nodes into the canvas (margins 120 / 46, scale ≤ 2.6), and makes it their resting spot. */
function fit(nodes: SimNode[], bounds: Bounds): void {
  if (nodes.length === 0) return;
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const n of nodes) {
    x1 = Math.min(x1, n.x - n.r);
    y1 = Math.min(y1, n.y - n.r);
    x2 = Math.max(x2, n.x + n.r);
    y2 = Math.max(y2, n.y + n.r);
  }
  const k = Math.min(2.6, (bounds.width - 240) / Math.max(1, x2 - x1), (bounds.height - 92) / Math.max(1, y2 - y1));
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  for (const n of nodes) {
    n.x = n.x0 = bounds.width / 2 + (n.x - mx) * k;
    n.y = n.y0 = bounds.height / 2 + (n.y - my) * k;
    n.vx = 0;
    n.vy = 0;
  }
}

/** Up to this many children sit on one ring around their parent; beyond, they pack into a disc. */
const RING_MAX = 24;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/**
 * Where children sit around their parent (types around an application, methods around a type), from their radii in the
 * order given (the most used first). Few: one ring, wide enough for them side by side. Many: a sunflower disc, each as
 * far out as the area of those before it asks, so 500 types make a disc and not a circle wider than the canvas.
 * `reach` is the radius of the whole.
 */
export function spotsAround(
  radii: readonly number[],
  parentR: number,
  baseRing: number,
  gap: number,
): { spots: { distance: number; angle: number }[]; reach: number } {
  const n = radii.length;
  const widest = radii.reduce((m, r) => Math.max(m, r), 0);
  if (n <= RING_MAX) {
    const around = radii.reduce((sum, r) => sum + 2 * (r + gap), 0) / (2 * Math.PI);
    const ring = Math.max(baseRing, around, parentR + widest + 12);
    return {
      spots: radii.map((_, i) => ({ distance: ring, angle: -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(1, n) })),
      reach: ring + widest,
    };
  }
  const inner = parentR + 4 + 2 * gap;
  let area = 0;
  let reach = 0;
  const spots = radii.map((r, i) => {
    const own = 2 * (r + gap) ** 2;
    const distance = inner + Math.sqrt(area + own / 2);
    area += own;
    reach = Math.max(reach, distance + r);
    return { distance, angle: i * GOLDEN };
  });
  return { spots, reach };
}

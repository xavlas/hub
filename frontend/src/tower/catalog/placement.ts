// The automatic placement of an ontology's schema (decision 15 of docs/VIEWS-BRIEF.md, 8.4 « Catalogue »): the own
// types as boxes on a grid, column by the longest path over the link types (the links that close a loop cut), row by
// barycentre sweeps; the types of another ontology as one dashed box per ontology; a fallback target
// (unresolved_reference, unresolved_object) on a last row, joined by dots to what it stands in for. Each link type is
// drawn once, between one pair of its declared ends; the panel reads the others. Links are right-angled and run in the
// gutters between columns and the channels between rows, so a line never crosses a box. Pure and deterministic.
import type { FixedPlacement } from "./positions.ts";
import type { OntologySchema } from "./versions.ts";

export type BoxKind = "own" | "other" | "fallback";

export interface PlacedBox {
  /** The own type's name, or "onto:<ontology>" for the box of another ontology. */
  id: string;
  label: string;
  kind: BoxKind;
  col: number;
  row: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** A type no drawn link touches, in the small block under the schema of a large ontology. */
  compact: boolean;
}

export interface LabelBox {
  x: number;
  y: number;
  w: number;
  h: number;
  align: "left" | "center" | "right";
}

export interface PlacedEdge {
  /** "source>target". */
  id: string;
  source: string;
  target: string;
  /** The link types drawn by this line, in declared order; empty for the dots to a fallback target. */
  links: string[];
  /** Right-angled polyline; the last point is the arrow's tip, on the target's border. */
  points: [number, number][];
  /** The dots from a fallback target to what it stands in for: no head, no name. */
  dotted: boolean;
  label: LabelBox | null;
}

export interface SchemaLayout {
  width: number;
  height: number;
  boxes: PlacedBox[];
  edges: PlacedEdge[];
  /** Link types not drawn: every end they declare is a fallback target (the panel lists them). */
  undrawn: string[];
}

export const BOX_HEIGHT = 56;
export const COMPACT_HEIGHT = 50;
/** Mono 13 px for a type's name, 11 px for a link's: average advance of a character. */
const NAME_CHAR = 7.83;
export const LABEL_CHAR = 6.62;
export const LABEL_LINE = 14;
const MIN_BOX = 160;
/** « 6 attributs · cible de repli » in 12 px, with the box's padding. */
const FALLBACK_BOX = 200;
const MARGIN = 20;

export const otherId = (ontology: string) => `onto:${ontology}`;
export const isFallback = (type: string) => /^unresolved_/.test(type);

export function labelWidth(names: readonly string[]): number {
  return Math.ceil(Math.max(0, ...names.map((n) => n.length)) * LABEL_CHAR) + 4;
}

/** The boxes a declared end stands for: own types (groups and wildcards expanded) or another ontology's box. */
export function endsOf(ref: string, schema: OntologySchema): string[] {
  const own = schema.types.map((t) => t.name);
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (b: string) => {
    if (!seen.has(b)) {
      seen.add(b);
      out.push(b);
    }
  };
  const ownRef = (r: string, depth: number) => {
    if (r === "*") for (const t of own) add(t);
    else if (r.startsWith("@")) {
      if (depth > 8) return;
      for (const m of schema.groups[r.slice(1)] ?? []) ownRef(m, depth + 1);
    } else if (own.includes(r)) add(r);
  };
  if (ref === "*") ownRef("*", 0);
  else {
    const i = ref.indexOf("/");
    if (i > 0) {
      const onto = ref.slice(0, i);
      if (onto === schema.name) ownRef(ref.slice(i + 1), 0);
      else add(otherId(onto));
    } else ownRef(ref, 0);
  }
  return out;
}

function uniq(xs: readonly string[]): string[] {
  return [...new Set(xs)];
}

/**
 * The pair of ends a link type is drawn between: the pair fixed by hand; else, among the pairs the ontology calls
 * typical when it names some, the first of two distinct own types, then an own type to itself, then the first pair
 * of two distinct boxes, then any; a fallback target is never an end. Null when only fallback targets remain.
 */
export function principalPair(
  link: OntologySchema["links"][number],
  schema: OntologySchema,
  fixed?: readonly [string, string],
): [string, string] | null {
  const kindOf = (b: string) => (b.startsWith("onto:") ? "other" : isFallback(b) ? "fallback" : "own");
  const known = (b: string) => b.startsWith("onto:") || schema.types.some((t) => t.name === b);
  if (fixed !== undefined && known(fixed[0]) && known(fixed[1])) return [fixed[0], fixed[1]];
  const pairs = (sources: readonly string[], targets: readonly string[]) => {
    const out: [string, string][] = [];
    const ss = uniq(sources.flatMap((s) => endsOf(s, schema)));
    const ts = uniq(targets.flatMap((t) => endsOf(t, schema)));
    for (const s of ss) for (const t of ts) if (kindOf(s) !== "fallback" && kindOf(t) !== "fallback") out.push([s, t]);
    return out;
  };
  const typical = link.typical.flatMap((p) => {
    const [s, t] = p.split("->");
    return s === undefined || t === undefined ? [] : pairs([s], [t]);
  });
  const all = typical.length > 0 ? typical : pairs(link.sources, link.targets);
  const pick =
    all.find(([s, t]) => s !== t && kindOf(s) === "own" && kindOf(t) === "own") ??
    all.find(([s, t]) => s === t && kindOf(s) === "own") ??
    all.find(([s, t]) => s !== t) ??
    all[0];
  return pick ?? null;
}

interface Bundle {
  s: string;
  t: string;
  links: string[];
  dotted: boolean;
}

/** What each fallback target stands in for: the ends declared beside it, the two most frequent. */
function fallbackTies(schema: OntologySchema, present: (b: string) => boolean): Bundle[] {
  const out: Bundle[] = [];
  for (const u of schema.types.map((t) => t.name).filter(isFallback)) {
    const count = new Map<string, number>();
    for (const l of schema.links) {
      for (const side of [l.targets, l.sources]) {
        const ends = uniq(side.flatMap((r) => endsOf(r, schema)));
        if (!ends.includes(u)) continue;
        for (const b of ends) if (b !== u && !isFallback(b) && present(b)) count.set(b, (count.get(b) ?? 0) + 1);
      }
    }
    // own types first: the dots say what the fallback replaces in this ontology
    const own = (b: string) => (b.startsWith("onto:") ? 1 : 0);
    const best = [...count.entries()].sort((a, b) => own(a[0]) - own(b[0]) || b[1] - a[1]).slice(0, 2);
    for (const [b] of best) out.push({ s: b, t: u, links: [], dotted: true });
  }
  return out;
}

// --- the grid -------------------------------------------------------------------------------------------------------

type Cell = [col: number, row: number];

/** Own types: column by the longest path over the links between them, row by barycentre sweeps. */
function ownGrid(nodes: readonly string[], bundles: readonly Bundle[]): Map<string, Cell> {
  const out = new Map<string, string[]>(nodes.map((n) => [n, []]));
  const touched = new Set<string>();
  for (const b of bundles) {
    if (b.dotted || b.s === b.t || !out.has(b.s) || !out.has(b.t)) continue;
    out.get(b.s)?.push(b.t);
    touched.add(b.s);
    touched.add(b.t);
  }
  // A depth-first walk keeps the links that go forward; a link to a type still on the walk closes a loop.
  const state = new Map<string, 1 | 2>();
  const forward: [string, string][] = [];
  const walk = (n: string) => {
    state.set(n, 1);
    for (const m of out.get(n) ?? []) {
      if (state.get(m) === 1) continue;
      forward.push([n, m]);
      if (!state.has(m)) walk(m);
    }
    state.set(n, 2);
  };
  for (const n of nodes) if (!state.has(n) && touched.has(n)) walk(n);
  const col = new Map<string, number>();
  for (const n of nodes) if (touched.has(n)) col.set(n, 0);
  for (let i = 0; i < nodes.length; i++) {
    for (const [a, b] of forward) col.set(b, Math.max(col.get(b) ?? 0, (col.get(a) ?? 0) + 1));
  }
  const loose = nodes.filter((n) => !touched.has(n));
  let columns: string[][] = [];
  const nLinked = Math.max(0, ...[...col.values()].map((c) => c + 1));
  for (let c = 0; c < nLinked; c++) columns.push([]);
  for (const n of nodes) if (col.has(n)) columns[col.get(n) as number]?.push(n);
  if (columns.length === 0) {
    // nothing linked between own types: a grid about half again wider than high
    const n = Math.max(1, Math.ceil(Math.sqrt(loose.length * 1.5)));
    columns = Array.from({ length: n }, () => []);
  }
  // Types no drawn link joins to another own type fill the shortest columns, left first.
  for (const n of loose) {
    let best = 0;
    for (let c = 1; c < columns.length; c++) if ((columns[c]?.length ?? 0) < (columns[best]?.length ?? 0)) best = c;
    columns[best]?.push(n);
  }
  // A column taller than about the square root of the types splits into side-by-side columns.
  const maxRows = Math.max(3, Math.ceil(Math.sqrt(nodes.length)));
  const split: string[][] = [];
  for (const list of columns) {
    if (list.length <= maxRows) {
      split.push(list);
      continue;
    }
    const parts = Math.ceil(list.length / maxRows);
    const size = Math.ceil(list.length / parts);
    for (let i = 0; i < parts; i++) split.push(list.slice(i * size, (i + 1) * size));
  }
  columns = split;

  const neighbours = new Map<string, string[]>(nodes.map((n) => [n, []]));
  for (const b of bundles) {
    if (b.dotted || b.s === b.t || !neighbours.has(b.s) || !neighbours.has(b.t)) continue;
    neighbours.get(b.s)?.push(b.t);
    neighbours.get(b.t)?.push(b.s);
  }
  const row = new Map<string, number>();
  const colOf = new Map<string, number>();
  columns.forEach((list, c) => {
    list.forEach((n, i) => {
      row.set(n, i);
      colOf.set(n, c);
    });
  });
  const sweep = (c: number, side: -1 | 1) => {
    const list = columns[c] as string[];
    const want = new Map<string, number>();
    for (const n of list) {
      const ys = (neighbours.get(n) ?? [])
        .filter((m) => Math.sign((colOf.get(m) ?? 0) - c) === side)
        .map((m) => row.get(m) ?? 0);
      want.set(n, ys.length > 0 ? ys.reduce((a, y) => a + y, 0) / ys.length : (row.get(n) ?? 0));
    }
    list.sort((a, b) => (want.get(a) ?? 0) - (want.get(b) ?? 0));
    let last = -1;
    for (const n of list) {
      const r = Math.max(Math.round(want.get(n) ?? 0), last + 1);
      row.set(n, r);
      last = r;
    }
  };
  for (let k = 0; k < 4; k++) {
    for (let c = 1; c < columns.length; c++) sweep(c, -1);
    for (let c = columns.length - 2; c >= 0; c--) sweep(c, 1);
  }
  // rows no type kept are dropped
  const used = [...new Set(nodes.map((n) => row.get(n) ?? 0))].sort((a, b) => a - b);
  const cell = new Map<string, Cell>();
  for (const n of nodes) cell.set(n, [colOf.get(n) ?? 0, used.indexOf(row.get(n) ?? 0)]);
  return cell;
}

/** Boxes on one band (another ontology's above, fallback targets below): each near its wanted column, one apart. */
function band(
  wanted: readonly [string, number][],
  row: number,
  taken: (c: number, r: number) => boolean,
): Map<string, Cell> {
  const sorted = [...wanted].sort((a, b) => a[1] - b[1]);
  const xs: number[] = [];
  for (const [, w] of sorted) {
    const last = xs[xs.length - 1];
    xs.push(last === undefined ? w : Math.max(w, last + 1));
  }
  // the row of boxes is shifted back so that, on average, each stands where it was wanted
  const shift = sorted.reduce((a, [, w], i) => a + (w - (xs[i] ?? 0)), 0) / Math.max(1, sorted.length);
  const out = new Map<string, Cell>();
  sorted.forEach(([id], i) => {
    let c = (xs[i] ?? 0) + shift;
    while (taken(c, row)) c += 1;
    out.set(id, [c, row]);
  });
  return out;
}

// --- routing --------------------------------------------------------------------------------------------------------

type Face = "left" | "right" | "top" | "bottom";
type Pt = [number, number];
interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const rectOf = (b: PlacedBox): Rect => ({ x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h });

function segHitsRect(a: Pt, b: Pt, r: Rect, pad: number): boolean {
  const x0 = Math.min(a[0], b[0]);
  const x1 = Math.max(a[0], b[0]);
  const y0 = Math.min(a[1], b[1]);
  const y1 = Math.max(a[1], b[1]);
  return x1 > r.x0 - pad && x0 < r.x1 + pad && y1 > r.y0 - pad && y0 < r.y1 + pad;
}

function segCross(a: Pt, b: Pt, c: Pt, d: Pt): "cross" | "overlap" | null {
  const ha = a[1] === b[1];
  const hc = c[1] === d[1];
  if (ha === hc) {
    // two parallel segments sharing a stretch read as one line
    if (ha && Math.abs(a[1] - c[1]) < 4) {
      const o =
        Math.min(Math.max(a[0], b[0]), Math.max(c[0], d[0])) - Math.max(Math.min(a[0], b[0]), Math.min(c[0], d[0]));
      return o > 2 ? "overlap" : null;
    }
    if (!ha && Math.abs(a[0] - c[0]) < 4) {
      const o =
        Math.min(Math.max(a[1], b[1]), Math.max(c[1], d[1])) - Math.max(Math.min(a[1], b[1]), Math.min(c[1], d[1]));
      return o > 2 ? "overlap" : null;
    }
    return null;
  }
  const [h0, h1, v0, v1] = ha ? [a, b, c, d] : [c, d, a, b];
  const x = v0[0];
  const y = h0[1];
  const inH = x > Math.min(h0[0], h1[0]) + 1 && x < Math.max(h0[0], h1[0]) - 1;
  const inV = y > Math.min(v0[1], v1[1]) + 1 && y < Math.max(v0[1], v1[1]) - 1;
  return inH && inV ? "cross" : null;
}

const SIDE_OFFSETS = [0, -12, 12, -24, 24];
const END_OFFSETS = [0, -24, 24, -48, 48, -72, 72];

/** Routes every bundle as a right-angled line: of the shapes that cross no box, the shortest with the fewest bends and crossings. */
function routeAll(bundles: readonly Bundle[], box: Map<string, PlacedBox>): PlacedEdge[] {
  const used = new Map<string, Set<number>>();
  const ports = (id: string, f: Face): number[] => {
    const b = box.get(id) as PlacedBox;
    const half = f === "left" || f === "right" ? Math.min(b.h, BOX_HEIGHT) / 2 - 8 : b.w / 2 - 12;
    const taken = used.get(`${id}|${f}`) ?? new Set<number>();
    const list = (f === "left" || f === "right" ? SIDE_OFFSETS : END_OFFSETS).filter((o) => Math.abs(o) <= half);
    const free = list.filter((o) => !taken.has(o));
    return free.length > 0 ? free : [list[list.length - 1] ?? 0];
  };
  const claim = (id: string, f: Face, off: number) => {
    const k = `${id}|${f}`;
    used.set(k, (used.get(k) ?? new Set()).add(off));
  };
  const rects = [...box.values()].map((b) => ({ id: b.id, r: rectOf(b) }));
  const drawn: Pt[][] = [];
  const edges: PlacedEdge[] = [];
  const order = [...bundles].sort((a, b) => Number(a.dotted) - Number(b.dotted) || b.links.length - a.links.length);

  for (const bd of order) {
    const S = box.get(bd.s) as PlacedBox;
    const T = box.get(bd.t) as PlacedBox;
    const A = rectOf(S);
    const B = rectOf(T);
    const cyA = A.y0 + Math.min(S.h, BOX_HEIGHT) / 2;
    const cyB = B.y0 + Math.min(T.h, BOX_HEIGHT) / 2;
    const cxA = (A.x0 + A.x1) / 2;
    const cxB = (B.x0 + B.x1) / 2;
    if (bd.s === bd.t) {
      const yb = A.y1;
      const pts: Pt[] = [
        [cxA + 40, yb],
        [cxA + 40, yb + 26],
        [cxA + 72, yb + 26],
        [cxA + 72, yb],
      ];
      // the loop holds the right of the bottom face
      claim(bd.s, "bottom", 48);
      claim(bd.s, "bottom", 72);
      drawn.push(pts);
      edges.push({
        id: `${bd.s}>${bd.t}`,
        source: bd.s,
        target: bd.t,
        links: bd.links,
        points: pts,
        dotted: bd.dotted,
        label: null,
      });
      continue;
    }
    type Cand = { pts: Pt[]; ports: [Face, number, Face, number] };
    const cands: Cand[] = [];
    const sideY = (_r: Rect, cy: number, off: number) => cy + off;
    const endX = (r: Rect, off: number) => (r.x0 + r.x1) / 2 + off;
    const pa = (f: Face) => ports(bd.s, f);
    const pb = (f: Face) => ports(bd.t, f);
    // straight, side to side
    for (const [fa, fb] of [
      ["right", "left"],
      ["left", "right"],
    ] as const) {
      if (fa === "right" ? B.x0 <= A.x1 : B.x1 >= A.x0) continue;
      const xa = fa === "right" ? A.x1 : A.x0;
      const xb = fb === "left" ? B.x0 : B.x1;
      for (const oa of pa(fa)) {
        const y = sideY(A, cyA, oa);
        const ob = y - cyB;
        if (pb(fb).includes(ob))
          cands.push({
            pts: [
              [xa, y],
              [xb, y],
            ],
            ports: [fa, oa, fb, ob],
          });
      }
      for (const oa of pa(fa).slice(0, 2))
        for (const ob of pb(fb).slice(0, 2)) {
          const ya = sideY(A, cyA, oa);
          const yb = sideY(B, cyB, ob);
          if (ya === yb) continue;
          for (const t of [0.5, 0.3, 0.7]) {
            const mx = Math.round(xa + (xb - xa) * t);
            cands.push({
              pts: [
                [xa, ya],
                [mx, ya],
                [mx, yb],
                [xb, yb],
              ],
              ports: [fa, oa, fb, ob],
            });
          }
        }
    }
    // straight, end to end
    for (const [fa, fb] of [
      ["bottom", "top"],
      ["top", "bottom"],
    ] as const) {
      if (fa === "bottom" ? B.y0 <= A.y1 : B.y1 >= A.y0) continue;
      const ya = fa === "bottom" ? A.y1 : A.y0;
      const yb = fb === "top" ? B.y0 : B.y1;
      for (const oa of pa(fa)) {
        const x = endX(A, oa);
        const ob = x - cxB;
        if (pb(fb).includes(ob))
          cands.push({
            pts: [
              [x, ya],
              [x, yb],
            ],
            ports: [fa, oa, fb, ob],
          });
      }
      for (const oa of pa(fa).slice(0, 3))
        for (const ob of pb(fb).slice(0, 3)) {
          const xa = endX(A, oa);
          const xb = endX(B, ob);
          if (xa === xb) continue;
          for (const t of [0.5, 0.3, 0.7]) {
            const my = Math.round(ya + (yb - ya) * t);
            cands.push({
              pts: [
                [xa, ya],
                [xa, my],
                [xb, my],
                [xb, yb],
              ],
              ports: [fa, oa, fb, ob],
            });
          }
        }
    }
    // L: side then end, end then side
    for (const fa of ["right", "left"] as const) {
      const xa = fa === "right" ? A.x1 : A.x0;
      for (const fb of ["top", "bottom"] as const) {
        for (const oa of pa(fa).slice(0, 3))
          for (const ob of pb(fb).slice(0, 3)) {
            const y = sideY(A, cyA, oa);
            const x = endX(B, ob);
            if (fa === "right" ? x <= xa + 8 : x >= xa - 8) continue;
            const yb = fb === "top" ? B.y0 : B.y1;
            if (fb === "top" ? yb <= y + 8 : yb >= y - 8) continue;
            cands.push({
              pts: [
                [xa, y],
                [x, y],
                [x, yb],
              ],
              ports: [fa, oa, fb, ob],
            });
          }
      }
    }
    for (const fa of ["bottom", "top"] as const) {
      const ya = fa === "bottom" ? A.y1 : A.y0;
      for (const fb of ["left", "right"] as const) {
        for (const oa of pa(fa).slice(0, 3))
          for (const ob of pb(fb).slice(0, 3)) {
            const x = endX(A, oa);
            const y = sideY(B, cyB, ob);
            if (fa === "bottom" ? y <= ya + 8 : y >= ya - 8) continue;
            const xb = fb === "left" ? B.x0 : B.x1;
            if (fb === "left" ? xb <= x + 8 : xb >= x - 8) continue;
            cands.push({
              pts: [
                [x, ya],
                [x, y],
                [xb, y],
              ],
              ports: [fa, oa, fb, ob],
            });
          }
      }
    }
    // U: out and back on the same side
    for (const f of ["right", "left", "bottom", "top"] as const) {
      for (const d of [20, 36, 52]) {
        const oa = pa(f)[0] ?? 0;
        const ob = pb(f)[0] ?? 0;
        if (f === "right" || f === "left") {
          const x = f === "right" ? Math.max(A.x1, B.x1) + d : Math.min(A.x0, B.x0) - d;
          const ya = sideY(A, cyA, oa);
          const yb = sideY(B, cyB, ob);
          cands.push({
            pts: [
              [f === "right" ? A.x1 : A.x0, ya],
              [x, ya],
              [x, yb],
              [f === "right" ? B.x1 : B.x0, yb],
            ],
            ports: [f, oa, f, ob],
          });
        } else {
          const y = f === "bottom" ? Math.max(A.y1, B.y1) + d : Math.min(A.y0, B.y0) - d;
          const xa = endX(A, oa);
          const xb = endX(B, ob);
          cands.push({
            pts: [
              [xa, f === "bottom" ? A.y1 : A.y0],
              [xa, y],
              [xb, y],
              [xb, f === "bottom" ? B.y1 : B.y0],
            ],
            ports: [f, oa, f, ob],
          });
        }
      }
    }

    let best: Cand | null = null;
    let bestScore = Number.POSITIVE_INFINITY;
    for (const c of cands) {
      const pts = simplify(c.pts);
      let score = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i] as Pt;
        const b = pts[i + 1] as Pt;
        score += Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);
        for (const { id, r } of rects) {
          if (segHitsRect(a, b, r, -1)) score += 100000;
          else if (id !== bd.s && id !== bd.t && segHitsRect(a, b, r, 8)) score += 400;
        }
        for (const o of drawn)
          for (let j = 0; j < o.length - 1; j++) {
            const k = segCross(a, b, o[j] as Pt, o[j + 1] as Pt);
            if (k === "cross") score += 140;
            if (k === "overlap") score += 3000;
          }
      }
      score += (pts.length - 2) * 40 + (bd.dotted ? 0 : Math.abs(c.ports[1]) + Math.abs(c.ports[3]));
      // a face another link already uses costs a little: links spread over the faces of a box
      if (!bd.dotted && (used.get(`${bd.s}|${c.ports[0]}`)?.size ?? 0) > 0) score += 70;
      if (!bd.dotted && (used.get(`${bd.t}|${c.ports[2]}`)?.size ?? 0) > 0) score += 70;
      if (score < bestScore) {
        bestScore = score;
        best = { pts, ports: c.ports };
      }
    }
    if (best === null) continue;
    claim(bd.s, best.ports[0], best.ports[1]);
    claim(bd.t, best.ports[2], best.ports[3]);
    drawn.push(best.pts);
    edges.push({
      id: `${bd.s}>${bd.t}`,
      source: bd.s,
      target: bd.t,
      links: bd.links,
      points: best.pts,
      dotted: bd.dotted,
      label: null,
    });
  }
  return edges;
}

/**
 * Places the schema of one version. `fixed` holds the positions and pairs fixed by hand; `heights` a taller box for a
 * type whose attributes are listed inside it.
 */
export function placeSchema(
  schema: OntologySchema,
  fixed: FixedPlacement = {},
  heights: Readonly<Record<string, number>> = {},
): SchemaLayout {
  const own = schema.types.map((t) => t.name);
  const undrawn: string[] = [];
  const bundles = new Map<string, Bundle>();
  const others: string[] = [];
  for (const l of schema.links) {
    const pair = principalPair(l, schema, fixed.links?.[l.name]);
    if (pair === null) {
      undrawn.push(l.name);
      continue;
    }
    const [s, t] = pair;
    for (const x of pair) if (x.startsWith("onto:") && !others.includes(x)) others.push(x);
    const k = `${s}>${t}`;
    const b = bundles.get(k) ?? { s, t, links: [], dotted: false };
    b.links.push(l.name);
    bundles.set(k, b);
  }
  const nodes = own.filter((t) => !isFallback(t));
  const fallbacks = own.filter(isFallback);
  const ties = fallbackTies(schema, (b) => nodes.includes(b) || others.includes(b));
  const all: Bundle[] = [...bundles.values(), ...ties];
  if (nodes.length + fallbacks.length + others.length === 0) {
    return { width: 0, height: 0, boxes: [], edges: [], undrawn };
  }

  // Of a large ontology, the types no drawn link touches go in a small block under the schema, in their own order:
  // spread among the linked ones they would only push the links apart.
  const touched = new Set(all.flatMap((b) => [b.s, b.t]));
  const loose = nodes.filter((n) => !touched.has(n) && fixed.types?.[n] === undefined);
  const block = loose.length >= 4 && loose.length < nodes.length ? loose : [];
  // Own types on the grid; positions fixed by hand win, a type the rule put on a fixed cell moves down its column.
  const cell = ownGrid(
    nodes.filter((n) => fixed.types?.[n] === undefined && !block.includes(n)),
    all,
  );
  const at = (c: number, r: number) => `${c},${r}`;
  const taken = new Set<string>();
  for (const [id, p] of Object.entries(fixed.types ?? {})) {
    if (!nodes.includes(id) && !others.includes(id) && !fallbacks.includes(id)) continue;
    cell.set(id, [p[0], p[1]]);
    taken.add(at(p[0], p[1]));
  }
  for (const n of nodes) {
    if (fixed.types?.[n] !== undefined || block.includes(n)) continue;
    const [c, r] = cell.get(n) as Cell;
    let rr = r;
    while (taken.has(at(c, rr))) rr++;
    cell.set(n, [c, rr]);
    taken.add(at(c, rr));
  }
  const meanCol = (id: string, ofDotted: boolean) => {
    const cs: number[] = [];
    for (const b of all) {
      if (b.dotted !== ofDotted || b.s === b.t) continue;
      const other = b.s === id ? b.t : b.t === id ? b.s : null;
      const c = other === null ? undefined : cell.get(other)?.[0];
      if (c !== undefined) cs.push(c);
    }
    return cs.length > 0 ? cs.reduce((a, x) => a + x, 0) / cs.length : null;
  };
  const isTaken = (c: number, r: number) => [...cell.values()].some(([cc, rr]) => rr === r && Math.abs(cc - c) < 0.999);
  // Another ontology's boxes on a band above, each over the mean column of the own types it links.
  const freeOthers = others.filter((o) => fixed.types?.[o] === undefined);
  if (freeOthers.length > 0) {
    const top = Math.min(0, ...[...cell.values()].map(([, r]) => r)) - 1;
    const wanted: [string, number][] = freeOthers.map((o) => [o, meanCol(o, false) ?? 0]);
    for (const [id, c] of band(wanted, top, isTaken)) cell.set(id, c);
  }
  // Fallback targets on a band below, under what they stand in for.
  const freeFallbacks = fallbacks.filter((u) => fixed.types?.[u] === undefined);
  if (freeFallbacks.length > 0) {
    const bottom = Math.max(0, ...[...cell.values()].map(([, r]) => r)) + 1;
    const wanted: [string, number][] = freeFallbacks.map((u) => [u, meanCol(u, true) ?? 0]);
    for (const [id, c] of band(wanted, bottom, isTaken)) cell.set(id, c);
  }

  // Geometry: one box width for the grid; a gap between columns wide enough for the names of a straight link.
  const labelOf = (id: string) => (id.startsWith("onto:") ? id.slice(5) : id);
  const ids = [...cell.keys()];
  const nameWidth = (id: string) => Math.ceil(labelOf(id).length * NAME_CHAR) + 30;
  // The width of the grid comes from the types' own names; a fallback target, on its band, may be wider and centred.
  const W = Math.max(MIN_BOX, ...[...ids, ...block].filter((id) => !isFallback(id)).map(nameWidth));
  const fallbackW = (id: string) => Math.max(W, FALLBACK_BOX, nameWidth(id));
  const sideLabels = [...bundles.values()]
    .filter((b) => b.s !== b.t && cell.get(b.s)?.[1] === cell.get(b.t)?.[1])
    .map((b) => labelWidth(b.links));
  const G = Math.min(150, Math.max(76, Math.max(0, ...sideLabels) + 28));
  const loopLines = Math.max(0, ...[...bundles.values()].filter((b) => b.s === b.t).map((b) => b.links.length));
  const vLines = Math.max(0, ...[...bundles.values()].map((b) => b.links.length));
  const GY = Math.max(76, loopLines > 0 ? 26 + loopLines * LABEL_LINE + 18 : 0, vLines * LABEL_LINE + 24);
  const rows = [...new Set([...cell.values()].map(([, r]) => r))].sort((a, b) => a - b);
  const rowTop = new Map<number, number>();
  const minCol = Math.min(...[...cell.values()].map(([c]) => c));
  const maxCol = Math.max(...[...cell.values()].map(([c]) => c));
  // the block keeps to the width of the grid above it
  const blockCols = Math.max(
    2,
    Math.min(Math.round(maxCol - minCol) + 1, Math.floor(((maxCol - minCol) * (W + G) + W + 16) / (W + 16))),
  );
  const blockAt = new Map<string, [number, number]>();
  const lastRow = rows[rows.length - 1];
  const fallbackOnly = (r: number | undefined) =>
    r !== undefined && ids.filter((id) => cell.get(id)?.[1] === r).every((id) => isFallback(id));
  let y = MARGIN + 12;
  const layBlock = () => {
    if (block.length === 0) return;
    block.forEach((id, i) => {
      blockAt.set(id, [MARGIN + (i % blockCols) * (W + 16), y + Math.floor(i / blockCols) * (COMPACT_HEIGHT + 20)]);
    });
    y += Math.ceil(block.length / blockCols) * (COMPACT_HEIGHT + 20) - 20 + GY;
  };
  for (const r of rows) {
    if (r === lastRow && fallbackOnly(r) && rows.length > 1) layBlock();
    rowTop.set(r, y);
    const h = Math.max(
      BOX_HEIGHT,
      ...ids.filter((id) => cell.get(id)?.[1] === r).map((id) => heights[id] ?? BOX_HEIGHT),
    );
    y += h + GY;
  }
  if (!fallbackOnly(lastRow) || rows.length <= 1) layBlock();
  const boxes: PlacedBox[] = [];
  const box = new Map<string, PlacedBox>();
  for (const id of ids) {
    const [c, r] = cell.get(id) as Cell;
    const b: PlacedBox = {
      id,
      label: labelOf(id),
      kind: id.startsWith("onto:") ? "other" : isFallback(id) ? "fallback" : "own",
      col: c,
      row: r,
      x: Math.round(MARGIN + (c - minCol) * (W + G) - (isFallback(id) ? (fallbackW(id) - W) / 2 : 0)),
      y: rowTop.get(r) ?? 0,
      w: isFallback(id) ? fallbackW(id) : W,
      h: heights[id] ?? BOX_HEIGHT,
      compact: false,
    };
    boxes.push(b);
    box.set(id, b);
  }
  for (const id of block) {
    const [bx, by] = blockAt.get(id) as [number, number];
    const b: PlacedBox = {
      id,
      label: id,
      kind: "own",
      col: 0,
      row: 0,
      x: bx,
      y: by,
      w: W,
      h: COMPACT_HEIGHT,
      compact: true,
    };
    boxes.push(b);
    box.set(id, b);
  }
  const edges = routeAll(all, box);
  // the band of names sits in the free strips between rows and columns
  let maxX = Math.max(...boxes.map((b) => b.x + b.w));
  let maxY = Math.max(...boxes.map((b) => b.y + b.h));
  for (const e of edges)
    for (const [px, py] of e.points) {
      maxX = Math.max(maxX, px);
      maxY = Math.max(maxY, py);
    }
  placeLabels(edges, boxes, maxX + 240, maxY + 200);
  let minX = Math.min(...boxes.map((b) => b.x));
  let minY = Math.min(...boxes.map((b) => b.y - 12));
  for (const e of edges) {
    for (const [px, py] of e.points) {
      minX = Math.min(minX, px);
      minY = Math.min(minY, py);
    }
    if (e.label !== null) {
      minX = Math.min(minX, e.label.x);
      minY = Math.min(minY, e.label.y);
      maxX = Math.max(maxX, e.label.x + e.label.w);
      maxY = Math.max(maxY, e.label.y + e.label.h);
    }
  }
  const dx = MARGIN - minX;
  const dy = MARGIN - minY;
  for (const b of boxes) {
    b.x += dx;
    b.y += dy;
  }
  for (const e of edges) {
    e.points = e.points.map(([px, py]) => [px + dx, py + dy]);
    if (e.label !== null) e.label = { ...e.label, x: e.label.x + dx, y: e.label.y + dy };
  }
  return { width: Math.ceil(maxX + dx + MARGIN), height: Math.ceil(maxY + dy + MARGIN), boxes, edges, undrawn };
}

/** Drops repeated points and the middle of three aligned ones. */
function simplify(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (last !== undefined && last[0] === p[0] && last[1] === p[1]) continue;
    const prev = out[out.length - 2];
    if (prev !== undefined && last !== undefined) {
      if ((prev[0] === last[0] && last[0] === p[0]) || (prev[1] === last[1] && last[1] === p[1])) out.pop();
    }
    out.push(p);
  }
  return out;
}

// --- labels ---------------------------------------------------------------------------------------------------------

type Box4 = [number, number, number, number];

function overlap(a: Box4, b: Box4): number {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Each bundle's names stacked beside one of its segments: above or below a horizontal one, right or left of a vertical
 * one, under a loop; the place that covers the fewest boxes, names and lines wins, the longest segment first.
 */
function placeLabels(edges: PlacedEdge[], boxes: readonly PlacedBox[], width: number, height: number): void {
  const boxRects: Box4[] = boxes.map((b) => [b.x - 4, b.y - 14, b.x + b.w + 4, b.y + b.h + 4]);
  const taken: Box4[] = [];
  const order = edges.filter((e) => e.links.length > 0).sort((a, b) => b.links.length - a.links.length);
  for (const e of order) {
    const w = labelWidth(e.links);
    const h = e.links.length * LABEL_LINE;
    const cands: { r: Box4; align: LabelBox["align"]; pref: number }[] = [];
    const pts = e.points;
    if (e.source === e.target) {
      const [a, , c] = pts as [Pt, Pt, Pt];
      const cx = (a[0] + c[0]) / 2;
      for (const d of [4, 16]) {
        cands.push({ r: [cx - w / 2, c[1] + d, cx + w / 2, c[1] + d + h], align: "center", pref: d > 4 ? 1 : 0 });
      }
      cands.push({ r: [c[0] + 8, c[1] - h + 2, c[0] + 8 + w, c[1] + 2], align: "left", pref: 1 });
      cands.push({ r: [c[0] + 8, c[1] + 4, c[0] + 8 + w, c[1] + 4 + h], align: "left", pref: 2 });
      cands.push({ r: [a[0] - 8 - w, c[1] - h + 2, a[0] - 8, c[1] + 2], align: "right", pref: 2 });
    } else {
      const segs = pts.slice(1).map((p, i) => [pts[i] as Pt, p] as const);
      const len = (s: (typeof segs)[number]) => Math.abs(s[1][0] - s[0][0]) + Math.abs(s[1][1] - s[0][1]);
      const ranked = [...segs].sort((s1, s2) => len(s2) - len(s1));
      ranked.forEach(([a, b], i) => {
        const L = len([a, b]);
        if (a[1] === b[1]) {
          const fits = L >= w + 8 ? 0 : 2;
          for (const t of [0.5, 0.3, 0.7, 0.15, 0.85]) {
            const mx = a[0] + (b[0] - a[0]) * t;
            for (const d of [6, 18]) {
              const p = i * 2 + fits + (t === 0.5 ? 0 : 1) + (d > 6 ? 1 : 0);
              cands.push({ r: [mx - w / 2, a[1] - d - h, mx + w / 2, a[1] - d], align: "center", pref: p });
              cands.push({ r: [mx - w / 2, a[1] + d - 1, mx + w / 2, a[1] + d - 1 + h], align: "center", pref: p + 1 });
            }
          }
        } else {
          const fits = L >= h + 8 ? 0 : 2;
          for (const t of [0.5, 0.3, 0.7, 0.18, 0.82]) {
            const my = a[1] + (b[1] - a[1]) * t;
            for (const d of [8, 20]) {
              const p = i * 2 + fits + (t === 0.5 ? 0 : 1) + (d > 8 ? 1 : 0);
              cands.push({ r: [a[0] + d, my - h / 2, a[0] + d + w, my + h / 2], align: "left", pref: p });
              cands.push({ r: [a[0] - d - w, my - h / 2, a[0] - d, my + h / 2], align: "right", pref: p + 1 });
            }
          }
        }
      });
    }
    // the arrow heads, which a name must not cover either
    const heads: Box4[] = edges
      .filter((o) => !o.dotted)
      .map((o) => {
        const tip = o.points[o.points.length - 1] as Pt;
        return [tip[0] - 9, tip[1] - 9, tip[0] + 9, tip[1] + 9];
      });
    let best: (typeof cands)[number] | null = null;
    let bestScore = Number.POSITIVE_INFINITY;
    for (const c of cands) {
      let s = c.pref * 30;
      for (const b of boxRects) s += overlap(c.r, b) * 20;
      for (const t of taken) s += overlap(c.r, t) * 20;
      for (const hd of heads) s += overlap(c.r, hd) * 40;
      if (c.r[0] < -200 || c.r[1] < -200 || c.r[2] > width || c.r[3] > height) s += 4000;
      // a name is never crossed by a line: any crossing costs more than any distance from its own line
      const r = { x0: c.r[0], y0: c.r[1], x1: c.r[2], y1: c.r[3] };
      for (const o of edges) {
        o.points.forEach((p, i) => {
          const q = o.points[i + 1];
          if (q !== undefined && segHitsRect(p, q, r, 2)) s += o.dotted ? 1500 : 5000;
        });
      }
      if (s < bestScore) {
        bestScore = s;
        best = c;
      }
    }
    if (best === null) continue;
    taken.push(best.r);
    e.label = { x: best.r[0], y: best.r[1], w, h, align: best.align };
  }
}

/** The boxes and links a chosen type lights: what it points to (out), what points to it (in). */
export function litBy(
  layout: SchemaLayout,
  id: string,
): { boxes: Map<string, "chosen" | "out" | "in">; edges: Map<string, "out" | "in"> } {
  const boxes = new Map<string, "chosen" | "out" | "in">([[id, "chosen"]]);
  const edges = new Map<string, "out" | "in">();
  for (const e of layout.edges) {
    if (e.dotted) continue;
    if (e.source === id) {
      edges.set(e.id, "out");
      if (!boxes.has(e.target)) boxes.set(e.target, "out");
    } else if (e.target === id) {
      edges.set(e.id, "in");
      if (!boxes.has(e.source)) boxes.set(e.source, "in");
    }
  }
  return { boxes, edges };
}

// The diagram presentation: rows source, target, label, count, kind read from a run, and a layered left-to-right layout
// of them (no library: a column per rank, rank = longest path from a source once the cycles are cut). Pure functions,
// drawn by forms.tsx. A diagram is drawn only when it fits: at most MAX_DIAGRAM_NODES nodes in a box no wider than
// MAX_DIAGRAM_WIDTH (fitDiagram); else the result is a table and a line says why.

import type { DiagramRow } from "@kanopai/mermaid";
import type { ViewCell } from "@kanopai/server/contract";

export type { DiagramRow };

const COLUMNS = ["source", "target", "label", "count", "kind"] as const;

const text = (c: ViewCell | undefined): string =>
  c === null || c === undefined || typeof c === "object" ? "" : String(c);

/** The rows of a diagram run, read by column name; null when a required column (source) is missing. */
export function diagramRowsOf(columns: readonly string[], rows: readonly (readonly ViewCell[])[]): DiagramRow[] {
  const at = Object.fromEntries(COLUMNS.map((c) => [c, columns.indexOf(c)])) as Record<
    (typeof COLUMNS)[number],
    number
  >;
  if (at.source < 0) return [];
  return rows
    .map((r) => {
      const raw = at.count < 0 ? null : r[at.count];
      const n = typeof raw === "number" ? raw : raw === null || raw === undefined ? Number.NaN : Number(raw);
      return {
        source: text(r[at.source]),
        target: at.target < 0 ? "" : text(r[at.target]),
        label: at.label < 0 ? "" : text(r[at.label]),
        count: Number.isFinite(n) ? n : null,
        kind: at.kind < 0 ? "" : text(r[at.kind]),
      };
    })
    .filter((r) => r.source !== "");
}

export interface PlacedNode {
  name: string;
  /** What the node shows: its name through the caller's labels (the anchors' labels), cut to NODE_LABEL_MAX. */
  label: string;
  /** The count of a row that only names the node. */
  count: number | null;
  rank: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlacedEdge {
  key: string;
  source: string;
  target: string;
  label: string;
  count: number | null;
  kind: string;
  /** SVG path of the edge and the point its label sits at. */
  path: string;
  lx: number;
  ly: number;
  /** A stroke width that grows with the count. */
  width: number;
}

export interface Layout {
  nodes: PlacedNode[];
  edges: PlacedEdge[];
  kinds: string[];
  width: number;
  height: number;
}

const NODE_H = 36;
const ROW_GAP = 28;
const COL_GAP = 150;
const PAD = 16;
const CHAR_W = 7;
const NODE_LABEL_MAX = 28;

/** The most nodes a diagram is drawn with, and the widest box it is drawn in (the figure then scales to its container). */
export const MAX_DIAGRAM_NODES = 60;
export const MAX_DIAGRAM_WIDTH = 960;
/** The gaps between two columns that fitDiagram tries, the widest first. */
const GAPS = [COL_GAP, 100, 64, 44] as const;

const cut = (text: string): string => (text.length > NODE_LABEL_MAX ? `${text.slice(0, NODE_LABEL_MAX - 1)}…` : text);

export const nodeLabel = (n: { name: string; count: number | null }): string =>
  n.count === null ? n.name : `${n.name} (${n.count.toLocaleString("fr-FR")})`;

export interface LayoutOptions {
  /** The gap between two columns. */
  gap?: number;
  /** The label of a node by its name; the name itself without it. */
  labelOf?: (name: string) => string;
}

/** The text of an edge label: "label · count". */
export const edgeLabel = (e: { label: string; count: number | null }): string =>
  [e.label, e.count === null ? "" : e.count.toLocaleString("fr-FR")].filter((t) => t !== "").join(" · ");

/** Ranks by longest path, a depth-first walk dropping the edge that closes a cycle. */
function ranks(names: readonly string[], edges: readonly DiagramRow[]): Map<string, number> {
  const out = new Map<string, string[]>(names.map((n) => [n, []]));
  for (const e of edges) if (e.source !== e.target) out.get(e.source)?.push(e.target);
  const state = new Map<string, 1 | 2>();
  const order: string[] = [];
  const forward = new Map<string, string[]>(names.map((n) => [n, []]));
  const visit = (n: string) => {
    state.set(n, 1);
    for (const t of out.get(n) ?? []) {
      if (state.get(t) === 1) continue; // back edge
      forward.get(n)?.push(t);
      if (state.get(t) === undefined) visit(t);
    }
    state.set(n, 2);
    order.push(n);
  };
  for (const n of names) if (state.get(n) === undefined) visit(n);
  const rank = new Map<string, number>(names.map((n) => [n, 0]));
  for (const n of [...order].reverse()) {
    for (const t of forward.get(n) ?? []) rank.set(t, Math.max(rank.get(t) ?? 0, (rank.get(n) ?? 0) + 1));
  }
  return rank;
}

export function layoutDiagram(rows: readonly DiagramRow[], options: LayoutOptions = {}): Layout {
  const gap = options.gap ?? COL_GAP;
  const labelOf = options.labelOf ?? ((name: string) => name);
  const edgesIn = rows.filter((r) => r.target !== "");
  const names = [...new Set(rows.flatMap((r) => (r.target === "" ? [r.source] : [r.source, r.target])))];
  const counts = new Map<string, number | null>();
  for (const r of rows) if (r.target === "") counts.set(r.source, r.count);
  const rank = ranks(names, edgesIn);

  const byRank = new Map<number, string[]>();
  for (const n of names) byRank.set(rank.get(n) ?? 0, [...(byRank.get(rank.get(n) ?? 0) ?? []), n]);
  const shownOf = (n: string) => nodeLabel({ name: cut(labelOf(n)), count: counts.get(n) ?? null });
  const widthOf = (n: string) => Math.max(96, shownOf(n).length * CHAR_W + 24);
  const columnCount = byRank.size === 0 ? 0 : Math.max(...byRank.keys()) + 1;
  const colWidth = Array.from({ length: columnCount }, (_, r) => Math.max(0, ...(byRank.get(r) ?? []).map(widthOf)));
  const colX: number[] = [];
  let x = PAD;
  for (let r = 0; r < columnCount; r++) {
    colX.push(x);
    x += (colWidth[r] ?? 0) + gap;
  }
  const tallest = Math.max(0, ...[...byRank.values()].map((c) => c.length));
  const height = PAD * 2 + Math.max(1, tallest) * NODE_H + Math.max(0, tallest - 1) * ROW_GAP;

  const placed = new Map<string, PlacedNode>();
  for (const [r, members] of byRank) {
    const colH = members.length * NODE_H + (members.length - 1) * ROW_GAP;
    members.forEach((name, i) => {
      const w = widthOf(name);
      placed.set(name, {
        name,
        label: shownOf(name),
        count: counts.get(name) ?? null,
        rank: r,
        x: (colX[r] ?? PAD) + ((colWidth[r] ?? w) - w) / 2,
        y: (height - colH) / 2 + i * (NODE_H + ROW_GAP),
        w,
        h: NODE_H,
      });
    });
  }

  const pairIndex = new Map<string, number>();
  const pairTotal = new Map<string, number>();
  const pairKey = (a: string, b: string) => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);
  for (const e of edgesIn)
    pairTotal.set(pairKey(e.source, e.target), (pairTotal.get(pairKey(e.source, e.target)) ?? 0) + 1);
  const biggest = Math.max(1, ...edgesIn.map((e) => e.count ?? 1));

  const edges: PlacedEdge[] = edgesIn.map((e, i) => {
    const a = placed.get(e.source) as PlacedNode;
    const b = placed.get(e.target) as PlacedNode;
    const k = pairKey(e.source, e.target);
    const n = pairIndex.get(k) ?? 0;
    pairIndex.set(k, n + 1);
    const spread = (n - ((pairTotal.get(k) ?? 1) - 1) / 2) * 34;
    const width = 1 + (3 * Math.log1p(e.count ?? 1)) / Math.log1p(biggest);
    const key = `${e.source}|${e.target}|${e.kind}|${e.label}|${i}`;
    if (a === b) {
      const px = a.x + a.w;
      const py = a.y + a.h / 2;
      return { ...e, key, path: `M ${px} ${py - 8} c 40 -30 40 54 0 16`, lx: px + 34, ly: py + 4, width };
    }
    const forwardEdge = a.x + a.w <= b.x;
    const x1 = forwardEdge ? a.x + a.w : a.x + a.w / 2;
    const x2 = forwardEdge ? b.x : b.x + b.w / 2;
    const y1 = a.y + a.h / 2;
    const y2 = b.y + b.h / 2;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const cx = (x1 + x2) / 2 - (dy / len) * spread;
    const cy = (y1 + y2) / 2 + (dx / len) * spread;
    return {
      ...e,
      key,
      path: `M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`,
      lx: 0.25 * x1 + 0.5 * cx + 0.25 * x2,
      ly: 0.25 * y1 + 0.5 * cy + 0.25 * y2,
      width,
    };
  });

  const right = columnCount === 0 ? PAD : (colX[columnCount - 1] ?? PAD) + (colWidth[columnCount - 1] ?? 0);
  return {
    nodes: [...placed.values()],
    edges,
    kinds: [...new Set(edgesIn.map((e) => e.kind).filter((k) => k !== ""))].sort(),
    width: right + PAD,
    height,
  };
}

export type Fit =
  | { drawn: true; layout: Layout }
  | { drawn: false /** Why the result is a table: the line shown above it. */; reason: string };

/**
 * The layout of a diagram when it fits (at most `maxNodes` nodes, a box no wider than `maxWidth` once the columns are
 * drawn as close as they go), else the reason it is left to a table. Whatever is drawn is bounded by construction.
 */
export function fitDiagram(
  rows: readonly DiagramRow[],
  options: Pick<LayoutOptions, "labelOf"> & { maxNodes?: number; maxWidth?: number } = {},
): Fit {
  const maxNodes = options.maxNodes ?? MAX_DIAGRAM_NODES;
  const maxWidth = options.maxWidth ?? MAX_DIAGRAM_WIDTH;
  const names = new Set(rows.flatMap((r) => (r.target === "" ? [r.source] : [r.source, r.target])));
  if (names.size > maxNodes) {
    return {
      drawn: false,
      reason: `Le résultat compte ${names.size.toLocaleString("fr-FR")} nœuds : au-delà de ${maxNodes}, un dessin ne se lit plus. Il est donné en tableau.`,
    };
  }
  for (const gap of GAPS) {
    const layout = layoutDiagram(rows, { gap, labelOf: options.labelOf });
    if (layout.width <= maxWidth) return { drawn: true, layout };
  }
  return {
    drawn: false,
    reason:
      "Le dessin de ce résultat ne tient pas dans la largeur de l'écran sans défiler sur le côté. Il est donné en tableau.",
  };
}

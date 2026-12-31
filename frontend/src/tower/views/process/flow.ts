// The diagram of one process (VIEWS-BRIEF 8.4, "Schéma d'un processus"), pure: the rows of view:process_flow read into
// lanes, events, tasks and gateways, then laid out the way the mockup (W/parts/Processus.logic.js) draws them, but by
// rule rather than by hand. One band per lane in its order; columns by the longest path from the start over the
// flows (a flow into another lane may stay in the same column: it is drawn vertical); the main path on one row, a
// detour above it, the other branches on rows below, the shortest nearest; flows right-angled around the boxes.
import type { ViewCell } from "@kanopai/server/contract";
import { rowsOf, type ViewResult } from "../../api/mcp.ts";
import { isRef } from "../cells.ts";

export type ProcessKind = "lane" | "event" | "task" | "gateway";

export interface ProcessFlowOut {
  target: string;
  condition: string | null;
  level: string;
}

export interface ProcessRow {
  process: string;
  /** The element's natural key. */
  element: string;
  label: string;
  kind: ProcessKind;
  sub: string | null;
  lane: string | null;
  lane_order: number | null;
  methods: number;
  others: number;
  realized_by: string | null;
  flows: ProcessFlowOut[];
  level: string;
}

const KINDS: ReadonlySet<string> = new Set(["lane", "event", "task", "gateway"]);

function keyAndLabel(c: ViewCell | undefined): { key: string; label: string } | null {
  if (c === undefined || c === null) return null;
  if (typeof c === "string") return { key: c, label: c };
  if (isRef(c)) return { key: c.natural_key, label: c.label || c.natural_key };
  return null;
}

const str = (c: ViewCell | undefined): string | null => (typeof c === "string" && c !== "" ? c : null);
const num = (c: ViewCell | undefined): number => (typeof c === "number" ? c : 0);

function flowsOf(c: ViewCell | undefined): ProcessFlowOut[] {
  if (!Array.isArray(c)) return [];
  const out: ProcessFlowOut[] = [];
  for (const f of c) {
    if (f === null || typeof f !== "object" || Array.isArray(f) || isRef(f as ViewCell)) continue;
    const o = f as Record<string, ViewCell>;
    const target = str(o.target);
    if (target === null) continue;
    out.push({ target, condition: str(o.condition), level: str(o.level) ?? "asserted" });
  }
  return out;
}

/** The rows of view:process_flow, or of any view with the same columns; null when a required column is missing. */
export function readProcessRows(result: Pick<ViewResult, "columns" | "rows">): ProcessRow[] | null {
  for (const c of ["process", "element", "kind", "lane", "flows"]) if (!result.columns.includes(c)) return null;
  const rows: ProcessRow[] = [];
  for (const r of rowsOf(result)) {
    const element = keyAndLabel(r.element);
    const kind = str(r.kind);
    if (element === null || kind === null || !KINDS.has(kind)) continue;
    rows.push({
      process: keyAndLabel(r.process)?.label ?? "",
      element: element.key,
      label: element.label,
      kind: kind as ProcessKind,
      sub: str(r.sub),
      lane: str(r.lane),
      lane_order: typeof r.lane_order === "number" ? r.lane_order : null,
      methods: num(r.methods),
      others: num(r.others),
      realized_by: str(r.realized_by),
      flows: flowsOf(r.flows),
      level: str(r.level) ?? "asserted",
    });
  }
  return rows;
}

// ---- geometry, from the mockup
export const TASK_W = 120;
export const TASK_H = 96;
export const GATE_D = 34;
export const EVENT_R = 14;
export const STRIP = 36;
const ROW = 116;
const LANE_TOP = 40;
const LANE_BOTTOM = 20;
const LEFT = 16;
const RIGHT = 24;
const GAP = 32;
/** After a column with a gateway whose flows carry conditions: room for the condition, written beside the flow. */
const GATE_GAP = 76;
const GATE_GAP_MAX = 150;
/** Before a gateway column: its question (96 wide, centred on a 34 wide diamond) must keep clear of the shape before. */
const BEFORE_GATE = 42;
/** Width of one character of a condition (italic 11 px), rounded up so that the estimate errs on the wide side. */
export const CONDITION_CHAR = 5.8;
/** A condition never takes more lines than this. */
export const CONDITION_LINES = 3;

/** The gap after a gateway column, wide enough for its longest condition on at most three lines. */
const gapAfterGate = (longest: number): number =>
  Math.min(GATE_GAP_MAX, Math.max(GATE_GAP, Math.ceil((longest * CONDITION_CHAR) / CONDITION_LINES) + 18));

export type Point = [number, number];

export interface LaneBox {
  key: string;
  label: string;
  sub: string | null;
  y: number;
  height: number;
}

export interface NodeBox {
  key: string;
  label: string;
  kind: Exclude<ProcessKind, "lane">;
  sub: string | null;
  lane: string;
  col: number;
  row: number;
  /** Centre. */
  x: number;
  y: number;
  width: number;
  height: number;
  methods: number;
  others: number;
  realized_by: string | null;
  level: string;
  /** Where its own label goes: gateways and end events write it outside the shape. */
  labelAt: "above" | "below" | "inside" | "lane";
}

export interface FlowPath {
  source: string;
  target: string;
  points: Point[];
  condition: string | null;
  level: string;
  /** Where the condition is written: its box's left, the line it hangs from, its width, above or below that line. */
  label: { x: number; y: number; width: number; side: "above" | "below"; align: "left" | "right" } | null;
}

export interface ProcessLayout {
  lanes: LaneBox[];
  nodes: NodeBox[];
  flows: FlowPath[];
  width: number;
  height: number;
}

const sizeOf = (kind: NodeBox["kind"]): [number, number] =>
  kind === "task" ? [TASK_W, TASK_H] : kind === "gateway" ? [GATE_D, GATE_D] : [EVENT_R * 2, EVENT_R * 2];

interface Edge {
  source: string;
  target: string;
  condition: string | null;
  level: string;
  back: boolean;
}

export function layoutProcess(rows: readonly ProcessRow[]): ProcessLayout {
  const laneRows = rows
    .filter((r) => r.kind === "lane")
    .sort((a, b) => (a.lane_order ?? 1e9) - (b.lane_order ?? 1e9) || a.element.localeCompare(b.element));
  const elements = rows.filter((r) => r.kind !== "lane");
  const laneKeys = new Set(laneRows.map((l) => l.element));
  const NO_LANE = "";
  const laneOf = new Map<string, string>();
  for (const e of elements) laneOf.set(e.element, e.lane !== null && laneKeys.has(e.lane) ? e.lane : NO_LANE);
  const lanes: { key: string; label: string; sub: string | null }[] = laneRows.map((l) => ({
    key: l.element,
    label: l.label,
    sub: l.sub,
  }));
  if (elements.some((e) => laneOf.get(e.element) === NO_LANE)) lanes.push({ key: NO_LANE, label: "", sub: null });

  const ids = elements.map((e) => e.element);
  const known = new Set(ids);
  const edges: Edge[] = [];
  for (const e of elements)
    for (const f of e.flows)
      if (known.has(f.target) && f.target !== e.element)
        edges.push({ source: e.element, target: f.target, condition: f.condition, level: f.level, back: false });
  const outs = new Map<string, Edge[]>(ids.map((id) => [id, []]));
  const ins = new Map<string, Edge[]>(ids.map((id) => [id, []]));
  for (const e of edges) {
    outs.get(e.source)?.push(e);
    ins.get(e.target)?.push(e);
  }

  // back edges: depth first from the start events, then from what nothing reaches, then from anything left
  const starts = [
    ...elements.filter((e) => e.kind === "event" && e.sub === "start").map((e) => e.element),
    ...ids.filter((id) => (ins.get(id) ?? []).length === 0),
    ...ids,
  ];
  const state = new Map<string, 1 | 2>();
  const visit = (id: string) => {
    state.set(id, 1);
    for (const e of outs.get(id) ?? []) {
      const s = state.get(e.target);
      if (s === 1) e.back = true;
      else if (s === undefined) visit(e.target);
    }
    state.set(id, 2);
  };
  for (const s of starts) if (!state.has(s)) visit(s);
  const forward = edges.filter((e) => !e.back);

  // columns: longest path; a flow into another lane keeps the column (drawn vertical)
  const order: string[] = [];
  const indeg = new Map(ids.map((id) => [id, 0]));
  for (const e of forward) indeg.set(e.target, (indeg.get(e.target) ?? 0) + 1);
  const queue = ids.filter((id) => indeg.get(id) === 0);
  while (queue.length > 0) {
    const id = queue.shift() as string;
    order.push(id);
    for (const e of outs.get(id) ?? []) {
      if (e.back) continue;
      const n = (indeg.get(e.target) ?? 0) - 1;
      indeg.set(e.target, n);
      if (n === 0) queue.push(e.target);
    }
  }
  const col = new Map<string, number>(ids.map((id) => [id, 0]));
  for (const id of order)
    for (const e of outs.get(id) ?? []) {
      if (e.back) continue;
      const step = laneOf.get(e.source) === laneOf.get(e.target) ? 1 : 0;
      col.set(e.target, Math.max(col.get(e.target) ?? 0, (col.get(id) ?? 0) + step));
    }

  // the main path: from the first start, the successor with the longest way still to go
  const rest = new Map<string, number>();
  for (const id of [...order].reverse())
    rest.set(id, Math.max(0, ...(outs.get(id) ?? []).filter((e) => !e.back).map((e) => (rest.get(e.target) ?? 0) + 1)));
  const spine: string[] = [];
  let at: string | undefined = order[0];
  if (starts[0] !== undefined && known.has(starts[0])) at = starts[0];
  while (at !== undefined && !spine.includes(at)) {
    spine.push(at);
    const next: Edge[] = (outs.get(at) ?? []).filter((e) => !e.back);
    let best: Edge | undefined;
    for (const e of next) if (best === undefined || (rest.get(e.target) ?? 0) > (rest.get(best.target) ?? 0)) best = e;
    at = best?.target;
  }
  // a detour: P → X → S on the main path while P also flows to S straight; X leaves the path, above it
  const detours = new Set<string>();
  for (let i = 1; i < spine.length - 1; i++) {
    const p = spine[i - 1] as string;
    const s = spine[i + 1] as string;
    if ((outs.get(p) ?? []).some((e) => e.target === s && !e.back)) detours.add(spine[i] as string);
  }
  const onSpine = new Set(spine.filter((id) => !detours.has(id)));
  // a detour stands right above the node it leads back to, as the mockup draws it: one column less
  for (const id of detours) {
    const s = spine[spine.indexOf(id) + 1] as string;
    if (laneOf.get(s) === laneOf.get(id)) col.set(id, col.get(s) ?? 0);
  }
  // columns left empty by that close up
  const used = [...new Set(col.values())].sort((p, q) => p - q);
  const packed = new Map(used.map((c, i) => [c, i]));
  for (const id of ids) col.set(id, packed.get(col.get(id) ?? 0) ?? 0);

  // rows: main path 0; chains of other nodes on rows below (or above for a detour), the shortest span nearest
  const row = new Map<string, number>();
  for (const id of onSpine) row.set(id, 0);
  const off = ids.filter((id) => !onSpine.has(id));
  const chainOf = new Map<string, number>();
  const chains: string[][] = [];
  for (const id of off) {
    if (chainOf.has(id)) continue;
    const chain: string[] = [];
    const stack = [id];
    chainOf.set(id, chains.length);
    while (stack.length > 0) {
      const x = stack.pop() as string;
      chain.push(x);
      const near = [...(outs.get(x) ?? []).map((e) => e.target), ...(ins.get(x) ?? []).map((e) => e.source)];
      for (const y of near)
        if (!onSpine.has(y) && !chainOf.has(y) && laneOf.get(y) === laneOf.get(x)) {
          chainOf.set(y, chains.length);
          stack.push(y);
        }
    }
    chains.push(chain);
  }
  const spans = chains.map((chain) => {
    const cols = chain.flatMap((x) => [
      col.get(x) ?? 0,
      ...(outs.get(x) ?? []).filter((e) => !e.back).map((e) => col.get(e.target) ?? 0),
    ]);
    const first = Math.min(...chain.map((x) => col.get(x) ?? 0));
    return { chain, lo: first, hi: Math.max(...cols), up: chain.some((x) => detours.has(x)) };
  });
  spans.sort((a, b) => a.hi - a.lo - (b.hi - b.lo) || a.lo - b.lo);
  const taken: { lane: string; row: number; lo: number; hi: number }[] = [];
  const cells = new Set<string>();
  for (const id of onSpine) cells.add(`${laneOf.get(id)}|${col.get(id)}|0`);
  for (const s of spans) {
    const lane = laneOf.get(s.chain[0] as string) ?? NO_LANE;
    const dir = s.up ? -1 : 1;
    let r = dir;
    const clash = (rr: number) =>
      taken.some((t) => t.lane === lane && t.row === rr && t.lo <= s.hi && s.lo <= t.hi) ||
      s.chain.some((x) => cells.has(`${lane}|${col.get(x)}|${rr}`));
    while (clash(r)) r += dir;
    taken.push({ lane, row: r, lo: s.lo, hi: s.hi });
    const sorted = [...s.chain].sort((a, b) => (col.get(a) ?? 0) - (col.get(b) ?? 0));
    for (const x of sorted) {
      let rr = r;
      while (cells.has(`${lane}|${col.get(x)}|${rr}`)) rr += dir;
      row.set(x, rr);
      cells.add(`${lane}|${col.get(x)}|${rr}`);
    }
  }
  // spine nodes in the same lane and column (a cross-lane flow kept the column): stack them
  for (const id of ids) if (!row.has(id)) row.set(id, 0);

  // lanes: their rows from the lowest to the highest used
  const laneRange = new Map<string, { lo: number; hi: number }>();
  for (const id of ids) {
    const l = laneOf.get(id) ?? NO_LANE;
    const r = row.get(id) ?? 0;
    const g = laneRange.get(l) ?? { lo: r, hi: r };
    laneRange.set(l, { lo: Math.min(g.lo, r), hi: Math.max(g.hi, r) });
  }
  const laneBoxes: LaneBox[] = [];
  let y = 0;
  for (const l of lanes) {
    const g = laneRange.get(l.key) ?? { lo: 0, hi: 0 };
    const height = LANE_TOP + (g.hi - g.lo + 1) * ROW + LANE_BOTTOM;
    laneBoxes.push({ key: l.key, label: l.label, sub: l.sub, y, height });
    y += height;
  }
  const laneBox = new Map(laneBoxes.map((l) => [l.key, l]));

  // columns: as wide as their widest shape; more room after a gateway whose flows carry conditions
  const nCols = Math.max(0, ...ids.map((id) => (col.get(id) ?? 0) + 1));
  const colW = Array.from({ length: nCols }, () => 0);
  const conditioned = Array.from({ length: nCols }, () => false);
  const longest = Array.from({ length: nCols }, () => 0);
  const gateCol = Array.from({ length: nCols }, () => false);
  for (const e of elements) {
    const c = col.get(e.element) ?? 0;
    colW[c] = Math.max(colW[c] ?? 0, sizeOf(e.kind as NodeBox["kind"])[0]);
    if (e.kind === "gateway") gateCol[c] = true;
    for (const f of e.flows) {
      if (e.kind !== "gateway" || f.condition === null) continue;
      conditioned[c] = true;
      longest[c] = Math.max(longest[c] ?? 0, f.condition.length);
    }
  }
  const colX: number[] = [];
  let x = STRIP + LEFT;
  for (let c = 0; c < nCols; c++) {
    colX.push(x);
    const next = c + 1 < nCols && gateCol[c + 1] === true;
    const after = conditioned[c] ? gapAfterGate(longest[c] ?? 0) : GAP;
    x += (colW[c] ?? 0) + (next ? Math.max(after, BEFORE_GATE) : after);
  }
  // an end event in the last column writes its label (104 wide) centred under it: keep that label inside the lane
  const lastHasEvent = elements.some((e) => e.kind === "event" && (col.get(e.element) ?? 0) === nCols - 1);
  const width = x - GAP + (lastHasEvent ? Math.max(RIGHT, 52 - (colW[nCols - 1] ?? 0) / 2 + 8) : RIGHT);

  const nodes: NodeBox[] = elements.map((e) => {
    const kind = e.kind as NodeBox["kind"];
    const [w, h] = sizeOf(kind);
    const c = col.get(e.element) ?? 0;
    const lane = laneOf.get(e.element) ?? NO_LANE;
    const lb = laneBox.get(lane) as LaneBox;
    const lo = laneRange.get(lane)?.lo ?? 0;
    const r = row.get(e.element) ?? 0;
    return {
      key: e.element,
      label: e.label,
      kind,
      sub: e.sub,
      lane,
      col: c,
      row: r,
      x: (colX[c] ?? 0) + (colW[c] ?? 0) / 2,
      y: lb.y + LANE_TOP + (r - lo) * ROW + ROW / 2,
      width: w,
      height: h,
      methods: e.methods,
      others: e.others,
      realized_by: e.realized_by,
      level: e.level,
      labelAt: kind === "task" ? "inside" : kind === "event" && e.sub === "start" ? "lane" : "above",
    };
  });
  const node = new Map(nodes.map((n) => [n.key, n]));

  const flows: FlowPath[] = edges.map((e) => {
    const a = node.get(e.source) as NodeBox;
    const b = node.get(e.target) as NodeBox;
    const points = route(a, b, e.back, nodes, laneBox, colX, conditioned);
    return { source: e.source, target: e.target, points, condition: e.condition, level: e.level, label: null };
  });

  // labels outside the shapes: a gateway or an end event writes its own on the side no flow uses; a condition leaving
  // a gateway straight goes on the other side of its line, so that the two never meet
  for (const n of nodes) {
    if (n.kind === "task" || n.labelAt === "lane") continue;
    const touching = flows.filter((f) => f.source === n.key || f.target === n.key);
    const uses = (side: "top" | "bottom") =>
      touching.some((f) =>
        f.points.some(([px, py]) => Math.abs(px - n.x) < 1 && (side === "top" ? py < n.y - 1 : py > n.y + 1)),
      );
    const preferred = n.kind === "gateway" ? "above" : "below";
    const other = preferred === "above" ? "below" : "above";
    n.labelAt = !uses(preferred === "above" ? "top" : "bottom")
      ? preferred
      : !uses(other === "above" ? "top" : "bottom")
        ? other
        : preferred;
  }
  for (const f of flows) {
    const from = node.get(f.source) as NodeBox;
    if (f.condition === null || from.kind !== "gateway") continue;
    f.label = conditionBox(f.points, from.labelAt === "below" ? "above" : "below");
  }
  return { lanes: laneBoxes, nodes, flows, width, height: y };
}

/** Where a condition is written: under the first horizontal run of the flow, or beside its first vertical run. */
function conditionBox(points: readonly Point[], straightSide: "above" | "below"): FlowPath["label"] {
  for (let i = 0; i < points.length - 1; i++) {
    const [x1, y1] = points[i] as Point;
    const [x2, y2] = points[i + 1] as Point;
    if (y1 === y2 && Math.abs(x2 - x1) > 40) {
      const side = straightSide;
      return {
        x: Math.min(x1, x2) + 6,
        y: y1 + (side === "above" ? -5 : 5),
        width: Math.max(60, Math.abs(x2 - x1) - 14),
        side,
        align: "left",
      };
    }
    if (x1 === x2 && i + 2 < points.length) {
      const [x3, y3] = points[i + 2] as Point;
      if (y3 === y2 && x3 > x2) {
        // going down: above the run into the target; going up: left of the climb, clear of the straight flow's label
        if (y2 > y1) return { x: x2 + 8, y: y2 - 5, width: Math.max(60, x3 - x2 - 16), side: "above", align: "left" };
        return { x: x2 - 8 - 150, y: y2 + 5, width: 150, side: "below", align: "right" };
      }
    }
  }
  return null;
}

interface Rect {
  l: number;
  r: number;
  t: number;
  b: number;
}

const rectOf = (n: NodeBox, pad = 4): Rect => ({
  l: n.x - n.width / 2 - pad,
  r: n.x + n.width / 2 + pad,
  t: n.y - n.height / 2 - pad,
  b: n.y + n.height / 2 + pad,
});

/** Whether a horizontal or vertical segment stays clear of every shape but its two ends. */
function clear(p: Point, q: Point, nodes: readonly NodeBox[], skip: ReadonlySet<string>): boolean {
  const l = Math.min(p[0], q[0]);
  const r = Math.max(p[0], q[0]);
  const t = Math.min(p[1], q[1]);
  const b = Math.max(p[1], q[1]);
  for (const n of nodes) {
    if (skip.has(n.key)) continue;
    const k = rectOf(n);
    if (l <= k.r && r >= k.l && t <= k.b && b >= k.t) return false;
  }
  return true;
}

function pathClear(points: readonly Point[], nodes: readonly NodeBox[], skip: ReadonlySet<string>): boolean {
  for (let i = 0; i < points.length - 1; i++)
    if (!clear(points[i] as Point, points[i + 1] as Point, nodes, skip)) return false;
  return true;
}

/** Right-angled route from a to b, the first that stays clear of the other shapes. */
export function route(
  a: NodeBox,
  b: NodeBox,
  back: boolean,
  nodes: readonly NodeBox[],
  lanes: ReadonlyMap<string, LaneBox>,
  colX: readonly number[],
  conditioned: readonly boolean[],
): Point[] {
  const skip = new Set([a.key, b.key]);
  const right = (n: NodeBox): Point => [n.x + n.width / 2, n.y];
  const left = (n: NodeBox): Point => [n.x - n.width / 2, n.y];
  const top = (n: NodeBox): Point => [n.x, n.y - n.height / 2];
  const bottom = (n: NodeBox): Point => [n.x, n.y + n.height / 2];
  const laneOf = (n: NodeBox) => lanes.get(n.lane) as LaneBox;

  if (back) {
    const ch = Math.min(laneOf(a).y, laneOf(b).y) + 14;
    return [top(a), [a.x, ch], [b.x, ch], top(b)];
  }
  if (a.col === b.col) {
    return b.y > a.y ? [bottom(a), top(b)] : [top(a), bottom(b)];
  }
  const gapBefore = conditioned[b.col - 1] ? 14 : 14;
  const xv = (colX[b.col] ?? b.x) - gapBefore;
  const tries: Point[][] = [];
  const straight: Point[] = [right(a), left(b)];
  if (a.y === b.y) tries.push(straight);
  const vertical: Point[] = [b.y > a.y ? bottom(a) : top(a), [a.x, b.y], left(b)];
  const horizontal: Point[] = [right(a), [xv, a.y], [xv, b.y], left(b)];
  const intoEvent: Point[] = [right(a), [b.x, a.y], b.y > a.y ? top(b) : bottom(b)];
  if (a.y !== b.y) {
    if (b.kind === "event") tries.push(intoEvent);
    if (a.kind === "gateway") tries.push(vertical, horizontal);
    else tries.push(horizontal, vertical);
  }
  for (const t of tries) if (pathClear(t, nodes, skip)) return t;
  // around the lane's lowest row
  const lb = laneOf(a);
  const ch = lb.y + lb.height - 10;
  return [bottom(a), [a.x, ch], [xv, ch], [xv, b.y], left(b)];
}

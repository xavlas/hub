// The BPMN DI layout of one process: a pool (participant) holds one row per lane; flow nodes are placed in columns
// by their longest path from the start along sequence flows (back edges ignored), left to right; nodes of one lane
// in one column stack in sub-rows. Data objects sit under the pool, near the tasks that use them.
import type { BpmnElement, ProcessModel } from "./model.ts";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Layout {
  pool: Box;
  /** By lane element id; NO_LANE holds the flow nodes in no lane, when there are any. */
  lanes: Map<string, Box>;
  /** By element id: flow nodes and data objects. */
  shapes: Map<string, Box>;
  /** Column of each flow node (0 = first). */
  rank: Map<string, number>;
}

/** Key of the extra lane that holds the flow nodes in no lane. */
export const NO_LANE = "(no lane)";

const ORIGIN = { x: 160, y: 80 };
const POOL_LABEL = 30;
const LANE_PAD = 50;
const COLUMN = 180;
const ROW = 120;
const DATA_GAP = 50;
const SIZE: Record<string, { width: number; height: number }> = {
  task: { width: 100, height: 80 },
  event: { width: 36, height: 36 },
  gateway: { width: 50, height: 50 },
  data_object: { width: 36, height: 50 },
};

/** Columns by longest path from the sources, after removing the back edges found by a depth-first search. */
export function ranks(nodes: readonly string[], edges: readonly { source: string; target: string }[]) {
  const out = new Map<string, string[]>();
  for (const n of nodes) out.set(n, []);
  for (const e of edges) out.get(e.source)?.push(e.target);
  const incoming = new Map<string, number>(nodes.map((n) => [n, 0]));
  for (const e of edges) incoming.set(e.target, (incoming.get(e.target) ?? 0) + 1);
  const state = new Map<string, "open" | "done">();
  const back = new Set<string>();
  const order: string[] = [];
  const visit = (n: string) => {
    state.set(n, "open");
    order.push(n);
    for (const m of out.get(n) ?? []) {
      if (state.get(m) === "open") back.add(`${n}\u0000${m}`);
      else if (!state.has(m)) visit(m);
    }
    state.set(n, "done");
  };
  for (const n of nodes) if ((incoming.get(n) ?? 0) === 0 && !state.has(n)) visit(n);
  for (const n of nodes) if (!state.has(n)) visit(n);
  const forward = edges.filter((e) => !back.has(`${e.source}\u0000${e.target}`));
  const indegree = new Map<string, number>(nodes.map((n) => [n, 0]));
  for (const e of forward) indegree.set(e.target, (indegree.get(e.target) ?? 0) + 1);
  const rank = new Map<string, number>(nodes.map((n) => [n, 0]));
  const ready = order.filter((n) => indegree.get(n) === 0);
  while (ready.length > 0) {
    const n = ready.shift() as string;
    for (const e of forward) {
      if (e.source !== n) continue;
      rank.set(e.target, Math.max(rank.get(e.target) ?? 0, (rank.get(n) ?? 0) + 1));
      indegree.set(e.target, (indegree.get(e.target) ?? 0) - 1);
      if (indegree.get(e.target) === 0) ready.push(e.target);
    }
  }
  return { rank, order, back };
}

const endpoints = (l: BpmnElement) => ({ source: l.source?.id ?? "", target: l.target?.id ?? "" });

export function layout(p: ProcessModel): Layout {
  const ids = p.flowNodes.map((n) => n.id);
  const { rank, order } = ranks(ids, p.sequenceFlows.map(endpoints));
  const position = new Map(order.map((id, i) => [id, i]));
  const laneKeys = [...p.lanes.map((l) => l.id), ...(p.flowNodes.some((n) => !p.laneOf.has(n.id)) ? [NO_LANE] : [])];
  const laneOf = (id: string) => p.laneOf.get(id) ?? NO_LANE;
  const slot = new Map<string, number>();
  const slots = new Map<string, number>(laneKeys.map((l) => [l, 1]));
  const byCell = new Map<string, string[]>();
  for (const n of [...ids].sort((a, b) => (position.get(a) ?? 0) - (position.get(b) ?? 0))) {
    const cell = `${laneOf(n)}\u0000${rank.get(n)}`;
    const list = byCell.get(cell) ?? [];
    slot.set(n, list.length);
    list.push(n);
    byCell.set(cell, list);
    slots.set(laneOf(n), Math.max(slots.get(laneOf(n)) ?? 1, list.length));
  }
  const columns = Math.max(1, ...[...rank.values()].map((r) => r + 1));
  const width = POOL_LABEL + LANE_PAD + columns * COLUMN;
  const lanes = new Map<string, Box>();
  let y = ORIGIN.y;
  for (const l of laneKeys) {
    const height = (slots.get(l) ?? 1) * ROW;
    lanes.set(l, { x: ORIGIN.x + POOL_LABEL, y, width: width - POOL_LABEL, height });
    y += height;
  }
  const pool = { x: ORIGIN.x, y: ORIGIN.y, width, height: Math.max(ROW, y - ORIGIN.y) };
  const shapes = new Map<string, Box>();
  for (const n of p.flowNodes) {
    const size = SIZE[n.type] ?? (SIZE.task as { width: number; height: number });
    const lane = lanes.get(laneOf(n.id)) as Box;
    const cx = lane.x + LANE_PAD + (rank.get(n.id) ?? 0) * COLUMN + COLUMN / 2 - LANE_PAD / 2;
    const cy = lane.y + (slot.get(n.id) ?? 0) * ROW + ROW / 2;
    shapes.set(n.id, { x: Math.round(cx - size.width / 2), y: Math.round(cy - size.height / 2), ...size });
  }
  let nextX = pool.x + POOL_LABEL;
  const data = SIZE.data_object as { width: number; height: number };
  for (const d of p.dataObjects) {
    const users = p.dataAssociations
      .filter((a) => a.target?.id === d.id)
      .map((a) => shapes.get(a.source?.id ?? ""))
      .filter((b): b is Box => b !== undefined);
    const mean = users.length > 0 ? users.reduce((s, b) => s + b.x + b.width / 2, 0) / users.length : nextX;
    const x = Math.round(Math.max(nextX, mean - data.width / 2));
    shapes.set(d.id, { x, y: pool.y + pool.height + DATA_GAP, ...data });
    nextX = x + data.width + 40;
  }
  return { pool, lanes, shapes, rank };
}

/**
 * The box of an element in the diagram: a flow node or data object, a lane, or the pool for the process node's id
 * (pass it as processId). Null for an element the diagram does not draw (a link, an element of another process).
 */
export function boxOf(l: Layout, elementId: string, processId?: string): Box | null {
  return l.shapes.get(elementId) ?? l.lanes.get(elementId) ?? (elementId === processId ? l.pool : null);
}

/** The centre of an element's box, to centre a viewer on it; null when the diagram does not draw it. */
export function centreOf(l: Layout, elementId: string, processId?: string): { x: number; y: number } | null {
  const b = boxOf(l, elementId, processId);
  return b === null ? null : { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** The box that holds the whole diagram (pool and data objects under it), to fit a viewer on it. */
export function diagramBounds(l: Layout): Box {
  const boxes = [l.pool, ...l.shapes.values()];
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));
  return { x, y, width: right - x, height: bottom - y };
}

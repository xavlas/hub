// The process diagram laid out by rule on the OFBiz process: columns follow the flows, lanes keep their order, no two
// shapes overlap, every flow is right-angled and stays clear of the shapes it does not join.
import { describe, expect, it } from "vitest";
import {
  CONDITION_CHAR,
  CONDITION_LINES,
  layoutProcess,
  type NodeBox,
  readProcessRows,
} from "../../src/tower/views/process/flow.ts";
import { PROCESS_FLOW } from "./fake-tower.ts";

const rows = readProcessRows(PROCESS_FLOW);
if (rows === null) throw new Error("the fixture has the columns of view:process_flow");
const layout = layoutProcess(rows);
const node = (k: string) => layout.nodes.find((n) => n.key.endsWith(`/${k}`)) as NodeBox;

describe("reading the rows", () => {
  it("reads every element with its key, label, lane and flows", () => {
    expect(rows).toHaveLength(16);
    const type = rows.find((r) => r.element.endsWith("/type"));
    expect(type).toMatchObject({ kind: "gateway", label: "Which type of order was created?", methods: 1 });
    expect(type?.flows.map((f) => f.condition)).toEqual(["sales order or work order", "purchase order"]);
    expect(type?.process).toBe("Create a sales order in the order manager");
  });

  it("answers null when a column is missing", () => {
    expect(readProcessRows({ columns: ["process", "element"], rows: [] })).toBeNull();
  });
});

describe("the layout", () => {
  it("puts the lanes in their order, the user's above the application's", () => {
    expect(layout.lanes.map((l) => l.label)).toEqual(["Order manager user", "Order manager application"]);
    expect(node("review").y).toBeLessThan(layout.lanes[1]?.y ?? 0);
    expect(node("create").y).toBeGreaterThan(layout.lanes[1]?.y ?? 0);
  });

  it("orders the columns along the flows; a flow into another lane keeps the column", () => {
    expect(node("review").col).toBe(node("create").col);
    const order = ["opens", "review", "type", "check", "denylist", "pay", "approval", "clear", "created"];
    for (let i = 1; i < order.length; i++) {
      expect(node(order[i] as string).col).toBeGreaterThanOrEqual(node(order[i - 1] as string).col);
    }
    expect(node("created").col).toBeGreaterThan(node("clear").col);
  });

  it("keeps the main path on one row, the detour above it and the branches below, the shortest nearest", () => {
    const main = ["create", "type", "check", "denylist", "pay", "approval", "clear", "created"].map((k) => node(k).y);
    expect(new Set(main).size).toBe(1);
    expect(node("approve").y).toBeLessThan(node("clear").y);
    expect(node("approve").col).toBe(node("clear").col);
    expect(node("reject").y).toBeGreaterThan(node("pay").y);
    expect(node("clear-po").y).toBeGreaterThan(node("reject").y);
  });

  it("never lets two shapes overlap", () => {
    const n = layout.nodes;
    for (let i = 0; i < n.length; i++)
      for (let j = i + 1; j < n.length; j++) {
        const a = n[i] as NodeBox;
        const b = n[j] as NodeBox;
        const apart =
          Math.abs(a.x - b.x) >= (a.width + b.width) / 2 || Math.abs(a.y - b.y) >= (a.height + b.height) / 2;
        expect(apart, `${a.key} and ${b.key}`).toBe(true);
      }
  });

  it("draws every flow right-angled, clear of the shapes it does not join", () => {
    expect(layout.flows).toHaveLength(15);
    for (const f of layout.flows) {
      for (let i = 0; i < f.points.length - 1; i++) {
        const [x1, y1] = f.points[i] as [number, number];
        const [x2, y2] = f.points[i + 1] as [number, number];
        expect(x1 === x2 || y1 === y2, `${f.source} → ${f.target}`).toBe(true);
        for (const n of layout.nodes) {
          if (n.key === f.source || n.key === f.target) continue;
          const inside =
            Math.max(x1, x2) > n.x - n.width / 2 &&
            Math.min(x1, x2) < n.x + n.width / 2 &&
            Math.max(y1, y2) > n.y - n.height / 2 &&
            Math.min(y1, y2) < n.y + n.height / 2;
          expect(inside, `${f.source} → ${f.target} through ${n.key}`).toBe(false);
        }
      }
    }
  });

  it("writes the conditions of a gateway's flows, and the gateway's question where no flow leaves", () => {
    const conditioned = layout.flows.filter((f) => f.condition !== null);
    expect(conditioned).toHaveLength(6);
    for (const f of conditioned) expect(f.label).not.toBeNull();
    // the approval gateway sends a flow up to the detour: its question goes below
    expect(node("approval").labelAt).toBe("below");
    expect(node("type").labelAt).toBe("above");
  });

  it("fits a card of the mockup's width, wider only by the room its conditions need", () => {
    expect(layout.width).toBeLessThanOrEqual(1200);
    expect(layout.height).toBeLessThanOrEqual(720);
  });

  type Box = { l: number; r: number; t: number; b: number };
  const meets = (a: Box, b: Box) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
  const shapeBox = (n: NodeBox): Box => ({
    l: n.x - n.width / 2,
    r: n.x + n.width / 2,
    t: n.y - n.height / 2,
    b: n.y + n.height / 2,
  });
  const conditionBoxes = layout.flows.flatMap((f) => {
    if (f.label === null || f.condition === null) return [];
    const lines = Math.ceil((f.condition.length * CONDITION_CHAR) / f.label.width);
    const h = lines * 14;
    const t = f.label.side === "above" ? f.label.y - h : f.label.y;
    return [{ f, lines, box: { l: f.label.x, r: f.label.x + f.label.width, t, b: t + h } }];
  });

  it("writes each condition on three lines at most, over no shape and no other condition", () => {
    for (const c of conditionBoxes) {
      expect(c.lines, c.f.condition ?? "").toBeLessThanOrEqual(CONDITION_LINES);
      for (const n of layout.nodes) expect(meets(c.box, shapeBox(n)), `${c.f.condition} / ${n.label}`).toBe(false);
      for (const o of conditionBoxes) if (o !== c) expect(meets(c.box, o.box)).toBe(false);
    }
  });

  it("keeps a gateway's question clear of the shapes beside it", () => {
    for (const g of layout.nodes.filter((n) => n.kind === "gateway")) {
      const half = 48;
      for (const n of layout.nodes) {
        if (n === g || Math.abs(n.y - g.y) > 60) continue;
        const gap = n.x < g.x ? g.x - half - (n.x + n.width / 2) : n.x - n.width / 2 - (g.x + half);
        expect(gap, `${g.label} / ${n.label}`).toBeGreaterThanOrEqual(6);
      }
    }
  });
});

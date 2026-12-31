// Where the process page opens its diagram (docs/DECISIONS.md 25.11, point 1): a pure function of the layout and of the
// canvas, measured on the real process of the OFBiz demo hub and on the toy's. A task box is at least 90 px wide on
// screen, the start event is in view near the left edge, the window stays inside the diagram, and « Ajuster » (fit) is
// the other zoom: the whole process, where a task is too small to read.
import { diagramBounds } from "@kanopai/bpmn";
import { describe, expect, it } from "vitest";
import { buildDiagram, type Diagram, openingOf, startBoxOf } from "../../src/components/bpmn/diagram.ts";
import {
  initialViewbox,
  MIN_TASK_PX,
  OPENING_SCALE,
  openingScale,
  START_AT,
  TASK_UNITS,
  taskPixels,
} from "../../src/components/bpmn/viewbox.ts";
import * as ofbiz from "../fixtures/ofbiz/index.ts";
import * as toy from "../fixtures/toyapp.ts";

const orderToCash = buildDiagram(ofbiz.processGraph, ofbiz.PROCESS_GRAPH, "order-to-cash") as Diagram;
const toyDiagram = buildDiagram({ nodes: toy.nodes, links: toy.links }, toy.PROCESS_GRAPH, toy.P) as Diagram;

const SCREENS = [
  { width: 1440, height: 760 }, // the demo laptop, canvas under the header
  { width: 1920, height: 940 }, // a meeting-room screen
  { width: 1000, height: 600 }, // a small window with the panel open
];

const contains = (v: { x: number; y: number; width: number; height: number }, b: typeof v) =>
  b.x >= v.x && b.y >= v.y && b.x + b.width <= v.x + v.width && b.y + b.height <= v.y + v.height;

describe("the opening zoom", () => {
  it("is one pixel per diagram unit: a task box of the layout is 100 px wide, never below 90", () => {
    expect(TASK_UNITS).toBe(100);
    expect(MIN_TASK_PX).toBe(90);
    expect(OPENING_SCALE).toBe(1);
    expect(openingScale()).toBe(1);
    // a request below the readable zoom is lifted to it
    expect(openingScale(0.4)).toBeCloseTo(0.9);
    expect(openingScale(2)).toBe(2);
  });

  it("measures a task box at least 90 px wide on every screen, where fitting the process would make it about 40", () => {
    const bounds = diagramBounds(orderToCash.bpmn.layout);
    for (const outer of SCREENS) {
      const view = initialViewbox({ bounds, start: startBoxOf(orderToCash), outer });
      expect(taskPixels(view, outer), JSON.stringify(outer)).toBeGreaterThanOrEqual(90);
      // the viewbox is the size of the canvas at that zoom, so bpmn-js derives exactly that scale
      expect(view.width * (taskPixels(view, outer) / TASK_UNITS)).toBeCloseTo(outer.width);
      const fitted = Math.min(outer.width / bounds.width, outer.height / bounds.height);
      expect(fitted * TASK_UNITS, "fit-viewport").toBeLessThan(60);
    }
  });
});

describe("the opening position", () => {
  it("is on the start event of the process, near the left edge, with the lane around it in view", () => {
    const start = startBoxOf(orderToCash);
    expect(start).not.toBeNull();
    const outer = SCREENS[0] as (typeof SCREENS)[number];
    const view = openingOf(orderToCash, outer);
    expect(contains(view, start as NonNullable<typeof start>)).toBe(true);
    // the start event's centre sits at START_AT of the width
    const centre = (start?.x ?? 0) + (start?.width ?? 0) / 2;
    expect((centre - view.x) / view.width).toBeCloseTo(START_AT, 1);
    // and the first tasks that follow it are in view too
    const first = orderToCash.model.flowNodes
      .filter((n) => n.type === "task")
      .flatMap((n) => orderToCash.bpmn.layout.shapes.get(n.id) ?? []);
    const nearest = first.filter((b) => b.x < view.x + view.width);
    expect(nearest.length).toBeGreaterThan(1);
  });

  it("is the leftmost start event, and stays inside the diagram with a margin, never beyond it", () => {
    const bounds = diagramBounds(orderToCash.bpmn.layout);
    for (const outer of SCREENS) {
      const view = openingOf(orderToCash, outer);
      expect(view.x).toBeGreaterThanOrEqual(bounds.x - 60);
      // taller than the diagram: the diagram is centred in the canvas; else the window stays inside it
      if (view.height > bounds.height + 120) {
        expect(view.y + view.height / 2).toBeCloseTo(bounds.y + bounds.height / 2);
      } else {
        expect(view.y).toBeGreaterThanOrEqual(bounds.y - 60);
        expect(view.y + view.height).toBeLessThanOrEqual(bounds.y + bounds.height + 60);
      }
    }
    const starts = orderToCash.model.flowNodes.filter((n) => n.type === "event" && n.attributes.kind === "start");
    expect(starts.length).toBeGreaterThan(0);
    const boxes = starts.flatMap((n) => orderToCash.bpmn.layout.shapes.get(n.id) ?? []);
    expect(startBoxOf(orderToCash)?.x).toBe(Math.min(...boxes.map((b) => b.x)));
  });

  it("shows a process whole and centred when it fits the canvas at that zoom", () => {
    const bounds = diagramBounds(toyDiagram.bpmn.layout);
    const outer = { width: 2200, height: 1000 };
    expect(bounds.width).toBeLessThan(outer.width);
    const view = initialViewbox({ bounds, start: startBoxOf(toyDiagram), outer });
    expect(contains(view, bounds)).toBe(true);
    expect(view.x + view.width / 2).toBeCloseTo(bounds.x + bounds.width / 2);
    expect(taskPixels(view, outer)).toBeGreaterThanOrEqual(90);
  });

  it("opens on the left of the diagram when the process has no start event", () => {
    const bounds = { x: 160, y: 80, width: 2400, height: 600 };
    const view = initialViewbox({ bounds, start: null, outer: { width: 1200, height: 700 } });
    // the window would start 144 units before the diagram: it is held at the margin
    expect(view.x).toBe(bounds.x - 60);
    expect(view.width).toBe(1200);
  });

  it("keeps the last columns reachable: the window is clamped at the right edge, not pushed past it", () => {
    const bounds = { x: 160, y: 80, width: 2400, height: 600 };
    const start = { x: 2500, y: 300, width: 36, height: 36 };
    const view = initialViewbox({ bounds, start, outer: { width: 1200, height: 700 } });
    expect(view.x + view.width).toBe(bounds.x + bounds.width + 60);
  });
});

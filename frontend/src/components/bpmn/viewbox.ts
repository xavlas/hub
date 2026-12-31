// Where the process page opens its diagram: at a zoom where a task reads, on the start event, instead of fitting a process of
// thirty elements into the screen (where a task box is 40 px wide and its name and its « 2 services · 2 méthodes · 9 tables »
// line are not legible). Pure functions of the layout and the size of the canvas, measured by the tests; the viewer only
// hands the result to bpmn-js. « Ajuster » still shows the whole process.
import type { Box } from "@kanopai/bpmn";

/** The width of a task in diagram units (the layout's): at scale 1 a task is this many pixels wide on screen. */
export const TASK_UNITS = 100;
/** The narrowest a task may be on screen when the diagram opens: its name and its realisation line still read. */
export const MIN_TASK_PX = 90;
/** The zoom of the opening: one diagram unit is one pixel, a task box 100 px wide. */
export const OPENING_SCALE = 1;
/** The start event sits at this share of the width from the left edge of the canvas, so that what follows it is in view. */
export const START_AT = 0.12;
/** The room left around the diagram when it is smaller than the canvas, or when the viewbox meets its edge. */
const PAD = 60;

export interface Size {
  width: number;
  height: number;
}

/** A bpmn-js viewbox: the part of the diagram shown (diagram units), whose size over the canvas' is the zoom. */
export type Viewbox = Box;

/** The zoom of the opening: never below what makes a task MIN_TASK_PX wide. */
export const openingScale = (requested: number = OPENING_SCALE): number =>
  Math.max(requested, MIN_TASK_PX / TASK_UNITS);

/** The pixels a task is wide on screen once `viewbox` is shown in a canvas of size `outer`. */
export const taskPixels = (viewbox: Viewbox, outer: Size): number => (TASK_UNITS * outer.width) / viewbox.width;

/** One axis: a window of `length` placed at `want`, kept inside the diagram `[from, from + size]` with PAD around it. */
function place(want: number, length: number, from: number, size: number): number {
  const low = from - PAD;
  const high = from + size + PAD - length;
  // the window is wider than the diagram: the diagram is centred in it
  if (high < low) return from + size / 2 - length / 2;
  return Math.min(Math.max(want, low), high);
}

/**
 * The viewbox a process opens with: `scale` pixels per diagram unit (a task at least MIN_TASK_PX wide), the start event
 * at START_AT of the width and in the middle of the height, the window kept inside the diagram. A diagram that fits in
 * the canvas at that zoom is shown whole, centred. With no start event the window opens on the left of the diagram.
 */
export function initialViewbox(input: { bounds: Box; start: Box | null; outer: Size; scale?: number }): Viewbox {
  const { bounds, start, outer } = input;
  const scale = openingScale(input.scale);
  const width = outer.width / scale;
  const height = outer.height / scale;
  const anchorX = start === null ? bounds.x : start.x + start.width / 2;
  const anchorY = start === null ? bounds.y + bounds.height / 2 : start.y + start.height / 2;
  return {
    x: place(anchorX - width * START_AT, width, bounds.x, bounds.width),
    y: place(anchorY - height / 2, height, bounds.y, bounds.height),
    width,
    height,
  };
}

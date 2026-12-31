// Where the application names go above their bands at the class level of a platform. A band one or two classes wide
// is narrower than its application's name: the names then alternate between two levels, as the class names do, each
// centred on its band, so that no two names touch. A band wide enough for its name keeps it on the first level.

export interface BandSpan {
  group: string;
  /** Lifelines of the band's first and last class. */
  x0: number;
  x1: number;
}

export interface GroupLabel {
  group: string;
  lines: string[];
  /** Left edge and width of the name, centred on its band unless an edge of the drawing holds it back. */
  left: number;
  width: number;
  level: 0 | 1;
  /** Centre of its band: a name slid off it gets a short tick down to it. */
  centre: number;
}

/** Width of one character of the names (9.5 px monospace). */
export const GROUP_CHAR = 5.8;
/** Least space between two names of one level. */
export const GROUP_GAP = 6;

/** The name on one line, or cut after a hyphen into the two lines whose longer one is shortest; never shortened. */
export function splitName(name: string): string[] {
  const cuts = [...name.matchAll(/-/g)].map((m) => (m.index ?? 0) + 1).filter((i) => i < name.length);
  let best: string[] = [name];
  for (const i of cuts) {
    const two = [name.slice(0, i), name.slice(i)];
    if (Math.max(...two.map((l) => l.length)) < Math.max(...best.map((l) => l.length))) best = two;
  }
  return best;
}

const widthOf = (lines: readonly string[]) => Math.max(...lines.map((l) => l.length)) * GROUP_CHAR + 4;

/**
 * The names of the bands, left to right. A name that fits its band (on one line, else on two) prefers the first level,
 * one wider than its band the second; it takes the other level when its preferred one would touch the name before,
 * else the level that ends first. Then the names of each level are slid apart, the least needed, so that none touches
 * its neighbour: `button` is the edge the first level may not pass (the full-screen button covers it), `right` the
 * edge of the drawing for the second.
 */
export function placeGroupLabels(
  bands: readonly BandSpan[],
  pitch: number,
  edges: { left: number; right: number; button: number },
): GroupLabel[] {
  const end: [number, number] = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
  const out: GroupLabel[] = [];
  for (const b of bands) {
    const room = b.x1 - b.x0 + pitch - 10;
    const one = [b.group];
    const lines = widthOf(one) <= room ? one : splitName(b.group);
    const width = widthOf(lines);
    const centre = (b.x0 + b.x1) / 2;
    const limit = (level: 0 | 1) => (level === 0 ? edges.button : edges.right);
    const left = (level: 0 | 1) => Math.max(edges.left, Math.min(limit(level) - width, centre - width / 2));
    const free = (level: 0 | 1) => left(level) >= (end[level] as number) + GROUP_GAP;
    const prefer: 0 | 1 = width <= room ? 0 : 1;
    const other: 0 | 1 = prefer === 0 ? 1 : 0;
    const level: 0 | 1 = free(prefer) ? prefer : free(other) ? other : (end[0] as number) < (end[1] as number) ? 0 : 1;
    end[level] = left(level) + width;
    out.push({ group: b.group, lines, left: left(level), width, level, centre });
  }
  for (const level of [0, 1] as const) {
    const on = out.filter((l) => l.level === level);
    const limit = level === 0 ? edges.button : edges.right;
    // pushed right past the name before, then pulled back left from the edge
    for (let i = 1; i < on.length; i++) {
      const a = on[i - 1] as GroupLabel;
      const b = on[i] as GroupLabel;
      b.left = Math.max(b.left, a.left + a.width + GROUP_GAP);
    }
    for (let i = on.length - 1; i >= 0; i--) {
      const b = on[i] as GroupLabel;
      const next = on[i + 1];
      b.left = Math.min(b.left, (next === undefined ? limit : next.left - GROUP_GAP) - b.width);
    }
  }
  return out;
}

// The sizes and colours of a tower graph (parts/README.md "Graph drawing"): node radii, edge width, node and label
// colours by state around the chosen node. The Explorer's scene draws with them; the catalog's schema takes the halo.

/** Radius of an application node: 7 + √degree × 2.4. */
export const appRadius = (degree: number): number => 7 + Math.sqrt(Math.max(0, degree)) * 2.4;
/** Radius of a type node (Explorer depth 2). */
export const typeRadius = (degree: number): number => 4.5 + Math.sqrt(Math.max(0, degree)) * 1.1;
export const METHOD_RADIUS = 3.5;
export const GHOST_RADIUS = 6.5;

/** Edge thickness: 1.2 + min(1.2, log2(links) × 0.4). */
export const edgeWidth = (links: number): number => 1.2 + Math.min(1.2, Math.log2(Math.max(1, links)) * 0.4);

/** Text shadow that keeps a label readable over the edges. */
export function halo(c: string): string {
  return `-1.5px 0 ${c}, 1.5px 0 ${c}, 0 -1.5px ${c}, 0 1.5px ${c}, -1px -1px ${c}, 1px 1px ${c}, -1px 1px ${c}, 1px -1px ${c}`;
}

/** rest, chosen, distance 1/2/3 from the chosen node, faded (unrelated to the choice). */
export type NodeState = "rest" | "chosen" | "d1" | "d2" | "d3" | "faded";

export const NODE_FILL: Readonly<Record<NodeState, string>> = {
  rest: "#5a6b8c",
  chosen: "#e9041e",
  d1: "#121a38",
  d2: "#4a5a85",
  d3: "#8592b3",
  faded: "#cfd6e4",
};

export const LABEL_COLOR: Readonly<Record<NodeState, string>> = {
  rest: "#4a5675",
  chosen: "#121a38",
  d1: "#121a38",
  d2: "#121a38",
  d3: "#121a38",
  faded: "#b9c3da",
};

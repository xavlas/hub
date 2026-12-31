// The paths and map forms of an opened view, read into what the tower draws: chains grouped by their first element,
// and the elements of a map grouped by type with the number of links each one holds.
import type { ViewCell, ViewElementRef } from "@kanopai/server/contract";
import { refsOf } from "./cells.ts";

export interface Chain {
  /** The elements after the first, in order, each with the type of the link that leads to it. */
  steps: { ref: ViewElementRef; via: string | null }[];
}

export interface ChainGroup {
  head: ViewElementRef;
  chains: Chain[];
}

/** One group per first element, in the order of the rows; equal chains once. Link cells become the `via` of a step. */
export function chainsOf(columns: readonly string[], rows: readonly (readonly ViewCell[])[]): ChainGroup[] {
  const groups = new Map<string, ChainGroup & { seen: Set<string> }>();
  for (const row of rows) {
    const refs = columns.flatMap((_, i) => refsOf(row[i] ?? null));
    const first = refs.findIndex((r) => r.kind === "node");
    if (first < 0) continue;
    const head = refs[first] as ViewElementRef;
    const steps: Chain["steps"] = [];
    let via: string | null = null;
    for (const r of refs.slice(first + 1)) {
      if (r.kind === "link") via = r.type;
      else {
        steps.push({ ref: r, via });
        via = null;
      }
    }
    let group = groups.get(head.id);
    if (group === undefined) {
      group = { head, chains: [], seen: new Set() };
      groups.set(head.id, group);
    }
    const key = steps.map((s) => s.ref.id).join(">");
    if (steps.length > 0 && !group.seen.has(key)) {
      group.seen.add(key);
      group.chains.push({ steps });
    }
  }
  return [...groups.values()].map(({ head, chains }) => ({ head, chains }));
}

export interface MapGroup {
  type: string;
  nodes: { ref: ViewElementRef; links: number }[];
}

/** The nodes of a map by type (types by name), each with its links, the most linked first. */
export function mapGroups(elements: {
  nodes: readonly ViewElementRef[];
  links: readonly ViewElementRef[];
}): MapGroup[] {
  const degree = new Map<string, number>();
  for (const l of elements.links) {
    for (const end of [l.source_id, l.target_id]) if (end !== null) degree.set(end, (degree.get(end) ?? 0) + 1);
  }
  const byType = new Map<string, MapGroup["nodes"]>();
  for (const ref of elements.nodes) {
    byType.set(ref.type, [...(byType.get(ref.type) ?? []), { ref, links: degree.get(ref.id) ?? 0 }]);
  }
  return [...byType]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([type, nodes]) => ({
      type,
      nodes: nodes.sort((a, b) => b.links - a.links || a.ref.label.localeCompare(b.ref.label, "fr")),
    }));
}

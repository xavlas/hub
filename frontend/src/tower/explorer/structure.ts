// What the shape of a graph says by itself: the nodes nearly everything leans on, the families, the levels, the loops.
// Pure, for any graph of the hub: nodes with an id, directed weighted links, nothing about what they stand for. What a
// node is, which relations make a link and which way it points are the caller's: see class-links.ts for the code.
// No setting follows an application, and the same graph always gives the same result, whatever order it comes in.

export interface StructureNode {
  id: string;
  /** What the caller tells apart among the transverse nodes; absent, they stay together. */
  group?: string | undefined;
}

export interface Link {
  /** It leans on the target: the target would do without it. */
  source: string;
  target: string;
  weight: number;
}

export interface StructureOptions {
  /** Transverse: used by this share of the nodes, and by this many at least. */
  share?: number;
  least?: number;
  /** A smaller group is not a family. */
  family?: number;
}

export interface Transverse {
  /** The group its nodes carry, or null. */
  group: string | null;
  /** Used by the most nodes first. */
  members: string[];
}

export interface Families {
  /** Largest first; members by the weight of their links inside the family. */
  families: string[][];
  /** Nodes in no family. */
  loose: string[];
}

export interface Levels {
  /** 0: leans on nothing. A loop is one block, on one level. */
  levelOf: ReadonlyMap<string, number>;
  count: number;
  /** Two nodes or more that lean on each other in a ring; largest first, members by their number of links. */
  loops: string[][];
}

export interface Structure extends Families, Levels {
  transverse: Transverse[];
}

export const DEFAULTS: Readonly<Required<StructureOptions>> = { share: 0.02, least: 10, family: 5 };

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const add = (m: Map<string, number>, k: string, n: number) => m.set(k, (m.get(k) ?? 0) + n);
const ranked = (ids: Iterable<string>, by: ReadonlyMap<string, number>) =>
  [...ids].sort((a, b) => (by.get(b) ?? 0) - (by.get(a) ?? 0) || byText(a, b));
const largest = (a: string[], b: string[]) => b.length - a.length || byText(a[0] as string, b[0] as string);

/** One order, one link per ordered pair; a link to itself, to an unknown node or without weight says nothing here. */
function tidy(nodes: Iterable<string>, links: readonly Link[]): { ids: string[]; links: Link[] } {
  const ids = [...new Set(nodes)].sort(byText);
  const known = new Set(ids);
  const pairs = new Map<string, Map<string, number>>();
  for (const l of links) {
    if (l.source === l.target || !(l.weight > 0) || !known.has(l.source) || !known.has(l.target)) continue;
    let to = pairs.get(l.source);
    if (to === undefined) {
      to = new Map();
      pairs.set(l.source, to);
    }
    add(to, l.target, l.weight);
  }
  const out: Link[] = [];
  for (const source of ids)
    for (const [target, weight] of [...(pairs.get(source) ?? [])].sort((a, b) => byText(a[0], b[0])))
      out.push({ source, target, weight });
  return { ids, links: out };
}

/** The nodes used by many others. Left in, they glue the families together: set them apart first. */
export function transverseOf(
  nodes: readonly StructureNode[],
  links: readonly Link[],
  options: StructureOptions = {},
): Transverse[] {
  const { share, least } = { ...DEFAULTS, ...options };
  const g = tidy(
    nodes.map((n) => n.id),
    links,
  );
  const used = new Map<string, number>();
  for (const l of g.links) add(used, l.target, 1);
  const enough = Math.max(least, share * g.ids.length);
  const groupOf = new Map(nodes.map((n) => [n.id, n.group ?? null]));
  const groups = new Map<string | null, string[]>();
  for (const id of ranked(
    g.ids.filter((x) => (used.get(x) ?? 0) >= enough),
    used,
  )) {
    const group = groupOf.get(id) ?? null;
    const m = groups.get(group);
    if (m === undefined) groups.set(group, [id]);
    else m.push(id);
  }
  return [...groups]
    .map(([group, members]) => ({ group, members }))
    .sort((a, b) => byText(a.group ?? "", b.group ?? ""));
}

/** Nodes that link mostly to each other. */
export function familiesOf(nodes: Iterable<string>, links: readonly Link[], options: StructureOptions = {}): Families {
  const { family } = { ...DEFAULTS, ...options };
  const g = tidy(nodes, links);
  const part = louvain(g.ids, g.links);
  const partOf = new Map(g.ids.map((id, i) => [id, part[i] as number]));
  const inside = new Map<string, number>();
  const all = new Map<string, number>();
  for (const l of g.links)
    for (const id of [l.source, l.target]) {
      add(all, id, l.weight);
      if (partOf.get(l.source) === partOf.get(l.target)) add(inside, id, l.weight);
    }
  const parts = new Map<number, string[]>();
  for (const [id, p] of partOf) {
    const m = parts.get(p);
    if (m === undefined) parts.set(p, [id]);
    else m.push(id);
  }
  const groups = [...parts.values()];
  return {
    families: groups
      .filter((m) => m.length >= family)
      .map((m) => ranked(m, inside))
      .sort(largest),
    loose: ranked(groups.filter((m) => m.length < family).flat(), all),
  };
}

/** How deep each node stands on the others, and the loops, each of which counts as one block. */
export function levelsOf(nodes: Iterable<string>, links: readonly Link[]): Levels {
  const g = tidy(nodes, links);
  // Tarjan gives a component after every one it leads to: its level is one above the highest of those
  const blocks = stronglyConnected(g.ids, g.links);
  const blockOf = new Map(blocks.flatMap((c, i) => c.map((id) => [id, i] as const)));
  const below: Set<number>[] = blocks.map(() => new Set());
  const degree = new Map<string, number>();
  for (const l of g.links) {
    add(degree, l.source, 1);
    add(degree, l.target, 1);
    const a = blockOf.get(l.source) as number;
    const b = blockOf.get(l.target) as number;
    if (a !== b) (below[a] as Set<number>).add(b);
  }
  const level: number[] = [];
  let count = 0;
  for (const b of below) {
    let at = 0;
    for (const x of b) at = Math.max(at, (level[x] as number) + 1);
    level.push(at);
    count = Math.max(count, at + 1);
  }
  return {
    levelOf: new Map(g.ids.map((id) => [id, level[blockOf.get(id) as number] as number])),
    count,
    loops: blocks
      .filter((c) => c.length > 1)
      .map((c) => ranked(c, degree))
      .sort(largest),
  };
}

/** The transverse nodes set apart, then the families, the levels and the loops of what is left. */
export function structureOf(
  nodes: readonly StructureNode[],
  links: readonly Link[],
  options: StructureOptions = {},
): Structure {
  const transverse = transverseOf(nodes, links, options);
  const apart = new Set(transverse.flatMap((t) => t.members));
  const own = nodes.map((n) => n.id).filter((id) => !apart.has(id));
  return { transverse, ...familiesOf(own, links, options), ...levelsOf(own, links) };
}

/**
 * Louvain's method: nodes that link to each other more than their weights would give by chance come together, again and
 * again on the groups found. The direction of a link does not matter. Nodes are taken in the order given and a tie goes to
 * the first group, so the result is always the same. Returns the group of each node.
 */
export function louvain(ids: readonly string[], links: readonly Link[]): number[] {
  const at = new Map(ids.map((id, i) => [id, i]));
  let near: Map<number, number>[] = ids.map(() => new Map());
  let inside: number[] = ids.map(() => 0);
  const join = (m: Map<number, number>, k: number, n: number) => m.set(k, (m.get(k) ?? 0) + n);
  let total = 0;
  for (const l of links) {
    const a = at.get(l.source);
    const b = at.get(l.target);
    if (a === undefined || b === undefined || a === b) continue;
    join(near[a] as Map<number, number>, b, l.weight);
    join(near[b] as Map<number, number>, a, l.weight);
    total += 2 * l.weight;
  }
  let part = ids.map((_, i) => i);
  for (;;) {
    const degree = near.map((m, i) => {
      let d = inside[i] as number;
      for (const w of m.values()) d += w;
      return d;
    });
    const group = near.map((_, i) => i);
    const sum = [...degree];
    let any = false;
    for (let moved = true, round = 0; moved && round < 50; round++) {
      moved = false;
      for (let i = 0; i < near.length; i++) {
        const from = group[i] as number;
        const d = degree[i] as number;
        const to = new Map<number, number>();
        for (const [j, w] of near[i] as Map<number, number>) join(to, group[j] as number, w);
        sum[from] = (sum[from] as number) - d;
        const gain = (g: number) => (to.get(g) ?? 0) - ((sum[g] as number) * d) / total;
        let best = from;
        let most = gain(from);
        for (const g of [...to.keys()].sort((a, b) => a - b)) {
          const x = gain(g);
          if (x > most + 1e-9) {
            most = x;
            best = g;
          }
        }
        sum[best] = (sum[best] as number) + d;
        if (best !== from) {
          group[i] = best;
          moved = any = true;
        }
      }
    }
    if (!any) return part;
    const renamed = new Map<number, number>();
    for (const g of group) if (!renamed.has(g)) renamed.set(g, renamed.size);
    const now = group.map((g) => renamed.get(g) as number);
    const nextNear: Map<number, number>[] = [...renamed].map(() => new Map());
    const nextInside: number[] = [...renamed].map(() => 0);
    near.forEach((m, i) => {
      const a = now[i] as number;
      nextInside[a] = (nextInside[a] as number) + (inside[i] as number);
      for (const [j, w] of m) {
        const b = now[j] as number;
        if (a === b) nextInside[a] = (nextInside[a] as number) + w;
        else join(nextNear[a] as Map<number, number>, b, w);
      }
    });
    part = part.map((p) => now[p] as number);
    near = nextNear;
    inside = nextInside;
  }
}

/** Strongly connected components (Tarjan, iterative so that a long chain cannot overflow the stack). */
export function stronglyConnected(ids: readonly string[], edges: readonly { source: string; target: string }[]) {
  const next = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const e of edges) next.get(e.source)?.push(e.target);
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const out: string[][] = [];
  let counter = 0;
  for (const root of ids) {
    if (index.has(root)) continue;
    const work: [string, number][] = [[root, 0]];
    index.set(root, counter);
    low.set(root, counter++);
    stack.push(root);
    onStack.add(root);
    while (work.length > 0) {
      const top = work[work.length - 1] as [string, number];
      const [v, i] = top;
      const succ = next.get(v) ?? [];
      if (i < succ.length) {
        top[1] = i + 1;
        const w = succ[i] as string;
        if (!next.has(w)) continue;
        if (!index.has(w)) {
          index.set(w, counter);
          low.set(w, counter++);
          stack.push(w);
          onStack.add(w);
          work.push([w, 0]);
        } else if (onStack.has(w)) low.set(v, Math.min(low.get(v) as number, index.get(w) as number));
        continue;
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent !== undefined) low.set(parent[0], Math.min(low.get(parent[0]) as number, low.get(v) as number));
      if (low.get(v) === index.get(v)) {
        const comp: string[] = [];
        let w: string;
        do {
          w = stack.pop() as string;
          onStack.delete(w);
          comp.push(w);
        } while (w !== v);
        out.push(comp);
      }
    }
  }
  return out;
}

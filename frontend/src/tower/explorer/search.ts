// The search of the Explorer: what view:map_search gives, plus the files of the code the map draws, which the hub
// names by their path. Every number is of what the map shows, so that the circles and the results agree.
import type { ViewResult } from "../api/mcp.ts";
import { CODE, elementKind, shownKind } from "./graphs.ts";
import { end, type World } from "./world.ts";

/** Letters from which a search is read. */
export const FEWEST = 2;

/** The comparison of view:map_search: no accent, no capital, « _ » as a space. */
export const fold = (s: string): string =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/_/g, " ");

/** What a search asks: each word, in any order, « a_b » being one; and the whole, as typed. */
export interface Asked {
  words: readonly string[];
  whole: string;
}
export const askedOf = (typed: string): Asked => {
  const words = typed
    .split(/\s+/)
    .filter((w) => w !== "")
    .map(fold);
  return { words, whole: words.join(" ") };
};
/** A name that `fold` has read holds every word. */
export const holds = (name: string, asked: Asked): boolean =>
  asked.words.length > 0 && asked.words.every((w) => name.includes(w));

export interface Hit {
  /** The circle it opens. */
  id: string;
  name: string;
  full: string;
  kind: string;
  /** The element that holds it; null for an element. */
  inside: string | null;
  /** Known by its identifier only: after those that have a name. */
  coded?: boolean;
  /** A file the page adds to what the view gives. */
  added?: true;
  /** Where it is, for the names that several share. */
  file: string | null;
  line?: number | null;
  /** The name alone, whatever holds it: what the hub ranks first when it is the one asked. */
  short?: string;
}

export interface Group {
  graph: number;
  /** Names of the graph that hold the words. */
  total: number;
  /** The best names, in the order they are shown: as far as what is read says it. */
  hits: Hit[];
  /** Names the view has given so far, and all it has to give. */
  read: number;
  held: number;
  /** What the hits are made of: the view's names in its order, and the files the page knows by itself. */
  given: Hit[];
  files: Hit[];
}

export interface Found {
  words: string;
  /** Names found in each element, itself included. */
  by: Int32Array;
  /** By graph, the one with the best name first. */
  groups: Group[];
}

/** « ORDERS.STATUS » is STATUS, « shop::Basket::LIMIT » is LIMIT: what holds it is said next to it. */
export function without(label: string, e: { name: string; full: string }): string {
  for (const start of [`${e.full}::`, `${e.full}.`, `${e.name}::`, `${e.name}.`])
    if (label.startsWith(start) && label.length > start.length) return label.slice(start.length);
  return label;
}

const rows = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is unknown[] => Array.isArray(x)) : []);

/** The names of one line of view:map_search, in its order; those of an element the map does not hold are left out. */
function hitsOf(world: World, graph: string, asked: Asked, best: unknown): Hit[] {
  return rows(best).flatMap(([key, label, type, home, own, file, line]): Hit[] => {
    const e = end(world, graph, String(home));
    if (e === null) return [];
    if (own === true)
      return [
        {
          id: `el:${e.id}`,
          // a nested type is found by its whole name: the short one may not hold the words
          name: holds(fold(e.name), asked) ? e.name : e.full,
          full: e.full,
          kind: elementKind(e.kind),
          inside: null,
          file: e.file,
          ...(e.coded === true ? { coded: true } : {}),
        },
      ];
    return [
      {
        id: `mem:el:${e.id}|${String(key)}`,
        name: without(String(label), e),
        full: String(label),
        short: String(label)
          .split(world.graphs[e.graph]?.ontology === CODE ? "::" : "\n")
          .pop() as string,
        kind: elementKind(shownKind(String(type), String(key))),
        inside: e.name,
        // a method may be written in another file than its class
        file: typeof file === "string" ? file : e.file,
        line: typeof line === "number" ? line : null,
      },
    ];
  });
}

/** The order of view:map_search, where a file comes after the classes and before what they hold. */
function comparing(asked: Asked): (a: Hit, b: Hit) => number {
  const rank = (h: Hit): readonly number[] => {
    const short = fold(h.short ?? h.name);
    const near = holds(short, asked);
    const name = near ? short : fold(h.short === undefined ? h.name : h.full);
    return [
      Number(name !== asked.whole),
      Number(h.inside !== null),
      Number(h.added === true),
      Number(!near),
      Number(h.coded === true),
      Number(!name.startsWith(asked.whole)),
      Number(!name.includes(asked.whole)),
      name.length,
    ];
  };
  return (a, b) => {
    const [x, y] = [rank(a), rank(b)];
    const i = x.findIndex((v, k) => v !== y[k]);
    return i < 0 ? 0 : (x[i] as number) - (y[i] as number);
  };
}

/**
 * The files take their place among the names given, whose order is never changed: what is shown stays where it is when
 * more is read. A file that would come after the last name given waits for the next ones.
 */
function merged(g: Omit<Group, "hits">, compare: (a: Hit, b: Hit) => number): Group {
  const hits: Hit[] = [];
  let f = 0;
  for (const h of g.given) {
    for (; f < g.files.length && compare(g.files[f] as Hit, h) < 0; f++) hits.push(g.files[f] as Hit);
    hits.push(h);
  }
  if (g.read >= g.held) hits.push(...g.files.slice(f));
  return { ...g, hits };
}

export function readSearch(world: World, words: string, result: Pick<ViewResult, "columns" | "rows">): Found {
  const [graph, total, best, items] = ["graph", "total", "best", "items"].map((c) => result.columns.indexOf(c)) as [
    number,
    number,
    number,
    number,
  ];
  const asked = askedOf(words);
  const compare = comparing(asked);
  const by = new Int32Array(world.elements.length);
  const groups = new Map<number, Omit<Group, "hits">>();
  const groupOf = (g: number) => {
    const x = groups.get(g) ?? { graph: g, total: 0, read: 0, held: 0, given: [], files: [] };
    groups.set(g, x);
    return x;
  };
  for (const r of result.rows) {
    const id = String(r[graph]);
    const g = world.graphs.findIndex((x) => x.id === id);
    if (g < 0) continue;
    const group = groupOf(g);
    for (const [home, n] of rows(r[items])) {
      const e = end(world, id, String(home));
      if (e === null) continue;
      by[e.at] = (by[e.at] as number) + Number(n);
      group.total += Number(n);
    }
    group.given = hitsOf(world, id, asked, r[best]);
    group.read = rows(r[best]).length;
    group.held = Number(r[total]);
  }
  for (const e of world.elements) {
    if (e.kind !== "file" || world.graphs[e.graph]?.ontology !== CODE || !holds(fold(e.name), asked)) continue;
    by[e.at] = (by[e.at] as number) + 1;
    const g = groupOf(e.graph);
    g.total++;
    g.files.push({
      id: `el:${e.id}`,
      name: e.name,
      full: e.full,
      kind: elementKind(e.kind),
      inside: null,
      added: true,
      file: e.file,
    });
  }
  for (const g of groups.values()) g.files.sort(compare);
  return {
    words,
    by,
    groups: [...groups.values()]
      .filter((g) => g.total > 0)
      .map((g) => merged(g, compare))
      .sort((a, b) =>
        a.hits[0] === undefined || b.hits[0] === undefined
          ? a.graph - b.graph
          : compare(a.hits[0], b.hits[0]) || a.graph - b.graph,
      ),
  };
}

/** The group with the names of its next read, asked from `g.read`; a name already there is not repeated. */
export function readMore(world: World, words: string, g: Group, result: Pick<ViewResult, "columns" | "rows">): Group {
  const best = rows(result.rows[0]?.[result.columns.indexOf("best")]);
  const known = new Set(g.given.map((h) => h.id));
  const asked = askedOf(words);
  const next = hitsOf(world, world.graphs[g.graph]?.id as string, asked, best).filter((h) => !known.has(h.id));
  return merged(
    // nothing comes any more: the hub was written in between
    { ...g, given: [...g.given, ...next], read: best.length === 0 ? g.held : g.read + best.length },
    comparing(asked),
  );
}

// Everything the Explorer can draw, in memory (docs/EXPLORER-BRIEF.md): the elements of every graph of a platform, from
// view:map_elements, and the links between them, from view:map_links read graph by graph. What an element is, and what
// counts on it, is said by the views. Only the code needs a rule here: which class a method belongs to.
import type { ViewResult } from "../api/mcp.ts";
import { graphStyle, SCREENS, shownKind, TURNED } from "./graphs.ts";

export interface WorldGraph {
  id: string;
  ontology: string;
  /** « Code », « Écrans »; the name of an ontology the page does not know. */
  name: string;
  color: string;
}

export interface Element {
  /** Its place in World.elements. */
  at: number;
  id: string;
  /** Index in World.graphs. */
  graph: number;
  /** What view:map_members takes. */
  key: string;
  name: string;
  /** The whole name, when longer. */
  full: string;
  kind: string;
  file: string | null;
  line: number | null;
  /** The application it belongs to, when the readers say. */
  part: string | null;
  /** What it holds: methods, columns, controls. */
  members: number;
  /** Named by the code, never found. */
  gap: boolean;
  /** A screen or a command known by its identifier only (WM_COMMAND): never put forward. */
  coded?: boolean;
}

export interface World {
  graphs: WorldGraph[];
  elements: Element[];
  /** By id. */
  byId: ReadonlyMap<string, Element>;
  /** The element an end of a link stands for: a file and an owner in the code, else a natural key. */
  find: (graph: string, place: string, owner: string | null, method: boolean) => Element | null;
  cut: boolean;
}

/** shared: the only way known goes through a program many jobs launch, so that nothing says it is taken. */
export type Certainty = "asserted" | "hypothesis" | "confirmed" | "shared";

export const LEVELS: readonly Certainty[] = ["hypothesis", "confirmed", "shared", "asserted"];

/** Every link of one kind and certainty between two elements, from the one that needs to the one that is needed. */
export interface WorldLink {
  source: number;
  target: number;
  kind: string;
  level: Certainty;
  count: number;
  /** A job launches a shared program: known, but nothing beyond the program is known for that job. */
  launch?: true;
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const folderOf = (file: string): string => file.slice(0, file.lastIndexOf("/") + 1);
const list = (v: unknown): unknown[][] => (Array.isArray(v) ? v.filter((x): x is unknown[] => Array.isArray(x)) : []);
const text = (v: unknown): string | null => (typeof v === "string" ? v : null);
const number = (v: unknown): number | null => (typeof v === "number" ? v : null);
const last = (qualified: string): string => qualified.split("::").pop() ?? qualified;

/**
 * Finds the class a piece of code belongs to, from the qualified name of its owner: declared in the same file, else in
 * the same folder (C++ declares in .h what .cpp writes), else the only one of that name in its graph; the last part of
 * the name is dropped until one is found. Two classes of one name in two folders are never merged. A method whose class
 * was not read stands for that class, by folder and name. Code outside a class stands for its file.
 */
class Code {
  private readonly named = new Map<string, Element[]>();
  private readonly memo = new Map<string, Element | null>();
  private readonly loose = new Map<string, Element>();
  private readonly add: (e: Omit<Element, "at">) => Element;
  private readonly graph: number;
  private readonly id: string;

  constructor(add: (e: Omit<Element, "at">) => Element, graph: number, id: string) {
    this.add = add;
    this.graph = graph;
    this.id = id;
  }

  declare(e: Element) {
    const same = this.named.get(e.full);
    if (same === undefined) this.named.set(e.full, [e]);
    else {
      same.push(e);
      same.sort((a, b) => byText(a.id, b.id));
    }
  }

  /** `part` when the element may be created (reading what a graph holds), undefined when it may only be found. */
  of(file: string, owner: string | null, method: boolean, part?: string | null): Element | null {
    const key = `${file}#${owner ?? ""}#${method}`;
    const known = this.memo.get(key);
    if (known !== undefined && (known !== null || part === undefined)) return known;
    const found = this.search(file, owner, method, part);
    this.memo.set(key, found);
    return found;
  }

  private search(file: string, owner: string | null, method: boolean, part?: string | null): Element | null {
    const folder = folderOf(file);
    for (let name = (owner ?? "").trim(); name !== ""; ) {
      const same = this.named.get(name) ?? [];
      const e =
        same.find((x) => x.file === file) ??
        same.find((x) => folderOf(x.file as string) === folder) ??
        (same.length === 1 ? same[0] : undefined);
      if (e !== undefined) return e;
      const up = name.lastIndexOf("::");
      name = up > 0 ? name.slice(0, up) : "";
    }
    const qualified = (owner ?? "").trim();
    const absent = method && qualified !== "";
    const at = absent ? `~${folder}#${qualified}` : `file:${file}`;
    const before = this.loose.get(at);
    if (before !== undefined || part === undefined) return before ?? null;
    const made = this.add({
      id: `${this.id}|${at}`,
      graph: this.graph,
      key: absent ? `${file}#${qualified}` : file,
      name: absent ? last(qualified) : (file.split("/").pop() ?? file),
      full: absent ? qualified : file,
      kind: absent ? "class" : "file",
      file,
      line: null,
      part,
      members: 0,
      gap: false,
    });
    this.loose.set(at, made);
    return made;
  }
}

/** A name that is only an identifier of the code: capitals joined by underscores. */
const IDENTIFIER = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+(?![a-z])/;

/** Screens of one name: the program that holds each, then its identifier when one program holds several. */
function tellApart(screens: readonly Element[]) {
  const stem = (e: Element) => (e.file?.split("/").pop() ?? "").replace(/\.[^.]+$/, "");
  const by = (name: (e: Element) => string) => {
    const same = new Map<string, Element[]>();
    for (const e of screens) same.set(name(e), [...(same.get(name(e)) ?? []), e]);
    return [...same.values()].filter((s) => s.length > 1);
  };
  const twice = by((e) => e.name).flat();
  const own = new Map(by((e) => `${e.name}\n${stem(e)}`).flatMap((s) => s.map((e) => [e, e.key.split("#")[1]])));
  for (const e of twice) {
    const more = [stem(e), own.get(e)].filter((x) => x !== undefined && x !== "" && x !== e.full);
    if (more.length > 0) e.name = e.full = `${e.full} (${more.join(", ")})`;
  }
}

/** The rows of view:map_elements; null when a column is missing. */
export function readWorld(result: Pick<ViewResult, "columns" | "rows" | "truncated">): World | null {
  const at = ["graph", "ontology", "row", "part", "folder", "items"].map((c) => result.columns.indexOf(c));
  if (Math.min(...at) < 0) return null;
  const [graph, ontology, row, part, folder, items] = at as [number, number, number, number, number, number];
  const rows = result.rows.map((r) => ({
    graph: String(r[graph]),
    ontology: String(r[ontology]),
    row: String(r[row]),
    part: text(r[part]),
    folder: text(r[folder]) ?? "",
    items: list(r[items]),
  }));
  const ontologyOf = new Map(rows.map((r) => [r.graph, r.ontology]));
  const unknown: string[] = [];
  const graphs: WorldGraph[] = [...ontologyOf]
    .map(([id, o]) => ({ id, ontology: o, ...graphStyle(o, unknown), rank: graphStyle(o, unknown).rank }))
    .sort((a, b) => a.rank - b.rank || byText(a.id, b.id))
    .map(({ rank: _, ...g }) => g);
  const indexOf = new Map(graphs.map((g, i) => [g.id, i]));
  const elements: Element[] = [];
  const byId = new Map<string, Element>();
  const add = (e: Omit<Element, "at">): Element => {
    const made = { at: elements.length, ...e };
    elements.push(made);
    byId.set(made.id, made);
    return made;
  };
  const code = new Map<string, Code>();
  const codeOf = (id: string): Code => {
    let c = code.get(id);
    if (c === undefined) {
      c = new Code(add, indexOf.get(id) as number, id);
      code.set(id, c);
    }
    return c;
  };
  // a graph that only holds links between the others has nodes of its own, but none takes part in a link
  const linked = new Set(
    rows.filter((r) => r.row === "elements" && r.items.some((i) => i[5] !== false)).map((r) => r.graph),
  );
  const many = new Set(rows.filter((r) => r.row === "elements" && r.items.length > 1).map((r) => r.graph));
  for (const r of rows) {
    const g = indexOf.get(r.graph) as number;
    if (r.row === "types")
      for (const [file, qualified, kind, line] of r.items) {
        const path = `${r.folder}${String(file)}`;
        const full = String(qualified);
        const id = `${r.graph}|${path}#${full}`;
        if (byId.has(id)) continue;
        codeOf(r.graph).declare(
          add({
            id,
            graph: g,
            key: `${path}#${full}`,
            name: last(full),
            full,
            kind: String(kind),
            file: path,
            line: number(line),
            part: r.part,
            members: 0,
            gap: false,
          }),
        );
      }
    else if (r.row === "elements" && (linked.has(r.graph) || many.has(r.graph)))
      for (const [key, label, path, line, gap] of r.items) {
        const k = String(key);
        const full = text(label) ?? k;
        add({
          id: `${r.graph}|${k}`,
          graph: g,
          key: k,
          name: full,
          full,
          kind: shownKind(r.folder, k),
          file: text(path),
          line: number(line),
          part: r.part,
          members: 0,
          gap: gap === true,
          ...(r.ontology === SCREENS && IDENTIFIER.test(full) ? { coded: true } : {}),
        });
      }
  }
  tellApart(elements.filter((e) => e.kind === "template"));
  const members = rows.filter((r) => r.row === "members");
  // the first file by name stands for a class that was not read, whatever the order of the rows
  members.sort((a, b) => byText(a.graph, b.graph) || byText(a.folder, b.folder));
  for (const r of members)
    for (const [file, owner, method, n] of [...r.items].sort((a, b) => byText(String(a[0]), String(b[0])))) {
      const e = codeOf(r.graph).of(`${r.folder}${String(file)}`, text(owner), method === true, r.part);
      if (e !== null) e.members += number(n) ?? 0;
    }
  for (const r of rows)
    if (r.row === "parts")
      for (const [home, n] of r.items) {
        const e = byId.get(`${r.graph}|${String(home)}`);
        if (e !== undefined) e.members += number(n) ?? 0;
      }
  return {
    graphs,
    elements,
    byId,
    find: (id, place, owner, method) => {
      const c = code.get(id);
      return c === undefined ? (byId.get(`${id}|${place}`) ?? null) : c.of(place, owner, method);
    },
    cut: result.truncated,
  };
}

/** An end of a link: a natural key, or for the code a file, then the owner and « m » for a method, a line each. */
export function end(world: World, graph: string, place: string): Element | null {
  const [file, owner, method] = place.split("\n");
  return world.find(graph, file as string, owner ?? null, method === "m");
}

/** The rows of view:map_links for one graph. A link with an end that is no element is only counted. */
export function readLinks(
  world: World,
  result: Pick<ViewResult, "columns" | "rows">,
): { links: WorldLink[]; outside: number } {
  const [source, target, link, level, items] = ["source", "target", "link", "level", "items"].map((c) =>
    result.columns.indexOf(c),
  ) as [number, number, number, number, number];
  const links: WorldLink[] = [];
  let outside = 0;
  for (const r of result.rows) {
    const from = String(r[source]);
    const to = String(r[target]);
    const kind = String(r[link]);
    const launch = String(r[level]).endsWith(" shared");
    const certain: Certainty = LEVELS.find((x) => x === String(r[level]).replace(/ shared$/, "")) ?? "asserted";
    const sums = new Map<number, number>();
    for (const [place, targets] of list(r[items])) {
      const a = end(world, from, String(place));
      for (const [p, n] of list(targets)) {
        const b = end(world, to, String(p));
        const k = number(n) ?? 0;
        if (a === null || b === null) outside += k;
        else if (a !== b) {
          const [x, y] = TURNED.has(kind) ? [b, a] : [a, b];
          const pair = x.at * world.elements.length + y.at;
          sums.set(pair, (sums.get(pair) ?? 0) + k);
        }
      }
    }
    for (const [pair, count] of sums)
      links.push({
        source: Math.floor(pair / world.elements.length),
        target: pair % world.elements.length,
        kind,
        level: certain,
        count,
        ...(launch ? { launch } : {}),
      });
  }
  return { links, outside };
}

/** « el:… » of a member's id: the longest element id it starts with. */
export function elementIn(world: World, rest: string): string | undefined {
  for (let cut = rest.lastIndexOf("|"); cut > 0; cut = rest.lastIndexOf("|", cut - 1))
    if (world.byId.has(rest.slice(3, cut))) return rest.slice(0, cut);
  return undefined;
}

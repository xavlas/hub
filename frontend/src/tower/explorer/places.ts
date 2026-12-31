// The places of the Explorer: what each circle holds, from the whole hub down to a method, a column or a button. A
// circle is opened by asking for its contents; nothing here is stored, and no name of an application or of a folder is
// known. What is a circle at each step:
//   the hub       one per application, or for a single application its components and its other graphs
//   application   its components, or its code, and its other graphs
//   component     its classes and files
//   code          its folders, the common part of the paths removed, then its classes
//   other graph   its schemas or its kinds when that tells something, else its elements
//   element       its members
import type { ComponentInfo } from "../api/mcp.ts";
import { byKind, CODE, elementKinds } from "./graphs.ts";
import type { Element, World } from "./world.ts";

export type PlaceKind =
  | "hub"
  | "app"
  | "external"
  | "component"
  | "graph"
  | "folder"
  | "kind"
  | "schema"
  | "family"
  | "base"
  | "element"
  | "member"
  | "rest";

export interface Place {
  /** Stable from one read to the next: it is in the address. */
  id: string;
  kind: PlaceKind;
  name: string;
  /** The whole name, when longer. */
  full?: string;
  /** Index in World.graphs; null when it holds several, or none. */
  graph: number | null;
  /** The elements it holds, by World.elements index. */
  items: readonly number[];
  /** The application it belongs to; null for a single one, or outside every application. */
  app: string | null;
  component?: ComponentInfo;
  /** The folders gone through, for the code. */
  folder?: string;
  /** Where a member shown in a list comes from. */
  file?: string | null;
  line?: number | null;
  /** « + n autres »: the circles it stands for. */
  others?: readonly Place[];
  member?: Member;
  /** An application's kind in the landscape. */
  appKind?: string;
}

/** A method, a column, a button, from view:map_members. */
export interface Member {
  key: string;
  name: string;
  kind: string;
  file: string | null;
  line: number | null;
  uses: number;
  usedBy: number;
  unresolved: number;
  names: string[];
}

export interface Contents {
  total: number;
  unresolved: number;
  members: Member[];
}

/** An application of the landscape that is not a shared library. */
export interface Part {
  slug: string;
  kind: string;
}

/** A place this small is drawn element by element. */
export const SMALL = 20;

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const bigger = (a: Place, b: Place): number => b.items.length - a.items.length || byText(a.name, b.name);
/** Circles that hold others, as against an element, a member. */
export const isLarge = (p: Place): boolean => p.kind !== "element" && p.kind !== "member";

export interface AtlasInput {
  world: World;
  /** The applications and external systems of view:parts_map; empty without a landscape. */
  parts: readonly Part[];
  /** The components each application declares; "" for the single one. */
  components: ReadonlyMap<string, readonly ComponentInfo[]>;
}

export interface Atlas {
  world: World;
  /** The hub holds several applications: they are its circles. */
  several: boolean;
  hub: Place;
  /** What a place holds, largest first; nothing for an element, whose members are read apart. */
  contents: (p: Place) => Place[];
  element: (at: number) => Place;
  /** The component a file of the code belongs to; null outside the code and outside every component. */
  componentAt: (at: number) => string | null;
  /** An application, or a shared library, which the hub does not draw; null when nothing of it was read. */
  application: (slug: string) => Place | null;
  /** The places to go through from the hub to an element, the element last. */
  pathTo: (at: number) => Place[];
}

/** The component whose path is the longest above a file, or that names the file itself. */
export function componentOf(components: readonly ComponentInfo[]): (file: string) => ComponentInfo | null {
  const paths = components
    .flatMap((c) => c.paths.map((p) => ({ path: p.replace(/^\.?\/+|\/+$/g, "").replace(/^\.$/, ""), c })))
    .sort((a, b) => b.path.length - a.path.length || byText(a.path, b.path));
  return (file) => paths.find((x) => x.path === "" || file === x.path || file.startsWith(`${x.path}/`))?.c ?? null;
}

const folderOf = (file: string): string => file.slice(0, file.lastIndexOf("/") + 1);

/** The folders every path goes through. */
export function commonFolder(files: readonly string[]): string {
  let common: string | null = null;
  for (const f of files) {
    const own = folderOf(f);
    if (common === null) common = own;
    while (!own.startsWith(common)) common = folderOf(common.slice(0, -1));
  }
  return common ?? "";
}

/** A place anywhere under the hub, by its id: a folder or a kind that no circle of the screen shows. */
export function findPlace(atlas: Atlas, id: string): Place | null {
  const left = [...atlas.contents(atlas.hub)];
  for (let p = left.pop(); p !== undefined; p = left.pop()) {
    if (p.id === id) return p;
    if (isLarge(p)) left.push(...atlas.contents(p).filter(isLarge));
  }
  return null;
}

export function buildAtlas({ world, parts, components }: AtlasInput): Atlas {
  const own = parts.filter((p) => p.kind !== "external_system");
  const several = own.length > 1;
  const { elements, graphs } = world;
  const element = (at: number): Place => {
    const e = elements[at] as Element;
    return { id: `el:${e.id}`, kind: "element", name: e.name, full: e.full, graph: e.graph, items: [at], app: e.part };
  };
  const all = (items: readonly number[]) => items.map(element);
  const file = (at: number): string => (elements[at] as Element).file ?? "";

  /** One circle per component and per graph, for an application or for what belongs to none. */
  const parted = (items: readonly number[], app: string | null): Place[] => {
    const at = app ?? "";
    const declared = components.get(several ? at : "") ?? [];
    const of = componentOf(declared);
    const groups = new Map<number, number[]>();
    const inside = new Map<ComponentInfo, number[]>(declared.map((c) => [c, []]));
    for (const i of items) {
      const g = (elements[i] as Element).graph;
      const c = graphs[g]?.ontology === CODE ? of(file(i)) : null;
      const list = c !== null ? (inside.get(c) as number[]) : (groups.get(g) ?? []);
      if (c === null) groups.set(g, list);
      list.push(i);
    }
    const parts = declared.length > 0;
    return [
      ...[...inside]
        .map(
          ([c, list]): Place => ({
            id: `comp:${at}/${c.name}`,
            kind: "component",
            name: c.name,
            graph: graphs.findIndex((g) => g.ontology === CODE),
            items: list,
            app,
            component: c,
          }),
        )
        .sort(bigger),
      ...[...groups]
        .map(([g, list]): Place => {
          const known = graphs[g] as World["graphs"][number];
          const code = known.ontology === CODE;
          return {
            id: `graph:${known.id}@${at}`,
            kind: "graph",
            name: parts && code ? "Code hors composant" : known.name,
            graph: g,
            items: list,
            app,
            ...(code ? { folder: "" } : {}),
          };
        })
        .sort((a, b) => (a.graph as number) - (b.graph as number) || byText(a.id, b.id)),
    ];
  };

  const byPart = new Map<string | null, number[]>();
  const known = new Set(own.map((p) => p.slug));
  elements.forEach((e, i) => {
    // the elements of a shared library stay with it, not among those of no application
    const slug = !several ? null : e.part;
    const list = byPart.get(slug);
    if (list === undefined) byPart.set(slug, [i]);
    else list.push(i);
  });
  const hub: Place = {
    id: "hub",
    kind: "hub",
    name: "",
    graph: null,
    items: elements.map((_, i) => i),
    app: null,
  };
  const appPlace = (slug: string, kind: string): Place => ({
    id: `app:${slug}`,
    kind: "app",
    name: slug,
    graph: null,
    items: byPart.get(slug) ?? [],
    app: slug,
    appKind: kind,
  });
  const external = parts
    .filter((p) => p.kind === "external_system")
    .map(
      (p): Place => ({
        id: `ext:${p.slug}`,
        kind: "external",
        name: p.slug,
        graph: null,
        items: [],
        app: null,
        appKind: p.kind,
      }),
    );

  const folders = (p: Place): Place[] => {
    const start = commonFolder(p.items.map(file));
    const inside = new Map<string, number[]>();
    const here: number[] = [];
    for (const i of p.items) {
      const rest = file(i).slice(start.length);
      const cut = rest.indexOf("/");
      if (cut < 0) here.push(i);
      else {
        const name = rest.slice(0, cut);
        const list = inside.get(name);
        if (list === undefined) inside.set(name, [i]);
        else list.push(i);
      }
    }
    if (inside.size === 0) return all(here);
    return [
      ...[...inside]
        .map(
          ([name, items]): Place => ({
            id: `dir:${p.app ?? ""}@${start}${name}/`,
            kind: "folder",
            name,
            graph: p.graph,
            items,
            app: p.app,
            folder: `${start}${name}/`,
          }),
        )
        .sort(bigger),
      ...all(here),
    ];
  };

  /** « schema.name » in every key, with two schemas at least. */
  const schemas = (p: Place): Place[] | null => {
    const groups = new Map<string, number[]>();
    for (const i of p.items) {
      const name = ((elements[i] as Element).key.split(":").pop() ?? "").split(".");
      if (name.length < 2) return null;
      const list = groups.get(name[0] as string);
      if (list === undefined) groups.set(name[0] as string, [i]);
      else list.push(i);
    }
    if (groups.size < 2 || groups.size > p.items.length / 3) return null;
    return [...groups]
      .map(([name, items]): Place => ({ ...p, id: `schema:${p.id}|${name}`, kind: "schema", name, items }))
      .sort(bigger);
  };

  const kinds = (p: Place): Place[] => {
    const groups = new Map<string, number[]>();
    for (const i of p.items) {
      const k = (elements[i] as Element).kind;
      const list = groups.get(k);
      if (list === undefined) groups.set(k, [i]);
      else list.push(i);
    }
    if (groups.size < 2) return all(p.items);
    return [...groups]
      .map(([k, items]): Place => ({ ...p, id: `kind:${p.id}|${k}`, kind: "kind", name: elementKinds(k), items }))
      .sort(bigger);
  };

  const memo = new Map<string, Place[]>();
  const open = (p: Place): Place[] => {
    if (p.others !== undefined) return [...p.others];
    if (p.kind === "hub") {
      if (!several) {
        // declared, and nothing of it read yet: its circle still shows
        if (p.items.length === 0) return [...own.map((x) => appPlace(x.slug, x.kind)), ...external];
        return p.items.length <= SMALL ? all(p.items) : parted(p.items, null);
      }
      return [
        ...own.map((x) => appPlace(x.slug, x.kind)).sort(bigger),
        ...external,
        ...parted(byPart.get(null) ?? [], null),
      ];
    }
    if (p.kind === "element" || p.kind === "member" || p.kind === "external") return [];
    if (p.items.length <= SMALL) return all(p.items);
    if (p.kind === "app") {
      const inside = parted(p.items, p.app);
      return inside.length === 1 ? contents(inside[0] as Place) : inside;
    }
    if (p.kind === "folder" || (p.kind === "graph" && p.folder !== undefined)) return folders(p);
    if (p.kind === "graph" && p.graph !== null)
      return schemas(p) ?? (byKind(graphs[p.graph]?.ontology ?? "") ? kinds(p) : all(p.items));
    return all(p.items);
  };
  const contents = (p: Place): Place[] => {
    if (p.others !== undefined) return [...p.others];
    const known = memo.get(p.id);
    if (known !== undefined && p.kind !== "family" && p.kind !== "base") return known;
    const made = open(p);
    memo.set(p.id, made);
    return made;
  };

  const pathTo = (at: number): Place[] => {
    const out: Place[] = [];
    const e = elements[at] as Element;
    let here = contents(hub);
    if (several && e.part !== null && !known.has(e.part)) {
      const library = appPlace(e.part, "library");
      out.push(library);
      here = contents(library);
    }
    for (;;) {
      const next = here.find((p) => p.items.includes(at));
      if (next === undefined) return [...out, element(at)];
      out.push(next);
      if (next.kind === "element") return out;
      here = contents(next);
    }
  };
  const application = (slug: string): Place | null =>
    byPart.has(slug) ? appPlace(slug, own.find((p) => p.slug === slug)?.kind ?? "library") : null;
  const finders = new Map([...components].map(([app, declared]) => [app, componentOf(declared)]));
  const componentAt = (at: number): string | null => {
    const e = elements[at] as Element;
    if (graphs[e.graph]?.ontology !== CODE) return null;
    return finders.get(several ? (e.part ?? "") : "")?.(file(at))?.name ?? null;
  };
  return { world, several, hub, contents, element, componentAt, application, pathTo };
}

// Hubs invented for the Explorer's tests, as its three views give them (view:map_elements, map_links, map_members),
// with the landscape's: a monolith of components with screens, a database and an ontology nobody knows; a platform of
// several applications; a hub of documents only. Every name is made up.
import type { ViewCell } from "@kanopai/server/contract";
import type { ViewResult } from "../../../src/tower/api/mcp.ts";
import { FakeToolError } from "../../fake-mcp.ts";

const ELEMENTS = ["graph", "ontology", "row", "part", "folder", "items"];
const LINKS = ["source", "target", "link", "level", "items"];
const MAP = ["source", "target", "label", "count", "kind", "link", "level"];

/** A natural key; for the code a file, then its owner, then « m » for a method, a line each. */
type End = string;
type Level = "asserted" | "hypothesis" | "confirmed" | "shared";

export class InventedHub {
  readonly elements: ViewCell[][] = [];
  readonly links = new Map<string, ViewCell[][]>();
  /** view:parts_map. */
  readonly map: ViewCell[][] = [];
  readonly status: ViewCell[][] = [];
  /** « name|document|path… » by application. */
  readonly components = new Map<string, string[]>();
  /** view:map_members by element key. */
  readonly members = new Map<string, ViewCell[]>();
  /** view:map_thread by member key: rows of side, step, link, level, graph, type, total, items. */
  readonly threads = new Map<string, ViewCell[][]>();
  /** view:map_points by graph. */
  readonly points = new Map<string, ViewCell[][]>();
  /** Graphs whose links the hub refuses; « graph calls » or « graph others » for one of the two reads of the code. */
  readonly refused = new Set<string>();
  /** Graphs whose links it refuses that many times, then gives. */
  readonly busy = new Map<string, number>();
  /** Reads of links wait for this. */
  hold: Promise<void> | null = null;
  /** The same, for the members. */
  holdMembers: Promise<void> | null = null;
  /** The same, for a search, by its words. */
  holdSearch: ((words: string, from: number) => Promise<void>) | null = null;
  readonly asked: { view: string; parameters: Record<string, unknown> }[] = [];

  part(slug: string, kind = "service", components: string[] = []) {
    this.map.push([slug, null, slug, 1, kind, null, null]);
    this.components.set(slug, components);
  }

  remote(from: string, to: string, link = "calls_remote", level: Level = "asserted", n = 1) {
    this.map.push([from, to, link, n, "depends_on", link, level]);
  }

  graph(graph: string) {
    if (!this.links.has(graph)) this.links.set(graph, []);
  }

  classes(graph: string, part: string | null, folder: string, names: readonly string[]) {
    this.graph(graph);
    this.elements.push([
      graph,
      "technical",
      "types",
      part,
      folder,
      names.map((n) => [`${n.toLowerCase()}.cpp`, n, "class", 3]),
    ]);
  }

  /** What a class of the code holds, counted by view:map_elements and named by view:map_points. */
  holds(graph: string, folder: string, owner: string, type: string, all: readonly string[]) {
    const file = `${owner.toLowerCase()}.cpp`;
    this.elements.push([graph, "technical", "members", null, folder, [[file, owner, type === "method", all.length]]]);
    this.points.set(graph, [...(this.points.get(graph) ?? []), [folder, [[file, owner, type, false, [...all]]]]]);
  }

  /** The columns of a table. */
  columns(graph: string, table: string, all: readonly string[]) {
    this.elements.push([graph, "database", "parts", null, "column", [[`table:${table}`, all.length]]]);
    this.points.set(graph, [
      ...(this.points.get(graph) ?? []),
      ["column", [[`table:${table}`, all.map((c) => `${table}.${c}`)]]],
    ]);
  }

  /** Elements given by key, name and file. */
  filed(graph: string, ontology: string, kind: string, all: readonly [key: string, name: string, file: string][]) {
    this.graph(graph);
    this.elements.push([graph, ontology, "elements", null, kind, all.map(([k, n, f]) => [k, n, f, null, false, true])]);
  }

  kind(graph: string, ontology: string, kind: string, names: readonly string[], part: string | null = null) {
    this.graph(graph);
    this.elements.push([
      graph,
      ontology,
      "elements",
      part,
      kind,
      names.map((n) => [`${kind}:${n}`, n, null, null, false, true]),
    ]);
  }

  link(from: [string, End], to: [string, End], kind = "calls", level: Level = "asserted", n = 1) {
    this.graph(from[0]);
    this.links.get(from[0])?.push([from[0], to[0], kind, level, [[from[1], [[to[1], n]]]]]);
  }

  runView = async (a: Record<string, unknown>) => {
    const view = String(a.view);
    const parameters = (a.parameters ?? {}) as Record<string, unknown>;
    this.asked.push({ view, parameters });
    const page = (columns: string[], all: ViewCell[][]) => {
      const from = Number(a.cursor ?? 0);
      const to = from + Number(a.limit ?? 1000);
      return {
        view: { key: view },
        columns,
        rows: all.slice(from, to),
        truncated: to < all.length,
        next_cursor: to < all.length ? String(to) : null,
        elapsed_ms: 1,
      };
    };
    switch (view) {
      case "view:parts_map":
        if (this.refused.has("parts_map")) throw new FakeToolError("FORBIDDEN", "not for this key");
        return page(MAP, this.map.length === 0 ? [["no_parts", null, "no part", 0, "no_parts", null, null]] : this.map);
      case "view:parts_status":
        return page(["part", "kind", "technologies", "gaps"], this.status);
      case "view:map_elements":
        return page(ELEMENTS, this.elements);
      case "view:map_links": {
        const graph = String(parameters.graph);
        if (this.hold !== null) await this.hold;
        if (this.refused.has(graph) || this.refused.has(`${graph} ${parameters.links}`))
          throw new FakeToolError("FORBIDDEN", "not for this key");
        const busy = this.busy.get(graph) ?? 0;
        if (busy > 0) {
          this.busy.set(graph, busy - 1);
          throw new FakeToolError("LIMIT_EXCEEDED", "too busy");
        }
        const asked = parameters.links ?? null;
        return page(
          LINKS,
          (this.links.get(graph) ?? []).filter((r) => asked === null || (r[2] === "calls") === (asked === "calls")),
        );
      }
      case "view:map_members": {
        if (this.holdMembers !== null) await this.holdMembers;
        if (this.refused.has("map_members")) throw new FakeToolError("FORBIDDEN", "not for this key");
        const keys = String(parameters.elements).split("\n");
        return page(
          ["element", "total", "unresolved", "items"],
          keys.flatMap((k) => (this.members.has(k) ? [[k, ...(this.members.get(k) as ViewCell[])]] : [])),
        );
      }
      case "view:map_points":
        if (this.refused.has("map_points")) throw new FakeToolError("FORBIDDEN", "not for this key");
        return page(["folder", "items"], this.points.get(String(parameters.graph)) ?? []);
      case "view:map_search":
        if (this.holdSearch !== null) await this.holdSearch(String(parameters.words), Number(parameters.from ?? 0));
        if (this.refused.has("map_search")) throw new FakeToolError("FORBIDDEN", "not for this key");
        if (this.refused.has("map_search further") && parameters.from != null)
          throw new FakeToolError("LIMIT_EXCEEDED", "too busy");
        return page(
          ["graph", "total", "best", "items"],
          this.search(String(parameters.words), Number(parameters.from ?? 0)).filter(
            (r) => parameters.graph == null || r[0] === parameters.graph,
          ),
        );
      case "view:map_thread":
        if (this.refused.has("map_thread")) throw new FakeToolError("FORBIDDEN", "not for this key");
        return page(
          ["side", "step", "link", "level", "graph", "type", "total", "items"],
          (this.threads.get(String(parameters.key)) ?? []).filter(
            (r) =>
              Number(r[1]) <= Number(parameters.steps) &&
              !String(parameters.hidden ?? "")
                .split("\n")
                .includes(String(r[4])) &&
              (parameters.certainty == null ||
                r[0] === "self" ||
                (parameters.certainty === "hypothesis") === (r[3] === "hypothesis" || r[3] === "shared")),
          ),
        );
      default:
        throw new FakeToolError("NOT_FOUND", `no view ${view}`);
    }
  };

  /** What view:map_search gives: the elements and the members whose name holds the words, best names first. */
  private search(words: string, from: number): ViewCell[][] {
    const plain = (x: string) =>
      x
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/_/g, " ");
    const asked = words
      .split(" ")
      .filter((w) => w !== "")
      .map(plain);
    const by = new Map<string, ViewCell[][]>();
    const add = (graph: string, hit: ViewCell[]) => {
      if (asked.every((w) => plain(String(hit[1])).includes(w))) by.set(graph, [...(by.get(graph) ?? []), hit]);
    };
    for (const [graph, , row, , folder, items] of this.elements)
      for (const [a, b, type] of items as ViewCell[][]) {
        if (row !== "types" && row !== "elements") continue;
        const key = row === "types" ? `${folder}${a}\n${b}` : String(a);
        add(String(graph), [
          key,
          b as ViewCell,
          row === "types" ? (type as ViewCell) : (folder as ViewCell),
          key,
          true,
        ]);
      }
    for (const [home, [, , members]] of this.members)
      for (const [key, name, type] of members as ViewCell[][])
        add("technical/depot", [key as ViewCell, name as ViewCell, type as ViewCell, home.replace("#", "\n"), false]);
    for (const [graph, all] of this.points)
      for (const [folder, items] of all)
        for (const item of items as ViewCell[][]) {
          const code = item.length > 2;
          const [file, owner, type] = item;
          for (const n of item.at(-1) as string[])
            add(graph, [
              code ? `${type}:${folder}${file}#${owner}::${n}` : `${folder}:${n}`,
              code ? `${owner}::${n}` : n,
              (code ? type : folder) as ViewCell,
              code ? `${folder}${file}\n${owner}${type === "method" ? "\nm" : ""}` : String(file),
              false,
            ]);
        }
    // as the hub: the name asked, whatever holds it, before the others
    const other = (hit: ViewCell[]) => Number(plain(String(hit[1]).split("::").pop() as string) !== asked.join(" "));
    return [...by].map(([graph, all]) => {
      const hits = all.sort((a, b) => other(a) - other(b));
      const homes = new Map<string, number>();
      for (const h of hits) homes.set(String(h[3]), (homes.get(String(h[3])) ?? 0) + 1);
      return [graph, hits.length, hits.slice(from, from + 60), [...homes].map(([h, n]) => [h, n])];
    });
  }

  getElement = (a: Record<string, unknown>) => {
    const key = String((a.ref as { key?: string }).key);
    const components = this.components.get(key.replace(/^part:/, ""));
    if (components === undefined) throw new FakeToolError("NOT_FOUND", `no element ${key}`);
    return { attributes: { components } };
  };

  /** The two reads as the page's own code takes them. */
  result(): Pick<ViewResult, "columns" | "rows" | "truncated"> {
    return { columns: ELEMENTS, rows: this.elements, truncated: false };
  }
  linkRows(): Pick<ViewResult, "columns" | "rows"> {
    return { columns: LINKS, rows: [...this.links.values()].flat() };
  }
}

export const classAt = (folder: string, name: string): End => `${folder}${name.toLowerCase()}.cpp\n${name}`;
export const keyed = (kind: string, name: string): End => `${kind}:${name}`;
const names = (prefix: string, n: number) =>
  Array.from({ length: n }, (_, i) => `${prefix}${String(i + 1).padStart(2, "0")}`);

const CODE = "technical/depot";
export const AREAS = [
  ["Stock", 48],
  ["Orders", 40],
  ["Billing", 32],
  ["Fleet", 26],
  ["Shared base", 8],
] as const;
const folderOf = (area: string) => `src/${area.toLowerCase().replace(/ /g, "_")}/`;

/**
 * One large application: five components, screens, tables, an unknown ontology. In each component the classes close
 * into groups of eight; Stock and Orders call each other; everyone uses the shared base.
 */
export function monolith(): InventedHub {
  const hub = new InventedHub();
  hub.part(
    "depot",
    "server",
    AREAS.map(([a]) => `${a}|${a === "Stock" ? "Architecture v2, p. 4" : ""}|${folderOf(a).slice(0, -1)}`),
  );
  hub.status.push(["depot", "server", ["cpp"], 9]);
  const all = AREAS.map(([a, n]) => ({ area: a, folder: folderOf(a), names: names(a.split(" ")[0] as string, n) }));
  for (const x of all) hub.classes(CODE, null, x.folder, x.names);
  hub.classes(CODE, null, "tools/", ["Migration"]);
  const end = (a: number, i: number): [string, End] => {
    const x = all[a] as (typeof all)[number];
    return [CODE, classAt(x.folder, x.names[i % x.names.length] as string)];
  };
  all.slice(0, 4).forEach((x, a) => {
    x.names.forEach((_, i) => {
      const start = i - (i % 8);
      for (let j = start; j < i; j++) hub.link(end(a, i), end(a, j), "calls", "asserted", 3);
      hub.link(end(a, i), end(4, i), "calls", "asserted", 1);
      hub.link(end(a, i), end(4, i + 3), "references", "asserted", 1);
    });
  });
  hub.link(end(1, 0), end(0, 0), "calls", "asserted", 60);
  hub.link(end(0, 9), end(1, 9), "calls", "asserted", 4);
  hub.link(end(2, 0), end(1, 3), "calls", "asserted", 20);
  hub.link(end(3, 0), end(2, 2), "calls", "hypothesis", 5);
  const screens = ["Home", ...names("Screen", 23)];
  hub.kind("web_ui/depot", "web_ui", "template", screens);
  const screen = (i: number): [string, End] => ["web_ui/depot", keyed("template", screens[i] as string)];
  for (let i = 1; i < 24; i++) hub.link(screen(i < 6 ? 0 : 1 + (i % 5)), screen(i), "navigates");
  hub.link(screen(7), screen(3), "navigates");
  hub.link(screen(3), end(0, 0), "calls_code", "asserted", 2);
  const tables = names("ITEM_", 36);
  hub.kind("database/depot", "database", "table", tables);
  const table = (i: number): [string, End] => ["database/depot", keyed("table", tables[i % 36] as string)];
  for (let i = 1; i < 36; i++) hub.link(table(i), table(i - (i % 9)), "references");
  for (let i = 0; i < 40; i++) hub.link(end(i % 3, i), table(i), "embedded_sql", i % 4 ? "asserted" : "confirmed");
  hub.kind("contracts/depot", "contracts", "clause", names("Clause ", 3));
  hub.link(["contracts/depot", keyed("clause", "Clause 01")], table(0), "mentions", "hypothesis");
  const stock = classAt(folderOf("Stock"), "Stock01");
  hub.members.set(`${stock.split("\n")[0]}#Stock01`, [
    2,
    1,
    [
      ["method:open", "open()", "method", stock.split("\n")[0] as string, 12, 3, 5, 1, ["LegacyPrinter"]],
      ["method:close", "close()", "method", stock.split("\n")[0] as string, 20, 0, 1, 0, []],
    ],
  ]);
  return hub;
}

/** Three services, a front, a mail system outside, a shared library; one service was read in part. */
export function platform(): InventedHub {
  const hub = new InventedHub();
  for (const [slug, kind] of [
    ["web", "front"],
    ["orders", "service"],
    ["stock", "service"],
    ["admin", "front"],
    ["mail", "external_system"],
    ["common", "library"],
  ] as const) {
    hub.part(slug, kind);
    if (kind === "external_system") continue;
    hub.classes("technical/shop", slug, `${slug}/src/`, names(slug, slug === "orders" ? 24 : 4));
  }
  hub.remote("web", "orders", "calls_ajax", "hypothesis", 4);
  hub.remote("orders", "stock", "calls_remote", "asserted", 3);
  hub.remote("stock", "orders", "queue");
  hub.remote("orders", "mail", "talks_to");
  hub.remote("web", "stock", "routes_to");
  hub.remote("orders", "common", "uses_library");
  hub.status.push(["orders", "service", ["java", "spring-boot"], 2]);
  return hub;
}

/** Nothing but documents: no landscape, no code. */
export function documentsOnly(n = 6): InventedHub {
  const hub = new InventedHub();
  hub.kind("functional/shop", "functional", "document", names("Note ", n));
  return hub;
}

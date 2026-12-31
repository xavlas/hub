// What the scanner reads from the hub before it writes anything (VISION 4.2, "search before create"): the names of
// the database graph, by natural key, and the technical nodes of each source file with their line ranges. Both are
// read through the MCP with the scanner's own key; tests use the in-memory implementations.
import type { AttrValue, ElementView } from "@kanopai/server/contract";
import type { McpCallClient } from "./client.ts";

/**
 * A NOT_FOUND tool error. Checked by name and code, not by class: the other producers that use this index (web-ui,
 * transaction-engine) have their own copy of the client, hence their own ToolCallError class.
 */
function notFound(e: unknown): boolean {
  return e instanceof Error && e.name === "ToolCallError" && (e as { code?: unknown }).code === "NOT_FOUND";
}

export interface DbNode {
  /** The database graph the node lives in (one graph per schema: database/<app>-<schema>). */
  graph: string;
  key: string;
  type: string;
  /** The node is a declared gap of the database graph (missing_source, undefined_object). */
  gap: boolean;
  attributes: Record<string, AttrValue>;
}

/** Database node types a code access can target (data_access: database/@accessible, object_type, undefined_object). */
export const DB_TYPES = [
  "table",
  "view",
  "materialized_view",
  "synonym",
  "sequence",
  "package",
  "procedure",
  "function",
  "object_type",
  "undefined_object",
  "column",
] as const;

/**
 * The nodes of one or several database graphs, searched in the order of `graphs`. A key found in two graphs is kept
 * once per graph: `get` answers with the first, `all` with every one so that the resolver can say it is ambiguous.
 */
export class DatabaseIndex {
  readonly graphs: readonly string[];
  private readonly byKey = new Map<string, DbNode[]>();
  /** Column name -> relations that have it, in any graph. */
  private readonly relationsOfColumn = new Map<string, string[]>();
  private count = 0;

  constructor(graphs: string | readonly string[], nodes: Iterable<DbNode>) {
    this.graphs = typeof graphs === "string" ? [graphs] : [...graphs];
    const rank = (g: string) => {
      const i = this.graphs.indexOf(g);
      return i < 0 ? this.graphs.length : i;
    };
    for (const n of [...nodes].sort((a, b) => rank(a.graph) - rank(b.graph))) {
      const list = this.byKey.get(n.key);
      if (list) list.push(n);
      else this.byKey.set(n.key, [n]);
      this.count++;
      if (n.type === "column") {
        const dot = n.key.indexOf(".", "column:".length);
        const relation = n.key.slice("column:".length, dot);
        const column = n.key.slice(dot + 1);
        const rels = this.relationsOfColumn.get(column);
        if (rels === undefined) this.relationsOfColumn.set(column, [relation]);
        else if (!rels.includes(relation)) rels.push(relation);
      }
    }
    for (const list of this.relationsOfColumn.values()) list.sort();
  }

  /** The same nodes of one graph alone: names are resolved there and nowhere else (a mapping that belongs to a schema). */
  restrict(graph: string): DatabaseIndex {
    return new DatabaseIndex(
      graph,
      [...this.nodes()].filter((n) => n.graph === graph),
    );
  }

  /** The node of a key in the first graph that has it. */
  get(key: string): DbNode | undefined {
    return this.byKey.get(key)?.[0];
  }

  /** The nodes of a key in every graph that has it, in the order of the graphs. */
  all(key: string): readonly DbNode[] {
    return this.byKey.get(key) ?? [];
  }

  /** The nodes of a type whose name (the part of the key after "type:") starts with a prefix, in every graph. */
  withPrefix(type: string, prefix: string): DbNode[] {
    const head = `${type}:`;
    const out: DbNode[] = [];
    for (const [key, list] of this.byKey) {
      if (key.startsWith(head) && key.slice(head.length).startsWith(prefix)) out.push(...list);
    }
    return out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  }

  relationsWithColumn(column: string): readonly string[] {
    return this.relationsOfColumn.get(column) ?? [];
  }

  get size(): number {
    return this.count;
  }

  *nodes(): IterableIterator<DbNode> {
    for (const list of this.byKey.values()) yield* list;
  }

  countByType(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const n of this.nodes()) out[n.type] = (out[n.type] ?? 0) + 1;
    return out;
  }
}

export interface TechSymbol {
  key: string;
  type: string;
  name: string;
  qualifiedName: string;
  startLine: number;
  endLine: number;
}

export interface TechFile {
  key: string;
  symbols: TechSymbol[];
  /** traverse stopped at its element budget: statements outside the symbols read fall back to the file node. */
  truncated: boolean;
}

export interface TechnicalIndex {
  readonly graph: string;
  /** The file node of a path, or null when the technical graph has none. */
  file(path: string): Promise<{ key: string } | null>;
  /** The file node and the symbols it contains (depth 3), or null when the graph has no node for the path. */
  symbols(path: string): Promise<TechFile | null>;
  /** One node by its natural key (the technical template "<kind>:<path>#<qualified name>"), or null. */
  node(key: string): Promise<TechSymbol | null>;
}

/** The innermost method or function whose line range contains a line (CodeGraph lines are 1-based). */
export function innermost(file: TechFile, line: number, types: ReadonlySet<string>): TechSymbol | null {
  let best: TechSymbol | null = null;
  for (const s of file.symbols) {
    if (!types.has(s.type) || s.startLine > line || s.endLine < line) continue;
    if (best === null || s.endLine - s.startLine < best.endLine - best.startLine) best = s;
  }
  return best;
}

function str(v: AttrValue | undefined): string {
  return typeof v === "string" ? v : "";
}

function num(v: AttrValue | undefined): number {
  return typeof v === "number" ? v : 0;
}

export function techSymbolOf(e: Pick<ElementView, "natural_key" | "type" | "attributes">): TechSymbol {
  return {
    key: e.natural_key,
    type: e.type,
    name: str(e.attributes.name),
    qualifiedName: str(e.attributes.qualified_name),
    startLine: num(e.attributes.start_line),
    endLine: num(e.attributes.end_line),
  };
}

const TRAVERSE_LIMIT = 500;
/** Technical node types that contain symbols (file -> class -> method, namespace -> class, enum -> enum_member). */
const CONTAINERS = new Set([
  "class",
  "struct",
  "namespace",
  "enum",
  "interface",
  "module",
  "union",
  "trait",
  "protocol",
]);

/** Runs f over items with at most `width` calls in flight. */
export async function pool<T, R>(items: readonly T[], width: number, f: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await f(items[i] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, worker));
  return out;
}

export interface HubStats {
  database_pages: number;
  technical_calls: number;
  technical_truncated: number;
}

/**
 * The database graphs of an application, in id order: the graphs of ontology `database` scoped on `application:<app>`
 * (list_graphs). Used when DATABASE_GRAPH is not set; the caller falls back to database/<app> when there are none.
 */
export async function discoverDatabaseGraphs(client: McpCallClient, app: string): Promise<string[]> {
  const ids: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await client.call("list_graphs", {
      anchor_id: `application:${app}`,
      ontology: "database",
      limit: 100,
      ...(cursor === undefined ? {} : { cursor }),
    });
    for (const g of page.items) ids.push(g.id);
    cursor = page.next_cursor ?? undefined;
  } while (cursor !== undefined);
  return ids.sort();
}

/** Every database node a code access can target, in every graph, paged by type with find_elements (200 per page). */
export async function loadDatabaseIndex(
  client: McpCallClient,
  graphs: string | readonly string[],
  stats: HubStats,
  log: (m: string) => void = () => {},
): Promise<DatabaseIndex> {
  const list = typeof graphs === "string" ? [graphs] : graphs;
  const nodes: DbNode[] = [];
  for (const graph of list) {
    for (const type of DB_TYPES) {
      let cursor: string | undefined;
      let count = 0;
      do {
        const page = await client.call("find_elements", {
          graph_id: graph,
          kind: "node",
          type,
          limit: 200,
          ...(cursor === undefined ? {} : { cursor }),
        });
        stats.database_pages++;
        for (const e of page.items) {
          nodes.push({ graph, key: e.natural_key, type: e.type, gap: e.status === "gap", attributes: e.attributes });
          count++;
        }
        cursor = page.next_cursor ?? undefined;
      } while (cursor !== undefined);
      log(`database ${graph}: ${count} ${type} nodes`);
    }
  }
  return new DatabaseIndex(list, nodes);
}

/** Technical nodes read through the MCP: get_element for a file, traverse(contains, out, 3) for its symbols. */
export class McpTechnicalIndex implements TechnicalIndex {
  readonly graph: string;
  private readonly client: McpCallClient;
  private readonly stats: HubStats;
  private readonly files = new Map<string, Promise<{ key: string } | null>>();
  private readonly trees = new Map<string, Promise<TechFile | null>>();

  constructor(client: McpCallClient, graph: string, stats: HubStats) {
    this.client = client;
    this.graph = graph;
    this.stats = stats;
  }

  file(path: string): Promise<{ key: string } | null> {
    let p = this.files.get(path);
    if (p === undefined) {
      p = this.lookup(path);
      this.files.set(path, p);
    }
    return p;
  }

  private async lookup(path: string): Promise<{ key: string } | null> {
    const key = `file:${path}`;
    this.stats.technical_calls++;
    try {
      const e = await this.client.call("get_element", { ref: { key, graph: this.graph } });
      return e.retired ? null : { key };
    } catch (e) {
      if (notFound(e)) return null;
      throw e;
    }
  }

  async node(key: string): Promise<TechSymbol | null> {
    this.stats.technical_calls++;
    try {
      const e = await this.client.call("get_element", { ref: { key, graph: this.graph } });
      return e.retired || e.kind !== "node" ? null : techSymbolOf(e);
    } catch (e) {
      if (notFound(e)) return null;
      throw e;
    }
  }

  symbols(path: string): Promise<TechFile | null> {
    let p = this.trees.get(path);
    if (p === undefined) {
      p = this.tree(path);
      this.trees.set(path, p);
    }
    return p;
  }

  private async contained(key: string, depth: number): Promise<{ nodes: ElementView[]; truncated: boolean }> {
    this.stats.technical_calls++;
    const t = await this.client.call("traverse", {
      start: { key, graph: this.graph },
      classes: ["contains"],
      direction: "out",
      depth,
      graphs: [this.graph],
      limit: TRAVERSE_LIMIT,
    });
    return { nodes: t.start.retired ? [] : t.nodes.filter((n) => !n.retired), truncated: t.truncated };
  }

  /**
   * traverse counts nodes and links against its budget of 500, so a file holds at most about 250 symbols in one
   * call. A truncated file is read again container by container (class, struct, namespace, enum...), one hop each.
   */
  private async tree(path: string): Promise<TechFile | null> {
    const key = `file:${path}`;
    let first: { nodes: ElementView[]; truncated: boolean };
    try {
      first = await this.contained(key, 3);
    } catch (e) {
      if (notFound(e)) {
        this.files.set(path, Promise.resolve(null));
        return null;
      }
      throw e;
    }
    this.files.set(path, Promise.resolve({ key }));
    if (!first.truncated) return { key, symbols: first.nodes.map(techSymbolOf), truncated: false };
    const seen = new Map<string, ElementView>();
    let truncated = false;
    let frontier = [key];
    for (let depth = 0; depth < 3 && frontier.length > 0; depth++) {
      const next: string[] = [];
      for (const k of frontier) {
        const r = await this.contained(k, 1);
        truncated ||= r.truncated;
        for (const n of r.nodes) {
          if (seen.has(n.natural_key)) continue;
          seen.set(n.natural_key, n);
          if (CONTAINERS.has(n.type)) next.push(n.natural_key);
        }
      }
      frontier = next;
    }
    if (truncated) {
      // Methods are labelled with their qualified name: those of the class named like the file are found by label.
      const stem = path.slice(path.lastIndexOf("/") + 1).replace(/\.[^.]+$/, "");
      for (const n of await this.labelled(path, "method", `${stem}::`))
        if (!seen.has(n.natural_key)) seen.set(n.natural_key, n);
      // A Pro*C file holds flat functions, with no container to descend into: all its functions are listed by key prefix.
      if (path.endsWith(".pc"))
        for (const n of await this.listed(path, "function")) if (!seen.has(n.natural_key)) seen.set(n.natural_key, n);
      this.stats.technical_truncated++;
    }
    return { key, symbols: [...seen.values()].map(techSymbolOf), truncated };
  }

  private async labelled(path: string, type: string, label: string): Promise<ElementView[]> {
    return this.paged(path, type, { label_contains: label });
  }

  /** The nodes of one type that the file holds, by natural key prefix (<type>:<path>#). */
  private async listed(path: string, type: string): Promise<ElementView[]> {
    return this.paged(path, type, { natural_key_prefix: `${type}:${path}#` });
  }

  private async paged(path: string, type: string, filter: Record<string, string>): Promise<ElementView[]> {
    const out: ElementView[] = [];
    const prefix = `${type}:${path}#`;
    let cursor: string | undefined;
    do {
      this.stats.technical_calls++;
      const page = await this.client.call("find_elements", {
        graph_id: this.graph,
        kind: "node",
        type,
        ...filter,
        limit: 200,
        ...(cursor === undefined ? {} : { cursor }),
      });
      for (const e of page.items) if (e.natural_key.startsWith(prefix) && !e.retired) out.push(e);
      cursor = page.next_cursor ?? undefined;
    } while (cursor !== undefined);
    return out;
  }
}

/** An in-memory technical index (tests, and replays from a recorded index). */
export class MemoryTechnicalIndex implements TechnicalIndex {
  readonly graph: string;
  private readonly byPath: Map<string, TechFile>;

  constructor(graph: string, files: Record<string, Omit<TechFile, "key"> & { key?: string }>) {
    this.graph = graph;
    this.byPath = new Map(
      Object.entries(files).map(([path, f]) => [path, { key: f.key ?? `file:${path}`, ...f } as TechFile]),
    );
  }

  async file(path: string): Promise<{ key: string } | null> {
    const f = this.byPath.get(path);
    return f ? { key: f.key } : null;
  }

  async symbols(path: string): Promise<TechFile | null> {
    return this.byPath.get(path) ?? null;
  }

  async node(key: string): Promise<TechSymbol | null> {
    for (const f of this.byPath.values()) {
      const s = f.symbols.find((x) => x.key === key);
      if (s) return s;
    }
    return null;
  }
}

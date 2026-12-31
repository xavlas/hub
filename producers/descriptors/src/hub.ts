// The reads of the descriptor producer, all through the MCP read operations (reads are open to every principal): the
// Pro*C function nodes and the file nodes of the technical graph (read once, by type), the methods and class node of
// one DB class (index-backed natural key prefixes), and what this producer wrote before in the data-access graph (so
// that a delta can remove what the descriptors no longer declare). Tests use MemoryTechnicalLookup.
import type { ElementView, ToolInputs } from "@kanopai/server/contract";
import { type McpCallClient, ToolCallError } from "./client.ts";

export interface TechNode {
  key: string;
  type: string;
  /** Path of the file that holds the node (the file itself for a file node). */
  file: string;
  /** Qualified name of a symbol ("DBAllowance::GetSequence"), the path for a file. */
  name: string;
}

/** One copy of a DB class in the technical graph: the nodes of DB<Objet>.h and DB<Objet>.cpp of one directory. */
export interface DbClassCopy {
  /** The class name as the files spell it (DBBank for the object BANK, DBTRAIL2 for Trail2). */
  name: string;
  dir: string;
  header: TechNode | null;
  cls: TechNode | null;
  methods: TechNode[];
}

export interface TechnicalLookup {
  readonly graph: string;
  /** Function nodes of Pro*C files (.pc) with this exact name. */
  functions(name: string): Promise<TechNode[]>;
  /**
   * The copies of the class named `cls`, one per directory that holds its header or its .cpp, sorted by directory.
   * File names are matched without case when no file has the exact name (the descriptor of BANK is DBBank.h).
   */
  dbClass(cls: string): Promise<DbClassCopy[]>;
}

export interface HubStats {
  calls: number;
}

const PAGE = 200;

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

export function techNodeOf(e: ElementView): TechNode {
  const a = e.attributes;
  const file = e.type === "file" ? str(a.path) || e.natural_key.slice("file:".length) : str(a.file_path);
  const name =
    e.type === "file"
      ? file
      : str(a.qualified_name) ||
        str(a.name) ||
        e.natural_key.slice(e.natural_key.indexOf("#") + 1).replace(/~\d+$/, "");
  return { key: e.natural_key, type: e.type, file, name };
}

const dirOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
const baseOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

async function pages(
  client: McpCallClient,
  stats: HubStats,
  args: Omit<ToolInputs["find_elements"], "cursor" | "limit">,
): Promise<ElementView[]> {
  const out: ElementView[] = [];
  let cursor: string | undefined;
  do {
    stats.calls++;
    const page = await client.call("find_elements", {
      ...args,
      limit: PAGE,
      ...(cursor === undefined ? {} : { cursor }),
    });
    for (const e of page.items) if (!e.retired) out.push(e);
    cursor = page.next_cursor ?? undefined;
  } while (cursor !== undefined);
  return out;
}

/** The header and .cpp of a class by directory, from file paths by lower-case base name: exact spelling first. */
export function classFiles(
  cls: string,
  byBase: ReadonlyMap<string, readonly string[]>,
): { name: string; dir: string; header: string | null; source: string | null }[] {
  const all = [...(byBase.get(`${cls.toLowerCase()}.h`) ?? []), ...(byBase.get(`${cls.toLowerCase()}.cpp`) ?? [])];
  const exact = all.filter((p) => baseOf(p) === `${cls}.h` || baseOf(p) === `${cls}.cpp`);
  const chosen = exact.length > 0 ? exact : all;
  const dirs = [...new Set(chosen.map(dirOf))].sort();
  return dirs.map((dir) => {
    const inDir = chosen.filter((p) => dirOf(p) === dir);
    const header = inDir.find((p) => p.toLowerCase().endsWith(".h")) ?? null;
    const source = inDir.find((p) => p.toLowerCase().endsWith(".cpp")) ?? null;
    const name = baseOf(header ?? source ?? cls).replace(/\.(h|cpp)$/i, "");
    return { name, dir, header, source };
  });
}

export class McpTechnicalLookup implements TechnicalLookup {
  readonly graph: string;
  private readonly client: McpCallClient;
  private readonly stats: HubStats;
  private fns: Promise<Map<string, TechNode[]>> | null = null;
  private files: Promise<Map<string, string[]>> | null = null;

  constructor(client: McpCallClient, graph: string, stats: HubStats) {
    this.client = client;
    this.graph = graph;
    this.stats = stats;
  }

  private loadFunctions(): Promise<Map<string, TechNode[]>> {
    this.fns ??= pages(this.client, this.stats, { graph_id: this.graph, kind: "node", type: "function" }).then(
      (list) => {
        const m = new Map<string, TechNode[]>();
        for (const e of list) {
          const n = techNodeOf(e);
          if (!n.file.endsWith(".pc")) continue;
          const name = str(e.attributes.name) || n.name;
          const l = m.get(name);
          if (l) l.push(n);
          else m.set(name, [n]);
        }
        return m;
      },
    );
    return this.fns;
  }

  /** File paths by lower-case base name. */
  private loadFiles(): Promise<Map<string, string[]>> {
    this.files ??= pages(this.client, this.stats, { graph_id: this.graph, kind: "node", type: "file" }).then((list) => {
      const m = new Map<string, string[]>();
      for (const e of list) {
        const path = techNodeOf(e).file;
        const base = baseOf(path).toLowerCase();
        const l = m.get(base);
        if (l) l.push(path);
        else m.set(base, [path]);
      }
      return m;
    });
    return this.files;
  }

  async functions(name: string): Promise<TechNode[]> {
    return (await this.loadFunctions()).get(name) ?? [];
  }

  async dbClass(cls: string): Promise<DbClassCopy[]> {
    const files = await this.loadFiles();
    const out: DbClassCopy[] = [];
    for (const { name, dir, header, source } of classFiles(cls, files)) {
      const methods: TechNode[] = [];
      for (const file of [header, source]) {
        if (file === null) continue;
        const found = await pages(this.client, this.stats, {
          graph_id: this.graph,
          kind: "node",
          type: "method",
          natural_key_prefix: `method:${file}#${name}::`,
        });
        methods.push(...found.map(techNodeOf));
      }
      let node: TechNode | null = null;
      if (header !== null) {
        const classes = await pages(this.client, this.stats, {
          graph_id: this.graph,
          kind: "node",
          type: "class",
          natural_key_prefix: `class:${header}#${name}`,
        });
        node = classes.map(techNodeOf).find((c) => c.name === name) ?? null;
      }
      out.push({
        name,
        dir,
        header: header === null ? null : { key: `file:${header}`, type: "file", file: header, name: header },
        cls: node,
        methods,
      });
    }
    return out;
  }
}

/** An in-memory technical graph (tests). */
export class MemoryTechnicalLookup implements TechnicalLookup {
  readonly graph: string;
  private readonly nodes: TechNode[];

  constructor(graph: string, nodes: readonly TechNode[]) {
    this.graph = graph;
    this.nodes = [...nodes];
  }

  async functions(name: string): Promise<TechNode[]> {
    return this.nodes.filter(
      (n) => n.type === "function" && n.file.endsWith(".pc") && n.name.replace(/^.*::/, "") === name,
    );
  }

  async dbClass(cls: string): Promise<DbClassCopy[]> {
    const byBase = new Map<string, string[]>();
    for (const n of this.nodes) {
      if (n.type !== "file") continue;
      const base = baseOf(n.file).toLowerCase();
      byBase.set(base, [...(byBase.get(base) ?? []), n.file]);
    }
    return classFiles(cls, byBase).map(({ name, dir, header, source }) => {
      const inDir = (n: TechNode) => n.file === header || n.file === source;
      return {
        name,
        dir,
        header: this.nodes.find((n) => n.type === "file" && n.file === header) ?? null,
        cls: this.nodes.find((n) => n.type === "class" && n.name === name && inDir(n)) ?? null,
        methods: this.nodes.filter((n) => n.type === "method" && n.name.startsWith(`${name}::`) && inDir(n)),
      };
    });
  }
}

/** What this producer wrote before in the data-access graph: its nodes and links, and the gap targets of its links. */
export interface Previous {
  nodes: Map<string, string>;
  links: { key: string; type: string; target: string }[];
}

export const OWN_NODE_TYPES = ["descriptor"] as const;
export const OWN_LINK_TYPES = ["descriptor_binding", "descriptor_declares"] as const;

export async function readPrevious(client: McpCallClient, graph: string, stats: HubStats): Promise<Previous> {
  const nodes = new Map<string, string>();
  const links: Previous["links"] = [];
  for (const type of OWN_NODE_TYPES) {
    for (const e of await pages(client, stats, { graph_id: graph, kind: "node", type })) nodes.set(e.natural_key, type);
  }
  for (const type of OWN_LINK_TYPES) {
    for (const e of await pages(client, stats, { graph_id: graph, kind: "link", type })) {
      links.push({ key: e.natural_key, type, target: e.target?.graph_id === graph ? e.target.natural_key : "" });
    }
  }
  return { nodes, links };
}

export interface GraphState {
  ontology: string;
  version: string;
  graphVersion: number;
  state: string;
}

/** The graph's ontology and state, or null when it does not exist. */
export async function graphState(client: McpCallClient, graph: string, stats: HubStats): Promise<GraphState | null> {
  stats.calls++;
  try {
    const g = await client.call("get_graph", { graph_id: graph });
    return { ontology: g.ontology, version: g.ontology_version, graphVersion: g.version, state: g.state };
  } catch (e) {
    if (e instanceof ToolCallError && e.code === "NOT_FOUND") return null;
    throw e;
  }
}

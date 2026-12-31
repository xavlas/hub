// The reads of the elevation, all through the MCP with the elevation's own key (reads are open to every principal):
// whole link and node types of a graph (find_elements pages), nodes by label (the file nodes of an executable, the
// methods of a class), and one hop out of a technical node (traverse, depth 1). Tests use MemoryHub.
import { type McpCallClient, ToolCallError } from "@kanopai/producer-functional";
import type { ElementView } from "@kanopai/server/contract";

export interface Hop {
  links: ElementView[];
  nodes: ElementView[];
  truncated: boolean;
}

export interface Hub {
  /** Every active element of one type in one graph. */
  list(graph: string, kind: "node" | "link", type: string): Promise<ElementView[]>;
  /** Nodes of one type whose label contains the text (a file's path, a symbol's qualified name). */
  labelled(graph: string, type: string, labelContains: string): Promise<ElementView[]>;
  /** One hop out of a node along these link types, inside these graphs. */
  hop(start: string, graphs: readonly string[], linkTypes: readonly string[]): Promise<Hop>;
  /** The graph's ontology reference ("functional@1.0.0") and version, or null when the graph does not exist. */
  graph(id: string): Promise<{ ontology: string; version: number } | null>;
  /** The graphs of ontology database scoped on application:<app> (list_graphs), in id order. */
  databaseGraphs(app: string): Promise<string[]>;
  /** MCP calls made so far. */
  readonly calls: number;
}

const PAGE = 200;
const TRAVERSE_LIMIT = 500;
/** The ten relation classes are not all needed: technical links are contains, depends_on or implements. */
const HOP_CLASSES = ["contains", "depends_on", "implements"] as const;

export class McpHub implements Hub {
  private readonly client: McpCallClient;
  calls = 0;

  constructor(client: McpCallClient) {
    this.client = client;
  }

  async graph(id: string): Promise<{ ontology: string; version: number } | null> {
    this.calls++;
    try {
      const g = await this.client.call("get_graph", { graph_id: id });
      return { ontology: `${g.ontology}@${g.ontology_version}`, version: g.version };
    } catch (e) {
      if (e instanceof ToolCallError && e.code === "NOT_FOUND") return null;
      throw e;
    }
  }

  async databaseGraphs(app: string): Promise<string[]> {
    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      this.calls++;
      const page = await this.client.call("list_graphs", {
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

  async list(graph: string, kind: "node" | "link", type: string): Promise<ElementView[]> {
    const out: ElementView[] = [];
    let cursor: string | undefined;
    do {
      this.calls++;
      const page = await this.client.call("find_elements", {
        graph_id: graph,
        kind,
        type,
        limit: PAGE,
        ...(cursor === undefined ? {} : { cursor }),
      });
      for (const e of page.items) if (!e.retired) out.push(e);
      cursor = page.next_cursor ?? undefined;
    } while (cursor !== undefined);
    return out;
  }

  async labelled(graph: string, type: string, labelContains: string): Promise<ElementView[]> {
    const out: ElementView[] = [];
    let cursor: string | undefined;
    do {
      this.calls++;
      const page = await this.client.call("find_elements", {
        graph_id: graph,
        kind: "node",
        type,
        label_contains: labelContains,
        limit: PAGE,
        ...(cursor === undefined ? {} : { cursor }),
      });
      for (const e of page.items) if (!e.retired) out.push(e);
      cursor = page.next_cursor ?? undefined;
    } while (cursor !== undefined);
    return out;
  }

  async hop(start: string, graphs: readonly string[], linkTypes: readonly string[]): Promise<Hop> {
    this.calls++;
    const t = await this.client.call("traverse", {
      start: { id: start },
      classes: [...HOP_CLASSES],
      direction: "out",
      depth: 1,
      graphs: [...graphs],
      link_types: [...linkTypes],
      limit: TRAVERSE_LIMIT,
    });
    return {
      links: t.links.filter((l) => !l.retired),
      nodes: t.nodes.filter((n) => !n.retired),
      truncated: t.truncated,
    };
  }
}

/** A graph of the in-memory hub; `scope` is what list_graphs filters on (a database graph's application anchors). */
export interface MemoryGraph {
  ontology: string;
  version: number;
  scope?: readonly string[];
}

/** An in-memory hub over a fixed set of elements (tests and replays). */
export class MemoryHub implements Hub {
  private readonly nodes = new Map<string, ElementView>();
  private readonly links: ElementView[];
  calls = 0;

  private readonly graphs: Record<string, MemoryGraph>;

  constructor(nodes: readonly ElementView[], links: readonly ElementView[], graphs: Record<string, MemoryGraph> = {}) {
    for (const n of nodes) this.nodes.set(n.id, n);
    this.links = [...links];
    this.graphs = graphs;
  }

  async graph(id: string): Promise<{ ontology: string; version: number } | null> {
    this.calls++;
    return this.graphs[id] ?? null;
  }

  async databaseGraphs(app: string): Promise<string[]> {
    this.calls++;
    return Object.entries(this.graphs)
      .filter(([, g]) => g.ontology.startsWith("database@") && (g.scope ?? []).includes(`application:${app}`))
      .map(([id]) => id)
      .sort();
  }

  async list(graph: string, kind: "node" | "link", type: string): Promise<ElementView[]> {
    this.calls++;
    const pool = kind === "node" ? [...this.nodes.values()] : this.links;
    return pool.filter((e) => e.graph_id === graph && e.type === type && !e.retired);
  }

  async labelled(graph: string, type: string, labelContains: string): Promise<ElementView[]> {
    this.calls++;
    return [...this.nodes.values()].filter(
      (n) => n.graph_id === graph && n.type === type && n.label.includes(labelContains),
    );
  }

  async hop(start: string, graphs: readonly string[], linkTypes: readonly string[]): Promise<Hop> {
    this.calls++;
    const links = this.links.filter(
      (l) =>
        l.source?.id === start &&
        linkTypes.includes(l.type) &&
        graphs.includes(l.graph_id) &&
        graphs.includes(l.target?.graph_id ?? ""),
    );
    const nodes = links.flatMap((l) => {
      const n = this.nodes.get(l.target?.id ?? "");
      return n ? [n] : [];
    });
    return { links, nodes, truncated: false };
  }
}

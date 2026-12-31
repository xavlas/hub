// What the reader asks the hub besides the technical graph: whether another application's web_ui graph exists, and
// whether it holds a node. The kernel refuses a link to an endpoint that does not exist, so a template of another
// application is linked only after this check; the graphs are listed once per run.
import type { McpCallClient } from "@kanopai/producer-database";

export interface HubDirectory {
  hasGraph(graph: string): Promise<boolean>;
  hasNode(graph: string, key: string): Promise<boolean>;
}

const notFound = (e: unknown) =>
  e instanceof Error && e.name === "ToolCallError" && (e as { code?: unknown }).code === "NOT_FOUND";

export class McpHubDirectory implements HubDirectory {
  private readonly client: McpCallClient;
  private graphs: Promise<Set<string>> | null = null;
  private readonly nodes = new Map<string, Promise<boolean>>();
  /** Calls made, for the log. */
  calls = 0;

  constructor(client: McpCallClient) {
    this.client = client;
  }

  private async listGraphs(): Promise<Set<string>> {
    const ids = new Set<string>();
    let cursor: string | undefined;
    do {
      this.calls++;
      const page = await this.client.call("list_graphs", {
        ontology: "web_ui",
        limit: 100,
        ...(cursor === undefined ? {} : { cursor }),
      });
      for (const g of page.items) ids.add(g.id);
      cursor = page.next_cursor ?? undefined;
    } while (cursor !== undefined);
    return ids;
  }

  async hasGraph(graph: string): Promise<boolean> {
    this.graphs ??= this.listGraphs();
    return (await this.graphs).has(graph);
  }

  hasNode(graph: string, key: string): Promise<boolean> {
    const id = `${graph}|${key}`;
    let p = this.nodes.get(id);
    if (p === undefined) {
      p = this.lookup(graph, key);
      this.nodes.set(id, p);
    }
    return p;
  }

  private async lookup(graph: string, key: string): Promise<boolean> {
    this.calls++;
    try {
      const e = await this.client.call("get_element", { ref: { key, graph } });
      return !e.retired && e.kind === "node";
    } catch (e) {
      if (notFound(e)) return false;
      throw e;
    }
  }
}

/** The graphs of a hub held in memory (tests). */
export class MemoryHubDirectory implements HubDirectory {
  private readonly graphs: Map<string, Set<string>>;
  constructor(graphs: Record<string, readonly string[]>) {
    this.graphs = new Map(Object.entries(graphs).map(([g, keys]) => [g, new Set(keys)]));
  }
  async hasGraph(graph: string): Promise<boolean> {
    return this.graphs.has(graph);
  }
  async hasNode(graph: string, key: string): Promise<boolean> {
    return this.graphs.get(graph)?.has(key) ?? false;
  }
}

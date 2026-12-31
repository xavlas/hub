// The services an OFBiz job names, looked up in the transaction_engine graphs of SERVICE_GRAPHS (get_element by key).
import type { McpCallClient } from "./client.ts";
import { ToolCallError } from "./client.ts";
import { type ServiceIndex, serviceKey } from "./scan.ts";

export class McpServiceIndex implements ServiceIndex {
  private readonly cache = new Map<string, Promise<{ graph: string; key: string } | null>>();

  readonly graphs: readonly string[];
  private readonly client: McpCallClient;

  constructor(client: McpCallClient, graphs: readonly string[]) {
    this.client = client;
    this.graphs = graphs;
  }

  find(name: string): Promise<{ graph: string; key: string } | null> {
    let p = this.cache.get(name);
    if (p === undefined) {
      p = this.lookup(name);
      this.cache.set(name, p);
    }
    return p;
  }

  private async lookup(name: string): Promise<{ graph: string; key: string } | null> {
    const key = serviceKey(name);
    for (const graph of this.graphs) {
      try {
        const e = await this.client.call("get_element", { ref: { key, graph } });
        if (!e.retired) return { graph, key };
      } catch (e) {
        if (!(e instanceof ToolCallError && e.code === "NOT_FOUND")) throw e;
      }
    }
    return null;
  }
}

/** Services known in advance (tests, replays). */
export class MemoryServiceIndex implements ServiceIndex {
  readonly graphs: readonly string[];
  private readonly byName: Readonly<Record<string, string>>;

  constructor(graphs: readonly string[], byName: Readonly<Record<string, string>>) {
    this.graphs = graphs;
    this.byName = byName;
  }

  async find(name: string): Promise<{ graph: string; key: string } | null> {
    const graph = this.byName[name];
    return graph === undefined ? null : { graph, key: serviceKey(name) };
  }
}

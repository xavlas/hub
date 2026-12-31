// Inspector of the VISION 10 scenario over a real Neo4j (integration tests), through the kernel read path.
import { REL_TYPE } from "../../src/contract/index.ts";
import { classOfLinkId } from "../../src/core/index.ts";
import type { Store } from "../../src/store/index.ts";
import { runRead } from "../../src/store/index.ts";
import type { Inspector } from "./scenario.ts";

async function props(s: Store, query: string, params: Record<string, unknown>): Promise<Record<string, unknown>[]> {
  const rows = await runRead(s, "kernel", query, params);
  return rows.map((r) => (r.p ?? {}) as Record<string, unknown>);
}

export function neo4jInspector(s: Store): Inspector {
  return {
    async node(id) {
      const rows = await props(s, "MATCH (n:Node {id: $id}) RETURN properties(n) AS p", { id });
      return rows[0] ?? null;
    },
    async link(id) {
      const cls = classOfLinkId(id);
      if (!cls) return null;
      const rows = await props(s, `MATCH ()-[r:${REL_TYPE[cls]} {id: $id}]->() RETURN properties(r) AS p`, { id });
      return rows[0] ?? null;
    },
    events: (elementId) =>
      props(s, "MATCH (e:Event) WHERE e.element_id = $id RETURN properties(e) AS p ORDER BY e.at, e.id", {
        id: elementId,
      }),
    notifications: (audience) =>
      props(
        s,
        "MATCH (e:Event) WHERE e.audience = $a AND e.kind = 'notification' RETURN properties(e) AS p ORDER BY e.at",
        { a: audience },
      ),
    async totals() {
      const n = await runRead(s, "kernel", "MATCH (n:Node) RETURN count(n) AS n", {});
      const l = await runRead(s, "kernel", "MATCH (:Node)-[r]->(:Node) RETURN count(r) AS n", {});
      return { nodes: Number(n[0]?.n ?? 0), links: Number(l[0]?.n ?? 0) };
    },
  };
}

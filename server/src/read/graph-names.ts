// The readable name of a graph (DECISIONS 25.7): its ontology and the name its scope's anchors give, as the queue's
// texts and the explanation's sentences say it (« le processus d'OFBiz Order »), never its id when a name is known.
import { anchorNodeId } from "../core/index.ts";
import { type GraphInfo, props, query, type ReadContext } from "./db.ts";
import { DEFAULT_LANGUAGE, graphPhrase } from "./pending-messages.ts";
import { str } from "./views.ts";

/**
 * The readable names of graphs (DECISIONS 25.7: the queue's partition; 25.10: the realisers' graphs): each graph is named by its ontology and the name
 * of the anchor of its scope that has one (an application first, then a project, then any), read from the anchors'
 * `name` attribute in one indexed query. Two graphs that would share a name keep their ids; so does a graph whose
 * anchors give no name.
 */
export async function graphNamesOf(ctx: ReadContext, graphs: readonly GraphInfo[]): Promise<Map<string, string>> {
  const language = ctx.language ?? DEFAULT_LANGUAGE;
  const rank = (a: string) => (a.startsWith("application:") ? 0 : a.startsWith("project:") ? 1 : 2);
  const scopes = new Map(graphs.map((g) => [g.view.id, [...g.view.scope].sort((a, b) => rank(a) - rank(b))]));
  const anchors = [...new Set([...scopes.values()].flat())];
  const names = new Map<string, string>();
  if (anchors.length > 0) {
    const rows = await query(
      ctx,
      "MATCH (n:Node) USING INDEX SEEK n:Node(id) WHERE n.id IN $ids RETURN properties(n) AS n",
      { ids: anchors.map(anchorNodeId) },
    );
    for (const row of rows) {
      const p = props(row, "n");
      const name = str(p, "name");
      const key = str(p, "natural_key");
      if (key && name && name.trim() !== "") names.set(key, name.trim());
    }
  }
  const out = new Map<string, string>();
  for (const g of graphs) {
    const anchor = (scopes.get(g.view.id) ?? []).find((a) => names.has(a));
    if (anchor) out.set(g.view.id, graphPhrase(language, g.view.ontology, names.get(anchor) ?? null, g.view.id));
  }
  const seen = new Map<string, number>();
  for (const name of out.values()) seen.set(name, (seen.get(name) ?? 0) + 1);
  for (const [id, name] of out) if ((seen.get(name) ?? 0) > 1) out.delete(id);
  return out;
}

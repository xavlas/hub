// The realising element named in an explanation's sentences (DECISIONS 25.10, FRONTEND-ROUND4-BRIEF decision 6a): a
// view whose explanation is realized or realized_unverified names its realiser by its label and its graph's readable
// name, as the queue's texts name a graph, never by its key. The key stays in explanation.realized_by for clients.
// One bounded read per page: the realisers by id (realized_by is "<graph>::<natural key>", the node id is derived from
// it), their graphs, then the anchors' names (graphNamesOf). A realiser that cannot be read keeps its key.
import type { ElementView, ExplanationCase } from "../contract/index.ts";
import { nodeId } from "../core/index.ts";
import { fetchGraphs, props, query, type ReadContext } from "./db.ts";
import { localizeExplanation, realizerPhrase } from "./explanation-messages.ts";
import { graphNamesOf } from "./graph-names.ts";
import { DEFAULT_LANGUAGE, quoted } from "./pending-messages.ts";
import { str } from "./views.ts";

const REALIZED: ReadonlySet<ExplanationCase> = new Set<ExplanationCase>(["realized", "realized_unverified"]);

/** The graph and the natural key of a realized_by value, split on its first "::" (a key may hold "::"). */
function realizerRef(by: string): { graph: string; key: string } | null {
  const at = by.indexOf("::");
  return at <= 0 ? null : { graph: by.slice(0, at), key: by.slice(at + 2) };
}

/** Renders again, in place, the explanation of every view of a page that a realisation lifts, its realiser named. */
export async function nameRealizers<V extends ElementView>(ctx: ReadContext, views: readonly V[]): Promise<V[]> {
  const lifted = views.filter(
    (v) => v.explanation.case !== undefined && REALIZED.has(v.explanation.case) && v.explanation.realized_by,
  );
  if (lifted.length === 0) return [...views];
  const refs = new Map<string, { graph: string; key: string; id: string }>();
  for (const v of lifted) {
    const by = v.explanation.realized_by as string;
    const ref = realizerRef(by);
    if (ref && !refs.has(by)) refs.set(by, { ...ref, id: nodeId(ref.graph, ref.key) });
  }
  const labels = new Map<string, string>();
  if (refs.size > 0) {
    const rows = await query(
      ctx,
      "MATCH (n:Node) USING INDEX SEEK n:Node(id) WHERE n.id IN $ids RETURN properties(n) AS n",
      { ids: [...new Set([...refs.values()].map((r) => r.id))] },
    );
    for (const row of rows) {
      const p = props(row, "n");
      const label = str(p, "label") ?? str(p, "natural_key");
      if (label) labels.set(String(p.id), label);
    }
  }
  const graphs = await fetchGraphs(ctx, [...new Set([...refs.values()].map((r) => r.graph))]);
  const names = await graphNamesOf(ctx, [...graphs.values()]);
  const language = ctx.language ?? DEFAULT_LANGUAGE;
  for (const v of lifted) {
    const ref = refs.get(v.explanation.realized_by as string);
    const label = ref ? labels.get(ref.id) : undefined;
    if (!ref || label === undefined) continue;
    const graph = names.get(ref.graph) ?? quoted(language, ref.graph);
    v.explanation = localizeExplanation(v.explanation, language, realizerPhrase(language, label, graph));
  }
  return [...views];
}

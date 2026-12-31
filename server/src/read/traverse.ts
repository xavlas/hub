// traverse (section 6.4): breadth-first search in TypeScript, one indexed query per hop with a per-hop LIMIT.
// Never a variable-length pattern: [:DEPENDS_ON*1..4] over 350k links can blow up.
// Two budgets: limit counts the nodes reached (what the caller asked for), LIMITS.traverseLinks the link rows read
// over all hops, so a hub node with thousands of links to nodes already seen cannot make a hop unbounded.
import type { ElementView, ToolInputs, ToolOutputs } from "../contract/index.ts";
import { LIMITS } from "../contract/index.ts";
import { KanopaiError } from "../core/index.ts";
import type { StoredElement } from "../store/index.ts";
import { directionValue, pageLimit, relationClasses, relTypes, stringList } from "./bounds.ts";
import { ANCHORS, applyingGraphs, cypherInt, fetchElementByRef, props, query, type ReadContext } from "./db.ts";
import { nameRealizers } from "./realizers.ts";
import { storedLink, storedNode, str, toElementView } from "./views.ts";

/** One hop from every id of $frontier, at most $budget rows; also used by the score of list_pending_decisions. */
export function hopQuery(rel: string, dir: "in" | "out" | "both"): string {
  const pattern =
    dir === "out"
      ? `(a:Node {id: fid})-[r:${rel}]->(b)`
      : dir === "in"
        ? `(a:Node {id: fid})<-[r:${rel}]-(b)`
        : `(a:Node {id: fid})-[r:${rel}]-(b)`;
  return [
    "UNWIND $frontier AS fid",
    `MATCH ${pattern} USING INDEX SEEK a:Node(id)`,
    "WHERE r.retired = false AND ($include IS NULL OR r.link_type IN $include)",
    "  AND ($exclude IS NULL OR NOT r.link_type IN $exclude)",
    "RETURN a.id AS from_id, properties(r) AS link, type(r) AS rel, startNode(r).id AS source_id,",
    "       endNode(r).id AS target_id, properties(b) AS other",
    "LIMIT $budget",
  ].join("\n");
}

export async function traverse(ctx: ReadContext, i: ToolInputs["traverse"]): Promise<ToolOutputs["traverse"]> {
  const classes = relationClasses(i.classes, true) ?? [];
  const dir = directionValue(i.direction);
  if (typeof i.depth !== "number" || !Number.isInteger(i.depth) || i.depth < 1) {
    throw new KanopaiError("INVALID_ARGUMENT", `depth must be an integer between 1 and ${LIMITS.traverseDepth}`);
  }
  if (i.depth > LIMITS.traverseDepth) {
    throw new KanopaiError(
      "LIMIT_EXCEEDED",
      `depth ${i.depth} exceeds the maximum ${LIMITS.traverseDepth}`,
      undefined,
      {
        depth: i.depth,
        max: LIMITS.traverseDepth,
      },
    );
  }
  const limit = pageLimit(i.limit, LIMITS.traverseNodes, LIMITS.traverseNodesDefault);
  const requestedGraphs = stringList(i.graphs, "graphs", LIMITS.traverseGraphs);
  if (i.link_types !== undefined && i.include_link_types !== undefined) {
    throw new KanopaiError(
      "INVALID_ARGUMENT",
      "give include_link_types or link_types, not both",
      "link_types is the former name of include_link_types.",
    );
  }
  const include = stringList(i.include_link_types ?? i.link_types, "include_link_types");
  const exclude = stringList(i.exclude_link_types, "exclude_link_types");

  const start = await fetchElementByRef(ctx, i.start);
  if (start.element.kind !== "node") {
    throw new KanopaiError(
      "INVALID_ARGUMENT",
      "traverse starts from a node",
      "Start from one of the link's endpoints; get_element shows them.",
    );
  }
  const startGraph = str(start.element.props, "graph_id") ?? "";
  const graphs = new Set(requestedGraphs ?? [startGraph, ANCHORS]);

  const seenNodes = new Map<string, StoredElement>([[start.element.id, start.element]]);
  const nodes: ElementView[] = [];
  const links: ElementView[] = [];
  const seenLinks = new Set<string>();
  const outsideLinks = new Set<string>();
  const frontierCounts = new Map<string, number>();
  const hops: ToolOutputs["traverse"]["hops"] = [];
  let truncated = false;
  let nodeBudget = limit;
  let rowBudget: number = LIMITS.traverseLinks;
  let frontier = [start.element.id];
  const cypher = hopQuery(relTypes(classes), dir);

  for (let hop = 1; hop <= i.depth && frontier.length > 0 && !truncated; hop++) {
    const rows = await query(ctx, cypher, {
      frontier,
      include,
      exclude,
      budget: cypherInt(rowBudget + 1),
    });
    // More rows than the remaining budget: the hop was cut by its LIMIT, so frontier counts are lower bounds.
    const read = rows.slice(0, rowBudget);
    if (rows.length > read.length) truncated = true;
    rowBudget -= read.length;
    const counts = { hop, nodes: 0, links: 0, frontier_links: 0 };
    hops.push(counts);
    const next: string[] = [];
    for (const row of read) {
      const linkProps = props(row, "link");
      const linkId = String(linkProps.id);
      if (seenLinks.has(linkId) || outsideLinks.has(linkId)) continue;
      const otherProps = props(row, "other");
      const linkGraph = str(linkProps, "graph_id") ?? "";
      const otherGraph = str(otherProps, "graph_id") ?? "";
      if (!graphs.has(linkGraph) || !graphs.has(otherGraph)) {
        const outside = graphs.has(linkGraph) ? otherGraph : linkGraph;
        outsideLinks.add(linkId);
        frontierCounts.set(outside, (frontierCounts.get(outside) ?? 0) + 1);
        counts.frontier_links++;
        continue;
      }
      const otherId = String(otherProps.id);
      const isNew = !seenNodes.has(otherId);
      if (isNew && nodeBudget === 0) {
        truncated = true;
        break;
      }
      const other = seenNodes.get(otherId) ?? storedNode(otherProps);
      if (isNew) {
        nodeBudget--;
        counts.nodes++;
        seenNodes.set(otherId, other);
        nodes.push(toElementView(other, ctx.catalog, undefined, ctx.language));
        // A retired far end is the end of an orphaned link: returned, never expanded.
        if (otherProps.retired !== true) next.push(otherId);
      }
      const sourceId = String(row.source_id);
      const targetId = String(row.target_id);
      const link = storedLink(linkProps, String(row.rel), sourceId, targetId);
      seenLinks.add(linkId);
      counts.links++;
      links.push(
        toElementView(
          link,
          ctx.catalog,
          { source: seenNodes.get(sourceId), target: seenNodes.get(targetId) },
          ctx.language,
        ),
      );
    }
    frontier = next;
  }

  const touched = [startGraph, ...nodes.map((n) => n.graph_id), ...links.map((l) => l.graph_id)];
  const [startView, ...nodeViews] = await nameRealizers(ctx, [
    toElementView(start.element, ctx.catalog, undefined, ctx.language),
    ...nodes,
  ]);
  return {
    start: startView as ElementView,
    nodes: nodeViews,
    links,
    frontier: [...frontierCounts.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([graph_id, count]) => ({ graph_id, links: count })),
    hops,
    truncated,
    applying_graphs: await applyingGraphs(ctx, touched),
  };
}

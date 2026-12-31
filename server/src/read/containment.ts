// A platform application contains sub-applications (anchors@1.1.0, link application_contains, one level). The reads that
// take an application anchor aggregate over it: the anchors whose graphs they read are the platform and the
// applications it contains. One indexed hop from the anchor node, never a variable-length pattern.
import { LIMITS, REL_TYPE } from "../contract/index.ts";
import { anchorNodeId } from "../core/index.ts";
import { cypherInt, props, query, type ReadContext } from "./db.ts";
import { hopQuery } from "./traverse.ts";
import { str } from "./views.ts";

export const CONTAINMENT_LINK = "application_contains";
export const CONTAINED_MAX = 200;

/**
 * The ids of the applications that an application anchor contains (sorted, at most CONTAINED_MAX; none for any other
 * anchor), and how many more it holds and leaves out. The hop reads up to LIMITS.traverseLinks rows so as to count them;
 * when that budget is hit, left_out is a lower bound (as the counts of a truncated traverse).
 */
export async function containedApplications(
  ctx: ReadContext,
  anchorId: string,
): Promise<{ ids: string[]; left_out: number }> {
  if (!anchorId.startsWith("application:")) return { ids: [], left_out: 0 };
  const rows = await query(ctx, hopQuery(REL_TYPE.contains, "out"), {
    frontier: [anchorNodeId(anchorId)],
    include: [CONTAINMENT_LINK],
    exclude: null,
    budget: cypherInt(LIMITS.traverseLinks),
  });
  const contained = new Set<string>();
  for (const row of rows) {
    const key = str(props(row, "other"), "natural_key");
    if (key?.startsWith("application:") && key !== anchorId) contained.add(key);
  }
  const sorted = [...contained].sort();
  return { ids: sorted.slice(0, CONTAINED_MAX), left_out: Math.max(0, sorted.length - CONTAINED_MAX) };
}

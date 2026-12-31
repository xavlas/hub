// The bounded limits of the contract, applied before a call: a page size or a depth above the operation's maximum is
// lowered to it, so a screen never earns a LIMIT_EXCEEDED for asking too much at once.
import { LIMITS, type ToolName } from "@kanopai/server/contract";

const PAGE_MAX: Partial<Record<ToolName, number>> = {
  list_graphs: LIMITS.graphsPageMax,
  find_anchors: LIMITS.graphsPageMax, // find_anchors pages like list_graphs (server/src/mcp/schemas.ts), not like elements
  anchor_neighbourhood: LIMITS.pageMax,
  find_elements: LIMITS.pageMax,
  get_evidence: LIMITS.evidencePageMax,
  get_history: LIMITS.historyPageMax,
  list_gaps: LIMITS.pageMax,
  list_pending_decisions: LIMITS.pendingPageMax,
  run_view: LIMITS.viewRows,
  search_existing: LIMITS.pageMax,
  list_submissions: LIMITS.submissionsPageMax,
  get_submission_diff: LIMITS.diffSectionPageMax,
  list_notifications: LIMITS.notificationsPageMax,
  traverse: LIMITS.traverseNodes,
};

export function bounded(name: ToolName, args: object): Record<string, unknown> {
  const out: Record<string, unknown> = { ...args };
  const max = PAGE_MAX[name];
  if (max !== undefined && typeof out.limit === "number") out.limit = Math.max(1, Math.min(out.limit, max));
  if (name === "traverse" && typeof out.depth === "number") {
    out.depth = Math.max(1, Math.min(out.depth, LIMITS.traverseDepth));
  }
  return out;
}

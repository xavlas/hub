// The bpmn presentation: the view returns the process ids to draw (column process_id, else the first column), one per
// row. A process is drawn from its graph: the graph_id of the process node the row holds, else the graph parameter
// the view was run with.
import type { Status, ViewCell, ViewParameter } from "@kanopai/server/contract";
import { refsOf } from "./cells.ts";

export interface ProcessEntry {
  /** The process id, what the viewer and the full process view take. */
  id: string;
  label: string;
  status: Status | null;
  /** Null when neither the row nor the parameters name the process graph. */
  graphId: string | null;
}

/** The value the view's first graph parameter was run with. */
export function graphParameter(
  parameters: readonly ViewParameter[],
  given: Readonly<Record<string, unknown>>,
): string | null {
  const p = parameters.find((x) => x.type === "graph");
  const v = p === undefined ? undefined : given[p.name];
  return typeof v === "string" && v !== "" ? v : null;
}

export function processesOf(
  columns: readonly string[],
  rows: readonly ViewCell[][],
  processIds: readonly string[],
  fallbackGraph: string | null,
): ProcessEntry[] {
  const at = columns.includes("process_id") ? columns.indexOf("process_id") : 0;
  const labelAt = columns.indexOf("label");
  return processIds.map((id) => {
    const row = rows.find((r) => r[at] === id) ?? [];
    const nodes = row.flatMap(refsOf).filter((r) => r.kind === "node");
    const node = nodes.find((r) => r.type === "process") ?? nodes[0];
    const label = labelAt >= 0 ? row[labelAt] : null;
    return {
      id,
      label: typeof label === "string" && label !== "" ? label : (node?.label ?? id),
      status: node?.status ?? null,
      graphId: node?.graph_id ?? fallbackGraph,
    };
  });
}

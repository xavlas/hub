// The process model the layout and the export read: one process of a process graph (catalog/process/1.0.0.yaml),
// grouped from the nodes and links of the graph. One graph per application holds every process of it; each element
// carries the id of its process in its process attribute.
//
// The element type is structural: an ElementView of the MCP contract fits it, and so does any object with the same
// fields, so this package depends on nothing and runs in Node and in the browser alike.

export type AttrValue = string | number | boolean | string[] | number[];

export interface BpmnEndpoint {
  id: string;
  natural_key: string;
}

export interface BpmnElement {
  id: string;
  type: string;
  natural_key: string;
  label: string;
  attributes: Record<string, AttrValue>;
  /** Links only. */
  source?: BpmnEndpoint;
  target?: BpmnEndpoint;
}

export interface ProcessModel<E extends BpmnElement = BpmnElement> {
  id: string;
  node: E;
  /** In diagram order: the order attribute, then the natural key. */
  lanes: E[];
  /** Lane id of each flow node (task, event, gateway). */
  laneOf: Map<string, string>;
  flowNodes: E[];
  dataObjects: E[];
  /** Sequence flows whose two endpoints are flow nodes of this process. */
  sequenceFlows: E[];
  messageFlows: E[];
  /** uses_data from a task of this process to a data object of this process. */
  dataAssociations: E[];
}

const FLOW_NODE_TYPES = new Set(["task", "event", "gateway"]);

const processOf = (e: BpmnElement): string | null => {
  const p = e.attributes.process;
  return typeof p === "string" ? p : null;
};

const byOrderThenKey = (a: BpmnElement, b: BpmnElement): number => {
  const oa = typeof a.attributes.order === "number" ? a.attributes.order : Number.MAX_SAFE_INTEGER;
  const ob = typeof b.attributes.order === "number" ? b.attributes.order : Number.MAX_SAFE_INTEGER;
  return oa - ob || (a.natural_key < b.natural_key ? -1 : a.natural_key > b.natural_key ? 1 : 0);
};

/** The processes of a graph's nodes and links, in order then natural key order. */
export function processesOf<E extends BpmnElement>(graph: {
  nodes: readonly E[];
  links: readonly E[];
}): ProcessModel<E>[] {
  const out: ProcessModel<E>[] = [];
  for (const node of graph.nodes.filter((n) => n.type === "process").sort(byOrderThenKey)) {
    const id = processOf(node) ?? node.natural_key.replace(/^process:/, "");
    const mine = graph.nodes.filter((n) => n.type !== "process" && processOf(n) === id);
    const ids = new Set(mine.map((n) => n.id));
    const flowNodes = mine.filter((n) => FLOW_NODE_TYPES.has(n.type)).sort(byOrderThenKey);
    const flowIds = new Set(flowNodes.map((n) => n.id));
    const dataObjects = mine.filter((n) => n.type === "data_object").sort(byOrderThenKey);
    const dataIds = new Set(dataObjects.map((n) => n.id));
    const lanes = mine.filter((n) => n.type === "lane").sort(byOrderThenKey);
    const laneIds = new Set(lanes.map((n) => n.id));
    const laneOf = new Map<string, string>();
    const src = (l: E) => l.source?.id ?? "";
    const tgt = (l: E) => l.target?.id ?? "";
    for (const l of graph.links) {
      if (l.type === "lane_member" && laneIds.has(src(l)) && flowIds.has(tgt(l)) && !laneOf.has(tgt(l)))
        laneOf.set(tgt(l), src(l));
    }
    out.push({
      id,
      node,
      lanes,
      laneOf,
      flowNodes,
      dataObjects,
      sequenceFlows: graph.links.filter(
        (l) => l.type === "sequence_flow" && flowIds.has(src(l)) && flowIds.has(tgt(l)),
      ),
      messageFlows: graph.links.filter((l) => l.type === "message_flow" && ids.has(src(l)) && ids.has(tgt(l))),
      dataAssociations: graph.links.filter((l) => l.type === "uses_data" && flowIds.has(src(l)) && dataIds.has(tgt(l))),
    });
  }
  return out;
}

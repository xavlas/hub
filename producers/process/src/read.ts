// Reads a process graph through the MCP read operations (get_graph, find_elements, get_evidence) and groups it by
// process: one graph per application holds every process of it (catalog/process/1.0.0.yaml), each element carries
// the id of its process in its process attribute. The grouping itself is the one of @kanopai/bpmn.

import { type ProcessModel as BpmnProcessModel, processesOf as groupProcesses } from "@kanopai/bpmn";
import type { McpCallClient } from "@kanopai/producer-functional";
import type { ElementView, EvidenceView, RelationClass, ToolOutputs } from "@kanopai/server/contract";
import { LIMITS, RELATION_CLASSES } from "@kanopai/server/contract";

export interface EvidenceOf {
  supports: EvidenceView[];
  contradicts: EvidenceView[];
  overruled: EvidenceView[];
}

export interface GraphRead {
  graphId: string;
  graphVersion: number;
  ontology: string;
  nodes: ElementView[];
  links: ElementView[];
  /** Evidence by element id, for every node and link of the graph. */
  evidence: Map<string, EvidenceOf>;
}

/** One process of the graph, with the elements as the hub returns them. */
export type ProcessModel = BpmnProcessModel<ElementView>;

const EVIDENCE_CONCURRENCY = 8;

async function everyElement(
  client: McpCallClient,
  graphId: string,
  kind: "node" | "link",
  relationClass?: RelationClass,
): Promise<ElementView[]> {
  const out: ElementView[] = [];
  let cursor: string | null = null;
  do {
    // find_elements on links needs a type or a class: links are read one relation class at a time.
    const page: ToolOutputs["find_elements"] = await client.call("find_elements", {
      graph_id: graphId,
      kind,
      ...(relationClass === undefined ? {} : { class: relationClass }),
      limit: LIMITS.pageMax,
      ...(cursor === null ? {} : { cursor }),
    });
    out.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor !== null);
  return out;
}

async function evidenceOf(client: McpCallClient, id: string): Promise<EvidenceOf> {
  const e: EvidenceOf = { supports: [], contradicts: [], overruled: [] };
  let cursor: string | null = null;
  do {
    const page: ToolOutputs["get_evidence"] = await client.call("get_evidence", {
      ref: { id },
      limit: LIMITS.evidencePageMax,
      ...(cursor === null ? {} : { cursor }),
    });
    e.supports.push(...page.supports);
    e.contradicts.push(...page.contradicts);
    e.overruled.push(...page.overruled);
    cursor = page.next_cursor;
  } while (cursor !== null);
  return e;
}

export async function readGraph(client: McpCallClient, graphId: string): Promise<GraphRead> {
  const graph = await client.call("get_graph", { graph_id: graphId });
  if (graph.ontology !== "process")
    throw new Error(`${graphId} is a graph of ontology ${graph.ontology}, not a process graph`);
  const nodes = await everyElement(client, graphId, "node");
  const links = (await Promise.all(RELATION_CLASSES.map((cls) => everyElement(client, graphId, "link", cls)))).flat();
  const evidence = new Map<string, EvidenceOf>();
  const queue = [...nodes, ...links].map((e) => e.id);
  const worker = async () => {
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) evidence.set(id, await evidenceOf(client, id));
  };
  await Promise.all(Array.from({ length: EVIDENCE_CONCURRENCY }, worker));
  return {
    graphId,
    graphVersion: graph.version,
    ontology: `${graph.ontology}@${graph.ontology_version}`,
    nodes,
    links,
    evidence,
  };
}

/** The processes of the graph, in natural key order. */
export function processesOf(read: GraphRead): ProcessModel[] {
  return groupProcesses(read);
}

// The diagram of one process, built in the browser: the process graph read through find_elements (the nodes, then
// the links one relation class at a time, as producers/process/src/read.ts reads it), grouped by processesOf and
// written as BPMN 2.0 with its DI by toBpmn of @kanopai/bpmn. Then what the viewer paints: the status marker of each
// task, gateway and event, the badge of a contradiction, and the counts of the page header.
import {
  type Box,
  type BpmnExport,
  diagramBounds,
  NO_LANE,
  type ProcessModel,
  processesOf,
  toBpmn,
} from "@kanopai/bpmn";
import {
  type ElementView,
  LIMITS,
  RELATION_CLASSES,
  type RelationClass,
  type ToolOutputs,
} from "@kanopai/server/contract";
import { call } from "../../mcp/client.ts";
import { isEmpty, type Realisation, realisationOf, summaryOf } from "../realisation.ts";
import { type DisplayStatus, displayStatus } from "../StatusChip.tsx";
import { initialViewbox, type Size, type Viewbox } from "./viewbox.ts";

export interface ProcessGraph {
  nodes: ElementView[];
  links: ElementView[];
}

export interface Diagram {
  graphId: string;
  model: ProcessModel<ElementView>;
  bpmn: BpmnExport;
  /** KanopAI element id of each BPMN id the diagram draws. */
  elementOf: Map<string, string>;
  /** Every element of the process graph by id (the process, its lanes, flow nodes, data objects and links). */
  elements: Map<string, ElementView>;
}

/** The exporter written in the XML. */
export const EXPORTER = { name: "kanopai-frontend", version: "0.1.0" };

/** The statuses the diagram paints, in the order of the legend and the filters. */
export const DIAGRAM_STATUSES = [
  "confirmed",
  "asserted",
  "hypothesis",
  "to_confirm",
  "contradiction",
  "gap",
  "refuted",
] as const satisfies readonly DisplayStatus[];

async function every(
  graphId: string,
  kind: "node" | "link",
  relationClass: RelationClass | undefined,
  signal: AbortSignal | undefined,
): Promise<ElementView[]> {
  const out: ElementView[] = [];
  let cursor: string | null = null;
  do {
    const page: ToolOutputs["find_elements"] = await call(
      "find_elements",
      {
        graph_id: graphId,
        kind,
        ...(relationClass === undefined ? {} : { class: relationClass }),
        limit: LIMITS.pageMax,
        ...(cursor === null ? {} : { cursor }),
      },
      signal === undefined ? {} : { signal },
    );
    out.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor !== null);
  return out;
}

/** Every node, then every link one relation class at a time (find_elements on links needs a type or a class). */
export async function readProcessGraph(graphId: string, signal?: AbortSignal): Promise<ProcessGraph> {
  const nodes = await every(graphId, "node", undefined, signal);
  const links = (await Promise.all(RELATION_CLASSES.map((c) => every(graphId, "link", c, signal)))).flat();
  return { nodes, links };
}

/** The process of the graph whose id (process attribute), natural key or element id is `processId`; null if none. */
export function buildDiagram(graph: ProcessGraph, graphId: string, processId: string): Diagram | null {
  const model = processesOf(graph).find(
    (p) => p.id === processId || p.node.natural_key === processId || p.node.id === processId,
  );
  if (model === undefined) return null;
  const bpmn = toBpmn(model, graphId, EXPORTER);
  const elementOf = new Map<string, string>();
  for (const [elementId, bpmnId] of bpmn.bpmnIds) if (elementId !== NO_LANE) elementOf.set(bpmnId, elementId);
  const elements = new Map([...graph.nodes, ...graph.links].map((e) => [e.id, e]));
  return { graphId, model, bpmn, elementOf, elements };
}

export function markerClass(status: DisplayStatus): string {
  return `kp-st-${status}`;
}

export interface StatusMarker {
  elementId: string;
  bpmnId: string;
  /** The node type: task, gateway or event. */
  type: string;
  status: DisplayStatus;
  /** A contradiction carries a badge on top of its colour. */
  badge: boolean;
}

/** One marker per task, gateway and event the diagram draws, from its status and level. */
export function markersOf(d: Diagram): StatusMarker[] {
  const out: StatusMarker[] = [];
  for (const n of d.model.flowNodes) {
    const bpmnId = d.bpmn.bpmnIds.get(n.id);
    if (bpmnId === undefined) continue;
    const status = displayStatus(n);
    out.push({ elementId: n.id, bpmnId, type: n.type, status, badge: status === "contradiction" });
  }
  return out;
}

export interface RealisationMarker {
  elementId: string;
  bpmnId: string;
  realisation: Realisation;
  /** « 2 écrans · 1 service · 9 tables » */
  summary: string;
  /** Every realising link is a hypothesis: the hub says the realisation is to verify. */
  unverified: boolean;
}

/**
 * What realises each flow node, from the links of the process graph that readProcessGraph already loaded (the cross-graph
 * ones included): one marker per node that has at least one realiser or one table.
 */
export function realisationsOf(d: Diagram): RealisationMarker[] {
  const links = [...d.elements.values()].filter((e) => e.kind === "link");
  const out: RealisationMarker[] = [];
  for (const n of d.model.flowNodes) {
    const bpmnId = d.bpmn.bpmnIds.get(n.id);
    if (bpmnId === undefined) continue;
    const realisation = realisationOf(links, n.id);
    if (isEmpty(realisation)) continue;
    out.push({
      elementId: n.id,
      bpmnId,
      realisation,
      summary: summaryOf(realisation),
      unverified: n.explanation.level_basis === "realized_unverified",
    });
  }
  return out;
}

/** The box of the process's first start event (the leftmost when there are several); null when it has none. */
export function startBoxOf(d: Diagram): Box | null {
  const boxes = d.model.flowNodes
    .filter((n) => n.type === "event" && n.attributes.kind === "start")
    .flatMap((n) => d.bpmn.layout.shapes.get(n.id) ?? []);
  return boxes.length === 0 ? null : boxes.reduce((a, b) => (b.x < a.x ? b : a));
}

/** The viewbox the process opens with in a canvas of size `outer`: on its start event, at a zoom where a task reads. */
export function openingOf(d: Diagram, outer: Size): Viewbox {
  return initialViewbox({ bounds: diagramBounds(d.bpmn.layout), start: startBoxOf(d), outer });
}

/** BPMN ids of the data objects; the viewer adds their data associations, which carry no KanopAI id. */
export function dataObjectIds(d: Diagram): string[] {
  return d.model.dataObjects.flatMap((o) => d.bpmn.bpmnIds.get(o.id) ?? []);
}

/** Downloads the built XML as <name>.bpmn. */
export function downloadBpmn(xml: string, name: string): void {
  const url = URL.createObjectURL(new Blob([xml], { type: "application/xml" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name.replace(/[^A-Za-z0-9_.-]/g, "_")}.bpmn`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

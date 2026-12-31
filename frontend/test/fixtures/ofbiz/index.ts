// Payloads recorded from the demo hub (Apache OFBiz, v0.19, principal agent) through demo/ofbiz/load/mcp.ts, one file
// per call, as the hub answered. OFBiz is public code; the recording holds no key and no URL with one. See README.md
// for the calls.
import { readFileSync } from "node:fs";
import type { ElementView, GraphView, ToolOutputs } from "@kanopai/server/contract";

// the file name stays a variable: Vite would turn a literal new URL("x", import.meta.url) into an asset address
const read = <T>(file: string): T => JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8")) as T;

export const PLATFORM = "application:ofbiz";
export const ORDER = "application:ofbiz-order";
/** The task « Store the order » of process/ofbiz-order, the element whose links crossed no graph. */
export const STORE_ORDER_ID = "n-f4914a2d48c2696f26f8829f";

export const anchors = read<ToolOutputs["find_anchors"]>("anchors.json");
export const containment = read<ToolOutputs["find_elements"]>("containment.json");
/** list_graphs by application anchor. */
export const graphsByApplication = read<Record<string, ToolOutputs["list_graphs"]>>("graphs.json");
export const storeOrder = read<ElementView>("task-element.json");
export const storeOrderEvidence = read<ToolOutputs["get_evidence"]>("task-evidence.json");
/** The gateway « Shipment packed » of process/ofbiz-order: a hypothesis whose evidence was declared document and counted inference. */
export const GATEWAY_ID = "n-d305f035da220a9826eb2aac";
export const gateway = read<ElementView>("gateway-element.json");
export const gatewayEvidence = read<ToolOutputs["get_evidence"]>("gateway-evidence.json");
/** list_submissions on process/ofbiz-order: the one applied submission that loaded the process, no review pending. */
export const submissionsOrder = read<ToolOutputs["list_submissions"]>("submissions-ofbiz-order.json");
/** get_submission of that submission: its summary and its structural diff (36 nodes, 246 links created, 259 hypotheses introduced). */
export const submissionOrder = read<ToolOutputs["get_submission"]>("submission-ofbiz-order.json");
/** get_submission_diff of that submission, section status_transitions (an applied clean submission: an empty page). */
export const submissionDiffStatusTransitions = read<ToolOutputs["get_submission_diff"]>(
  "submission-diff-status-transitions.json",
);
/** traverse from the task, depth 1, every class, both directions, without `graphs`: the kernel's default scope. */
export const traverseDefault = read<ToolOutputs["traverse"]>("traverse-task-default.json");
/** The same with the graphs of the process, its sibling graphs and the platform's: STORE_ORDER_GRAPHS. */
export const traverseScoped = read<ToolOutputs["traverse"]>("traverse-task-scoped.json");
export const STORE_ORDER_GRAPHS = [
  "process/ofbiz-order",
  "anchors",
  "transaction_engine/ofbiz-order",
  "web_ui/ofbiz-order",
  "technical/ofbiz",
  "database/ofbiz",
  "data_access/ofbiz",
];
export const searchByApplication: Record<string, ToolOutputs["search_existing"]> = {
  [PLATFORM]: read("search-ofbiz.json"),
  [ORDER]: read("search-ofbiz-order.json"),
};

/** run_view view:system_map on the platform: 69 rows, 11 applications and 58 edges (parameters {application}). */
export const systemMap = read<ToolOutputs["run_view"]>("system-map.json");
/** get_catalog of the hub cut to the six ontologies the graphs use, their descriptions emptied. */
export const catalog = read<ToolOutputs["get_catalog"]>("catalog.json");
export const graphProcess = read<ToolOutputs["get_graph"]>("graph-process.json");
export const graphTechnical = read<ToolOutputs["get_graph"]>("graph-technical.json");
/** find_elements {graph_id: "process/ofbiz-order", kind: "node", type: "process"}: the one process of the graph. */
export const processes = read<ToolOutputs["find_elements"]>("processes.json");
/** find_elements {graph_id: "technical/ofbiz", kind: "node", limit: 50}: the first page, 22 of its 50 elements gaps. */
export const technicalElements = read<ToolOutputs["find_elements"]>("technical-elements.json");
export const PROCESS_GRAPH = "process/ofbiz-order";
/** readProcessGraph's reads of process/ofbiz-order: the nodes, then the links of the four relation classes that hold any. */
export const processNodes = read<ToolOutputs["find_elements"]>("process-order-nodes.json");
export const processLinks: Record<string, ToolOutputs["find_elements"]> = {
  contains: read("process-order-links-contains.json"),
  precedes: read("process-order-links-precedes.json"),
  depends_on: read("process-order-links-depends_on.json"),
  implements: read("process-order-links-implements.json"),
};
/** The process graph as readProcessGraph returns it. */
export const processGraph = {
  nodes: processNodes.items,
  links: Object.values(processLinks).flatMap((p) => p.items),
};
/** view:task_code_paths on process/ofbiz-order as the hub ran it (v0.19): the task, implemented_by, code, access, data. */
export const taskCodePaths = read<ToolOutputs["run_view"]>("view-task-code-paths-order.json");
/** view:application_layers as the hub ran it (v0.19), by application. */
export const layersByApplication: Record<string, ToolOutputs["run_view"]> = {
  [PLATFORM]: read("view-layers-ofbiz.json"),
  [ORDER]: read("view-layers-ofbiz-order.json"),
};
/**
 * The same two views as their revision (docs/DECISIONS.md 25.4) gives them: built from the hub's own links and the logic of
 * the revised Cypher, not run, since a revised view cannot run on the hub before a person approves it. See README.md.
 */
export const taskCodePathsRevised = read<ToolOutputs["run_view"]>("view-task-code-paths-order-revised.json");
export const layersRevisedByApplication: Record<string, ToolOutputs["run_view"]> = {
  [PLATFORM]: read("view-layers-ofbiz-revised.json"),
  [ORDER]: read("view-layers-ofbiz-order-revised.json"),
};
export const allGraphs = (): GraphView[] => Object.values(graphsByApplication).flatMap((g) => g.items);

// --- the Views screen (round 4, package 8): the hub's 16 views, the results of the ones that answer on OFBiz, the elements
// the pickers read. See the README, section « The views and their pickers ».
/** find_elements {graph_id: "views", kind: "node", type: "view"}: the 16 seed views as the hub declares them. */
export const views = read<ToolOutputs["find_elements"]>("views.json");
/** run_view view:component_map by application: the 200 most connected elements, with their links (rows and elements as the hub gave them). */
export const componentMapByApplication: Record<string, ToolOutputs["run_view"]> = {
  [PLATFORM]: read("view-component-map-ofbiz.json"),
  [ORDER]: read("view-component-map-ofbiz-order.json"),
};
/** run_view view:process_bpmn on process/ofbiz-order: the one process, « Order to cash ». */
export const processBpmn = read<ToolOutputs["run_view"]>("view-process-bpmn.json");
export const tablesWithoutDdlByApplication: Record<string, ToolOutputs["run_view"]> = {
  [PLATFORM]: read("view-tables-without-ddl-ofbiz.json"),
  [ORDER]: read("view-tables-without-ddl-ofbiz-order.json"),
};
/** The first 30 rows of the platform's run (200 asked, 200 answered); the whole run on Order. */
export const unreadMaterialByApplication: Record<string, ToolOutputs["run_view"]> = {
  [PLATFORM]: read("view-unread-material-ofbiz.json"),
  [ORDER]: read("view-unread-material-ofbiz-order.json"),
};
/** The rule the runs below were made for: the task « Store the order », picked in the search. */
export const RULE_KEY = "task:order-to-cash/store-order";
/** run_view view:rule_perimeter and view:rule_map on Order for that rule. */
export const rulePerimeterOrder = read<ToolOutputs["run_view"]>("view-rule-perimeter-order.json");
export const ruleMapOrder = read<ToolOutputs["run_view"]>("view-rule-map-order.json");
/** run_view view:datum_whereabouts on the platform for the datum « OrderHeader » (40 rows of the first page). */
export const datumOrderHeader = read<ToolOutputs["run_view"]>("view-datum-ofbiz.json");
/** run_view view:perimeter_resources on Order for « applications/order/widget/ordermgr/ » (40 rows of the first page). */
export const resourcesOrder = read<ToolOutputs["run_view"]>("view-resources-order.json");
/**
 * What the pickers read, by « graph|type »: one page of find_elements of that type (checks of Order's services, tables, views
 * and columns of the database, files of the code graph, templates of Order's screens). The fake filters the page by
 * `label_contains` and `file_path_prefix` as the hub does over the whole graph.
 */
export const pickerElements = read<Record<string, ToolOutputs["find_elements"]>>("picker-elements.json");

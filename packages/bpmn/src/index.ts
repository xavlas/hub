// BPMN 2.0 of a KanopAI process graph, as pure functions: process model in, XML with DI out. No Node-only API, so
// the producer (Node, type stripping) and the frontend (Vite, in the browser) share it.
export { type Box, boxOf, centreOf, diagramBounds, type Layout, layout, NO_LANE, ranks } from "./layout.ts";
export { type AttrValue, type BpmnElement, type BpmnEndpoint, type ProcessModel, processesOf } from "./model.ts";
export { BPMN_NS, type BpmnExport, escapeXml, toBpmn } from "./xml.ts";

// The diagram the viewer draws, without bpmn-js: the read of the process graph through find_elements (nodes, then
// one call per relation class), the process found by id, natural key or element id, the XML, the status markers of
// the tasks, gateways and events, and the counts of the page header.
import { RELATION_CLASSES } from "@kanopai/server/contract";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildDiagram,
  type Diagram,
  dataObjectIds,
  markerClass,
  markersOf,
  readProcessGraph,
} from "../../src/components/bpmn/diagram.ts";
import { type FakeMcp, startFakeMcp } from "../fake-mcp.ts";
import { settlementNotice } from "../fixtures/process-view.ts";
import * as toy from "../fixtures/toyapp.ts";
import { connectTo } from "../render.tsx";

let hub: FakeMcp | undefined;
afterEach(async () => {
  await hub?.close();
  hub = undefined;
});

const toyDiagram = (): Diagram => {
  const d = buildDiagram({ nodes: toy.nodes, links: toy.links }, toy.PROCESS_GRAPH, toy.P);
  if (d === null) throw new Error("no toy process");
  return d;
};

describe("process diagram", () => {
  it("reads the nodes, then the links one relation class at a time, following the cursors", async () => {
    hub = await startFakeMcp({ pageSize: 7 });
    connectTo(hub);
    const graph = await readProcessGraph(toy.PROCESS_GRAPH);
    const processNodes = toy.nodes.filter((n) => n.graph_id === toy.PROCESS_GRAPH);
    const processLinks = toy.links.filter((l) => l.graph_id === toy.PROCESS_GRAPH);
    expect(graph.nodes.map((n) => n.id).sort()).toEqual(processNodes.map((n) => n.id).sort());
    expect(graph.links.map((l) => l.id).sort()).toEqual(processLinks.map((l) => l.id).sort());
    const reads = hub.calls.filter((c) => c.tool === "find_elements");
    expect(reads.every((c) => c.args.graph_id === toy.PROCESS_GRAPH)).toBe(true);
    const nodePages = reads.filter((c) => c.args.kind === "node");
    expect(nodePages.length).toBe(Math.ceil(processNodes.length / 7));
    expect(nodePages.slice(1).every((c) => typeof c.args.cursor === "string")).toBe(true);
    const classes = new Set(reads.filter((c) => c.args.kind === "link").map((c) => c.args.class));
    expect(classes).toEqual(new Set(RELATION_CLASSES));
  });

  it("finds the process by its id, its natural key or its node id, and nothing else", () => {
    const graph = { nodes: toy.nodes, links: toy.links };
    expect(buildDiagram(graph, toy.PROCESS_GRAPH, toy.P)?.model.id).toBe(toy.P);
    expect(buildDiagram(graph, toy.PROCESS_GRAPH, `process:${toy.P}`)?.model.id).toBe(toy.P);
    expect(buildDiagram(graph, toy.PROCESS_GRAPH, toy.processNode.id)?.model.id).toBe(toy.P);
    expect(buildDiagram(graph, toy.PROCESS_GRAPH, "no-such-process")).toBeNull();
  });

  it("writes the BPMN 2.0 XML of the process with the frontend as exporter", () => {
    const d = toyDiagram();
    expect(d.bpmn.xml).toContain('exporter="kanopai-frontend"');
    expect(d.bpmn.xml).toContain(`targetNamespace="urn:kanopai:${toy.PROCESS_GRAPH}"`);
    expect(d.bpmn.xml).toContain('name="Book the settlement"');
    expect(d.bpmn.xml).toContain('<bpmn:exclusiveGateway id="gateway_order-valid"');
    expect(d.bpmn.xml).toContain("<bpmn:dataObjectReference");
    expect(d.bpmn.xml).toContain("<bpmn:dataOutputAssociation");
    for (const [bpmnId, elementId] of d.elementOf) expect(d.bpmn.bpmnIds.get(elementId)).toBe(bpmnId);
    expect(dataObjectIds(d)).toEqual([d.bpmn.bpmnIds.get(settlementNotice.id)]);
  });

  it("paints every task, gateway and event from its status and level", () => {
    const d = toyDiagram();
    const markers = markersOf(d);
    expect(markers).toHaveLength(10);
    const of = (id: string) => markers.find((m) => m.elementId === id);
    expect(of(toy.task("check-order").id)).toMatchObject({ status: "confirmed", badge: false });
    expect(of(toy.task("book-settlement").id)).toMatchObject({ status: "asserted", badge: false });
    expect(of(toy.task("reject-order").id)).toMatchObject({ status: "hypothesis", badge: false });
    expect(of(toy.task("update-positions").id)).toMatchObject({ status: "contradiction", badge: true });
    expect(of(toy.gateway("order-valid").id)).toMatchObject({ status: "hypothesis" });
    expect(markerClass("confirmed")).toBe("kp-st-confirmed");
    expect(markers.every((m) => d.bpmn.bpmnIds.get(m.elementId) === m.bpmnId)).toBe(true);
  });
});

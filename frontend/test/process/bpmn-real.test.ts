// The real bpmn-js in jsdom, as far as jsdom goes: jsdom has no SVG geometry (getBBox, transform.baseVal), so
// importXML fails as soon as diagram-js draws, and the drawing is checked in the browser on the hub, not here. What
// jsdom can check: the real NavigatedViewer starts with the minimap module (the pinned versions fit together), and
// the viewer's own BPMN parser (bpmn-moddle, the first half of importXML) reads the XML of the toy process with no
// warning and finds every element the viewer maps back to a KanopAI id.
import { processesOf, toBpmn } from "@kanopai/bpmn";
import NavigatedViewer from "bpmn-js/lib/NavigatedViewer";
import minimapModule from "diagram-js-minimap/dist/index.esm.js";
import { describe, expect, it } from "vitest";
import * as toy from "../fixtures/toyapp.ts";

interface Moddle {
  fromXML(xml: string): Promise<{ warnings: unknown[]; elementsById: Record<string, unknown> }>;
}

describe("real bpmn-js", () => {
  it("starts with the minimap and parses the built XML with no warning", async () => {
    const model = processesOf({ nodes: toy.nodes, links: toy.links }).find((p) => p.id === toy.P);
    if (model === undefined) throw new Error("no toy process");
    const { xml, bpmnIds } = toBpmn(model, toy.PROCESS_GRAPH);
    // Not attached to the page: attaching resizes the canvas, and diagram-js measures the SVG on every resize.
    const viewer = new NavigatedViewer({ additionalModules: [minimapModule], minimap: { open: false } });
    expect(viewer.get("minimap")).toBeDefined();

    const moddle = (viewer as unknown as { _moddle: Moddle })._moddle;
    const parsed = await moddle.fromXML(xml);
    expect(parsed.warnings).toEqual([]);
    for (const [elementId, bpmnId] of bpmnIds) {
      if (elementId === "(no lane)") continue;
      expect(parsed.elementsById[bpmnId], `${elementId} -> ${bpmnId}`).toBeDefined();
    }
    viewer.destroy();
  });
});

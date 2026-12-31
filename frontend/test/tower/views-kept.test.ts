// The pure parts the opened view keeps from the previous views screen: how cells sort, the processes a bpmn view
// returns, and the generic diagram measured on the rows recorded from the OFBiz demo hub.
import type { ViewCell, ViewElementRef } from "@kanopai/server/contract";
import { describe, expect, it } from "vitest";
import { cellText, compareCells, isRef, keyed, refsOf, sortRows } from "../../src/tower/views/cells.ts";
import {
  diagramRowsOf,
  fitDiagram,
  layoutDiagram,
  MAX_DIAGRAM_NODES,
  MAX_DIAGRAM_WIDTH,
} from "../../src/tower/views/diagram.ts";
import { graphParameter, processesOf } from "../../src/tower/views/processes.ts";
import * as ofbiz from "../fixtures/ofbiz/index.ts";

const ref = (label: string, over: Partial<ViewElementRef> = {}): ViewElementRef => ({
  id: `n-${label}`,
  kind: "node",
  graph_id: "process/toyapp",
  type: "task",
  natural_key: `task:${label}`,
  label,
  status: "asserted",
  source_id: null,
  target_id: null,
  ...over,
});
describe("cells", () => {
  it("tells an element reference from a map", () => {
    expect(isRef(ref("a"))).toBe(true);
    expect(isRef({ kind: "node", id: "x" })).toBe(false);
    expect(isRef(null)).toBe(false);
    expect(isRef([ref("a")])).toBe(false);
  });

  it("finds the references in lists and maps, in order", () => {
    expect(refsOf([ref("a"), [ref("b"), null, "x"], { k: ref("c") }]).map((r) => r.label)).toEqual(["a", "b", "c"]);
    expect(refsOf("text")).toEqual([]);
  });

  it("gives a cell as text", () => {
    expect(cellText(null)).toBe("");
    expect(cellText(12)).toBe("12");
    expect(cellText(ref("Receive"))).toBe("Receive");
    expect(cellText(["a", "b"])).toBe("a, b");
    expect(cellText({ a: 1 })).toBe('{"a":1}');
  });

  it("compares numbers by value, before text, and text with the French collation", () => {
    expect(compareCells(9, 10)).toBeLessThan(0);
    expect(compareCells(10, "A")).toBeLessThan(0);
    expect(compareCells("école", "zèbre")).toBeLessThan(0);
    expect(compareCells("TOY_2", "TOY_10")).toBeLessThan(0);
    expect(compareCells(ref("Alpha"), "Beta")).toBeLessThan(0);
  });

  it("sorts both ways with the nulls last", () => {
    const rows: ViewCell[] = ["zèbre", null, "école", 10, "Alpha", 9, ref("Beta")];
    const asc = sortRows(rows, (c) => c, "asc").map(cellText);
    expect(asc).toEqual(["9", "10", "Alpha", "Beta", "école", "zèbre", ""]);
    const desc = sortRows(rows, (c) => c, "desc").map(cellText);
    expect(desc).toEqual(["zèbre", "école", "Beta", "Alpha", "10", "9", ""]);
  });

  it("sorts equal values in the order given", () => {
    const rows = [
      { k: 1, id: "first" },
      { k: 1, id: "second" },
      { k: 0, id: "third" },
    ];
    expect(sortRows(rows, (r) => r.k, "asc").map((r) => r.id)).toEqual(["third", "first", "second"]);
  });

  it("keys equal items apart", () => {
    expect(keyed(["a", "b", "a"], String).map((k) => k.key)).toEqual(["a#1", "b#1", "a#2"]);
  });
});

describe("processes of a bpmn view", () => {
  const cols = ["process_id", "label", "status", "process"];
  const process = ref("Settlement", { type: "process", graph_id: "process/toyapp", id: "n-p" });

  it("takes the graph of the process node of the row, and its label and status", () => {
    const [p] = processesOf(
      cols,
      [["toy-settlement", "Settlement of a toy order", "asserted", process]],
      ["toy-settlement"],
      "process/other",
    );
    expect(p).toEqual({
      id: "toy-settlement",
      label: "Settlement of a toy order",
      status: "asserted",
      graphId: "process/toyapp",
    });
  });

  it("falls back on the graph parameter, and on the first column for the process id", () => {
    const [p] = processesOf(["p"], [["only-id"]], ["only-id"], "process/other");
    expect(p).toEqual({ id: "only-id", label: "only-id", status: null, graphId: "process/other" });
    expect(processesOf(["p"], [["x"]], ["x"], null)[0]?.graphId).toBeNull();
  });

  it("reads the graph parameter the view was run with", () => {
    const declared = [
      { name: "task", type: "string", optional: true },
      { name: "graph", type: "graph", optional: false },
    ] as const;
    expect(graphParameter(declared, { graph: "process/x", task: "t" })).toBe("process/x");
    expect(graphParameter(declared, { task: "t" })).toBeNull();
    expect(graphParameter([], {})).toBeNull();
  });
});

describe("the generic diagram on the recorded rows", () => {
  const rowsOf = (run: { columns: string[]; rows: unknown[][] }) =>
    diagramRowsOf(run.columns, run.rows as Parameters<typeof diagramRowsOf>[1]);

  it("draws the layers of an application in a box no wider than the bound", () => {
    for (const application of [ofbiz.PLATFORM, ofbiz.ORDER]) {
      const fit = fitDiagram(rowsOf(ofbiz.layersByApplication[application] as never));
      expect(fit.drawn, application).toBe(true);
      if (!fit.drawn) continue;
      expect(fit.layout.width).toBeLessThanOrEqual(MAX_DIAGRAM_WIDTH);
      for (const n of fit.layout.nodes) {
        expect(n.x).toBeGreaterThanOrEqual(0);
        expect(n.x + n.w).toBeLessThanOrEqual(fit.layout.width);
        expect(n.y + n.h).toBeLessThanOrEqual(fit.layout.height);
      }
    }
  });

  it("gives the system map as a table, with the reason, when it would be a ribbon: the home page draws it as a hub", () => {
    const rows = rowsOf(ofbiz.systemMap);
    // the natural layout is the 3 143 px ribbon the review measured
    expect(layoutDiagram(rows).width).toBeGreaterThan(3000);
    const fit = fitDiagram(rows);
    expect(fit.drawn).toBe(false);
    if (fit.drawn) return;
    expect(fit.reason).toBe(
      "Le dessin de ce résultat ne tient pas dans la largeur de l'écran sans défiler sur le côté. Il est donné en tableau.",
    );
  });

  it("refuses more than 60 nodes, with the count in the line", () => {
    const rows = Array.from({ length: MAX_DIAGRAM_NODES }, (_, i) => ({
      source: `N${i}`,
      target: `N${i + 1}`,
      label: "calls",
      count: 1,
      kind: "calls",
    }));
    const fit = fitDiagram(rows);
    expect(fit.drawn).toBe(false);
    if (!fit.drawn) {
      expect(fit.reason).toBe(
        "Le résultat compte 61 nœuds : au-delà de 60, un dessin ne se lit plus. Il est donné en tableau.",
      );
    }
    expect(fitDiagram(rows.slice(0, 5), { maxNodes: 60 }).drawn).toBe(true);
  });

  it("names the nodes by the caller's labels and cuts a long one", () => {
    const fit = fitDiagram(
      [
        { source: "application:a", target: "application:b", label: "calls", count: 2, kind: "calls" },
        { source: "application:b", target: "", label: "application:b", count: 40, kind: "application" },
      ],
      { labelOf: (n) => (n === "application:a" ? "Une application dont le nom est vraiment très long" : "B") },
    );
    expect(fit.drawn).toBe(true);
    if (!fit.drawn) return;
    const labels = Object.fromEntries(fit.layout.nodes.map((n) => [n.name, n.label]));
    expect(labels["application:b"]).toBe("B (40)");
    expect(labels["application:a"]?.endsWith("…")).toBe(true);
    expect(Object.values(labels).some((l) => l.includes("application:"))).toBe(false);
  });
});

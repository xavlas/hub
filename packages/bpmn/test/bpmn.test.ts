// toBpmn on the synthetic process: the grouping by process, the XML structure (unique ids, every flow resolved and
// mirrored in incoming/outgoing, lanes covering every flow node, gateway default and condition), the BPMN DI (a
// shape per element inside its lane, an edge per flow with waypoints, left to right along the sequence), the layout
// helpers a viewer uses, and the well-formedness of the XML with xmllint when it is installed.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { boxOf, centreOf, diagramBounds, processesOf, ranks, toBpmn } from "../src/index.ts";
import { LINKS, NODES, P } from "./sample.ts";

const GRAPH = "process/toyapp";

function exported() {
  const [p] = processesOf({ nodes: NODES, links: LINKS });
  if (p === undefined) throw new Error("no process");
  return { p, ...toBpmn(p, GRAPH) };
}

const TASK =
  /<bpmn:(userTask|serviceTask|scriptTask|manualTask|sendTask|receiveTask|businessRuleTask|task) id="([^"]+)"/g;
const all = (xml: string, re: RegExp) => [...xml.matchAll(re)];

function elementBody(xml: string, id: string): string {
  const m = xml.match(new RegExp(`<bpmn:(\\w+) id="${id}"[^>]*?(/>|>([\\s\\S]*?)</bpmn:\\1>)`));
  return m?.[3] ?? "";
}

describe("toBpmn", () => {
  it("groups the elements of the process and leaves out what it does not draw", () => {
    const { p } = exported();
    expect(p.id).toBe(P);
    expect(p.lanes.map((l) => l.natural_key)).toEqual([`lane:${P}/broker`, `lane:${P}/back-office`, `lane:${P}/pilot`]);
    expect([p.flowNodes.length, p.sequenceFlows.length, p.messageFlows.length, p.dataAssociations.length]).toEqual([
      10, 10, 1, 2,
    ]);
    expect(p.laneOf.size).toBe(10);
  });

  it("writes the BPMN semantics: 3 lanes, 6 typed tasks, 2 gateways, 2 events, 10 resolved sequence flows", () => {
    const { xml } = exported();
    const ids = all(xml, / id="([^"]+)"/g).map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(all(xml, /<bpmn:lane /g)).toHaveLength(3);
    expect(all(xml, TASK).map((m) => m[1])).toEqual([
      "receiveTask",
      "userTask",
      "userTask",
      "scriptTask",
      "serviceTask",
      "sendTask",
    ]);
    expect(all(xml, /<bpmn:exclusiveGateway /g)).toHaveLength(2);
    expect(all(xml, /<bpmn:startEvent /g)).toHaveLength(1);
    expect(all(xml, /<bpmn:endEvent /g)).toHaveLength(1);
    expect(xml).toContain("<bpmn:messageEventDefinition");
    const flows = all(
      xml,
      /<bpmn:sequenceFlow id="([^"]+)"(?: name="[^"]*")? sourceRef="([^"]+)" targetRef="([^"]+)"/g,
    );
    expect(flows).toHaveLength(10);
    for (const [, id, source, target] of flows) {
      expect(ids).toContain(source);
      expect(ids).toContain(target);
      expect(elementBody(xml, source as string)).toContain(`<bpmn:outgoing>${id}</bpmn:outgoing>`);
      expect(elementBody(xml, target as string)).toContain(`<bpmn:incoming>${id}</bpmn:incoming>`);
    }
    const refs = all(xml, /<bpmn:flowNodeRef>([^<]+)<\/bpmn:flowNodeRef>/g).map((m) => m[1]);
    expect(refs).toHaveLength(10);
    expect(new Set(refs).size).toBe(10);
    expect(elementBody(xml, "Lane_broker")).toContain("<bpmn:flowNodeRef>task_receive-order</bpmn:flowNodeRef>");
  });

  it("marks the default flow of the split and gives the other its condition", () => {
    const { xml } = exported();
    expect(xml).toContain(
      '<bpmn:exclusiveGateway id="gateway_order-valid" name="Order valid?" default="Flow_order-valid_reject-order">',
    );
    expect(elementBody(xml, "Flow_order-valid_book-settlement")).toContain(
      '<bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">order valid</bpmn:conditionExpression>',
    );
    expect(elementBody(xml, "Flow_order-valid_reject-order")).toBe("");
  });

  it("writes the message flow in the collaboration and the data associations in the tasks", () => {
    const { xml } = exported();
    expect(xml).toMatch(
      /<bpmn:participant id="Participant_toy-settlement" name="Settlement of a toy order" processRef="Process_toy-settlement" \/>/,
    );
    expect(xml).toContain(
      '<bpmn:messageFlow id="MessageFlow_notify-broker_broker" name="settlement notice" sourceRef="task_notify-broker" targetRef="Lane_broker" />',
    );
    expect(xml).toContain(
      '<bpmn:dataObjectReference id="data_object_execution-notice" name="Execution notice" dataObjectRef="data_object_execution-notice_object" />',
    );
    expect(elementBody(xml, "task_receive-order")).toContain(
      '<bpmn:dataOutputAssociation id="task_receive-order_output_1"><bpmn:targetRef>data_object_execution-notice</bpmn:targetRef>',
    );
    expect(elementBody(xml, "task_book-settlement")).toContain(
      "<bpmn:sourceRef>data_object_execution-notice</bpmn:sourceRef>",
    );
  });

  it("gives every element a DI shape inside its lane and every flow an edge, left to right along the sequence", () => {
    const { xml, p, bpmnIds, layout } = exported();
    const shapes = new Map(
      all(
        xml,
        /<bpmndi:BPMNShape id="[^"]+" bpmnElement="([^"]+)"[^>]*><dc:Bounds x="(-?\d+)" y="(-?\d+)" width="(\d+)" height="(\d+)" \/>/g,
      ).map((m) => [m[1], { x: Number(m[2]), y: Number(m[3]), w: Number(m[4]), h: Number(m[5]) }]),
    );
    expect(shapes.size).toBe(1 + 3 + 10 + 1);
    const edges = all(
      xml,
      /<bpmndi:BPMNEdge id="[^"]+" bpmnElement="([^"]+)">((?:<di:waypoint [^>]+>)+)<\/bpmndi:BPMNEdge>/g,
    );
    expect(edges).toHaveLength(10 + 1 + 2);
    for (const e of edges) expect(all(e[2] as string, /<di:waypoint /g).length).toBeGreaterThanOrEqual(2);
    for (const n of p.flowNodes) {
      const s = shapes.get(bpmnIds.get(n.id) as string);
      const lane = shapes.get(bpmnIds.get(p.laneOf.get(n.id) as string) as string);
      expect(s && lane).toBeTruthy();
      if (!s || !lane) continue;
      expect(s.y).toBeGreaterThanOrEqual(lane.y);
      expect(s.y + s.h).toBeLessThanOrEqual(lane.y + lane.h);
    }
    for (const f of p.sequenceFlows) {
      const s = shapes.get(bpmnIds.get(f.source?.id ?? "") as string);
      const t = shapes.get(bpmnIds.get(f.target?.id ?? "") as string);
      expect((t?.x ?? 0) > (s?.x ?? 0)).toBe(true);
    }
    expect(Math.max(...layout.rank.values())).toBe(8);
  });

  it("is well-formed XML (xmllint, when installed)", () => {
    const { xml } = exported();
    let lint = true;
    try {
      execFileSync("xmllint", ["--version"], { stdio: "ignore" });
    } catch {
      lint = false;
    }
    if (!lint) return;
    const dir = mkdtempSync(join(tmpdir(), "kanopai-bpmn-"));
    try {
      writeFileSync(join(dir, "p.bpmn"), xml);
      expect(() => execFileSync("xmllint", ["--noout", join(dir, "p.bpmn")], { stdio: "pipe" })).not.toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("ranks", () => {
  it("ignores back edges, so a loop does not push the nodes to the right forever", () => {
    const { rank, back } = ranks(
      ["a", "b", "c", "d"],
      [
        { source: "a", target: "b" },
        { source: "b", target: "c" },
        { source: "c", target: "b" },
        { source: "c", target: "d" },
      ],
    );
    expect([...back]).toEqual(["c\u0000b"]);
    expect(Object.fromEntries(rank)).toEqual({ a: 0, b: 1, c: 2, d: 3 });
  });

  it("places a join after its longest incoming path", () => {
    const { rank } = ranks(
      ["s", "x", "y", "j"],
      [
        { source: "s", target: "x" },
        { source: "x", target: "y" },
        { source: "y", target: "j" },
        { source: "s", target: "j" },
      ],
    );
    expect(rank.get("j")).toBe(3);
  });
});

describe("layout helpers", () => {
  it("gives the box and the centre of a flow node, a lane and the pool, and null for what is not drawn", () => {
    const { p, layout } = exported();
    const task = p.flowNodes.find((n) => n.natural_key === `task:${P}/book-settlement`);
    const lane = p.lanes[0];
    if (!task || !lane) throw new Error("sample");
    const b = boxOf(layout, task.id);
    expect(b).toEqual(layout.shapes.get(task.id));
    expect(centreOf(layout, task.id)).toEqual({ x: (b?.x ?? 0) + 50, y: (b?.y ?? 0) + 40 });
    expect(boxOf(layout, lane.id)).toEqual(layout.lanes.get(lane.id));
    expect(boxOf(layout, p.node.id)).toBeNull();
    expect(boxOf(layout, p.node.id, p.node.id)).toEqual(layout.pool);
    expect(centreOf(layout, "nothing")).toBeNull();
  });

  it("bounds the whole diagram, data objects under the pool included", () => {
    const { layout } = exported();
    const all = diagramBounds(layout);
    for (const b of [layout.pool, ...layout.shapes.values(), ...layout.lanes.values()]) {
      expect(b.x).toBeGreaterThanOrEqual(all.x);
      expect(b.y).toBeGreaterThanOrEqual(all.y);
      expect(b.x + b.width).toBeLessThanOrEqual(all.x + all.width);
      expect(b.y + b.height).toBeLessThanOrEqual(all.y + all.height);
    }
    expect(all.y + all.height).toBeGreaterThan(layout.pool.y + layout.pool.height);
  });
});

describe("the package runs in the browser", () => {
  it("imports nothing but its own modules and uses no Node global", () => {
    const src = fileURLToPath(new URL("../src/", import.meta.url));
    for (const f of readdirSync(src).filter((f) => f.endsWith(".ts"))) {
      const text = readFileSync(join(src, f), "utf8");
      for (const m of text.matchAll(/from "([^"]+)"/g))
        expect(m[1], `${f} imports ${m[1]}`).toMatch(/^\.\/[\w-]+\.ts$/);
      expect(text).not.toMatch(/\bprocess\.(env|argv|cwd|exit)|\bBuffer\b|\brequire\(|\b__dirname\b/);
    }
  });
});

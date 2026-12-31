// BPMN 2.0 XML of one process, with the BPMN DI of layout.ts. Element and attribute order follows the BPMN 2.0 XSD
// (Semantic.xsd), so that bpmn.io and Camunda Modeler open it.
import { type Box, type Layout, layout, NO_LANE } from "./layout.ts";
import type { AttrValue, BpmnElement, ProcessModel } from "./model.ts";

export const BPMN_NS = "http://www.omg.org/spec/BPMN/20100524/MODEL";

export interface BpmnExport {
  xml: string;
  /** BPMN id of each kanopai element id (process, lanes, flow nodes, data objects, flows). */
  bpmnIds: Map<string, string>;
  layout: Layout;
}

const TASK_ELEMENT: Record<string, string> = {
  user: "userTask",
  service: "serviceTask",
  script: "scriptTask",
  manual: "manualTask",
  send: "sendTask",
  receive: "receiveTask",
  business_rule: "businessRuleTask",
  other: "task",
};

const str = (v: AttrValue | undefined): string | null => (typeof v === "string" && v !== "" ? v : null);

export function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
    .replace(/\r?\n/g, "&#10;");
}

/** An NCName from a natural key: "task:p/book-settlement" -> "task_book-settlement". */
function ncname(prefix: string, local: string): string {
  const id = `${prefix}_${local}`.replace(/[^A-Za-z0-9_.-]/g, "_");
  return /^[A-Za-z_]/.test(id) ? id : `_${id}`;
}

const localPart = (key: string): string => key.slice(key.indexOf("/") + 1);

type Point = [number, number];

function sequenceWaypoints(s: Box, t: Box, backward: boolean): Point[] {
  const sy = s.y + s.height / 2;
  const ty = t.y + t.height / 2;
  if (backward) {
    const below = Math.max(s.y + s.height, t.y + t.height) + 15;
    return [
      [s.x + s.width / 2, s.y + s.height],
      [s.x + s.width / 2, below],
      [t.x + t.width / 2, below],
      [t.x + t.width / 2, t.y + t.height],
    ];
  }
  const sx = s.x + s.width;
  const tx = t.x;
  if (sy === ty)
    return [
      [sx, sy],
      [tx, ty],
    ];
  const mid = Math.round((sx + tx) / 2);
  return [
    [sx, sy],
    [mid, sy],
    [mid, ty],
    [tx, ty],
  ];
}

function verticalWaypoints(s: Box, t: Box): Point[] {
  const sx = Math.round(s.x + s.width / 2);
  const tx = Math.round(t.x + t.width / 2);
  const down = t.y >= s.y + s.height;
  const sy = down ? s.y + s.height : s.y;
  const ty = down ? t.y : t.y + t.height;
  if (sx === tx)
    return [
      [sx, sy],
      [tx, ty],
    ];
  const mid = Math.round((sy + ty) / 2);
  return [
    [sx, sy],
    [sx, mid],
    [tx, mid],
    [tx, ty],
  ];
}

const bounds = (b: Box) => `<dc:Bounds x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" />`;
const waypoints = (ps: Point[]) => ps.map(([x, y]) => `<di:waypoint x="${x}" y="${y}" />`);

function documentation(e: BpmnElement, extra: (string | null)[] = []): string[] {
  const text = [str(e.attributes.description), ...extra].filter((s): s is string => s !== null).join("\n");
  return text === "" ? [] : [`<bpmn:documentation>${escapeXml(text)}</bpmn:documentation>`];
}

export function toBpmn(
  p: ProcessModel,
  graphId: string,
  tool = { name: "kanopai-process", version: "0.1.0" },
): BpmnExport {
  const L = layout(p);
  // Written in reading order: by column, then by lane from the top.
  const laneIndex = new Map(p.lanes.map((l, i) => [l.id, i]));
  const lanePos = (id: string) => laneIndex.get(p.laneOf.get(id) ?? "") ?? p.lanes.length;
  const flowNodes = [...p.flowNodes].sort(
    (a, b) => (L.rank.get(a.id) ?? 0) - (L.rank.get(b.id) ?? 0) || lanePos(a.id) - lanePos(b.id),
  );
  const bpmnIds = new Map<string, string>();
  const used = new Set<string>();
  const give = (elementId: string, wanted: string): string => {
    let id = wanted;
    for (let i = 2; used.has(id); i++) id = `${wanted}_${i}`;
    used.add(id);
    bpmnIds.set(elementId, id);
    return id;
  };
  const processId = give(p.node.id, ncname("Process", p.id));
  const collaborationId = ncname("Collaboration", p.id);
  const participantId = ncname("Participant", p.id);
  used.add(collaborationId);
  used.add(participantId);
  const laneIds = new Map<string, string>();
  for (const l of p.lanes) laneIds.set(l.id, give(l.id, ncname("Lane", localPart(l.natural_key))));
  if (L.lanes.has(NO_LANE)) laneIds.set(NO_LANE, give(NO_LANE, "Lane_unassigned"));
  for (const n of [...p.flowNodes, ...p.dataObjects]) give(n.id, ncname(n.type, localPart(n.natural_key)));
  const idOf = (id: string | undefined) => bpmnIds.get(id ?? "") as string;
  for (const f of p.sequenceFlows)
    give(f.id, ncname("Flow", `${localPart(f.source?.natural_key ?? "")}_${localPart(f.target?.natural_key ?? "")}`));
  for (const f of p.messageFlows)
    give(
      f.id,
      ncname("MessageFlow", `${localPart(f.source?.natural_key ?? "")}_${localPart(f.target?.natural_key ?? "")}`),
    );

  const incoming = new Map<string, string[]>();
  const outgoing = new Map<string, string[]>();
  const push = (m: Map<string, string[]>, k: string, v: string) => m.set(k, [...(m.get(k) ?? []), v]);
  const sortedFlows = [...p.sequenceFlows].sort((a, b) => {
    const oa = typeof a.attributes.order === "number" ? a.attributes.order : 0;
    const ob = typeof b.attributes.order === "number" ? b.attributes.order : 0;
    return oa - ob;
  });
  for (const f of sortedFlows) {
    push(outgoing, f.source?.id ?? "", idOf(f.id));
    push(incoming, f.target?.id ?? "", idOf(f.id));
  }
  const reads = new Map<string, string[]>();
  const writes = new Map<string, string[]>();
  for (const d of p.dataAssociations) {
    const access = str(d.attributes.access) ?? "unknown";
    if (access !== "write") push(reads, d.source?.id ?? "", d.target?.id ?? "");
    if (access === "write" || access === "read_write") push(writes, d.source?.id ?? "", d.target?.id ?? "");
  }

  const x: string[] = [];
  const out = (indent: number, line: string) => x.push(`${"  ".repeat(indent)}${line}`);
  out(0, '<?xml version="1.0" encoding="UTF-8"?>');
  out(
    0,
    `<bpmn:definitions xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:bpmn="${BPMN_NS}" ` +
      'xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" ' +
      `xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="${ncname("Definitions", p.id)}" ` +
      `targetNamespace="urn:kanopai:${escapeXml(graphId)}" exporter="${escapeXml(tool.name)}" exporterVersion="${escapeXml(tool.version)}">`,
  );
  const title = str(p.node.attributes.title) ?? p.node.label;
  out(1, `<bpmn:collaboration id="${collaborationId}">`);
  out(2, `<bpmn:participant id="${participantId}" name="${escapeXml(title)}" processRef="${processId}" />`);
  for (const f of p.messageFlows) {
    const name = str(f.attributes.message);
    out(
      2,
      `<bpmn:messageFlow id="${idOf(f.id)}"${name ? ` name="${escapeXml(name)}"` : ""} sourceRef="${idOf(f.source?.id)}" targetRef="${idOf(f.target?.id)}" />`,
    );
  }
  out(1, "</bpmn:collaboration>");
  out(1, `<bpmn:process id="${processId}" name="${escapeXml(title)}" isExecutable="false">`);
  for (const d of documentation(p.node)) out(2, d);
  out(2, `<bpmn:laneSet id="${ncname("LaneSet", p.id)}">`);
  for (const [laneId, bpmnId] of laneIds) {
    const lane = p.lanes.find((l) => l.id === laneId);
    const members = flowNodes.filter((n) => (p.laneOf.get(n.id) ?? NO_LANE) === laneId);
    const name = lane ? (str(lane.attributes.title) ?? lane.label) : NO_LANE;
    out(3, `<bpmn:lane id="${bpmnId}" name="${escapeXml(name)}">`);
    for (const d of lane ? documentation(lane) : []) out(4, d);
    for (const m of members) out(4, `<bpmn:flowNodeRef>${idOf(m.id)}</bpmn:flowNodeRef>`);
    out(3, "</bpmn:lane>");
  }
  out(2, "</bpmn:laneSet>");
  for (const n of flowNodes) {
    const id = idOf(n.id);
    const name = str(n.attributes.title) ?? n.label;
    let element = "task";
    let extra = "";
    const body: string[] = [];
    const kind = str(n.attributes.kind);
    const trigger = str(n.attributes.trigger) ?? "none";
    if (n.type === "task") element = TASK_ELEMENT[str(n.attributes.task_kind) ?? "other"] ?? "task";
    else if (n.type === "gateway") {
      element = kind === "parallel" ? "parallelGateway" : "exclusiveGateway";
      const byDefault = sortedFlows.find((f) => f.source?.id === n.id && f.attributes.is_default === true);
      if (element === "exclusiveGateway" && byDefault) extra = ` default="${idOf(byDefault.id)}"`;
    } else if (n.type === "event") {
      element =
        kind === "start"
          ? "startEvent"
          : kind === "end"
            ? "endEvent"
            : trigger === "none"
              ? "intermediateThrowEvent"
              : "intermediateCatchEvent";
    }
    body.push(
      ...documentation(n, [
        str(n.attributes.timer) ? `Timer: ${str(n.attributes.timer)}` : null,
        str(n.attributes.message) ? `Message: ${str(n.attributes.message)}` : null,
      ]),
    );
    for (const f of incoming.get(n.id) ?? []) body.push(`<bpmn:incoming>${f}</bpmn:incoming>`);
    for (const f of outgoing.get(n.id) ?? []) body.push(`<bpmn:outgoing>${f}</bpmn:outgoing>`);
    if (n.type === "task") {
      const r = reads.get(n.id) ?? [];
      const w = writes.get(n.id) ?? [];
      const property = `${id}_data_placeholder`;
      if (r.length > 0) body.push(`<bpmn:property id="${property}" name="__targetRef_placeholder" />`);
      for (const [i, ref] of r.entries()) {
        body.push(
          `<bpmn:dataInputAssociation id="${id}_input_${i + 1}"><bpmn:sourceRef>${idOf(ref)}</bpmn:sourceRef>` +
            `<bpmn:targetRef>${property}</bpmn:targetRef></bpmn:dataInputAssociation>`,
        );
      }
      for (const [i, ref] of w.entries()) {
        body.push(
          `<bpmn:dataOutputAssociation id="${id}_output_${i + 1}"><bpmn:targetRef>${idOf(ref)}</bpmn:targetRef></bpmn:dataOutputAssociation>`,
        );
      }
    }
    if (n.type === "event" && trigger === "message") body.push(`<bpmn:messageEventDefinition id="${id}_definition" />`);
    if (n.type === "event" && trigger === "timer") body.push(`<bpmn:timerEventDefinition id="${id}_definition" />`);
    out(2, `<bpmn:${element} id="${id}" name="${escapeXml(name)}"${extra}>`);
    for (const b of body) out(3, b);
    out(2, `</bpmn:${element}>`);
  }
  for (const f of sortedFlows) {
    const condition = str(f.attributes.condition);
    const head = `<bpmn:sequenceFlow id="${idOf(f.id)}"${condition ? ` name="${escapeXml(condition)}"` : ""} sourceRef="${idOf(f.source?.id)}" targetRef="${idOf(f.target?.id)}"`;
    const fromGateway = p.flowNodes.find((n) => n.id === f.source?.id)?.type === "gateway";
    if (condition && fromGateway && f.attributes.is_default !== true) {
      out(2, `${head}>`);
      out(
        3,
        `<bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">${escapeXml(condition)}</bpmn:conditionExpression>`,
      );
      out(2, "</bpmn:sequenceFlow>");
    } else out(2, `${head} />`);
  }
  for (const d of p.dataObjects) {
    const id = idOf(d.id);
    out(2, `<bpmn:dataObject id="${id}_object" />`);
    out(
      2,
      `<bpmn:dataObjectReference id="${id}" name="${escapeXml(str(d.attributes.title) ?? d.label)}" dataObjectRef="${id}_object" />`,
    );
  }
  out(1, "</bpmn:process>");

  out(1, `<bpmndi:BPMNDiagram id="${ncname("Diagram", p.id)}">`);
  out(2, `<bpmndi:BPMNPlane id="${ncname("Plane", p.id)}" bpmnElement="${collaborationId}">`);
  out(
    3,
    `<bpmndi:BPMNShape id="${participantId}_di" bpmnElement="${participantId}" isHorizontal="true">${bounds(L.pool)}</bpmndi:BPMNShape>`,
  );
  for (const [laneId, bpmnId] of laneIds) {
    out(
      3,
      `<bpmndi:BPMNShape id="${bpmnId}_di" bpmnElement="${bpmnId}" isHorizontal="true">${bounds(L.lanes.get(laneId) as Box)}</bpmndi:BPMNShape>`,
    );
  }
  for (const n of [...flowNodes, ...p.dataObjects]) {
    const id = idOf(n.id);
    const marker = n.type === "gateway" && str(n.attributes.kind) !== "parallel" ? ' isMarkerVisible="true"' : "";
    out(
      3,
      `<bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}"${marker}>${bounds(L.shapes.get(n.id) as Box)}</bpmndi:BPMNShape>`,
    );
  }
  const boxOf = (id: string | undefined): Box => L.shapes.get(id ?? "") ?? L.lanes.get(id ?? "") ?? L.pool;
  for (const f of sortedFlows) {
    const backward = (L.rank.get(f.target?.id ?? "") ?? 0) <= (L.rank.get(f.source?.id ?? "") ?? 0);
    const ps = sequenceWaypoints(boxOf(f.source?.id), boxOf(f.target?.id), backward);
    out(
      3,
      `<bpmndi:BPMNEdge id="${idOf(f.id)}_di" bpmnElement="${idOf(f.id)}">${waypoints(ps).join("")}</bpmndi:BPMNEdge>`,
    );
  }
  for (const f of p.messageFlows) {
    const ps = verticalWaypoints(boxOf(f.source?.id), boxOf(f.target?.id));
    out(
      3,
      `<bpmndi:BPMNEdge id="${idOf(f.id)}_di" bpmnElement="${idOf(f.id)}">${waypoints(ps).join("")}</bpmndi:BPMNEdge>`,
    );
  }
  for (const n of flowNodes) {
    const id = idOf(n.id);
    const task = boxOf(n.id);
    (reads.get(n.id) ?? []).forEach((ref, i) => {
      const data = boxOf(ref);
      out(
        3,
        `<bpmndi:BPMNEdge id="${id}_input_${i + 1}_di" bpmnElement="${id}_input_${i + 1}">${waypoints(verticalWaypoints(data, task)).join("")}</bpmndi:BPMNEdge>`,
      );
    });
    (writes.get(n.id) ?? []).forEach((ref, i) => {
      const data = boxOf(ref);
      out(
        3,
        `<bpmndi:BPMNEdge id="${id}_output_${i + 1}_di" bpmnElement="${id}_output_${i + 1}">${waypoints(verticalWaypoints(task, data)).join("")}</bpmndi:BPMNEdge>`,
      );
    });
  }
  out(2, "</bpmndi:BPMNPlane>");
  out(1, "</bpmndi:BPMNDiagram>");
  out(0, "</bpmn:definitions>");
  return { xml: `${x.join("\n")}\n`, bpmnIds, layout: L };
}

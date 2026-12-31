// The JSON sidecar of a process diagram: for every BPMN element, what the hub knows about it (status, confidence
// level, evidence with family and citation) and its links to the other graphs (functional nodes that realize it,
// technical or database code that implements it, tables and columns it uses), with the labels and natural keys of
// the nodes at the other end. A frontend reads it next to the .bpmn file; render embeds both in one HTML page.
import type { AttrValue, ElementView, EvidenceTarget, EvidenceView } from "@kanopai/server/contract";
import type { EvidenceOf, GraphRead, ProcessModel } from "./read.ts";

export const SIDECAR_FORMAT = "kanopai-process-sidecar/1";

export interface SidecarEvidence {
  family: string;
  declared_family: string;
  polarity: "supports" | "contradicts";
  resolution: string;
  /** Where the evidence points: "<graph>::<natural key>" for an element, the URI otherwise. */
  target: string;
  citation: string | null;
  note: string | null;
  principal: string;
  at: string;
  overruled: boolean;
}

export type Layer = "functional" | "technical" | "data_access" | "database" | "process" | "gap" | "other";

export interface SidecarLink {
  link_type: string;
  class: string | null;
  /** in: the other node points to this element (realizes, implemented_by); out: this element points to it. */
  direction: "in" | "out";
  status: string;
  confidence: string;
  gap: { reason: string; detail: string | null } | null;
  attributes: Record<string, AttrValue>;
  layer: Layer;
  node: { graph_id: string; type: string; natural_key: string; label: string; retired: boolean };
  evidence: SidecarEvidence[];
}

export interface SidecarElement {
  bpmn_id: string;
  kanopai_id: string;
  natural_key: string;
  type: string;
  /** task_kind, event kind, gateway kind or lane_kind. */
  kind: string | null;
  title: string;
  /** BPMN id of the lane of a flow node. */
  lane: string | null;
  status: string;
  confidence: string;
  level_basis: string | null;
  next_step: string | null;
  gap: { reason: string; detail: string | null } | null;
  attributes: Record<string, AttrValue>;
  evidence: SidecarEvidence[];
  links: SidecarLink[];
}

export interface Sidecar {
  format: typeof SIDECAR_FORMAT;
  graph_id: string;
  graph_version: number;
  ontology: string;
  process: { id: string; bpmn_id: string; natural_key: string; title: string };
  generated_at: string;
  generator: { name: string; version: string };
  counts: Record<string, number>;
  elements: Record<string, SidecarElement>;
}

/** Structure of the diagram itself; the sidecar lists the links that leave the diagram. */
const STRUCTURAL = new Set(["process_contains", "lane_member", "starts_with", "ends", "sequence_flow"]);

function targetText(t: EvidenceTarget): string {
  if ("uri" in t) return t.section ? `${t.uri}#${t.section}` : t.uri;
  const r = t.element;
  if ("key" in r) return `${r.graph ?? "(this graph)"}::${r.key}`;
  if ("anchor" in r) return r.anchor;
  return r.id;
}

function evidenceList(e: EvidenceOf | undefined): SidecarEvidence[] {
  if (e === undefined) return [];
  const one = (v: EvidenceView, overruled: boolean): SidecarEvidence => ({
    family: v.family,
    declared_family: v.declared_family,
    polarity: v.polarity,
    resolution: v.resolution,
    target: targetText(v.target),
    citation: v.citation,
    note: v.note,
    principal: v.origin.principal,
    at: v.origin.at,
    overruled,
  });
  return [
    ...e.supports.map((v) => one(v, false)),
    ...e.contradicts.map((v) => one(v, false)),
    ...e.overruled.map((v) => one(v, true)),
  ];
}

function layerOf(graphId: string, type: string): Layer {
  if (type === "unresolved_reference") return "gap";
  const prefix = graphId.split("/")[0] ?? "";
  return (
    (["functional", "technical", "data_access", "database", "process"] as const).find((l) => l === prefix) ?? "other"
  );
}

const gapOf = (e: ElementView) => (e.gap ? { reason: e.gap.reason, detail: e.gap.detail ?? null } : null);
const str = (v: AttrValue | undefined) => (typeof v === "string" && v !== "" ? v : null);

export function buildSidecar(
  read: GraphRead,
  p: ProcessModel,
  bpmnIds: ReadonlyMap<string, string>,
  generatedAt: string,
  generator = { name: "kanopai-process", version: "0.1.0" },
): Sidecar {
  const elements: Record<string, SidecarElement> = {};
  const linkOf = (l: ElementView, direction: "in" | "out"): SidecarLink | null => {
    const other = direction === "in" ? l.source : l.target;
    if (other === undefined) return null;
    return {
      link_type: l.type,
      class: l.class ?? null,
      direction,
      status: l.status,
      confidence: l.confidence,
      gap: gapOf(l),
      attributes: l.attributes,
      layer: layerOf(other.graph_id, other.type),
      node: {
        graph_id: other.graph_id,
        type: other.type,
        natural_key: other.natural_key,
        label: other.label,
        retired: other.retired,
      },
      evidence: evidenceList(read.evidence.get(l.id)),
    };
  };
  const nodes = [p.node, ...p.lanes, ...p.flowNodes, ...p.dataObjects];
  for (const n of nodes) {
    const bpmnId = bpmnIds.get(n.id);
    if (bpmnId === undefined) continue;
    const links = read.links
      .filter((l) => !STRUCTURAL.has(l.type) && (l.source?.id === n.id || l.target?.id === n.id))
      .map((l) => linkOf(l, l.target?.id === n.id ? "in" : "out"))
      .filter((l): l is SidecarLink => l !== null);
    const lane = p.laneOf.get(n.id);
    elements[bpmnId] = {
      bpmn_id: bpmnId,
      kanopai_id: n.id,
      natural_key: n.natural_key,
      type: n.type,
      kind: str(n.attributes.task_kind) ?? str(n.attributes.kind) ?? str(n.attributes.lane_kind),
      title: str(n.attributes.title) ?? n.label,
      lane: lane === undefined ? null : (bpmnIds.get(lane) ?? null),
      status: n.status,
      confidence: n.confidence,
      level_basis: n.explanation.level_basis,
      next_step: n.explanation.next_step,
      gap: gapOf(n),
      attributes: n.attributes,
      evidence: evidenceList(read.evidence.get(n.id)),
      links,
    };
  }
  for (const f of [...p.sequenceFlows, ...p.messageFlows]) {
    const bpmnId = bpmnIds.get(f.id);
    if (bpmnId === undefined) continue;
    elements[bpmnId] = {
      bpmn_id: bpmnId,
      kanopai_id: f.id,
      natural_key: f.natural_key,
      type: f.type,
      kind: null,
      title: str(f.attributes.condition) ?? str(f.attributes.message) ?? f.type,
      lane: null,
      status: f.status,
      confidence: f.confidence,
      level_basis: f.explanation.level_basis,
      next_step: f.explanation.next_step,
      gap: gapOf(f),
      attributes: f.attributes,
      evidence: evidenceList(read.evidence.get(f.id)),
      links: [],
    };
  }
  const counts: Record<string, number> = {
    lanes: p.lanes.length,
    tasks: p.flowNodes.filter((n) => n.type === "task").length,
    events: p.flowNodes.filter((n) => n.type === "event").length,
    gateways: p.flowNodes.filter((n) => n.type === "gateway").length,
    data_objects: p.dataObjects.length,
    sequence_flows: p.sequenceFlows.length,
    message_flows: p.messageFlows.length,
  };
  return {
    format: SIDECAR_FORMAT,
    graph_id: read.graphId,
    graph_version: read.graphVersion,
    ontology: read.ontology,
    process: {
      id: p.id,
      bpmn_id: bpmnIds.get(p.node.id) ?? "",
      natural_key: p.node.natural_key,
      title: str(p.node.attributes.title) ?? p.node.label,
    },
    generated_at: generatedAt,
    generator,
    counts,
    elements,
  };
}

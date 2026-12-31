// A small synthetic process delta in the shapes of catalog/process/1.0.0.yaml: 3 lanes, 6 tasks, 2 exclusive
// gateways (split and merge), a message start event, an end event, a data object, a message flow, and links to the
// functional, technical and database graphs, with two declared gaps. Names are invented, not client text.
import { writeFileSync } from "node:fs";
import type { DeltaItem, EvidenceSpec, SubmissionHeader } from "@kanopai/server/contract";

export const P = "toy-settlement";

export const HEADER: SubmissionHeader = {
  graph: "process/toyapp",
  ontology: "process@1.0.0",
  title: "Toy settlement read by an agent",
  scope: ["application:toyapp"],
  perimeter: {
    covers: "The settlement of a toy order read in the invented SPEC999 sections 2.1.4 and 2.3.4",
    excludes: ["the processes not modelled"],
    depth: "lanes, tasks, events, gateways and flows; links to functional, technical and database nodes",
    coverage: "partial",
  },
  tool: { name: "kanopai-process", version: "0.1.0" },
};

const FUNCTIONAL = "functional/toyapp";
const TECHNICAL = "technical/toyapp";
const DATABASE = "database/toyapp";

export const doc = (citation: string): EvidenceSpec[] => [
  { family: "document", target: { element: { key: "document:SPEC999", graph: FUNCTIONAL } }, citation },
];

const node = (
  type: string,
  local: string,
  attributes: Record<string, string | number>,
  citation: string,
): DeltaItem => ({
  op: "upsert_node",
  key: type === "process" ? `process:${P}` : `${type}:${P}/${local}`,
  type,
  attributes: { process: P, ...attributes },
  evidence: doc(citation),
});

const k = (type: string, local: string) => ({ key: `${type}:${P}/${local}` });

const link = (
  type: string,
  source: { key: string; graph?: string },
  target: { key: string; graph?: string },
  attributes: Record<string, string | number | boolean> = {},
  citation = "§2.3.4",
): DeltaItem => ({
  op: "upsert_link",
  type,
  source,
  target,
  ...(Object.keys(attributes).length > 0 ? { attributes } : {}),
  evidence: doc(citation),
});

const LANES = [
  ["broker", "Broker", "external", 1],
  ["back-office", "Back office", "actor", 2],
  ["pilot", "Pilot application", "system", 3],
] as const;

const TASKS = [
  ["receive-order", "Receive the order", "receive", "broker"],
  ["check-order", "Check the order", "user", "back-office"],
  ["reject-order", "Reject the order", "user", "back-office"],
  ["book-settlement", "Book the settlement", "script", "pilot"],
  ["update-positions", "Update the positions", "service", "pilot"],
  ["notify-broker", "Notify the broker", "send", "pilot"],
] as const;

const FLOWS: [string, string, string, string, Record<string, string | number | boolean>?][] = [
  ["event", "order-received", "task", "receive-order"],
  ["task", "receive-order", "task", "check-order"],
  ["task", "check-order", "gateway", "order-valid"],
  ["gateway", "order-valid", "task", "book-settlement", { condition: "order valid", order: 1 }],
  ["gateway", "order-valid", "task", "reject-order", { is_default: true, order: 2 }],
  ["task", "book-settlement", "task", "update-positions"],
  ["task", "update-positions", "gateway", "merge"],
  ["task", "reject-order", "gateway", "merge"],
  ["gateway", "merge", "task", "notify-broker"],
  ["task", "notify-broker", "event", "settled"],
];

const unresolved = (kind: string, name: string, hint: string): DeltaItem => ({
  op: "upsert_node",
  key: `unresolved:${kind}:${name}`,
  type: "unresolved_reference",
  attributes: { name, expected_kind: kind, searched_graphs: [FUNCTIONAL, TECHNICAL, DATABASE], hint },
  gap: { reason: "unresolved_target" },
  evidence: [
    { family: "inference", target: { uri: `kanopai://search/${TECHNICAL}` }, note: "search_existing: no match" },
  ],
});

export const ITEMS: DeltaItem[] = [
  node(
    "process",
    P,
    { title: "Settlement of a toy order", description: "From the order to the settlement.", module: "Toy" },
    "§2.3.4",
  ),
  ...LANES.map(([id, title, lane_kind, order]) => node("lane", id, { title, lane_kind, order }, "§2.1.4")),
  ...TASKS.map(([id, title, task_kind]) => node("task", id, { title, task_kind }, `§2.3.4 ${title}`)),
  node(
    "event",
    "order-received",
    { title: "Order received", kind: "start", trigger: "message", message: "order" },
    "§2.3.4",
  ),
  node("event", "settled", { title: "Order settled", kind: "end", trigger: "none" }, "§2.3.4"),
  node("gateway", "order-valid", { title: "Order valid?", kind: "exclusive" }, "§2.3.4"),
  node("gateway", "merge", { title: "Merge", kind: "exclusive" }, "§2.3.4"),
  node("data_object", "execution-notice", { title: "Execution notice" }, "§2.3.4"),
  unresolved("screen", "Saisie ordre courtier", "the broker's input screen"),
  unresolved("function", "NotifierCourtier", "sends the settlement notice"),
  ...LANES.map(([id]) => link("process_contains", { key: `process:${P}` }, k("lane", id))),
  link("process_contains", { key: `process:${P}` }, k("data_object", "execution-notice")),
  ...TASKS.map(([id, , , lane]) => link("lane_member", k("lane", lane), k("task", id))),
  link("lane_member", k("lane", "broker"), k("event", "order-received")),
  link("lane_member", k("lane", "pilot"), k("event", "settled")),
  link("lane_member", k("lane", "back-office"), k("gateway", "order-valid")),
  link("lane_member", k("lane", "pilot"), k("gateway", "merge")),
  link("starts_with", { key: `process:${P}` }, k("event", "order-received")),
  link("ends", k("event", "settled"), { key: `process:${P}` }),
  ...FLOWS.map(([st, s, tt, t, a]) => link("sequence_flow", k(st, s), k(tt, t), a ?? {})),
  link("message_flow", k("task", "notify-broker"), k("lane", "broker"), { message: "settlement notice" }),
  link("uses_data", k("task", "receive-order"), k("data_object", "execution-notice"), { access: "write" }),
  link("uses_data", k("task", "book-settlement"), k("data_object", "execution-notice"), { access: "read" }),
  link("uses_data", k("task", "book-settlement"), { key: "table:SORD", graph: DATABASE }, { access: "read_write" }),
  link(
    "uses_data",
    k("task", "update-positions"),
    { key: "column:SALE.SALE_QTE", graph: DATABASE },
    { access: "write" },
  ),
  {
    ...link("realizes", { key: "unresolved:screen:Saisie ordre courtier" }, k("task", "receive-order"), {
      basis: "named in §2.1.4, no screen found",
    }),
    gap: { reason: "unresolved_target" },
  } as DeltaItem,
  link("realizes", { key: "screen:ordre-de-bourse", graph: FUNCTIONAL }, k("task", "check-order"), { basis: "§2.1.4" }),
  link("realizes", { key: "requirement:S_TOY_010", graph: FUNCTIONAL }, k("task", "reject-order"), { basis: "§2.3.4" }),
  link("realizes", { key: "treatment:XTOY01", graph: FUNCTIONAL }, k("task", "book-settlement"), { basis: "§2.3.4" }),
  link(
    "implemented_by",
    { key: "file:Executables_server/XToy01/XToy01.cpp", graph: TECHNICAL },
    k("task", "book-settlement"),
    {
      basis: "executable directory name",
    },
  ),
  link(
    "implemented_by",
    { key: "function:Libraries/LibToy/Positions.pc#MajPositions", graph: TECHNICAL },
    k("task", "update-positions"),
    {
      basis: "function writes the table",
    },
  ),
  {
    ...link("implemented_by", { key: "unresolved:function:NotifierCourtier" }, k("task", "notify-broker"), {
      basis: "named in §2.3.4, no function found",
    }),
    gap: { reason: "unresolved_target" },
  } as DeltaItem,
];

export function writeDelta(path: string, items: DeltaItem[] = ITEMS, header: SubmissionHeader = HEADER): void {
  writeFileSync(path, `${[JSON.stringify({ header }), ...items.map((i) => JSON.stringify(i))].join("\n")}\n`);
}

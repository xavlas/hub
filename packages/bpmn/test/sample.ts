// A synthetic process graph in the shapes of catalog/process/1.0.0.yaml, as the read operations return it: 3 lanes,
// 6 tasks, 2 exclusive gateways (split and merge), a message start event, an end event, a data object, a message
// flow, and a few elements the process does not draw (a node of another graph, a link to it). Names are invented.
import type { AttrValue, BpmnElement } from "../src/index.ts";

export const P = "toy-settlement";

const key = (type: string, local: string) => (type === "process" ? `process:${P}` : `${type}:${P}/${local}`);
const idOf = (k: string) => `n-${k}`;

const node = (type: string, local: string, attributes: Record<string, AttrValue>): BpmnElement => {
  const natural_key = key(type, local);
  return {
    id: idOf(natural_key),
    type,
    natural_key,
    label: String(attributes.title ?? natural_key),
    attributes: { process: P, ...attributes },
  };
};

let links = 0;
const link = (
  type: string,
  source: string,
  target: string,
  attributes: Record<string, AttrValue> = {},
): BpmnElement => ({
  id: `l-${++links}`,
  type,
  natural_key: `${type}(${source},${target})`,
  label: type,
  attributes,
  source: { id: idOf(source), natural_key: source },
  target: { id: idOf(target), natural_key: target },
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

const FLOWS: [string, string, string, string, Record<string, AttrValue>?][] = [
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

export const NODES: BpmnElement[] = [
  node("process", P, { title: "Settlement of a toy order", description: "From the order to the settlement." }),
  ...LANES.map(([id, title, lane_kind, order]) => node("lane", id, { title, lane_kind, order })),
  ...TASKS.map(([id, title, task_kind]) => node("task", id, { title, task_kind })),
  node("event", "order-received", { title: "Order received", kind: "start", trigger: "message", message: "order" }),
  node("event", "settled", { title: "Order settled", kind: "end", trigger: "none" }),
  node("gateway", "order-valid", { title: "Order valid?", kind: "exclusive" }),
  node("gateway", "merge", { title: "Merge", kind: "exclusive" }),
  node("data_object", "execution-notice", { title: "Execution notice" }),
  {
    id: idOf("unresolved:function:NotifyBroker"),
    type: "unresolved_reference",
    natural_key: "unresolved:function:NotifyBroker",
    label: "NotifyBroker",
    attributes: { name: "NotifyBroker" },
  },
];

const OTHER_GRAPH_TABLE = "table:ORDERS";

export const LINKS: BpmnElement[] = [
  ...LANES.map(([id]) => link("process_contains", key("process", P), key("lane", id))),
  ...TASKS.map(([id, , , lane]) => link("lane_member", key("lane", lane), key("task", id))),
  link("lane_member", key("lane", "broker"), key("event", "order-received")),
  link("lane_member", key("lane", "pilot"), key("event", "settled")),
  link("lane_member", key("lane", "back-office"), key("gateway", "order-valid")),
  link("lane_member", key("lane", "pilot"), key("gateway", "merge")),
  ...FLOWS.map(([st, s, tt, t, a]) => link("sequence_flow", key(st, s), key(tt, t), a ?? {})),
  link("message_flow", key("task", "notify-broker"), key("lane", "broker"), { message: "settlement notice" }),
  link("uses_data", key("task", "receive-order"), key("data_object", "execution-notice"), { access: "write" }),
  link("uses_data", key("task", "book-settlement"), key("data_object", "execution-notice"), { access: "read" }),
  link("uses_data", key("task", "book-settlement"), OTHER_GRAPH_TABLE, { access: "read_write" }),
  link("implemented_by", "unresolved:function:NotifyBroker", key("task", "notify-broker")),
];

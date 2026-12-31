// What the full process view needs on top of the toy application of toyapp.ts: a data object of the toy settlement,
// written by the last task (uses_data, class depends_on), with its document evidence, so that "masquer les data
// objects" has something to hide. Added to the arrays of toyapp.ts, so the fake hub serves it like the rest; names
// are invented, never client text.
import type { ElementView } from "@kanopai/server/contract";
import * as toy from "./toyapp.ts";

const base = (kind: "node" | "link", id: string, natural_key: string, label: string) => ({
  id,
  kind,
  graph_id: toy.PROCESS_GRAPH,
  ontology: "process",
  natural_key,
  label,
  status: "hypothesis" as const,
  confidence: "hypothesis" as const,
  explanation: {
    level_basis: "document" as const,
    caps: [] as ElementView["explanation"]["caps"],
    status_rule: "hypothesis",
    next_step: "Add code evidence or a human confirmation.",
  },
  evidence_count: 1,
  origin: {
    submission_id: "s-toy-1",
    principal: "process-toyapp",
    team: "team-toyapp",
    person: "operator",
    tool: null,
    tool_version: null,
    graph_version: 1,
    at: toy.AT,
    imported_from: null,
  },
  updated_at: toy.AT,
  retired: false,
  anchor_ref: toy.APP,
});

export const settlementNotice: ElementView = {
  ...base(
    "node",
    "n-process-toyapp-data-object-settlement-notice",
    `data_object:${toy.P}/settlement-notice`,
    "Settlement notice",
  ),
  type: "data_object",
  attributes: { process: toy.P, title: "Settlement notice" },
};

const notify = toy.task("notify-broker");
const noticeKey = `uses_data(${notify.natural_key}->${settlementNotice.natural_key})`;
export const writesNotice: ElementView = {
  ...base("link", "l-process-view-uses-data", noticeKey, noticeKey),
  type: "uses_data",
  class: "depends_on",
  // asserted: the queue tests count the process links at hypothesis (3 in toyapp.ts) when a lot unfolds
  status: "asserted",
  link_state: "intact",
  source_state: "intact",
  target_state: "intact",
  source: {
    id: notify.id,
    graph_id: notify.graph_id,
    type: notify.type,
    natural_key: notify.natural_key,
    label: notify.label,
    retired: false,
  },
  target: {
    id: settlementNotice.id,
    graph_id: settlementNotice.graph_id,
    type: settlementNotice.type,
    natural_key: settlementNotice.natural_key,
    label: settlementNotice.label,
    retired: false,
  },
  attributes: { access: "write" },
};

if (!toy.nodes.some((n) => n.id === settlementNotice.id)) {
  toy.nodes.push(settlementNotice);
  toy.links.push(writesNotice);
  for (const [i, v] of [settlementNotice, writesNotice].entries()) {
    toy.evidence.set(v.id, [
      {
        id: `e-process-view-${i + 1}`,
        family: "document",
        declared_family: "document",
        polarity: "supports",
        resolution: "not_applicable",
        target: { uri: "kanopai-doc:SPEC-TOY" },
        target_element_id: null,
        citation: "SPEC-TOY §2.3.5",
        note: null,
        overrules: [],
        overruled_by: null,
        shared: false,
        origin: { submission_id: "s-toy-1", principal: "process-toyapp", team: "team-toyapp", at: toy.AT },
      },
    ]);
  }
}

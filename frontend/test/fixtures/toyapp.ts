// A synthetic hub for the frontend tests: one application `application:toyapp` (and an empty second one for the
// selector), its process graph (the toy settlement of producers/process/test/sample.ts: 3 lanes, 6 tasks, 2 exclusive
// gateways, 2 events, two unresolved references), a technical graph with two files and the method that implements a
// task, a workshop session with 4 questions, a submission under review and four stored views in graph views, one per presentation (table, paths, map, bpmn), with
// what each returns. Names are invented, never client text.
import type {
  Confidence,
  ElementView,
  EndpointView,
  EvidenceView,
  GapReason,
  GraphView,
  RelationClass,
  Status,
  SubmissionSummary,
  ViewCell,
  ViewElementRef,
  ViewParameterType,
  ViewSummary,
} from "@kanopai/server/contract";

export const APP = "application:toyapp";
export const OTHER_APP = "application:sampleapp";
export const PROCESS_GRAPH = "process/toyapp";
export const TECHNICAL_GRAPH = "technical/toyapp";
export const WORKSHOP_GRAPH = "workshop/toyapp";
export const VIEWS_GRAPH = "views";
export const P = "toy-settlement";
export const SESSION = "toyapp-2026-10-15-1";
export const AT = "2026-10-15T12:00:00.000Z";

const origin = (principal = "process-toyapp") => ({
  submission_id: "s-toy-1",
  principal,
  team: "team-toyapp",
  person: "operator",
  tool: null,
  tool_version: null,
  graph_version: 1,
  at: AT,
  imported_from: null,
});

const ontologyOf = (graph: string) => (graph === "anchors" ? "anchors" : (graph.split("/")[0] as string));

/** Level -> what get_element shows; `confirmed` is an asserted element whose level a human raised. */
type Level = "confirmed" | "asserted" | "hypothesis" | "gap" | "contradiction" | "to_confirm" | "refuted";

function levelOf(level: Level): { status: Status; confidence: Confidence; basis: ElementView["explanation"] } {
  const basis = (b: ElementView["explanation"]["level_basis"], next: string | null) => ({
    level_basis: b,
    caps: [] as ElementView["explanation"]["caps"],
    status_rule: level,
    next_step: next,
  });
  switch (level) {
    case "confirmed":
      return { status: "asserted", confidence: "confirmed", basis: basis("human", null) };
    case "asserted":
      return { status: "asserted", confidence: "asserted", basis: basis("code", "A human confirmation raises it.") };
    case "gap":
      return { status: "gap", confidence: "hypothesis", basis: basis(null, "Provide the missing source.") };
    case "contradiction":
      return {
        status: "contradiction",
        confidence: "asserted",
        basis: basis("code", "A human arbitration settles it."),
      };
    default:
      return {
        status: level,
        confidence: "hypothesis",
        basis: basis("document", "Add code evidence or a human confirmation."),
      };
  }
}

export const nodes: ElementView[] = [];
export const links: ElementView[] = [];
export const evidence = new Map<string, EvidenceView[]>();
const byKey = new Map<string, ElementView>();

const keyOf = (graph: string, key: string) => `${graph}::${key}`;

function node(
  graph: string,
  type: string,
  key: string,
  label: string,
  level: Level,
  attributes: ElementView["attributes"],
  extra: Partial<ElementView> = {},
): ElementView {
  const l = levelOf(level);
  const v: ElementView = {
    id: `n-${graph.replace(/\W/g, "-")}-${key.replace(/\W/g, "-")}`,
    kind: "node",
    graph_id: graph,
    ontology: ontologyOf(graph),
    type,
    natural_key: key,
    label,
    status: l.status,
    confidence: l.confidence,
    explanation: l.basis,
    attributes,
    evidence_count: 0,
    origin: origin(),
    updated_at: AT,
    retired: false,
    ...(graph !== "anchors" ? { anchor_ref: APP } : {}),
    ...extra,
  };
  nodes.push(v);
  byKey.set(keyOf(graph, key), v);
  return v;
}

const endpoint = (v: ElementView): EndpointView => ({
  id: v.id,
  graph_id: v.graph_id,
  type: v.type,
  natural_key: v.natural_key,
  label: v.label,
  retired: false,
});

export function find(graph: string, key: string): ElementView {
  const v = byKey.get(keyOf(graph, key));
  if (v === undefined) throw new Error(`fixture: no ${graph}::${key}`);
  return v;
}

function link(
  graph: string,
  type: string,
  cls: RelationClass,
  source: ElementView,
  target: ElementView,
  level: Level = "asserted",
  attributes: ElementView["attributes"] = {},
): ElementView {
  const canon = (e: ElementView) => (e.graph_id === graph ? e.natural_key : `${e.graph_id}::${e.natural_key}`);
  const key = `${type}(${canon(source)}->${canon(target)})`;
  const l = levelOf(level);
  const v: ElementView = {
    id: `l-${links.length + 1}-${type}`,
    kind: "link",
    graph_id: graph,
    ontology: ontologyOf(graph),
    type,
    class: cls,
    natural_key: key,
    label: key,
    status: l.status,
    confidence: l.confidence,
    explanation: l.basis,
    link_state: "intact",
    source_state: "intact",
    target_state: "intact",
    source: endpoint(source),
    target: endpoint(target),
    attributes,
    evidence_count: 0,
    origin: origin(),
    updated_at: AT,
    retired: false,
  };
  links.push(v);
  return v;
}

let evidenceSeq = 0;
function cite(
  v: ElementView,
  family: EvidenceView["family"],
  citation: string | null,
  note: string | null = null,
  polarity: EvidenceView["polarity"] = "supports",
): void {
  evidenceSeq += 1;
  const e: EvidenceView = {
    id: `e-${evidenceSeq}`,
    family,
    declared_family: family,
    polarity,
    resolution: "not_applicable",
    target: { uri: family === "code" ? `kanopai-code:${TECHNICAL_GRAPH}` : "kanopai-doc:SPEC-TOY" },
    target_element_id: null,
    citation,
    note,
    overrules: [],
    overruled_by: null,
    shared: false,
    origin: { submission_id: "s-toy-1", principal: "process-toyapp", team: "team-toyapp", at: AT },
  };
  evidence.set(v.id, [...(evidence.get(v.id) ?? []), e]);
  v.evidence_count += 1;
}

// --- anchors -------------------------------------------------------------------------------------------------------
export const anchors = [
  node("anchors", "application", APP, "Toyapp", "confirmed", { name: "Toyapp", aliases: ["toyapp"] }),
  node("anchors", "application", OTHER_APP, "Sampleapp", "confirmed", { name: "Sampleapp", aliases: ["sampleapp"] }),
];

// --- technical graph: two files, the method that implements book-settlement ------------------------------------------
export const SOURCES: Record<string, string[]> = {
  "src/settlement/Booking.java": Array.from({ length: 40 }, (_, i) =>
    i === 11
      ? "  public void book(Order order) {"
      : i === 12
        ? "    ledger.post(order.amount());"
        : `  // line ${i + 1}`,
  ),
  "src/settlement/Positions.java": Array.from({ length: 40 }, (_, i) => `  // positions line ${i + 1}`),
};

const fileNodes = Object.keys(SOURCES).map((path) =>
  node(TECHNICAL_GRAPH, "file", `file:${path}`, path.split("/").pop() as string, "asserted", { file_path: path }),
);
export const bookMethod = node(
  TECHNICAL_GRAPH,
  "method",
  "method:src/settlement/Booking.java#Booking.book",
  "Booking.book",
  "asserted",
  { file_path: "src/settlement/Booking.java", start_line: 12, end_line: 18 },
);
link(TECHNICAL_GRAPH, "contains", "contains", fileNodes[0] as ElementView, bookMethod);

// --- process graph -------------------------------------------------------------------------------------------------
const pk = (type: string, local: string) => `${type}:${P}/${local}`;

export const processNode = node(PROCESS_GRAPH, "process", `process:${P}`, "Settlement of a toy order", "asserted", {
  process: P,
  title: "Settlement of a toy order",
  description: "From the order to the settlement.",
});

const LANES = [
  ["broker", "Broker", "external", 1],
  ["back-office", "Back office", "actor", 2],
  ["toy-system", "Toy system", "system", 3],
] as const;

const TASKS: [string, string, string, string, Level][] = [
  ["receive-order", "Receive the order", "receive", "broker", "asserted"],
  ["check-order", "Check the order", "user", "back-office", "confirmed"],
  ["reject-order", "Reject the order", "user", "back-office", "hypothesis"],
  ["book-settlement", "Book the settlement", "script", "toy-system", "asserted"],
  ["update-positions", "Update the positions", "service", "toy-system", "contradiction"],
  ["notify-broker", "Notify the broker", "send", "toy-system", "hypothesis"],
];

for (const [id, title, lane_kind, order] of LANES) {
  const lane = node(PROCESS_GRAPH, "lane", pk("lane", id), title, "asserted", { process: P, title, lane_kind, order });
  link(PROCESS_GRAPH, "process_contains", "contains", processNode, lane);
}
for (const [id, title, task_kind, lane, level] of TASKS) {
  const task = node(PROCESS_GRAPH, "task", pk("task", id), title, level, { process: P, title, task_kind });
  link(PROCESS_GRAPH, "lane_member", "contains", find(PROCESS_GRAPH, pk("lane", lane)), task);
}
const start = node(PROCESS_GRAPH, "event", pk("event", "order-received"), "Order received", "asserted", {
  process: P,
  title: "Order received",
  kind: "start",
  trigger: "message",
  message: "order",
});
const end = node(PROCESS_GRAPH, "event", pk("event", "settled"), "Order settled", "asserted", {
  process: P,
  title: "Order settled",
  kind: "end",
  trigger: "none",
});
node(PROCESS_GRAPH, "gateway", pk("gateway", "order-valid"), "Order valid?", "hypothesis", {
  process: P,
  title: "Order valid?",
  kind: "exclusive",
});
node(PROCESS_GRAPH, "gateway", pk("gateway", "merge"), "Merge", "hypothesis", {
  process: P,
  title: "Merge",
  kind: "exclusive",
});
link(PROCESS_GRAPH, "lane_member", "contains", find(PROCESS_GRAPH, pk("lane", "broker")), start);
link(PROCESS_GRAPH, "lane_member", "contains", find(PROCESS_GRAPH, pk("lane", "toy-system")), end);
link(
  PROCESS_GRAPH,
  "lane_member",
  "contains",
  find(PROCESS_GRAPH, pk("lane", "back-office")),
  find(PROCESS_GRAPH, pk("gateway", "order-valid")),
);
link(
  PROCESS_GRAPH,
  "lane_member",
  "contains",
  find(PROCESS_GRAPH, pk("lane", "toy-system")),
  find(PROCESS_GRAPH, pk("gateway", "merge")),
);
link(PROCESS_GRAPH, "starts_with", "precedes", processNode, start);
link(PROCESS_GRAPH, "ends", "precedes", end, processNode);

const FLOWS: [string, string, string, string, Level, ElementView["attributes"]?][] = [
  ["event", "order-received", "task", "receive-order", "asserted"],
  ["task", "receive-order", "task", "check-order", "asserted"],
  ["task", "check-order", "gateway", "order-valid", "asserted"],
  ["gateway", "order-valid", "task", "book-settlement", "hypothesis", { condition: "order valid", order: 1 }],
  ["gateway", "order-valid", "task", "reject-order", "hypothesis", { is_default: true, order: 2 }],
  ["task", "book-settlement", "task", "update-positions", "asserted"],
  ["task", "update-positions", "gateway", "merge", "hypothesis"],
  ["task", "reject-order", "gateway", "merge", "asserted"],
  ["gateway", "merge", "task", "notify-broker", "asserted"],
  ["task", "notify-broker", "event", "settled", "asserted"],
];
for (const [st, s, tt, t, level, attrs] of FLOWS) {
  link(
    PROCESS_GRAPH,
    "sequence_flow",
    "precedes",
    find(PROCESS_GRAPH, pk(st, s)),
    find(PROCESS_GRAPH, pk(tt, t)),
    level,
    attrs,
  );
}

const unresolved = (kind: string, name: string, hint: string) =>
  node(
    PROCESS_GRAPH,
    "unresolved_reference",
    `unresolved:${kind}:${name}`,
    name,
    "gap",
    { name, expected_kind: kind, searched_graphs: [TECHNICAL_GRAPH], hint },
    { gap: { reason: "unresolved_target" satisfies GapReason } },
  );
export const gaps = [
  unresolved("screen", "OrderEntryScreen", "the broker's input screen"),
  unresolved("function", "NotifyBroker", "sends the settlement notice"),
];

export const task = (local: string) => find(PROCESS_GRAPH, pk("task", local));
export const gateway = (local: string) => find(PROCESS_GRAPH, pk("gateway", local));

export const implementedBy = link(
  PROCESS_GRAPH,
  "implemented_by",
  "implements",
  bookMethod,
  task("book-settlement"),
  "asserted",
  { basis: "function writes the ledger" },
);

// Evidence: a document citation on every process element, code on the asserted tasks, a human yes on check-order,
// a code contradiction on update-positions.
for (const v of [...nodes, ...links].filter((e) => e.graph_id === PROCESS_GRAPH))
  cite(v, "document", "SPEC-TOY §2.3.4");
cite(task("book-settlement"), "code", "src/settlement/Booking.java:12-13", "Booking.book posts the ledger.");
cite(implementedBy, "code", "src/settlement/Booking.java:12-18");
cite(task("receive-order"), "code", "src/settlement/Booking.java:3");
cite(task("check-order"), "human", null, `Workshop ${SESSION}, q1: confirmed by the expert.`);
cite(
  task("update-positions"),
  "code",
  "src/settlement/Positions.java:30",
  "The code updates the positions before the booking.",
  "contradicts",
);

// --- workshop graph: one closed session, 4 questions ---------------------------------------------------------------
export const session = node(WORKSHOP_GRAPH, "session", `session:${SESSION}`, "Toy settlement workshop", "confirmed", {
  session: SESSION,
  title: "Toy settlement workshop",
  audience: "business",
  expert: "Expert A",
  date: "2026-10-15",
  state: "closed",
});

const QUESTIONS: [string, ElementView, string, string, Level][] = [
  ["q1", task("check-order"), "Is the order checked by the back office?", "answered", "confirmed"],
  ["q2", task("update-positions"), "Are the positions updated after the booking?", "contradiction", "confirmed"],
  ["q3", gateway("order-valid"), "Who decides that an order is valid?", "expert_to_find", "confirmed"],
  ["q4", task("notify-broker"), "Is the broker notified at the end?", "to_do", "to_confirm"],
];
export const questions = QUESTIONS.map(([qid, element, text, state, level]) => {
  const q = node(WORKSHOP_GRAPH, "question", `question:${SESSION}/${qid}`, text, level, {
    session: SESSION,
    question_id: qid,
    text,
    nature: "question_to_ask",
    state,
    element_graph: element.graph_id,
    element_key: element.natural_key,
  });
  link(WORKSHOP_GRAPH, "contains", "contains", session, q, "confirmed");
  link(WORKSHOP_GRAPH, "concerns", "concerns", q, element, "confirmed");
  return q;
});

// --- graph views: one stored view per presentation (the run results are at the end of the file) ----------------------
const VIEW_DECLARATIONS: [string, string, string, string[], "table" | "paths" | "map" | "bpmn", string, string][] = [
  [
    "process_bpmn",
    "Process diagram",
    "The processes of one process graph, to draw as BPMN.",
    ["graph:graph"],
    "bpmn",
    "graph",
    "MATCH (p:Node) USING INDEX SEEK p:Node(graph_id, type, retired)\nWHERE p.graph_id = $graph AND p.type = 'process' AND p.retired = false\nRETURN p.process AS process_id, p.label AS label, p.status AS status, p AS process\nORDER BY process_id\nLIMIT 100",
  ],
  [
    "task_code_paths",
    "Task to code paths",
    "From a task to the code that implements it. Give task to read one task only.",
    ["graph:graph", "task:string?"],
    "paths",
    "graph",
    "MATCH (t:Node) USING INDEX SEEK t:Node(graph_id, type, retired)\nWHERE t.graph_id = $graph AND t.type = 'task' AND t.retired = false AND ($task IS NULL OR t.natural_key = $task)\nOPTIONAL MATCH (c:Node)-[i:IMPLEMENTS]->(t)\nRETURN t AS task, i AS implemented_by, c AS code\nLIMIT 1000",
  ],
  [
    "tables_without_ddl",
    "Tables used without DDL",
    "The tables the code accesses whose DDL is missing, with the code that uses them.",
    ["application:anchor"],
    "table",
    "anchor",
    "MATCH (g:Graph)\nWHERE g.id >= '' AND $application IN g.scope\nRETURN g.id AS graph\nLIMIT 1000",
  ],
  [
    "process_map",
    "Sequence flows map",
    "The sequence flows of a process graph as a bounded node map.",
    ["graph:graph", "limit_rows:integer?", "with_gateways:boolean?"],
    "map",
    "graph",
    "MATCH (s:Node)-[f:PRECEDES]->(t:Node)\nWHERE f.graph_id = $graph AND f.link_type = 'sequence_flow' AND f.retired = false\nRETURN s AS source, f AS flow, t AS target\nLIMIT 200",
  ],
];
export const viewNodes = VIEW_DECLARATIONS.map(([slug, name, description, parameters, presentation, scope, cypher]) =>
  node(
    VIEWS_GRAPH,
    "view",
    `view:${slug}`,
    name,
    "confirmed",
    { name, description, cypher, parameters, presentation, scope, language: "en" },
    { anchor_ref: undefined },
  ),
);

// --- graphs ----------------------------------------------------------------------------------------------------------
function graphView(id: string, scope: string[]): GraphView {
  const all = [...nodes, ...links].filter((e) => e.graph_id === id);
  const count = <K extends string>(f: (e: ElementView) => K | undefined) => {
    const out: Partial<Record<K, number>> = {};
    for (const e of all) {
      const k = f(e);
      if (k !== undefined) out[k] = (out[k] ?? 0) + 1;
    }
    return out;
  };
  return {
    id,
    ontology: ontologyOf(id),
    ontology_version: "1.0.0",
    owner: "team-toyapp",
    contributors: ["process-toyapp"],
    scope,
    perimeter: null,
    version: 3,
    version_at: AT,
    state: "active",
    counts: {
      nodes: all.filter((e) => e.kind === "node").length,
      links: all.filter((e) => e.kind === "link").length,
      by_status: count((e) => e.status),
      by_type: count((e) => e.type) as Record<string, number>,
      by_class: count((e) => e.class),
      by_gap_reason: count((e) => e.gap?.reason),
    },
    last_replace: null,
  };
}

export const graphs: GraphView[] = [
  graphView("anchors", []),
  graphView(TECHNICAL_GRAPH, [APP]),
  graphView(PROCESS_GRAPH, [APP]),
  graphView(WORKSHOP_GRAPH, [APP]),
  graphView(VIEWS_GRAPH, []),
];

// --- the review ------------------------------------------------------------------------------------------------------
export const reviewSubmission: SubmissionSummary = {
  id: "s-toy-review-1",
  graph_id: WORKSHOP_GRAPH,
  status: "pending_review",
  title: "Workshop toyapp-2026-10-14-1",
  principal: "operator",
  team: "team-toyapp",
  on_behalf_of: null,
  tool: { name: "kanopai-workshop", version: "0.1.0" },
  created_at: AT,
  closed_at: AT,
  instructed_at: AT,
  applied_at: null,
  item_count: 14,
  error_count: 0,
  warning_count: 0,
  review: {
    required: true,
    reasons: ["introduces_contradiction"],
    mode: null,
    decided_by: null,
    decided_at: null,
    comment: null,
  },
  diff_hash: "h-toy",
  graph_version_after: null,
  reinstructed_count: 0,
  queue_position: null,
  failure: null,
};

// --- the stored view -------------------------------------------------------------------------------------------------
const viewRef = (e: ElementView): ViewElementRef => ({
  id: e.id,
  kind: e.kind,
  graph_id: e.graph_id,
  type: e.type,
  natural_key: e.natural_key,
  label: e.label,
  status: e.status,
  source_id: e.source?.id ?? null,
  target_id: e.target?.id ?? null,
});

/** The summary run_view returns for a view node: its declared parameters parsed ("name:type?"). */
export function viewSummary(v: ElementView): ViewSummary {
  const declared = (v.attributes.parameters ?? []) as string[];
  return {
    id: v.id,
    natural_key: v.natural_key,
    name: String(v.attributes.name),
    presentation: v.attributes.presentation as ViewSummary["presentation"],
    scope: String(v.attributes.scope),
    parameters: declared.map((d) => {
      const [name, type] = d.replace(/\?$/, "").split(":") as [string, ViewParameterType];
      return { name, type, optional: d.endsWith("?") };
    }),
  };
}

/** The tables of view:tables_without_ddl (synthetic rows: the toy has no database graph). */
export const TABLES_WITHOUT_DDL: ViewCell[][] = [
  [
    "TOY_LEDGER",
    "unresolved_object",
    "data_access/toyapp",
    "unresolved_target",
    2,
    ["Booking.book", "Positions.update"],
  ],
  ["TOY_POSITIONS", "table", "database/toyapp", "missing_source", 1, ["Positions.update"]],
  ["TOY_AUDIT", "undefined_object", "database/toyapp", "unresolved_target", 3, ["Booking.book"]],
];

/** What each toy view returns for its parameters, every row (the fake hub pages them): run_view without its envelope. */
export function runToyView(
  slug: string,
  parameters: Record<string, unknown>,
): { columns: string[]; rows: ViewCell[][]; process_ids?: string[] } {
  const graph = parameters.graph;
  switch (slug) {
    case "process_bpmn":
      return {
        columns: ["process_id", "label", "status", "process"],
        rows: graph === PROCESS_GRAPH ? [[P, processNode.label, processNode.status, viewRef(processNode)]] : [],
        process_ids: graph === PROCESS_GRAPH ? [P] : [],
      };
    case "task_code_paths": {
      const tasks = nodes.filter(
        (n) =>
          n.graph_id === graph &&
          n.type === "task" &&
          (parameters.task === undefined || parameters.task === null || n.natural_key === parameters.task),
      );
      return {
        columns: ["task", "implemented_by", "code"],
        rows: tasks.map((t) => {
          const i = links.find((l) => l.type === "implemented_by" && l.target?.id === t.id);
          const code = i === undefined ? undefined : nodes.find((n) => n.id === i.source?.id);
          return [viewRef(t), i === undefined ? null : viewRef(i), code === undefined ? null : viewRef(code)];
        }),
      };
    }
    case "tables_without_ddl":
      return {
        columns: ["name", "type", "graph", "gap_reason", "users", "used_by"],
        rows: parameters.application === APP ? TABLES_WITHOUT_DDL : [],
      };
    case "process_map":
      return {
        columns: ["source", "flow", "target"],
        rows: links
          .filter((l) => l.graph_id === graph && l.type === "sequence_flow")
          .map((l) => {
            const s = nodes.find((n) => n.id === l.source?.id) as ElementView;
            const t = nodes.find((n) => n.id === l.target?.id) as ElementView;
            return [viewRef(s), viewRef(l), viewRef(t)];
          }),
      };
    default:
      throw new Error(`fixture: no toy view ${slug}`);
  }
}

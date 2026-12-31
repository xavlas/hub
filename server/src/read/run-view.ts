// run_view (FOUNDATIONS-BRIEF F3, DESIGN 6.4 and 7): runs a stored view of graph "views" (catalog view@1.0.0) on the
// reader driver. The checks run in this order, each with its own refusal (details.refusal of the error):
//
// | Check | Refusal | Code |
// |---|---|---|
// | the view exists in graph views | view_not_found | NOT_FOUND |
// | it is not retired | view_retired | NOT_FOUND |
// | graph views is not being applied | views_applying | CONFLICT |
// | its stored declaration parses (cypher, parameters "name:type[?]") | invalid_declaration | INVALID_STATE |
// | every required parameter is given | missing_parameter | INVALID_ARGUMENT |
// | no undeclared parameter is given | undeclared_parameter | INVALID_ARGUMENT |
// | each value has its declared type | parameter_type | INVALID_ARGUMENT |
// | Neo4j returns a plan for EXPLAIN | plan_unavailable | INVALID_STATE |
// | no writing operator in the plan | writing_operator | FORBIDDEN |
// | no LoadCSV | load_csv | FORBIDDEN |
// | no procedure call outside PROCEDURE_ALLOWLIST (empty) | procedure_call | FORBIDDEN |
// | every leaf starts from the partition | partition_scan | PARTITION_REQUIRED |
// | the run ends within LIMITS.viewTimeoutMs | timeout | LIMIT_EXCEEDED |
// | Neo4j accepts it in READ access mode | write_refused | FORBIDDEN |
// | it fits in the memory of a transaction | memory | LIMIT_EXCEEDED |
//
// A draft (views, lot 2) is the same run on a query given in the call instead of a stored one, so that an agent sees its
// rows before it asks a person for a review. Nothing is stored. Nobody has read that query, hence two checks of its own:
// the caller may propose to graph views (draft_right, checked by the tool), and every leaf of the plan is on a label of
// the read layer (beyond_read_layer): the submissions are read by their own operations only.
//
// The write and partition checks read the plan, not the text (brief 1.ter): there is no Cypher parser in the
// kernel. Parameters are bound as $name, never interpolated: the text Neo4j plans is the text a human reviewed.
import { createHash } from "node:crypto";
import type {
  ErrorCode,
  Status,
  ToolInputs,
  ToolOutputs,
  ViewCell,
  ViewDraft,
  ViewElementRef,
  ViewParameter,
  ViewParameterType,
  ViewPresentation,
  ViewRefusal,
  ViewSummary,
} from "../contract/index.ts";
import { LIMITS, REL_TYPE, VIEW_PARAMETER_TYPES, VIEW_PRESENTATIONS } from "../contract/index.ts";
import { classOfLinkId, isNodeId, KanopaiError, nodeId, parseAnchorId } from "../core/index.ts";
import {
  type BoundedRows,
  explainLayer,
  type LayerValue,
  type PlanOperator,
  runLayerBounded,
  type Store,
} from "../store/index.ts";
import { pageLimit } from "./bounds.ts";
import { decodeCursor, encodeCursor } from "./cursor.ts";
import { applyingGraphs, fetchElement, query, type ReadContext } from "./db.ts";
import { endpointView, type Props, str } from "./views.ts";

export const VIEWS_GRAPH = "views";
export const VIEW_TYPE = "view";

/** Procedures a view may call. Empty: a view is plain Cypher on the read layer (no apoc, no fulltext). */
export const PROCEDURE_ALLOWLIST: readonly string[] = [];

/** What run_view needs from Neo4j; the store implementation runs on the reader driver in READ access mode. */
export interface ViewExecutor {
  explain(cypher: string, params: Record<string, unknown>): Promise<PlanOperator | null>;
  run(
    cypher: string,
    params: Record<string, unknown>,
    bounds: { timeoutMs: number; skip: number; take: number },
  ): Promise<BoundedRows>;
}

export function storeViewExecutor(store: Store): ViewExecutor {
  return {
    explain: (cypher, params) => explainLayer(store, cypher, params),
    run: (cypher, params, bounds) => runLayerBounded(store, cypher, params, bounds),
  };
}

function refuse(code: ErrorCode, refusal: ViewRefusal, message: string, hint: string, extra = {}): KanopaiError {
  return new KanopaiError(code, message, hint, { refusal, ...extra });
}

// ---------------------------------------------------------------------------------------------------------------
// Plan check

/**
 * Operators that write or change the schema, by Neo4j 5 name (Create, Merge, LockingMerge, Delete, DetachDelete,
 * DeleteNode, DetachDeleteNode, DeleteRelationship, DeletePath, DetachDeletePath, DeleteExpression, SetLabels,
 * SetProperty, SetProperties, SetPropertiesFromMap, SetNodeProperty, SetNodeProperties, SetNodePropertiesFromMap,
 * SetRelationshipProperty, SetRelationshipProperties, SetRelationshipPropertiesFromMap, RemoveLabels, Foreach,
 * SubqueryForeach, TransactionForeach, TransactionApply, CreateIndex, CreateConstraint, DropIndex, DropConstraint,
 * DoNothingIfExists, and the administration commands). Matched by prefix so that a variant is refused too.
 */
const WRITING_OPERATOR =
  /^(Create|Merge|LockingMerge|Delete|DetachDelete|Set[A-Z]|Remove|Foreach|SubqueryForeach|Transaction|Drop|DoNothingIfExists|Alter|Grant|Revoke|Deny|Rename|Terminate|Enable|Disable|Start|Stop)/;
const LOAD_CSV = /^LoadCSV$/i;
const PROCEDURE_CALL = /ProcedureCall$/;
/** Seeks by internal or element id: bounded by the ids sought. */
const ID_SEEK_LEAF = /(ByIdSeek|ByElementIdSeek)$/;
/** Index seeks: a partition start only with an equality (or IN) on a partition property, or on the small Graph label. */
const INDEX_SEEK_LEAF = /IndexSeek(ByRange)?$/;
/**
 * The partition properties (VISION 4.5, docs/READ-LAYER.md rule 2): graph_id, anchor_ref, id and the other *_id
 * keys, and the cross-graph link properties, whose values are graph ids. A range, a prefix or an existence predicate
 * (graph_id STARTS WITH '', id >= '') reads the whole index and is not a partition start.
 */
const PARTITION_EQUALITY = /\b(\w+_id|id|anchor_ref|cross_graph_source|cross_graph_target) (=|IN) /;
/** The Graph label holds one node per graph (a few dozen): any seek or scan of it alone is bounded. */
const GRAPH_LABEL_ONLY = /^\s*\w+:Graph\s*$/;
const GRAPH_INDEX = /\b\w+:Graph\(/;
const LABEL_SCAN_LEAF = /(NodeByLabelScan|NodeByLabelsScan|RelationshipTypeScan|RelationshipTypesScan)$/;
/** A nested plan hides its operators in a Details text: it cannot be checked, so it is refused. */
const NESTED_PLAN = /NestedPlan/;

export interface PlanViolation {
  refusal: "writing_operator" | "load_csv" | "procedure_call" | "partition_scan";
  operator: string;
  details: string;
}

const SEVERITY: readonly PlanViolation["refusal"][] = [
  "writing_operator",
  "load_csv",
  "procedure_call",
  "partition_scan",
];

function procedureAllowed(details: string): boolean {
  const name = details.trim().split("(")[0]?.trim() ?? "";
  return PROCEDURE_ALLOWLIST.includes(name);
}

/**
 * A leaf starts from the partition when it is the Argument of a subquery (bound by the operator above it), an id
 * seek, an index seek with an equality on a partition property, or a seek or label scan of the Graph label alone.
 * Every other leaf (AllNodesScan, a label scan of Node, any index scan, a range seek on another property, a count
 * store read, a SHOW command) reads beyond the partition.
 */
function leafStartsFromPartition(type: string, details: string): boolean {
  if (type === "Argument" || ID_SEEK_LEAF.test(type)) return true;
  if (INDEX_SEEK_LEAF.test(type)) return GRAPH_INDEX.test(details) || PARTITION_EQUALITY.test(details);
  if (LABEL_SCAN_LEAF.test(type)) return GRAPH_LABEL_ONLY.test(details);
  return false;
}

/**
 * Every violation of the plan, walking the operators recursively: writing operators, LoadCSV, procedure calls
 * outside the allow list, leaves that do not start from the partition, and nested plans (which hide their leaves).
 */
export function planViolations(plan: PlanOperator): PlanViolation[] {
  const out: PlanViolation[] = [];
  const walk = (op: PlanOperator): void => {
    const t = op.operatorType.replace(/@.*$/, "");
    const v = (refusal: PlanViolation["refusal"]) => out.push({ refusal, operator: t, details: op.details });
    if (LOAD_CSV.test(t)) v("load_csv");
    else if (PROCEDURE_CALL.test(t)) {
      if (!procedureAllowed(op.details)) v("procedure_call");
    } else if (WRITING_OPERATOR.test(t)) v("writing_operator");
    if (NESTED_PLAN.test(op.details)) v("partition_scan");
    const children = op.children ?? [];
    if (children.length === 0 && !PROCEDURE_CALL.test(t) && !LOAD_CSV.test(t)) {
      if (!leafStartsFromPartition(t, op.details)) v("partition_scan");
    }
    for (const c of children) walk(c);
  };
  walk(plan);
  return out.sort((a, b) => SEVERITY.indexOf(a.refusal) - SEVERITY.indexOf(b.refusal));
}

const PLAN_REFUSALS: Record<PlanViolation["refusal"], { code: ErrorCode; message: string; hint: string }> = {
  writing_operator: {
    code: "FORBIDDEN",
    message: "the view's plan writes",
    hint: "A view is read-only: no CREATE, MERGE, DELETE, SET, REMOVE, FOREACH, CALL IN TRANSACTIONS or schema command. Everything that enters KanopAI goes through a submission.",
  },
  load_csv: {
    code: "FORBIDDEN",
    message: "the view's plan loads a CSV file",
    hint: "A view reads the hub only; LOAD CSV is refused.",
  },
  procedure_call: {
    code: "FORBIDDEN",
    message: "the view's plan calls a procedure outside the allow list",
    hint: "A view is plain Cypher on the read layer: no CALL of a procedure (the allow list is empty).",
  },
  partition_scan: {
    code: "PARTITION_REQUIRED",
    message: "the view's plan does not start from the partition",
    hint: "Start from an index seek with an equality on graph_id (a predicate on every property of its composite index: retired, and type or status), on anchor_ref, or on id (docs/READ-LAYER.md, Indexes), or from the Graph label. AllNodesScan, a label scan of Node (even under a filter on graph_id), an index scan, a range or prefix seek (graph_id STARTS WITH '') and a nested plan are refused; USING INDEX SEEK names the index when the planner hesitates.",
  },
};

/** Throws the refusal of the most severe violation of the plan; the details list every violation. */
export function checkPlan(plan: PlanOperator | null): void {
  if (plan === null) {
    throw refuse(
      "INVALID_STATE",
      "plan_unavailable",
      "Neo4j returned no plan for the view",
      "Check the view's Cypher.",
    );
  }
  const violations = planViolations(plan);
  const first = violations[0];
  if (!first) return;
  const r = PLAN_REFUSALS[first.refusal];
  throw refuse(
    r.code,
    first.refusal,
    `${r.message} (${first.operator}${first.details ? `: ${first.details}` : ""})`,
    r.hint,
    {
      violations,
    },
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Declaration and parameters

const PARAMETER_DECLARATION = /^([A-Za-z_][A-Za-z0-9_]*):([a-z]+)(\??)$/;

/** Parses the stored "name:type" or "name:type?" declarations; a malformed one is invalid_declaration. */
export function parseParameters(declared: unknown): ViewParameter[] {
  if (declared === undefined || declared === null) return [];
  const bad = (d: unknown) =>
    refuse(
      "INVALID_STATE",
      "invalid_declaration",
      `the view declares an invalid parameter ${JSON.stringify(d)}`,
      `Declare parameters as "name:type" or "name:type?", type one of ${VIEW_PARAMETER_TYPES.join(", ")}; fix the view by a new submission to graph views.`,
    );
  if (!Array.isArray(declared)) throw bad(declared);
  const out: ViewParameter[] = [];
  const seen = new Set<string>();
  for (const d of declared) {
    const m = typeof d === "string" ? PARAMETER_DECLARATION.exec(d.trim()) : null;
    const type = m?.[2] as ViewParameterType | undefined;
    if (!m || !type || !(VIEW_PARAMETER_TYPES as readonly string[]).includes(type) || seen.has(m[1] as string)) {
      throw bad(d);
    }
    seen.add(m[1] as string);
    out.push({ name: m[1] as string, type, optional: m[3] === "?" });
  }
  return out;
}

function typeMatches(type: ViewParameterType, value: unknown): boolean {
  switch (type) {
    case "string":
      return typeof value === "string";
    case "integer":
      return typeof value === "number" && Number.isSafeInteger(value);
    case "boolean":
      return typeof value === "boolean";
    case "anchor":
      return typeof value === "string" && parseAnchorId(value) !== null;
    case "graph":
      return typeof value === "string" && value !== "";
  }
}

/** The parameters to bind: every declared one, absent optional ones as null. */
export function bindParameters(declared: readonly ViewParameter[], given: unknown): Record<string, unknown> {
  if (given !== undefined && given !== null && (typeof given !== "object" || Array.isArray(given))) {
    throw new KanopaiError("INVALID_ARGUMENT", "parameters must be an object { name: value }");
  }
  const values = (given ?? {}) as Record<string, unknown>;
  const byName = new Map(declared.map((p) => [p.name, p]));
  const usage = declared.map((p) => `${p.name}:${p.type}${p.optional ? "?" : ""}`).join(", ") || "none";
  for (const name of Object.keys(values)) {
    if (!byName.has(name)) {
      throw refuse(
        "INVALID_ARGUMENT",
        "undeclared_parameter",
        `the view declares no parameter ${JSON.stringify(name)}`,
        `The view's parameters: ${usage}.`,
        { parameter: name },
      );
    }
  }
  const out: Record<string, unknown> = {};
  for (const p of declared) {
    const v = values[p.name];
    if (v === undefined || v === null) {
      if (!p.optional) {
        throw refuse(
          "INVALID_ARGUMENT",
          "missing_parameter",
          `the view needs parameter ${p.name} (${p.type})`,
          `The view's parameters: ${usage}.`,
          { parameter: p.name },
        );
      }
      out[p.name] = null;
      continue;
    }
    if (!typeMatches(p.type, v)) {
      const expected =
        p.type === "anchor"
          ? 'an anchor id "<anchor_type>:<slug>", for example "application:pilot"'
          : p.type === "graph"
            ? 'a graph id, for example "process/pilot"'
            : `a ${p.type}`;
      throw refuse(
        "INVALID_ARGUMENT",
        "parameter_type",
        `parameter ${p.name} must be ${expected}, not ${JSON.stringify(v)}`,
        `The view's parameters: ${usage}.`,
        { parameter: p.name },
      );
    }
    out[p.name] = v;
  }
  return out;
}

function viewSummary(p: Props, parameters: ViewParameter[]): ViewSummary {
  const presentation = str(p, "presentation");
  if (!presentation || !(VIEW_PRESENTATIONS as readonly string[]).includes(presentation)) {
    throw refuse(
      "INVALID_STATE",
      "invalid_declaration",
      `the view has no valid presentation (${JSON.stringify(presentation ?? null)})`,
      `presentation is one of ${VIEW_PRESENTATIONS.join(", ")}.`,
    );
  }
  return {
    id: String(p.id),
    natural_key: str(p, "natural_key") ?? "",
    name: str(p, "name") ?? str(p, "label") ?? "",
    presentation: presentation as ViewPresentation,
    scope: str(p, "scope") ?? "",
    parameters,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Results

function nodeRef(p: Props): ViewElementRef {
  const e = endpointView(p);
  return {
    id: e.id,
    kind: "node",
    graph_id: e.graph_id,
    type: e.type,
    natural_key: e.natural_key,
    label: e.label,
    status: (str(p, "status") as Status | undefined) ?? null,
    source_id: null,
    target_id: null,
  };
}

function linkRef(p: Props, source: string | null, target: string | null): ViewElementRef {
  const key = str(p, "natural_key") ?? "";
  return {
    id: String(p.id),
    kind: "link",
    graph_id: str(p, "graph_id") ?? "",
    type: str(p, "link_type") ?? "",
    natural_key: key,
    label: str(p, "label") ?? key,
    status: (str(p, "status") as Status | undefined) ?? null,
    source_id: source,
    target_id: target,
  };
}

function isTagged<K extends string>(v: LayerValue, tag: K): v is Extract<LayerValue, Record<K, unknown>> {
  return v !== null && typeof v === "object" && !Array.isArray(v) && tag in v && Object.keys(v).length === 1;
}

/** Converts rows of tagged values into cells; links whose endpoints are not in the result are listed in pending. */
class RowConverter {
  /** Neo4j element id -> kernel id of every node of the result. */
  private readonly kernelIds = new Map<string, string>();
  readonly pending: ViewElementRef[] = [];

  constructor(rows: readonly LayerValue[][]) {
    const visit = (v: LayerValue): void => {
      if (v === null || typeof v !== "object") return;
      if (Array.isArray(v)) {
        v.forEach(visit);
        return;
      }
      if (isTagged(v, "$node")) {
        const id = v.$node.props.id;
        if (typeof id === "string") this.kernelIds.set(v.$node.element_id, id);
        return;
      }
      if (isTagged(v, "$path")) {
        v.$path.forEach(visit);
        return;
      }
      if (isTagged(v, "$rel")) return;
      for (const x of Object.values(v)) visit(x);
    };
    for (const row of rows) row.forEach(visit);
  }

  cell(v: LayerValue): ViewCell {
    if (v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.map((x) => this.cell(x));
    if (isTagged(v, "$node")) return nodeRef(v.$node.props);
    if (isTagged(v, "$rel")) {
      const ref = linkRef(
        v.$rel.props,
        this.kernelIds.get(v.$rel.start) ?? null,
        this.kernelIds.get(v.$rel.end) ?? null,
      );
      if (ref.source_id === null || ref.target_id === null) this.pending.push(ref);
      return ref;
    }
    if (isTagged(v, "$path")) return v.$path.map((x) => this.cell(x));
    const out: Record<string, ViewCell> = {};
    for (const [k, x] of Object.entries(v)) out[k] = this.cell(x);
    return out;
  }
}

/** Fills the endpoints of links the result named without their nodes: one id seek per relation class. */
async function resolveEndpoints(ctx: ReadContext, refs: readonly ViewElementRef[]): Promise<void> {
  const byClass = new Map<string, ViewElementRef[]>();
  for (const r of refs) {
    const cls = classOfLinkId(r.id);
    if (cls === null) continue;
    const list = byClass.get(REL_TYPE[cls]) ?? [];
    list.push(r);
    byClass.set(REL_TYPE[cls], list);
  }
  for (const [rel, list] of byClass) {
    const ids = [...new Set(list.map((r) => r.id))];
    const rows = await query(
      ctx,
      `UNWIND $ids AS lid MATCH (s)-[r:${rel} {id: lid}]->(t) RETURN r.id AS id, s.id AS source_id, t.id AS target_id`,
      { ids },
    );
    const found = new Map(rows.map((row) => [String(row.id), row]));
    for (const r of list) {
      const row = found.get(r.id);
      if (!row) continue;
      r.source_id = typeof row.source_id === "string" ? row.source_id : null;
      r.target_id = typeof row.target_id === "string" ? row.target_id : null;
    }
  }
}

function isRef(c: ViewCell): c is ViewElementRef {
  return (
    c !== null &&
    typeof c === "object" &&
    !Array.isArray(c) &&
    (c.kind === "node" || c.kind === "link") &&
    "source_id" in c
  );
}

/** The nodes (at most max) and the links between them that the rows hold, in order of appearance. */
export function collectElements(
  rows: readonly ViewCell[][],
  max: number,
): { nodes: ViewElementRef[]; links: ViewElementRef[]; truncated: boolean } {
  const nodes = new Map<string, ViewElementRef>();
  const links = new Map<string, ViewElementRef>();
  let truncated = false;
  const visit = (c: ViewCell): void => {
    if (c === null || typeof c !== "object") return;
    if (Array.isArray(c)) {
      c.forEach(visit);
      return;
    }
    if (isRef(c)) {
      if (c.kind === "node") {
        if (nodes.has(c.id)) return;
        if (nodes.size >= max) truncated = true;
        else nodes.set(c.id, c);
      } else if (!links.has(c.id)) links.set(c.id, c);
      return;
    }
    for (const x of Object.values(c)) visit(x);
  };
  for (const row of rows) row.forEach(visit);
  const kept = [...links.values()].filter(
    (l) => l.source_id !== null && l.target_id !== null && nodes.has(l.source_id) && nodes.has(l.target_id),
  );
  return { nodes: [...nodes.values()], links: kept, truncated };
}

/** The process ids of a bpmn view: the column process_id, else the first column; strings, de-duplicated. */
export function processIds(columns: readonly string[], rows: readonly ViewCell[][]): string[] {
  const at = columns.includes("process_id") ? columns.indexOf("process_id") : 0;
  const out = new Set<string>();
  for (const row of rows) {
    const v = row[at];
    if (typeof v === "string" && v !== "") out.add(v);
  }
  return [...out];
}

// ---------------------------------------------------------------------------------------------------------------
// The operation

interface ViewCursor {
  k: "view";
  v: string;
  o: number;
}

function decodeViewCursor(cursor: string | undefined, viewId: string): number {
  const c = decodeCursor<Partial<ViewCursor>>(cursor);
  if (c === null) return 0;
  if (typeof c !== "object" || c.k !== "view" || c.v !== viewId || !Number.isInteger(c.o) || (c.o as number) < 0) {
    throw new KanopaiError(
      "INVALID_ARGUMENT",
      "invalid cursor for this view",
      "Pass next_cursor exactly as the previous page of the same view returned it.",
    );
  }
  if ((c.o as number) > LIMITS.viewOffsetMax) {
    throw new KanopaiError(
      "LIMIT_EXCEEDED",
      `run_view pages up to offset ${LIMITS.viewOffsetMax}`,
      "Narrow the view with its parameters, or write a view that aggregates.",
    );
  }
  return c.o as number;
}

function viewIdOf(view: unknown): string {
  if (typeof view !== "string" || view === "") {
    throw new KanopaiError(
      "INVALID_ARGUMENT",
      "view is required",
      'Give the view\'s id or its natural key "view:<slug>".',
    );
  }
  if (isNodeId(view)) return view;
  if (view.startsWith("view:")) return nodeId(VIEWS_GRAPH, view);
  throw new KanopaiError(
    "INVALID_ARGUMENT",
    `${JSON.stringify(view)} is neither a node id nor a view key`,
    'Give the view\'s id or its natural key "view:<slug>"; find_elements {graph_id: "views", type: "view"} lists them.',
  );
}

function neo4jCode(e: unknown): string {
  const code = (e as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : "";
}

function neo4jRefusal(e: unknown, phase: "explain" | "run"): KanopaiError | null {
  const code = neo4jCode(e);
  const message = e instanceof Error ? e.message : String(e);
  if (code.includes("TransactionTimedOut")) {
    return refuse(
      "LIMIT_EXCEEDED",
      "timeout",
      `the view ran longer than ${LIMITS.viewTimeoutMs} ms`,
      "Narrow it with its parameters, or bound each step with LIMIT; a view must start from an index seek.",
    );
  }
  if (code.includes("MemoryPoolOutOfMemory") || code.includes("TransactionOutOfMemory")) {
    return refuse(
      "LIMIT_EXCEEDED",
      "memory",
      "the view needs more memory than one read may take",
      "Return rows instead of collecting them, and bound each step with LIMIT; a list carried on every row is the usual cause.",
    );
  }
  if (code === "Neo.ClientError.Statement.AccessMode") {
    return refuse("FORBIDDEN", "write_refused", "Neo4j refused a write in a read transaction", "A view is read-only.");
  }
  if (code === "Neo.ClientError.Statement.ParameterMissing") {
    return refuse(
      "INVALID_STATE",
      "invalid_declaration",
      `the view's Cypher uses a parameter it does not declare: ${message}`,
      "Every $name of the query is declared in parameters; fix the view by a new submission to graph views.",
    );
  }
  if (phase === "explain" && code.startsWith("Neo.ClientError.")) {
    return refuse(
      "INVALID_STATE",
      "plan_unavailable",
      `Neo4j cannot plan the view: ${message}`,
      "Check the view's Cypher.",
      {
        neo4j_code: code,
      },
    );
  }
  if (
    phase === "run" &&
    /^Neo\.ClientError\.Statement\.(TypeError|ArgumentError|ArithmeticError|EntityNotFound)/.test(code)
  ) {
    return refuse(
      "INVALID_STATE",
      "invalid_declaration",
      `the view's Cypher fails as it runs: ${message}`,
      "Check it.",
    );
  }
  return null;
}

/** What a draft may start from: the labels docs/READ-LAYER.md describes, and links. An id seek names no label. */
const DRAFT_LEAF = /\b\w+:(Node|Graph|Evidence|Event)\b|\)-\[\w+:[A-Z_]+\(/;

export function checkDraftPlan(plan: PlanOperator): void {
  const children = plan.children ?? [];
  for (const c of children) checkDraftPlan(c);
  const type = plan.operatorType.replace(/@.*$/, "");
  if (children.length > 0 || type === "Argument" || (!ID_SEEK_LEAF.test(type) && DRAFT_LEAF.test(plan.details))) return;
  throw refuse(
    "FORBIDDEN",
    "beyond_read_layer",
    `the draft reads outside the read layer (${type}: ${plan.details})`,
    "Start each MATCH from Node, Graph, Evidence or Event, by graph_id, natural_key or id (docs/READ-LAYER.md).",
  );
}

async function storedView(ctx: ReadContext, key: unknown): Promise<{ cypher: string; view: ViewSummary }> {
  const id = viewIdOf(key);
  const found = await fetchElement(ctx, id);
  const p = found?.element.kind === "node" ? found.element.props : undefined;
  if (p === undefined || str(p, "graph_id") !== VIEWS_GRAPH || p.type !== VIEW_TYPE) {
    throw refuse(
      "NOT_FOUND",
      "view_not_found",
      `no view ${JSON.stringify(key)} in graph ${VIEWS_GRAPH}`,
      'find_elements {graph_id: "views", type: "view"} lists the views.',
      { view: key },
    );
  }
  const props = p as Props;
  if (props.retired === true) {
    throw refuse(
      "NOT_FOUND",
      "view_retired",
      `view ${String(props.natural_key)} is retired`,
      "A retired view does not run.",
      {
        view: key,
      },
    );
  }
  if ((await applyingGraphs(ctx, [VIEWS_GRAPH])).includes(VIEWS_GRAPH)) {
    throw refuse(
      "CONFLICT",
      "views_applying",
      `graph ${VIEWS_GRAPH} is being applied`,
      "A submission to graph views is being applied; run the view again in a moment.",
    );
  }
  const cypher = str(props, "cypher");
  if (!cypher || cypher.trim() === "") {
    throw refuse("INVALID_STATE", "invalid_declaration", "the view has no Cypher", "Fix the view by a new submission.");
  }
  return { cypher, view: viewSummary(props, parseParameters(props.parameters)) };
}

/** The view to run: the stored one, or the draft of the call. */
async function viewToRun(
  ctx: ReadContext,
  i: ToolInputs["run_view"],
): Promise<{ cypher: string; view: ViewSummary; draft: boolean }> {
  if ((i.view === undefined) === (i.draft === undefined)) {
    throw new KanopaiError(
      "INVALID_ARGUMENT",
      "run_view takes exactly one of view and draft",
      'Give view, a stored view ("view:<slug>"), or draft, a query you want to try before you submit it.',
    );
  }
  if (i.draft === undefined) return { ...(await storedView(ctx, i.view)), draft: false };
  const { cypher, parameters, presentation = "table" }: ViewDraft = i.draft;
  // the pages of a draft follow its text: a cursor of the text before an edit is refused
  const id = `draft:${createHash("sha256").update(cypher).digest("hex").slice(0, 16)}`;
  const props = { id, natural_key: id, name: "draft", scope: "", presentation };
  return { cypher, view: viewSummary(props, parseParameters(parameters)), draft: true };
}

/** The errors of a draft say to correct the draft, not to submit the view again. */
function forDraft(e: unknown): unknown {
  const hint = "Correct the draft and try it again; nothing was stored.";
  if (!(e instanceof KanopaiError)) return e;
  const said = (e.hint ?? "").replace(/;? ?fix the view by a new submission[^.]*\.?/i, ".").replace(/^\.$/, "");
  return new KanopaiError(e.code, e.message.replace("the view", "the draft"), `${said} ${hint}`.trim(), e.details);
}

export async function runView(
  ctx: ReadContext,
  executor: ViewExecutor,
  raw: ToolInputs["run_view"],
): Promise<ToolOutputs["run_view"]> {
  try {
    return await run(ctx, executor, (raw ?? {}) as ToolInputs["run_view"]);
  } catch (e) {
    throw raw?.draft === undefined ? e : forDraft(e);
  }
}

async function run(
  ctx: ReadContext,
  executor: ViewExecutor,
  i: ToolInputs["run_view"],
): Promise<ToolOutputs["run_view"]> {
  const limit = pageLimit(i.limit, LIMITS.viewRows, LIMITS.viewRows);
  const { cypher, view, draft } = await viewToRun(ctx, i);
  const parameters = view.parameters;
  const offset = decodeViewCursor(i.cursor, view.id);
  const bound = bindParameters(parameters, i.parameters);

  const started = performance.now();
  let plan: PlanOperator | null;
  try {
    plan = await executor.explain(cypher, bound);
  } catch (e) {
    throw neo4jRefusal(e, "explain") ?? e;
  }
  checkPlan(plan);
  if (draft && plan !== null) checkDraftPlan(plan);
  let result: BoundedRows;
  try {
    result = await executor.run(cypher, bound, { timeoutMs: LIMITS.viewTimeoutMs, skip: offset, take: limit });
  } catch (e) {
    throw neo4jRefusal(e, "run") ?? e;
  }

  const converter = new RowConverter(result.rows);
  const rows = result.rows.map((row) => row.map((v) => converter.cell(v)));
  if (converter.pending.length > 0) await resolveEndpoints(ctx, converter.pending);
  let truncated = result.more;
  const out: ToolOutputs["run_view"] = {
    view,
    columns: result.columns,
    rows,
    truncated,
    next_cursor: result.more ? encodeCursor({ k: "view", v: view.id, o: offset + rows.length }) : null,
    elapsed_ms: 0,
    applying_graphs: [],
  };
  // diagram (view@1.1.0) adds nothing here: its rows (source, target, label, count, kind) name things the query
  // computed, not elements of the hub, so it is a table whose columns the frontend draws as a graph.
  if (view.presentation === "paths" || view.presentation === "map") {
    const elements = collectElements(rows, LIMITS.viewNodes);
    out.elements = { nodes: elements.nodes, links: elements.links };
    truncated ||= elements.truncated;
  }
  if (view.presentation === "bpmn") out.process_ids = processIds(result.columns, rows);
  out.truncated = truncated;
  out.elapsed_ms = Math.round(performance.now() - started);
  const graphParams = parameters.filter((x) => x.type === "graph").map((x) => bound[x.name]);
  out.applying_graphs = await applyingGraphs(
    ctx,
    graphParams.filter((g): g is string => typeof g === "string"),
  );
  return out;
}

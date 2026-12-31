// list_pending_decisions (FOUNDATIONS-BRIEF F2, 1.bis, 1.ter): the queue of what awaits a person or an agent on one
// graph or one anchor. Bounded like every read: the graphs of the partition, their counters (Graph.counts_json),
// keyset-indexed queries capped at LIMITS.pendingElementsPerSource + 1 rows per source, and hop queries capped at
// LIMITS.pendingScoreLinks rows. Every query runs on the reader driver (query() of db.ts).
//
// Items. A per-element item names one element; a lot names a set of elements counted by the graph counters, shown by
// up to LIMITS.pendingSamples samples and unfolded by list_gaps or find_elements (lot.unfold). The counters are
// marginal (by status, by type, by gap reason, never crossed), so a lot is one graph x status or one graph x gap
// reason, not one type. A per-element source with more elements than LIMITS.pendingElementsPerSource becomes a lot.
// Graphs of the ontologies workshop and governance give no lots: their pending items are the rows below.
//
// | Source                                                          | Item        | Nature              | Audience                                     |
// |-----------------------------------------------------------------|-------------|---------------------|----------------------------------------------|
// | workshop question, state to_do or expert_to_find                | per element | question_to_ask     | the element it concerns, else workshop       |
// | element in contradiction (any graph but workshop, governance)   | per element | question_to_ask     | business + technical when code evidence and  |
// |                                                                 |             |                     | a human (human evidence or a contradicts     |
// |                                                                 |             |                     | link from a workshop answer) oppose; else    |
// |                                                                 |             |                     | the ontology's                               |
// | process element in hypothesis: task, gateway, event, lane, data | per element | agent_work          | technical (looked for in the code first;     |
// | object, link (implemented_by, uses_data, flows); a lot of nodes |             |                     | DECISIONS 25.10: the nature follows the      |
// | or of links above the cap                                       |             |                     | triage agent_resolvable)                     |
// | element of a process, functional or initiative graph whose      | per element | question_to_ask     | business (only a person can say; its reason  |
// | verdict is unresolvable (hypothesis, or a realisation to verify;| (a lot      |                     | is the agent's note; DECISIONS 25.10)        |
// | an initiative's questions and gates are listed above already)   | above the   |                     |                                              |
// |                                                                 | cap)        |                     |                                              |
// | gaps missing_source, unresolved_target, external_dependency,     | lot         | material_to_provide | technical for missing_source, else the       |
// | unsupported_format (by gap reason), except the next row         |             |                     | ontology's (database, data_access: technical)|
// | gaps unresolved_target, external_dependency, unsupported_format  | lot         | agent_work          | the ontology's (technical)                   |
// | of a technical, data_access, web_ui or transaction_engine graph |             |                     |                                              |
// | (library calls, a language or format no reader handles yet: an  |             |                     |                                              |
// | indexer or a reader to add resolves them; docs/OFBIZ-PLATFORM-  |             |                     |                                              |
// | BRIEF.md decision 3)                                            |             |                     |                                              |
// | gaps parse_failure, ambiguity, unresolved_anchor,               | lot         | agent_work          | the ontology's                               |
// | below_threshold, other                                          |             |                     |                                              |
// | initiative impact at hypothesis or to_confirm (in the initiative | per element | question_to_ask     | business (the expert confirms or refutes    |
// | graph; under an application anchor, the impacts anchored on it)  |             |                     | the change)                                  |
// | initiative anchoring_point at hypothesis (same scopes)           | per element | question_to_ask     | technical (the architect qualifies it)       |
// | initiative epic at hypothesis (same scopes)                      | per element | question_to_ask     | business (the expert confirms the grouping)  |
// | initiative gate at hypothesis                                   | per element | governance_decision | governance (a gate to pronounce)             |
// | hypotheses of a graph other than process (for an initiative     | lot         | agent_work          | technical (missing code evidence); the       |
// | graph: what is not a question or a gate above)                  |             |                     | ontology's for an initiative graph           |
// | to_confirm elements (initiative: what is not an impact)         | lot         | agent_work          | the ontology's                               |
// | node at asserted whose realisation is unverified (realized_link_ | per element | agent_work          | technical (an agent checks the link in the   |
// | level hypothesis: every realising link is a guess), in a graph  |             |                     | code; FRONTEND-ROUND4-BRIEF decision 1b)     |
// | that is not a code graph (their nodes are the readers' own);    | (a lot      |                     |                                              |
// | one class per graph, unfolded by find_elements with level_basis | above the   |                     |                                              |
// |                                                                 | cap)        |                     |                                              |
// | workshop note, state open, reason free_answer or follow_up      | per element | agent_work          | the element it concerns, else workshop       |
// | submission in pending_review                                    | submission  | governance_decision | governance                                   |
// | proposal open (awaits instruction) or instructed (awaits        | per element | governance_decision | governance                                   |
// | decision)                                                       |             |                     |                                              |
//
// The nature follows the triage (DECISIONS 25.10): an agent_resolvable item is agent work, whatever its source, so that
// it shows only in the second pass and never among the questions for a person.
// Verdicts of a second agentic pass (FRONTEND-ROUND4-BRIEF decision 1a): a verdict (unresolvable or resolved) takes out
// of the queue the per-element items of agent work whose triage is not human, and the lot members (the counters net of
// the unresolvable and resolved ones, GraphCounts.unresolvable and .resolved; a lot says how many it left out in
// lot.judged, so that its count and its listing with the verdict filter agree, R2). A question to ask, a governance
// decision or a human item is listed
// whatever its verdict, with the verdict in the item: a verdict never hides what only a person can answer. So the
// per-element reads of the contradictions, the process hypotheses and the initiative questions and gates read every
// element, and the lot counts stay net. What an agent judged unresolvable in a process, functional or initiative graph
// comes back as a question for a person (DECISIONS 25.10): triage human, audience business, the verdict's note as its
// reason, an interview as its action; resolved keeps it out. Read per graph and status (hypothesis, and asserted for
// the realisations to verify), seeking the status partition with the verdict as a filter, only when the graph's
// counters hold unresolvable elements of that status; above the cap one lot, unfolded with the verdict filter.
// A realisation to verify (decision 1b) is read per element up to the cap per graph, else one lot; index
// node_graph_status_id, status asserted. Either way the class is unfolded by find_elements {graph_id, kind: node,
// level_basis: realized_unverified} (DECISIONS 25.7), and every item of it carries that same resolve.
// Not listed: refuted elements (settled), notes of reason expert_to_find (their question is the item), orphaned
// links that are not declared gaps (they show in the to_confirm or gap counters of list_gaps). The hub does not
// record that an elevation searched a link and found nothing (PILOT-REPORT), so "searched and not found" hypotheses
// cannot be told from never-searched ones: both are the hypothesis lot, agent work for the elevation.
// Under an application anchor that contains applications (anchors@1.1.0, link application_contains, one level, at most
// 200), the partition is the graphs scoped on the platform and on each contained application (containment.ts); the lots
// name their graph as ever, so the queue of a platform is the queue of its sub-applications too.
// An initiative graph is scoped on a project anchor, so an application's queue holds no initiative graph: under an
// application anchor, the impacts, anchoring points and epics whose anchor_ref is that application are read from
// outside the partition (index node_anchor_ref_id), so that the frontend's interview preparation offers them. The counters are marginal, so the
// hypothesis and to_confirm lots of an initiative graph count what the impacts and gates listed leave, and unfold every
// element of that status (impacts and gates included).
// "The ontology's" audience is audienceOf (the ontology's audience key, else compose/config/audiences.yaml); when
// both are empty: business for a question, technical for material or agent work, governance for governance.
//
// Score (a bounded structural count, never a prediction), computed for the per-element items of the queue in three
// batched reads, whatever the number of items:
// - direct_dependants: elements (nodes and links) whose status is below asserted (hypothesis, to_confirm,
//   contradiction) one hop away along implements, depends_on and precedes links, both directions; for a link item,
//   its two endpoints. chain_dependants: the same, one hop further (two hops in all, LIMITS.pendingScoreDepth).
//   Anchors are never counted. A workshop item scores the element it concerns.
// - path_bonus: PATH_BONUS when the element is the only weak link of a task -> code -> table path, that is: the
//   element is a process task, an implemented_by link or a uses_data link, it is below asserted, and for its task T
//   there is a pair (implemented_by link L1 from code C to T, uses_data link L2 from T to table D) in which every
//   other element of {T, L1, C, L2, D} has status asserted. Raising the element then completes the path.
// - truncated: a read hit LIMITS.pendingScoreLinks rows; the counts are lower bounds. The reads are shared by the
//   items, so a cut read flags every item it served.
// A lot scores its count. A submission scores its item count; a proposal scores 0.
//
// Order: nature (question_to_ask, material_to_provide, agent_work, governance_decision), then the per-element items
// before the lots (a lot's score is a count, which would otherwise bury the open notes under the technical lots),
// then score descending, then id. Pages by offset over this order (the queue is bounded); counts are those of the
// whole queue before the natures and audiences filters.
//
// Triage (docs/TRIAGE-MAPS-BRIEF.md decision 2): every item also says what it is worth, whatever its nature. Decided by
// triageOf below from the graph's ontology, the lot's status and gap reason, or the element's status:
// | out_of_perimeter | external_dependency of a code graph (libraries, platform code): nothing to do; hidden unless the    |
// |                  | triage filter names it, still counted by counts.by_triage                                           |
// | reader_to_add    | unsupported_format of a code graph; unresolved_target of a web_ui or transaction_engine graph (the  |
// |                  | reader does not read the format or the link to the other graph)                                     |
// | reader_to_improve| unresolved_target of a technical or data_access graph; hypotheses of a code graph (what a         |
// |                  | deterministic reader wrote on a guess: CodeGraph's inferred calls, the screens reader's decorators  |
// |                  | and menus): the reader reads the source but lacks a rule (DECISIONS 25.7); triage_text names it     |
// | agent_resolvable | what needs judgment: hypotheses of a process, functional or initiative graph (initiative impacts,   |
// |                  | anchoring points, epics and gates stay human); a realisation to verify: a second agentic pass can   |
// |                  | look for the evidence; the item carries resolve (the skill kanopai-write and the unfold of its    |
// |                  | class: a lot's own, a process node's graph x status x type, a realisation's level_basis class)      |
// | human            | the rest: contradictions, to_confirm, material of a non-code graph, workshop items, governance      |
// The triage filter keeps the named classes; without it every class but out_of_perimeter is returned. The counts (total,
// by_nature, by_audience, by_triage) are those of the whole queue.
// The triage sentence is a field of its own (triage_text, DECISIONS 25.7), never glued to the reason: null on a human
// item; for reader_to_improve, the rule the reader lacks, chosen from the graph's ontology and the elements' attributes
// (the samples of a lot: the screens reader's mechanisms). The page says each class's sentence once in `groups`. The
// suggested action of the classes other than human is the triage's: a human item keeps its own texts (a workshop
// question's text is kept as written), and so does a realisation to verify (its texts say what to check).
//
// Texts: reason, suggested_action, triage_text and score.explanation come from the message table of
// pending-messages.ts, in the language of the server (KANOPAI_LANGUAGE, ReadContext.language), in the client's words:
// queueTexts puts the system values of the call sites in words (a type, a status, a gap reason, a workshop state) and
// names each graph by its readable name (graphNamesOf: its ontology and its scope's anchor name, else its id quoted).
import type {
  Audience,
  GapReason,
  GraphCounts,
  PendingDecision,
  PendingElementRef,
  PendingFamily,
  PendingLot,
  PendingNature,
  PendingResolve,
  PendingScore,
  PendingTriage,
  PendingTriageGroup,
  RelationClass,
  ReviewReason,
  Status,
  ToolInputs,
  ToolOutputs,
} from "../contract/index.ts";
import {
  AUDIENCES,
  GOVERNANCE_GRAPH_ID,
  LIMITS,
  PENDING_NATURES,
  PENDING_TRIAGES,
  REALIZED_UNVERIFIED_BASIS,
  REL_TYPE,
  RESOLVE_SKILL,
} from "../contract/index.ts";
import { anchorNodeId, KanopaiError } from "../core/index.ts";
import { audienceOf } from "../ontology/index.ts";
import type { StoredElement } from "../store/index.ts";
import {
  audienceValue,
  pageLimit,
  pendingNatureValue,
  pendingTriageValue,
  relTypes,
  requiredString,
} from "./bounds.ts";
import { containedApplications } from "./containment.ts";
import { decodeCursor, encodeCursor } from "./cursor.ts";
import {
  ANCHORS,
  anchorIdValue,
  applyingGraphs,
  cypherInt,
  type Fetched,
  fetchElement,
  fetchGraph,
  type GraphInfo,
  graphsScopedOn,
  props,
  query,
  type ReadContext,
  type Row,
  resolveRef,
} from "./db.ts";
import { graphNamesOf } from "./graph-names.ts";
import {
  DEFAULT_LANGUAGE,
  type Language,
  type PendingMessageKey,
  pendingText,
  quoted,
  word,
  words,
} from "./pending-messages.ts";
import { hopQuery } from "./traverse.ts";
import {
  countsWithoutJudged,
  excludedByVerdict,
  judgedIn,
  notUnresolvableCypher,
  realizationCypher,
  storedVerdict,
} from "./verdicts.ts";
import { type Props, storedLink, storedNode, str } from "./views.ts";

export const PATH_BONUS = 10;
const WEAK: ReadonlySet<string> = new Set(["hypothesis", "to_confirm", "contradiction"]);
const SCORE_CLASSES: readonly RelationClass[] = ["implements", "depends_on", "precedes"];
const MATERIAL_REASONS: ReadonlySet<GapReason> = new Set([
  "missing_source",
  "unresolved_target",
  "external_dependency",
  "unsupported_format",
]);
/**
 * Code graphs: their unresolved callees, external dependencies and unsupported formats are resolved by tools (an
 * indexer, a reader), not provided by people.
 */
const CODE_ONTOLOGIES: ReadonlySet<string> = new Set([
  "technical",
  "data_access",
  "web_ui",
  "transaction_engine",
  "batch",
]);
/**
 * Graphs written by a reader of the code: what they miss is a reader to add (a language, a format, a link to another
 * graph), never material to provide (docs/OFBIZ-PLATFORM-BRIEF.md decision 3: the source of an open-source system is there).
 */
const READER_ONTOLOGIES: ReadonlySet<string> = new Set(["web_ui", "transaction_engine"]);
const CODE_RESOLVABLE: ReadonlySet<GapReason> = new Set([
  "unresolved_target",
  "external_dependency",
  "unsupported_format",
]);
/** Graphs whose hypotheses a second agentic pass can look for evidence of (initiative: its lots of needs, briefs, links). */
const AGENT_HYPOTHESIS: ReadonlySet<string> = new Set([...CODE_ONTOLOGIES, "process", "functional", "initiative"]);
/** Graphs whose elements an agent judged unresolvable come back as questions for a person (DECISIONS 25.10). */
const ASK_WHEN_UNRESOLVABLE: ReadonlySet<string> = new Set(["process", "functional", "initiative"]);
const NO_LOTS: ReadonlySet<string> = new Set(["workshop", "governance"]);
const WORKSHOP = "workshop";
const PROCESS = "process";
const INITIATIVE = "initiative";
const NATURE_RANK = new Map<PendingNature, number>(PENDING_NATURES.map((n, k) => [n, k]));

/** What to provide for a gap reason of MATERIAL_REASONS (the texts are in pending-messages.ts). */
const MATERIAL_TEXT: Partial<Record<GapReason, PendingMessageKey>> = {
  missing_source: "material_missing_source",
  unresolved_target: "material_unresolved_target",
  external_dependency: "material_external_dependency",
  unsupported_format: "material_unsupported_format",
};

/** The texts of the queue in the language of the server (KANOPAI_LANGUAGE, docs/FRONTEND-ROUND3-BRIEF.md). */
type Texts = (key: PendingMessageKey, values?: Readonly<Record<string, string | number>>) => string;

/**
 * The texts of the queue in a language, the system values of the call sites put in the client's words (DECISIONS
 * 25.7): graph (an id) becomes the graph's readable name (graphName, else the id in quotes), type an element type,
 * status a status (a group of elements for a family label), state a workshop state, reason a gap reason (a note's
 * reason for the note keys), ontology an ontology, reader the reader of an ontology. Every other value is kept.
 */
export function queueTexts(language: Language, graphName: (graph: string) => string | null = () => null): Texts {
  const client = (key: PendingMessageKey, name: string, v: string | number): string | number => {
    if (typeof v !== "string") return v;
    switch (name) {
      case "graph":
        return graphName(v) ?? quoted(language, v);
      case "type":
        return word(language, "type", v);
      case "status":
        return word(language, key === "family_generic_status" ? "status_group" : "status", v);
      case "state":
        return word(language, "workshop_state", v);
      case "reason":
        return word(language, key.startsWith("note_") ? "note_reason" : "gap_reason", v);
      case "ontology":
        return word(language, "ontology", v);
      case "reader":
        return word(language, "reader", v);
      default:
        return v;
    }
  };
  return (key, values = {}) =>
    pendingText(
      language,
      key,
      Object.fromEntries(Object.entries(values).map(([name, v]) => [name, client(key, name, v)])),
    );
}

function textsOf(ctx: ReadContext, graphName?: (graph: string) => string | null): Texts {
  return queueTexts(ctx.language ?? DEFAULT_LANGUAGE, graphName);
}

const explainElement = (t: Texts) => t("score_element", { bonus: PATH_BONUS });

/**
 * What the triage adds to an item: its sentence (triage_text, DECISIONS 25.7; for reader_to_improve, readerRule picks
 * it) and its suggested action. A human item keeps its own texts and has no triage sentence.
 */
const TRIAGE_TEXT: Partial<Record<PendingTriage, { text: PendingMessageKey; action: PendingMessageKey }>> = {
  out_of_perimeter: { text: "triage_out_of_perimeter_reason", action: "triage_out_of_perimeter_action" },
  reader_to_add: { text: "triage_reader_to_add_reason", action: "gap_reader_action" },
  reader_to_improve: { text: "triage_reader_to_improve_group", action: "triage_reader_to_improve_action" },
  agent_resolvable: { text: "triage_agent_resolvable_reason", action: "triage_agent_resolvable_action" },
};

/** The sentence of each triage class, said once per group of the page (PendingTriageGroup.text). */
const GROUP_TEXT: Readonly<Record<PendingTriage, PendingMessageKey>> = {
  human: "triage_human_group",
  agent_resolvable: "triage_agent_resolvable_reason",
  reader_to_improve: "triage_reader_to_improve_group",
  reader_to_add: "triage_reader_to_add_reason",
  out_of_perimeter: "triage_out_of_perimeter_reason",
};

/** The screens reader's mechanisms whose location a context parameter gives (demo/ofbiz/screens, includeEnd). */
const CONTEXT_LOCATION_MECHANISMS: ReadonlySet<string> = new Set(["decorator_screen", "include_menu"]);

/** The mechanisms an element's attributes name (web_ui links carry `mechanisms`, a list, or `mechanism`). */
function mechanismsOf(p: Readonly<Record<string, unknown>>): string[] {
  const list = Array.isArray(p.mechanisms) ? p.mechanisms : [];
  const one = typeof p.mechanism === "string" ? [p.mechanism] : [];
  return [...list, ...one].filter((m): m is string => typeof m === "string");
}

/**
 * The sentence of a reader_to_improve item: the rule the reader lacks, chosen from the graph's ontology and the
 * elements' attributes (the item's element, or the samples of a lot). The code reader: type the receiver of a call.
 * The screens reader, when the elements are decorators or menus whose location a context parameter gives: one link per
 * web application. Otherwise a sentence that names the reader.
 */
function readerRule(t: Texts, ontology: string, mechanisms: readonly string[]): string {
  if (ontology === "technical") return t("reader_rule_receiver");
  if (ontology === "web_ui" && mechanisms.some((m) => CONTEXT_LOCATION_MECHANISMS.has(m))) {
    return t("reader_rule_context_location");
  }
  return t("reader_rule_generic", { reader: ontology });
}

type ItemDraft = Omit<PendingDecision, "score" | "triage" | "resolve">;

function gapTriage(ontology: string, reason: GapReason | null): PendingTriage {
  if (!CODE_ONTOLOGIES.has(ontology)) return "human";
  if (reason === "external_dependency") return "out_of_perimeter";
  if (reason === "unsupported_format") return "reader_to_add";
  // DECISIONS 25.7: the code reader reads the source but cannot resolve these calls (untyped receivers): a rule to add
  // to that reader, not a pass of an agent. A screens or services reader misses the link to another graph: a reader to add.
  if (reason === "unresolved_target") return READER_ONTOLOGIES.has(ontology) ? "reader_to_add" : "reader_to_improve";
  return "human";
}

/** The triage of an item (module header); ontologyOf gives the ontology of a graph of the partition, "" otherwise. */
function triageOf(it: ItemDraft, ontologyOf: (graph: string) => string): PendingTriage {
  if (it.submission || it.proposal || it.concerns) return "human";
  const lot = it.lot;
  if (lot) {
    const ontology = ontologyOf(lot.graph_id);
    if (lot.status === "gap") return gapTriage(ontology, lot.gap_reason);
    if (lot.status !== "hypothesis" || !AGENT_HYPOTHESIS.has(ontology)) return "human";
    // DECISIONS 25.7: a code graph's hypotheses are what its deterministic reader guessed (inferred calls, decorators
    // and menus located by a context parameter): a reading rule settles them, not an agent's judgment.
    if (CODE_ONTOLOGIES.has(ontology)) return "reader_to_improve";
    // The initiative lots with a type are the questions and gates that overflowed the cap: they are asked of a person.
    return ontology === INITIATIVE && lot.type !== null ? "human" : "agent_resolvable";
  }
  const e = it.element;
  if (e?.status !== "hypothesis") return "human";
  const ontology = ontologyOf(e.graph_id);
  if (CODE_ONTOLOGIES.has(ontology)) return "reader_to_improve";
  return ontology !== INITIATIVE && AGENT_HYPOTHESIS.has(ontology) ? "agent_resolvable" : "human";
}

/**
 * The family of a lot or class of elements of the second pass: the lots that share an ontology, a status, a gap reason
 * and a kind, across the graphs of the perimeter (docs/ux-review/2026-10-22-results-and-reliability.md, section 3). The
 * data access graphs read the same code as the technical ones, and the review's table counts their unresolved calls
 * in the family of the code's (63,982 = 63,965 + 17): they share its family, whose ontology is technical. The label
 * is the message table's; an ontology the table does not name falls back to a generic label.
 */
export function familyOf(
  t: Texts,
  graphOntology: string,
  status: Status | null,
  gapReason: GapReason | null,
  kind: PendingLot["kind"],
): PendingFamily {
  const ontology = graphOntology === "data_access" ? "technical" : graphOntology;
  let label: string;
  if (status === "gap" && gapReason === "unresolved_target" && ontology === "technical") {
    label = t("family_technical_unresolved");
  } else if (status === "hypothesis" && ontology === "technical") label = t("family_technical_hypothesis");
  else if (status === "hypothesis" && ontology === "web_ui") label = t("family_web_ui_hypothesis");
  else if (status === "hypothesis" && ontology === PROCESS) {
    label = kind === "link" ? t("family_process_links") : t("family_process_nodes");
  } else if (status === "asserted") label = t("family_unverified_realization");
  else if (status === "gap" && gapReason !== null) label = t("family_generic_gap", { ontology, reason: gapReason });
  else label = t("family_generic_status", { ontology, status: status ?? "-" });
  return {
    key: `${ontology}:${status ?? "-"}:${gapReason ?? "-"}:${kind}`,
    label,
    ontology,
    status,
    gap_reason: gapReason,
    kind,
  };
}

/** The class of the realisations to verify of a graph (DECISIONS 25.7): one unfold for the lot and for every item. */
function unverifiedUnfold(graph: string): PendingLot["unfold"] {
  return {
    operation: "find_elements",
    arguments: { graph_id: graph, kind: "node", level_basis: REALIZED_UNVERIFIED_BASIS },
    cursor: null,
  };
}

/**
 * The second pass on an item (R4): the skill and, as its arguments, the lot's unfold verbatim (operation and arguments,
 * the cursor null: a run starts at the first element) with the family and the triage. For an element that is not in a
 * lot the unfold is the class it belongs to, so that the items of a class carry the same arguments and a group never
 * makes one target per element (DECISIONS 25.7): a node's class is its graph, status and type (the gateways, the
 * events, the lanes of a process: one unfold per type), a link's its graph, status and kind; a realisation to verify
 * unfolds the realisations to verify of its graph (find_elements with level_basis).
 */
function resolveOf(it: ItemDraft, t: Texts, ontologyOf: (graph: string) => string, unverified = false): PendingResolve {
  const lot = it.lot;
  if (lot) {
    return {
      skill: RESOLVE_SKILL,
      arguments: {
        operation: lot.unfold.operation,
        arguments: { ...lot.unfold.arguments },
        cursor: null,
        family: familyOf(t, ontologyOf(lot.graph_id), lot.status, lot.gap_reason, lot.kind),
        triage: "agent_resolvable",
      },
    };
  }
  const e = it.element as PendingElementRef;
  const family = familyOf(t, ontologyOf(e.graph_id), e.status, null, e.kind);
  const unfold: PendingLot["unfold"] = unverified
    ? unverifiedUnfold(e.graph_id)
    : {
        operation: "list_gaps",
        arguments:
          e.kind === "node"
            ? { graph_id: e.graph_id, statuses: [e.status], kind: e.kind, type: e.type }
            : { graph_id: e.graph_id, statuses: [e.status], kind: e.kind },
        cursor: null,
      };
  return {
    skill: RESOLVE_SKILL,
    arguments: { ...unfold, arguments: { ...unfold.arguments }, family, triage: "agent_resolvable" },
  };
}

/** A queue item before its score and samples. */
interface Candidate {
  item: ItemDraft;
  score: PendingScore | null;
  /** Per-element items: the element whose dependants are counted (the concerned element for workshop items). */
  scored: Fetched | null;
  /** A realisation to verify (FRONTEND-ROUND4-BRIEF decision 1b): its triage and resolve are its own, its texts kept. */
  unverified?: boolean;
  /** What an agent judged unresolvable, asked of a person (DECISIONS 25.10): triage human, whatever its status. */
  unsettled?: boolean;
}

export interface PendingDeps {
  listGaps(i: ToolInputs["list_gaps"]): Promise<ToolOutputs["list_gaps"]>;
  findElements(i: ToolInputs["find_elements"]): Promise<ToolOutputs["find_elements"]>;
}

function fixedScore(total: number, explanation: string): PendingScore {
  return { total, direct_dependants: 0, chain_dependants: 0, path_bonus: 0, truncated: false, explanation };
}

function statusOf(p: Props): Status {
  return (str(p, "status") ?? "hypothesis") as Status;
}

function isWeak(p: Props): boolean {
  return WEAK.has(statusOf(p));
}

function elementRef(e: StoredElement): PendingElementRef {
  const p = e.props;
  const key = str(p, "natural_key") ?? "";
  return {
    id: e.id,
    kind: e.kind,
    graph_id: str(p, "graph_id") ?? "",
    type: (e.kind === "link" ? str(p, "link_type") : str(p, "type")) ?? "",
    natural_key: key,
    label: str(p, "label") ?? key,
    status: statusOf(p),
  };
}

function oneLine(text: string, max = 200): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

function ordered(list: Iterable<Audience>): Audience[] {
  const set = new Set(list);
  return AUDIENCES.filter((a) => set.has(a)).slice(0, 2);
}

function fallbackAudience(nature: PendingNature): Audience[] {
  if (nature === "question_to_ask") return ["business"];
  if (nature === "governance_decision") return ["governance"];
  return ["technical"];
}

/**
 * The counters net of the elements whose verdict is unresolvable or resolved (TRIAGE-MAPS-BRIEF decision 3, R2 of
 * FRONTEND-ROUND4-BRIEF decision 3c): they leave the lots, as they leave the per-element reads of agent work.
 */
function counts(g: GraphInfo): GraphCounts {
  return countsWithoutJudged(g.view.counts);
}

/** What GraphCounts.unresolvable and .resolved subtract: an element counted there is not counted in a lot. */
function countedAsJudged(f: Fetched): boolean {
  return excludedByVerdict(f.element.props);
}

type Judged = NonNullable<PendingLot["judged"]>;
const NOT_JUDGED: Judged = { unresolvable: 0, resolved: 0 };

/** The judged elements among those read. */
function judgedAmong(list: readonly Fetched[]): Judged {
  const of = (verdict: string) => list.filter((f) => f.element.props.agent_verdict === verdict).length;
  return { unresolvable: of("unresolvable"), resolved: of("resolved") };
}

const plus = (a: Judged, b: Judged): Judged => ({
  unresolvable: a.unresolvable + b.unresolvable,
  resolved: a.resolved + b.resolved,
});
const minus = (a: Judged, b: Judged): Judged => ({
  unresolvable: Math.max(0, a.unresolvable - b.unresolvable),
  resolved: Math.max(0, a.resolved - b.resolved),
});

/**
 * FRONTEND-ROUND4-BRIEF decision 1a: a verdict takes out of the queue agent work only (a per-element agent_work item
 * whose triage is not human); a question, a governance decision or a human item stays, with its verdict.
 */
function leavesByVerdict(it: ItemDraft, triage: PendingTriage, p: Props): boolean {
  return it.nature === "agent_work" && triage !== "human" && excludedByVerdict(p);
}

/** Counters are known when apply wrote counts_json; otherwise a source is queried instead of skipped. */
function countsKnown(g: GraphInfo): boolean {
  return g.props.counts_json !== undefined && g.props.counts_json !== null;
}

function decodeOffsetCursor(cursor: string | undefined): number {
  const c = decodeCursor<{ k?: unknown; o?: unknown }>(cursor);
  if (c === null) return 0;
  if (typeof c !== "object" || c.k !== "pending" || typeof c.o !== "number" || !Number.isInteger(c.o) || c.o < 0) {
    throw new KanopaiError(
      "INVALID_ARGUMENT",
      "invalid cursor for this operation",
      "Pass next_cursor exactly as the previous page returned it, or omit cursor for the first page.",
    );
  }
  return c.o;
}

function enumList<T>(value: unknown, name: string, check: (v: unknown) => T): T[] | null {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value)) throw new KanopaiError("INVALID_ARGUMENT", `${name} must be a list`);
  return value.length === 0 ? null : [...new Set(value.map(check))];
}

export async function listPendingDecisions(
  ctx: ReadContext,
  deps: PendingDeps,
  raw: ToolInputs["list_pending_decisions"],
): Promise<ToolOutputs["list_pending_decisions"]> {
  const i = raw ?? ({} as ToolInputs["list_pending_decisions"]);
  const hasGraph = i.graph_id !== undefined && i.graph_id !== null;
  const hasAnchor = i.anchor_id !== undefined && i.anchor_id !== null;
  if (!hasGraph && !hasAnchor) {
    throw new KanopaiError(
      "PARTITION_REQUIRED",
      "list_pending_decisions needs graph_id or anchor_id: reads never scan the whole hub",
    );
  }
  if (hasGraph && hasAnchor) throw new KanopaiError("INVALID_ARGUMENT", "give exactly one of graph_id and anchor_id");
  const limit = pageLimit(i.limit, LIMITS.pendingPageMax);
  const natures = enumList(i.natures, "natures", pendingNatureValue);
  const audiences = enumList(i.audiences, "audiences", audienceValue);
  const triages = enumList(i.triage, "triage", pendingTriageValue);
  const offset = decodeOffsetCursor(i.cursor);
  const cap = LIMITS.pendingElementsPerSource;
  const language = ctx.language ?? DEFAULT_LANGUAGE;
  // Filled once the partition is known; the texts read it when they are written (DECISIONS 25.7).
  let graphNames = new Map<string, string>();
  const t = textsOf(ctx, (graph) => graphNames.get(graph) ?? null);
  const explainLot = t("score_lot");

  let graphs: GraphInfo[];
  let anchorId: string | null = null;
  // The anchor, then the applications it contains (anchors@1.1.0): a platform's queue is that of its sub-applications too.
  let anchors: string[] = [];
  let containedLeftOut = 0;
  if (hasGraph) {
    graphs = [await fetchGraph(ctx, requiredString(i.graph_id, "graph_id"))];
  } else {
    anchorId = anchorIdValue(i.anchor_id);
    if (!(await fetchElement(ctx, anchorNodeId(anchorId)))) {
      throw new KanopaiError("NOT_FOUND", `anchor ${anchorId} does not exist`, "find_anchors lists the anchors.");
    }
    const contained = await containedApplications(ctx, anchorId);
    containedLeftOut = contained.left_out;
    anchors = [anchorId, ...contained.ids];
    const scoped = new Map<string, GraphInfo>();
    for (const a of anchors) for (const g of await graphsScopedOn(ctx, a)) scoped.set(g.view.id, g);
    graphs = [...scoped.values()].sort((a, b) => (a.view.id < b.view.id ? -1 : a.view.id > b.view.id ? 1 : 0));
  }
  graphNames = await graphNamesOf(ctx, graphs);

  const ontologyAudience = (ontology: string, version?: string): Audience[] =>
    audienceOf(ctx.catalog, ctx.audiences, ontology, version || undefined);
  const graphAudience = (g: GraphInfo) => ontologyAudience(g.view.ontology, g.view.ontology_version);
  const elementAudience = (p: Props): Audience[] =>
    ontologyAudience(str(p, "ontology") ?? "", str(p, "ontology_version") ?? undefined);

  const candidates: Candidate[] = [];

  // --- Status sources: per element up to the cap, else a lot unfolded by list_gaps. Their items are questions (or, for
  // the process events, lanes and links, agent work the final filter takes out when judged): every element is read,
  // whatever its verdict (module header).
  /** filter: a predicate on n added to the seek (the verdict of the unsettled source), with its parameters. */
  async function statusNodes(
    graph: string,
    status: Status,
    filter = "",
    params: Record<string, unknown> = {},
  ): Promise<Fetched[]> {
    const rows = await query(
      ctx,
      [
        `MATCH (n:Node) USING INDEX SEEK n:Node(graph_id, status, retired, id) WHERE n.graph_id = $graph AND n.status = $status AND n.retired = false AND n.id > $after${filter}`,
        "WITH n ORDER BY n.graph_id, n.status, n.retired, n.id LIMIT $limit RETURN properties(n) AS n",
      ].join("\n"),
      { ...params, graph, status, after: "", limit: cypherInt(cap + 1) },
    );
    return rows.map((row) => ({ element: storedNode(props(row, "n")) }));
  }

  async function statusLinks(g: GraphInfo, status: Status, max: number, filter = ""): Promise<Fetched[]> {
    const out: Fetched[] = [];
    for (const cls of Object.keys(REL_TYPE) as RelationClass[]) {
      if (countsKnown(g) && (counts(g).by_class[cls] ?? 0) === 0) continue;
      const rel = REL_TYPE[cls];
      const rows = await query(
        ctx,
        [
          `MATCH (s)-[r:${rel}]->(t) USING INDEX SEEK r:${rel}(graph_id, status, retired, id) WHERE r.graph_id = $graph AND r.status = $status AND r.retired = false AND r.id > $after${filter}`,
          "WITH s, r, t ORDER BY r.graph_id, r.status, r.retired, r.id LIMIT $limit",
          "RETURN properties(r) AS link, type(r) AS rel, properties(s) AS source, properties(t) AS target",
        ].join("\n"),
        { graph: g.view.id, status, after: "", limit: cypherInt(max + 1 - out.length) },
      );
      for (const row of rows) {
        const source = storedNode(props(row, "source"));
        const target = storedNode(props(row, "target"));
        out.push({
          element: storedLink(props(row, "link"), String(row.rel), source.id, target.id),
          source,
          target,
        });
      }
      if (out.length > max) break;
    }
    return out;
  }

  function statusLot(
    g: GraphInfo,
    status: Status,
    nature: PendingNature,
    kind: PendingLot["kind"],
    count: number,
    audience: Audience[],
    reason: string,
    action: string,
    type: string | null = null,
    judged: Judged = NOT_JUDGED,
  ): Candidate {
    const args: Record<string, unknown> = { graph_id: g.view.id, statuses: [status] };
    if (kind !== "both") args.kind = kind;
    if (type !== null) args.type = type;
    return {
      item: {
        id: `lot:${g.view.id}:${nature}:${status}${kind === "both" ? "" : `:${kind}`}${type === null ? "" : `:${type}`}`,
        nature,
        audience,
        element: null,
        concerns: null,
        lot: {
          graph_id: g.view.id,
          kind,
          type,
          status,
          gap_reason: null,
          state: null,
          count,
          judged,
          samples: [],
          unfold: { operation: "list_gaps", arguments: args, cursor: null },
        },
        submission: null,
        proposal: null,
        reason,
        suggested_action: action,
      },
      score: fixedScore(count, explainLot),
      scored: null,
    };
  }

  async function statusSource(
    g: GraphInfo,
    status: "contradiction" | "hypothesis",
    element: (f: Fetched) => Candidate,
    lot: (kind: PendingLot["kind"], count: number, judged: Judged) => Candidate,
  ): Promise<void> {
    // The switch reads every element (raw counters); a lot counts its members net of the verdicts (counts) and says
    // how many verdicts it leaves out (the counters of the status, less the judged nodes already read for a link lot).
    const total = g.view.counts.by_status[status] ?? 0;
    const net = counts(g).by_status[status] ?? 0;
    if (countsKnown(g) && total === 0) return;
    const nodes = await statusNodes(g.view.id, status);
    const netOf = (list: Fetched[]) => list.filter((f) => !countedAsJudged(f)).length;
    const judgedOfStatus = judgedIn(g.view.counts, { status });
    if (nodes.length > cap) {
      candidates.push(lot("both", Math.max(net, netOf(nodes)), judgedOfStatus));
      return;
    }
    candidates.push(...nodes.map(element));
    const linkTotal = countsKnown(g) ? total - nodes.length : null;
    const netLinks = Math.max(0, net - netOf(nodes));
    const judgedLinks = minus(judgedOfStatus, judgedAmong(nodes));
    if (linkTotal !== null && linkTotal <= 0) return;
    if (linkTotal !== null && linkTotal > cap) {
      candidates.push(lot("link", netLinks, judgedLinks));
      return;
    }
    const links = await statusLinks(g, status, cap);
    if (links.length > cap) candidates.push(lot("link", Math.max(netLinks, netOf(links)), judgedLinks));
    else candidates.push(...links.map(element));
  }

  function elementCandidate(f: Fetched, nature: PendingNature, reason: string, action: string): Candidate {
    return {
      item: {
        id: f.element.id,
        nature,
        audience: elementAudience(f.element.props),
        element: elementRef(f.element),
        concerns: null,
        lot: null,
        submission: null,
        proposal: null,
        reason,
        suggested_action: action,
      },
      score: null,
      scored: f,
    };
  }

  // --- Realisations to verify (FRONTEND-ROUND4-BRIEF decision 1b): nodes at asserted whose every realising link is a
  // hypothesis. Agent work (DECISIONS 25.10): an agent checks the link in the code. Per element up to the cap (a verdict
  // takes the item out, and unsettledSource asks a person what an agent could not settle), else one lot; either way one
  // class with one unfold (find_elements with level_basis, DECISIONS 25.7).
  async function unverifiedSource(g: GraphInfo): Promise<void> {
    const graph = g.view.id;
    const match = `MATCH (n:Node) USING INDEX SEEK n:Node(graph_id, status, retired, id) WHERE n.graph_id = $graph AND n.status = $status AND n.retired = false AND n.id > $after AND ${realizationCypher("n", REALIZED_UNVERIFIED_BASIS)}`;
    const params = { graph, status: "asserted", after: "" };
    const rows = await query(
      ctx,
      `${match}\nWITH n ORDER BY n.graph_id, n.status, n.retired, n.id LIMIT $limit RETURN properties(n) AS n`,
      { ...params, limit: cypherInt(cap + 1) },
    );
    const nodes = rows.map((row) => ({ element: storedNode(props(row, "n")) }));
    if (nodes.length <= cap) {
      for (const f of nodes) {
        const c = elementCandidate(f, "agent_work", t("realized_unverified_reason"), t("realized_unverified_action"));
        c.item.audience = ["technical"];
        c.unverified = true;
        candidates.push(c);
      }
      return;
    }
    const countOf = async (clause: string): Promise<number> =>
      Number((await query(ctx, `${match}${clause}\nRETURN count(n) AS count`, params))[0]?.count) || 0;
    const count = (await countOf(` AND ${notUnresolvableCypher("n")}`)) || nodes.length;
    const judged = {
      unresolvable: await countOf(" AND n.agent_verdict = 'unresolvable'"),
      resolved: await countOf(" AND n.agent_verdict = 'resolved'"),
    };
    candidates.push({
      item: {
        id: `lot:${graph}:agent_work:asserted:node:${REALIZED_UNVERIFIED_BASIS}`,
        nature: "agent_work",
        audience: ["technical"],
        element: null,
        concerns: null,
        lot: {
          graph_id: graph,
          kind: "node",
          type: null,
          status: "asserted",
          gap_reason: null,
          state: null,
          count,
          judged,
          samples: [],
          unfold: unverifiedUnfold(graph),
        },
        submission: null,
        proposal: null,
        reason: t("realized_unverified_lot_reason", { count, graph }),
        suggested_action: t("realized_unverified_lot_action"),
      },
      score: fixedScore(count, explainLot),
      scored: null,
      unverified: true,
    });
  }

  // --- What an agent could not settle (DECISIONS 25.10): the elements of a process, functional or initiative graph whose
  // verdict is unresolvable, at hypothesis or realisations to verify, asked of a person. Read only for the statuses the
  // graph's counters hold such elements of (all when the counters are unknown); the initiative's questions and gates
  // are listed with their verdict by initiativeSources (left out here, and out of the lot's count: listedJudged).
  async function unsettledSource(
    g: GraphInfo,
    listedJudged: Record<"hypothesis" | "to_confirm", Judged>,
  ): Promise<void> {
    const graph = g.view.id;
    const judged = countsKnown(g) ? (g.view.counts.unresolvable?.by_status ?? {}) : null;
    const listed = g.view.ontology === INITIATIVE ? [...QUESTION_KINDS.map((k) => k.type), "gate"] : [];
    const unresolvable = " AND n.agent_verdict = 'unresolvable'";
    const notListed = listed.length > 0 ? " AND NOT n.type IN $listed" : "";
    for (const status of ["hypothesis", "asserted"] as const) {
      const known = judged === null ? null : (judged[status] ?? 0);
      if (known === 0) continue;
      const asserted = status === "asserted";
      const filter = `${unresolvable}${asserted ? ` AND ${realizationCypher("n", REALIZED_UNVERIFIED_BASIS)}` : notListed}`;
      const nodes = await statusNodes(graph, status, filter, { listed });
      const links =
        asserted || nodes.length > cap
          ? []
          : await statusLinks(g, status, cap - nodes.length, " AND r.agent_verdict = 'unresolvable'");
      const read = [...nodes, ...links];
      if (read.length <= cap) {
        for (const f of read) {
          const note = (storedVerdict(f.element.props)?.note ?? "").trim().replace(/[\s.;:!?]+$/, "");
          const c = elementCandidate(
            f,
            "question_to_ask",
            note === "" ? t("unsettled_reason_without_note") : t("unsettled_reason", { note: oneLine(note) }),
            t("unsettled_action"),
          );
          c.item.audience = ["business"];
          c.unsettled = true;
          candidates.push(c);
        }
        continue;
      }
      const count =
        known === null
          ? read.length
          : Math.max(read.length, known - (asserted ? 0 : listedJudged.hypothesis.unresolvable));
      const unfold: PendingLot["unfold"] = asserted
        ? {
            operation: "find_elements",
            arguments: { ...unverifiedUnfold(graph).arguments, verdict: "unresolvable" },
            cursor: null,
          }
        : {
            operation: "list_gaps",
            arguments: { graph_id: graph, statuses: [status], verdict: "unresolvable" },
            cursor: null,
          };
      candidates.push({
        item: {
          id: `lot:${graph}:question_to_ask:${status}:unresolvable`,
          nature: "question_to_ask",
          audience: ["business"],
          element: null,
          concerns: null,
          lot: {
            graph_id: graph,
            kind: asserted ? "node" : "both",
            type: null,
            status,
            gap_reason: null,
            state: null,
            count,
            samples: [],
            unfold,
          },
          submission: null,
          proposal: null,
          reason: t("unsettled_lot_reason", { count, graph }),
          suggested_action: t("unsettled_lot_action"),
        },
        score: fixedScore(count, explainLot),
        scored: null,
        unsettled: true,
      });
    }
  }

  // --- Initiative sources: impacts, anchoring points and epics (questions) and gates (governance decisions), per element up to
  // the cap, else a lot unfolded by list_gaps with the type.
  /**
   * The nodes of one type at one status, in one graph or anchored on an anchor outside the partition, up to the cap,
   * whatever their verdict (questions and gates, module header); above it, their count net of the verdicts instead (a
   * lot's members; the graph counters are by status, not by type). covered: how many of the graph's counted elements
   * of that status the items stand for (the net counters leave out the judged ones); judged: the verdicts among them.
   */
  async function typedNodes(
    scope: { graph: string } | { anchor: string; scoped: string[]; ontology: string },
    type: string,
    status: Status,
  ): Promise<{ rows: Fetched[]; overflow: number | null; covered: number; judged: Judged }> {
    const match =
      "graph" in scope
        ? "MATCH (n:Node) USING INDEX SEEK n:Node(graph_id, type, retired, id) WHERE n.graph_id = $graph AND n.type = $type AND n.retired = false AND n.id > $after AND n.status = $status"
        : "MATCH (n:Node) USING INDEX SEEK n:Node(anchor_ref, retired, id) WHERE n.anchor_ref = $anchor AND n.retired = false AND n.id > $after AND NOT n.graph_id IN $scoped AND n.ontology = $ontology AND n.type = $type AND n.status = $status";
    const order = "graph" in scope ? "n.graph_id, n.type, n.retired, n.id" : "n.anchor_ref, n.retired, n.id";
    const params = { ...scope, type, status, after: "" };
    const rows = await query(ctx, `${match}\nWITH n ORDER BY ${order} LIMIT $limit RETURN properties(n) AS n`, {
      ...params,
      limit: cypherInt(cap + 1),
    });
    const fetched = rows.map((row) => ({ element: storedNode(props(row, "n")) }));
    if (fetched.length <= cap) {
      return {
        rows: fetched,
        overflow: null,
        covered: fetched.filter((f) => !countedAsJudged(f)).length,
        judged: judgedAmong(fetched),
      };
    }
    const countOf = async (clause: string): Promise<number> =>
      Number((await query(ctx, `${match}${clause}\nRETURN count(n) AS count`, params))[0]?.count);
    const n = await countOf(` AND ${notUnresolvableCypher("n")}`);
    const overflow = Number.isFinite(n) ? n : fetched.length;
    const judged = {
      unresolvable: (await countOf(" AND n.agent_verdict = 'unresolvable'")) || 0,
      resolved: (await countOf(" AND n.agent_verdict = 'resolved'")) || 0,
    };
    return { rows: fetched, overflow, covered: overflow, judged };
  }

  /** The initiative types asked as questions: the message keys, whom the question is for, the statuses listed. */
  interface QuestionKind {
    type: string;
    audience: Audience;
    statuses: readonly ("hypothesis" | "to_confirm")[];
    reason: PendingMessageKey;
    action: PendingMessageKey;
    lotReason: PendingMessageKey;
    lotAction: PendingMessageKey;
  }
  const IMPACT: QuestionKind = {
    type: "impact",
    audience: "business",
    statuses: ["hypothesis", "to_confirm"],
    reason: "initiative_impact_reason",
    action: "initiative_impact_action",
    lotReason: "initiative_impact_lot_reason",
    lotAction: "initiative_impact_lot_action",
  };
  // FDV-BRIEF decision 4: the architect qualifies an anchoring point, the business confirms an epic.
  const ANCHORING_POINT: QuestionKind = {
    type: "anchoring_point",
    audience: "technical",
    statuses: ["hypothesis"],
    reason: "initiative_anchoring_reason",
    action: "initiative_anchoring_action",
    lotReason: "initiative_anchoring_lot_reason",
    lotAction: "initiative_anchoring_lot_action",
  };
  const EPIC: QuestionKind = {
    type: "epic",
    audience: "business",
    statuses: ["hypothesis"],
    reason: "initiative_epic_reason",
    action: "initiative_epic_action",
    lotReason: "initiative_epic_lot_reason",
    lotAction: "initiative_epic_lot_action",
  };
  const QUESTION_KINDS = [IMPACT, ANCHORING_POINT, EPIC] as const;

  function questionCandidate(kind: QuestionKind, f: Fetched, status: Status): Candidate {
    const graph = str(f.element.props, "graph_id") ?? "";
    const c = elementCandidate(f, "question_to_ask", t(kind.reason, { status, graph }), t(kind.action));
    c.item.audience = [kind.audience];
    return c;
  }

  /**
   * The elements of one question kind at a status: per element up to the cap, else a lot. Returns how many it covers
   * (net of the verdicts) and how many verdicts they hold.
   */
  async function questionSource(
    kind: QuestionKind,
    scope: { graph: string; g: GraphInfo } | { anchor: string; scoped: string[] },
    status: "hypothesis" | "to_confirm",
  ): Promise<{ covered: number; judged: Judged }> {
    const {
      rows: nodes,
      overflow,
      covered,
      judged,
    } = await typedNodes("g" in scope ? { graph: scope.graph } : { ...scope, ontology: INITIATIVE }, kind.type, status);
    if (overflow === null) {
      candidates.push(...nodes.map((f) => questionCandidate(kind, f, status)));
      return { covered, judged };
    }
    const count = overflow;
    const reason = (graph: string) => t(kind.lotReason, { count, status, graph });
    if ("g" in scope) {
      candidates.push(
        statusLot(
          scope.g,
          status,
          "question_to_ask",
          "node",
          count,
          [kind.audience],
          reason(scope.graph),
          t(kind.lotAction),
          kind.type,
          judged,
        ),
      );
      return { covered: count, judged };
    }
    // Anchored elements may come from several initiative graphs: the lot names the first and unfolds by the anchor.
    const graph = str(nodes[0]?.element.props ?? {}, "graph_id") ?? "";
    candidates.push({
      item: {
        id: `lot:${scope.anchor}:question_to_ask:${status}:node:${kind.type}`,
        nature: "question_to_ask",
        audience: [kind.audience],
        element: null,
        concerns: null,
        lot: {
          graph_id: graph,
          kind: "node",
          type: kind.type,
          status,
          gap_reason: null,
          state: null,
          count,
          judged,
          samples: [],
          unfold: {
            operation: "list_gaps",
            arguments: { anchor_id: scope.anchor, statuses: [status], type: kind.type, kind: "node" },
            cursor: null,
          },
        },
        submission: null,
        proposal: null,
        reason: reason(graph),
        suggested_action: t(kind.lotAction),
      },
      score: fixedScore(count, explainLot),
      scored: null,
    });
    return { covered: count, judged };
  }

  /**
   * Impacts, anchoring points, epics and gates of an initiative graph; returns how many elements of each status they
   * cover (net of the verdicts) and how many verdicts they hold, so that the generic lots of the status leave both out.
   */
  async function initiativeSources(g: GraphInfo): Promise<{
    hypothesis: number;
    to_confirm: number;
    judged: Record<"hypothesis" | "to_confirm", Judged>;
  }> {
    const graph = g.view.id;
    const listed = {
      hypothesis: 0,
      to_confirm: 0,
      judged: { hypothesis: NOT_JUDGED, to_confirm: NOT_JUDGED } as Record<"hypothesis" | "to_confirm", Judged>,
    };
    const has = (status: Status) => !countsKnown(g) || (counts(g).by_status[status] ?? 0) > 0;
    for (const kind of QUESTION_KINDS)
      for (const status of kind.statuses)
        if (has(status)) {
          const { covered, judged } = await questionSource(kind, { graph, g }, status);
          listed[status] += covered;
          listed.judged[status] = plus(listed.judged[status], judged);
        }
    if (!has("hypothesis")) return listed;
    const { rows: gates, overflow, covered, judged: gateJudged } = await typedNodes({ graph }, "gate", "hypothesis");
    listed.judged.hypothesis = plus(listed.judged.hypothesis, gateJudged);
    if (overflow !== null) {
      candidates.push(
        statusLot(
          g,
          "hypothesis",
          "governance_decision",
          "node",
          overflow,
          ["governance"],
          t("initiative_gate_lot_reason", { count: overflow, graph }),
          t("initiative_gate_lot_action"),
          "gate",
          gateJudged,
        ),
      );
    } else {
      for (const f of gates) {
        const c = elementCandidate(
          f,
          "governance_decision",
          t("initiative_gate_reason", { graph }),
          t("initiative_gate_action"),
        );
        c.item.audience = ["governance"];
        candidates.push(c);
      }
    }
    listed.hypothesis += covered;
    return listed;
  }

  // --- Workshop sources: questions to ask and open notes, per element up to the cap, else a lot unfolded by
  // find_elements.
  /** The nodes of one type matching the attribute filters, or their count when there are more than the cap. */
  async function workshopNodes(
    graph: string,
    type: string,
    filters: [string, string][],
  ): Promise<{ rows: Props[]; overflow: number | null }> {
    const params: Record<string, unknown> = { graph, type, after: "", limit: cypherInt(cap + 1) };
    const where = ["n.graph_id = $graph AND n.type = $type AND n.retired = false AND n.id > $after"];
    filters.forEach(([name, value], k) => {
      params[`attr${k}`] = name;
      params[`value${k}`] = value;
      where.push(`n[$attr${k}] = $value${k}`);
    });
    const rows = await query(
      ctx,
      [
        `MATCH (n:Node) USING INDEX SEEK n:Node(graph_id, type, retired, id) WHERE ${where.join(" AND ")}`,
        "WITH n ORDER BY n.graph_id, n.type, n.retired, n.id LIMIT $limit RETURN properties(n) AS n",
      ].join("\n"),
      params,
    );
    if (rows.length <= cap) return { rows: rows.map((row) => props(row, "n")), overflow: null };
    const countRows = await query(
      ctx,
      [
        `MATCH (n:Node) USING INDEX SEEK n:Node(graph_id, type, retired, id) WHERE ${where.join(" AND ")}`,
        "RETURN count(n) AS count",
      ].join("\n"),
      Object.fromEntries(Object.entries(params).filter(([k]) => k !== "limit")),
    );
    const n = Number(countRows[0]?.count);
    return { rows: [], overflow: Number.isFinite(n) && n > cap ? n : rows.length };
  }

  const concernedKeys = new Map<string, { key: string; graph: string; link_type?: string } | { id: string }>();
  const workshopCandidates: { candidate: Candidate; props: Props }[] = [];

  async function workshopSource(
    g: GraphInfo,
    type: "question" | "note",
    filters: [string, string][],
    nature: PendingNature,
    describe: (p: Props) => { reason: string; action: string },
    lotText: (count: number) => { reason: string; action: string },
  ): Promise<void> {
    const { rows, overflow } = await workshopNodes(g.view.id, type, filters);
    if (overflow !== null) {
      const state = filters.find(([name]) => name === "state")?.[1] ?? null;
      const attributes = Object.fromEntries(filters);
      const text = lotText(overflow);
      candidates.push({
        item: {
          id: `lot:${g.view.id}:${nature}:${type}:${filters.map(([, v]) => v).join(":")}`,
          nature,
          audience: graphAudience(g),
          element: null,
          concerns: null,
          lot: {
            graph_id: g.view.id,
            kind: "node",
            type,
            status: null,
            gap_reason: null,
            state,
            count: overflow,
            samples: [],
            unfold: {
              operation: "find_elements",
              arguments: { graph_id: g.view.id, kind: "node", type, attributes },
              cursor: null,
            },
          },
          submission: null,
          proposal: null,
          reason: text.reason,
          suggested_action: text.action,
        },
        score: fixedScore(overflow, explainLot),
        scored: null,
      });
      return;
    }
    for (const p of rows) {
      const element = storedNode(p);
      const text = describe(p);
      const candidate: Candidate = {
        item: {
          id: element.id,
          nature,
          audience: graphAudience(g),
          element: elementRef(element),
          concerns: null,
          lot: null,
          submission: null,
          proposal: null,
          reason: text.reason,
          suggested_action: text.action,
        },
        score: null,
        scored: null,
      };
      candidates.push(candidate);
      workshopCandidates.push({ candidate, props: p });
      const id = str(p, "element_id");
      const key = str(p, "element_key");
      const graph = str(p, "element_graph");
      const linkType = str(p, "element_link_type");
      if (id) concernedKeys.set(element.id, { id });
      else if (key && graph)
        concernedKeys.set(element.id, linkType ? { key, graph, link_type: linkType } : { key, graph });
    }
  }

  for (const g of graphs) {
    const graph = g.view.id;
    const ontology = g.view.ontology;
    if (ontology === WORKSHOP) {
      for (const state of ["to_do", "expert_to_find"]) {
        await workshopSource(
          g,
          "question",
          [["state", state]],
          "question_to_ask",
          (p) => {
            const text = str(p, "text") ?? str(p, "reason") ?? str(p, "natural_key") ?? "";
            const expert = state === "expert_to_find";
            return {
              reason: oneLine(expert ? t("question_expert_reason", { text }) : text),
              action: t(expert ? "question_expert_action" : "question_action"),
            };
          },
          (count) => ({
            reason: t("question_lot_reason", { count, state, graph }),
            action: t("question_lot_action"),
          }),
        );
      }
      for (const reason of ["free_answer", "follow_up"]) {
        await workshopSource(
          g,
          "note",
          [
            ["state", "open"],
            ["reason", reason],
          ],
          "agent_work",
          (p) => ({
            reason: oneLine(t("note_reason", { reason, text: str(p, "text") ?? str(p, "natural_key") ?? "" })),
            action: t("note_action"),
          }),
          (count) => ({
            reason: t("note_lot_reason", { count, reason, graph }),
            action: t("note_lot_action"),
          }),
        );
      }
      continue;
    }
    if (NO_LOTS.has(ontology)) continue;
    const c = counts(g);
    const audience = graphAudience(g);

    await statusSource(
      g,
      "contradiction",
      (f) => elementCandidate(f, "question_to_ask", t("contradiction_reason", { graph }), t("contradiction_action")),
      (kind, count, judged) =>
        statusLot(
          g,
          "contradiction",
          "question_to_ask",
          kind,
          count,
          audience,
          t("contradiction_lot_reason", { count, graph }),
          t("contradiction_lot_action"),
          null,
          judged,
        ),
    );

    const listed =
      ontology === INITIATIVE
        ? await initiativeSources(g)
        : { hypothesis: 0, to_confirm: 0, judged: { hypothesis: NOT_JUDGED, to_confirm: NOT_JUDGED } };

    if (!CODE_ONTOLOGIES.has(ontology) && (!countsKnown(g) || (g.view.counts.by_status.asserted ?? 0) > 0))
      await unverifiedSource(g);
    if (ASK_WHEN_UNRESOLVABLE.has(ontology)) await unsettledSource(g, listed.judged);

    if (ontology === PROCESS) {
      // Every hypothesis of a process is looked for in the code first (DECISIONS 25.10): a task or a gateway is asked
      // of the expert once an agent says it cannot settle it (unsettledSource).
      await statusSource(
        g,
        "hypothesis",
        (f) => {
          const type = elementRef(f.element).type;
          const candidate = elementCandidate(
            f,
            "agent_work",
            f.element.kind === "link"
              ? t("process_link_reason", { type, graph })
              : t("process_node_agent_reason", { type, graph }),
            t("process_agent_action"),
          );
          candidate.item.audience = ["technical"];
          return candidate;
        },
        (kind, count, judged) =>
          kind === "link"
            ? statusLot(
                g,
                "hypothesis",
                "agent_work",
                kind,
                count,
                ["technical"],
                t("process_link_lot_reason", { count, graph }),
                t("process_link_lot_action"),
                null,
                judged,
              )
            : statusLot(
                g,
                "hypothesis",
                "agent_work",
                kind,
                count,
                ["technical"],
                t("process_node_lot_reason", { count, graph }),
                t("process_node_lot_action"),
                null,
                judged,
              ),
      );
    } else if ((c.by_status.hypothesis ?? 0) - listed.hypothesis > 0) {
      const n = (c.by_status.hypothesis ?? 0) - listed.hypothesis;
      const initiative = ontology === INITIATIVE;
      candidates.push(
        statusLot(
          g,
          "hypothesis",
          "agent_work",
          "both",
          n,
          initiative ? audience : ["technical"],
          t(initiative ? "initiative_hypothesis_lot_reason" : "hypothesis_lot_reason", { count: n, graph }),
          t(initiative ? "initiative_hypothesis_lot_action" : "hypothesis_lot_action", { graph }),
          null,
          minus(judgedIn(g.view.counts, { status: "hypothesis" }), listed.judged.hypothesis),
        ),
      );
    }

    if ((c.by_status.to_confirm ?? 0) - listed.to_confirm > 0) {
      const n = (c.by_status.to_confirm ?? 0) - listed.to_confirm;
      candidates.push(
        statusLot(
          g,
          "to_confirm",
          "agent_work",
          "both",
          n,
          audience,
          t("to_confirm_lot_reason", { count: n, graph }),
          t("to_confirm_lot_action", { graph }),
          null,
          minus(judgedIn(g.view.counts, { status: "to_confirm" }), listed.judged.to_confirm),
        ),
      );
    }

    for (const [reasonKey, n] of Object.entries(c.by_gap_reason)) {
      if (!n) continue;
      const gapReason = reasonKey as GapReason;
      // Product owner, 2026-10-16: on a code graph, an unresolved callee or an external dependency is a library
      // call nobody "provides"; an indexer or a descriptors producer resolves it, so it is agent work.
      const codeGraph = CODE_ONTOLOGIES.has(ontology) && CODE_RESOLVABLE.has(gapReason);
      const material = MATERIAL_REASONS.has(gapReason) && !codeGraph;
      const nature: PendingNature = material ? "material_to_provide" : "agent_work";
      candidates.push({
        item: {
          id: `lot:${graph}:${nature}:${gapReason}`,
          nature,
          audience: gapReason === "missing_source" ? ["technical"] : audience,
          element: null,
          concerns: null,
          lot: {
            graph_id: graph,
            kind: "both",
            type: null,
            status: "gap",
            gap_reason: gapReason,
            state: null,
            count: n,
            judged: judgedIn(g.view.counts, { gap_reason: gapReason }),
            samples: [],
            unfold: {
              operation: "list_gaps",
              arguments: { graph_id: graph, statuses: ["gap"], gap_reasons: [gapReason] },
              cursor: null,
            },
          },
          submission: null,
          proposal: null,
          reason: t("gap_lot_reason", { count: n, reason: gapReason, graph }),
          suggested_action: material
            ? t("gap_material_action", { material: t(MATERIAL_TEXT[gapReason] as PendingMessageKey), graph })
            : codeGraph
              ? t(
                  READER_ONTOLOGIES.has(ontology) || gapReason === "unsupported_format"
                    ? "gap_reader_action"
                    : "gap_code_action",
                  {
                    graph,
                  },
                )
              : t("gap_agent_action", { graph }),
        },
        score: fixedScore(n, explainLot),
        scored: null,
      });
    }
  }

  // --- Under an application anchor: the initiative impacts, anchoring points and epics anchored on it (their graphs are scoped on projects).
  const graphIds = graphs.map((g) => g.view.id);
  for (const anchor of anchors.filter((a) => a.startsWith("application:")))
    for (const kind of QUESTION_KINDS)
      for (const status of kind.statuses) await questionSource(kind, { anchor, scoped: graphIds }, status);

  // --- Governance: submissions waiting for review, proposals waiting for instruction or decision.
  const submissionGraphs = anchorId ? [...new Set([...graphIds, GOVERNANCE_GRAPH_ID, ANCHORS])] : graphIds;
  const submissionRows = await query(
    ctx,
    [
      "MATCH (s:Submission) USING INDEX SEEK s:Submission(graph_id, status) WHERE s.graph_id IN $graphs AND s.status = 'pending_review'",
      "WITH s ORDER BY s.id LIMIT $limit RETURN s {.*, diff_json: null} AS s",
    ].join("\n"),
    { graphs: submissionGraphs, limit: cypherInt(cap) },
  );
  for (const row of submissionRows) {
    const s = props(row, "s");
    const person = str(s, "on_behalf_of_person") ?? str(s, "on_behalf_of_team") ?? null;
    const reasons = (Array.isArray(s.review_reasons) ? s.review_reasons : []) as ReviewReason[];
    const title = str(s, "title") ?? "";
    const author = str(s, "principal") ?? "";
    const itemCount = typeof s.item_count === "number" ? s.item_count : 0;
    candidates.push({
      item: {
        id: String(s.id),
        nature: "governance_decision",
        audience: ["governance"],
        element: null,
        concerns: null,
        lot: null,
        submission: {
          id: String(s.id),
          graph_id: str(s, "graph_id") ?? "",
          title,
          author,
          on_behalf_of: person,
          review_reasons: reasons,
          created_at: str(s, "created_at") ?? "",
          item_count: itemCount,
        },
        proposal: null,
        reason: oneLine(
          t("submission_reason", {
            title,
            author,
            for: person ? t("submission_for", { person }) : "",
            reasons:
              reasons.length > 0 ? words(language, "review_reason", reasons) : word(language, "review_reason", null),
          }),
        ),
        suggested_action: t("submission_action"),
      },
      score: fixedScore(itemCount, t("score_submission")),
      scored: null,
    });
  }
  if (anchorId || graphIds.includes(GOVERNANCE_GRAPH_ID)) {
    for (const state of ["open", "instructed"] as const) {
      const rows = await query(
        ctx,
        [
          "MATCH (n:Node) USING INDEX SEEK n:Node(graph_id, type, retired, id) WHERE n.graph_id = $graph AND n.type = $type AND n.retired = false AND n.id > $after AND n[$attr0] = $value0",
          "WITH n ORDER BY n.graph_id, n.type, n.retired, n.id LIMIT $limit RETURN properties(n) AS n",
        ].join("\n"),
        {
          graph: GOVERNANCE_GRAPH_ID,
          type: "proposal",
          after: "",
          attr0: "state",
          value0: state,
          limit: cypherInt(cap),
        },
      );
      for (const row of rows) {
        const p = props(row, "n");
        const element = storedNode(p);
        const awaiting = state === "open" ? "instruction" : "decision";
        const title = str(p, "title") ?? str(p, "natural_key") ?? "";
        candidates.push({
          item: {
            id: element.id,
            nature: "governance_decision",
            audience: ["governance"],
            element: elementRef(element),
            concerns: null,
            lot: null,
            submission: null,
            proposal: { state, awaiting, title, proposed_name: str(p, "proposed_name") ?? "" },
            reason: oneLine(
              t(awaiting === "instruction" ? "proposal_instruction_reason" : "proposal_decision_reason", { title }),
            ),
            suggested_action: t(
              awaiting === "instruction" ? "proposal_instruction_action" : "proposal_decision_action",
            ),
          },
          score: fixedScore(0, t("score_proposal")),
          scored: null,
        });
      }
    }
  }

  // --- The elements workshop items concern: their reference, audience and score.
  const concernedIds = new Map<string, string>();
  for (const [itemId, r] of concernedKeys) {
    try {
      concernedIds.set(itemId, await resolveRef(ctx, r));
    } catch (e) {
      if (!(e instanceof KanopaiError)) throw e;
    }
  }
  const concerned = await fetchMany(ctx, [...new Set(concernedIds.values())]);
  const coveredByWorkshop = new Set<string>();
  for (const { candidate } of workshopCandidates) {
    const id = concernedIds.get(candidate.item.id);
    const f = id ? concerned.get(id) : undefined;
    if (!f) {
      candidate.score = fixedScore(0, t("score_unresolved"));
      continue;
    }
    candidate.scored = f;
    candidate.item.concerns = elementRef(f.element);
    if (candidate.item.nature === "question_to_ask") coveredByWorkshop.add(f.element.id);
    const own = elementAudience(f.element.props);
    if (own.length > 0) candidate.item.audience = own;
  }
  // A workshop question already asks about the element: its own contradiction or hypothesis item would repeat it.
  // Agent work an agent already judged (a verdict) is not an item either; a question or a human item stays (header).
  const ontologies = new Map(graphs.map((g) => [g.view.id, g.view.ontology]));
  const triageOfCandidate = (c: Candidate): PendingTriage =>
    c.unsettled
      ? "human"
      : c.unverified
        ? "agent_resolvable"
        : triageOf(c.item, (graph) => ontologies.get(graph) ?? "");
  // The nature follows the triage (DECISIONS 25.10): what an agent can settle is agent work, never a question.
  for (const c of candidates) if (triageOfCandidate(c) === "agent_resolvable") c.item.nature = "agent_work";
  const queue = candidates.filter(
    (c) =>
      !(c.item.element && c.item.concerns === null && coveredByWorkshop.has(c.item.element.id)) &&
      !(
        c.item.element &&
        c.item.concerns === null &&
        c.scored &&
        leavesByVerdict(c.item, triageOfCandidate(c), c.scored.element.props)
      ),
  );

  // --- Code / human contradictions: business and technical.
  const contradictions = queue.filter((c) => c.scored && statusOf(c.scored.element.props) === "contradiction");
  if (contradictions.length > 0) {
    const both = await codeHumanContradictions(
      ctx,
      contradictions.map((c) => (c.scored as Fetched).element),
    );
    for (const c of contradictions) {
      if (both.has((c.scored as Fetched).element.id)) c.item.audience = ["business", "technical"];
    }
  }

  // --- Scores of the per-element items, in three batched reads.
  const toScore = queue.filter((c) => c.score === null && c.scored !== null);
  const scores = await scoreElements(
    ctx,
    toScore.map((c) => c.scored as Fetched),
  );
  for (const c of toScore) c.score = scores.get((c.scored as Fetched).element.id) ?? fixedScore(0, explainElement(t));

  // --- Audiences settled, counts, filters, order, page.
  // The triage sentence is a field of its own (DECISIONS 25.7), never glued to the reason; a reader_to_improve item's
  // names the rule its reader lacks (from its element here, from the samples of a lot below).
  const triageText = (triage: PendingTriage, graph: string, mechanisms: readonly string[]): string | null => {
    if (triage === "reader_to_improve") return readerRule(t, ontologies.get(graph) ?? "", mechanisms);
    const text = TRIAGE_TEXT[triage];
    return text ? t(text.text) : null;
  };
  const items: (PendingDecision & { triage: PendingTriage })[] = queue.map((c) => {
    const audience = ordered(c.item.audience);
    const triage = triageOfCandidate(c);
    const text = c.unverified ? undefined : TRIAGE_TEXT[triage];
    const graph = c.item.lot?.graph_id ?? c.item.element?.graph_id ?? "";
    const own = c.item.element !== null && c.item.concerns === null && c.scored !== null;
    return {
      ...c.item,
      audience: audience.length > 0 ? audience : fallbackAudience(c.item.nature),
      triage,
      triage_text: triageText(triage, graph, own ? mechanismsOf((c.scored as Fetched).element.props) : []),
      resolve:
        triage === "agent_resolvable"
          ? resolveOf(c.item, t, (graph) => ontologies.get(graph) ?? "", c.unverified === true)
          : null,
      suggested_action: text ? t(text.action, { graph }) : c.item.suggested_action,
      score: c.score ?? fixedScore(0, explainElement(t)),
      verdict: own ? storedVerdict((c.scored as Fetched).element.props) : null,
    };
  });
  const byNature: Partial<Record<PendingNature, number>> = {};
  const byAudience: Partial<Record<Audience, number>> = {};
  const byTriage: Partial<Record<PendingTriage, number>> = {};
  for (const it of items) {
    byNature[it.nature] = (byNature[it.nature] ?? 0) + 1;
    byTriage[it.triage] = (byTriage[it.triage] ?? 0) + 1;
    for (const a of it.audience) byAudience[a] = (byAudience[a] ?? 0) + 1;
  }
  const kept = items
    .filter((it) => (triages ? triages.includes(it.triage) : it.triage !== "out_of_perimeter"))
    .filter((it) => !natures || natures.includes(it.nature))
    .filter((it) => !audiences || it.audience.some((a) => audiences.includes(a)))
    .sort(
      (a, b) =>
        (NATURE_RANK.get(a.nature) ?? 0) - (NATURE_RANK.get(b.nature) ?? 0) ||
        Number(a.lot !== null) - Number(b.lot !== null) ||
        b.score.total - a.score.total ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
  const page = kept.slice(offset, offset + limit);
  const next = offset + limit < kept.length ? encodeCursor({ k: "pending", o: offset + limit }) : null;

  // Samples and unfolding cursors, for the lots of this page only.
  for (const it of page) {
    const lot = it.lot;
    if (!lot) continue;
    if (lot.unfold.operation === "list_gaps") {
      const r = await deps.listGaps({
        ...(lot.unfold.arguments as ToolInputs["list_gaps"]),
        limit: LIMITS.pendingSamples,
      });
      lot.samples = r.items.items.map(viewRef);
      lot.unfold.cursor = r.items.next_cursor;
      if (it.triage === "reader_to_improve") {
        const mechanisms = r.items.items.flatMap((v) => mechanismsOf(v.attributes));
        it.triage_text = triageText(it.triage, lot.graph_id, mechanisms);
      }
    } else {
      const r = await deps.findElements({
        ...(lot.unfold.arguments as ToolInputs["find_elements"]),
        limit: LIMITS.pendingSamples,
      });
      lot.samples = r.items.map(viewRef);
      lot.unfold.cursor = r.next_cursor;
    }
  }
  const groups: PendingTriageGroup[] = PENDING_TRIAGES.filter((triage) => (byTriage[triage] ?? 0) > 0).map(
    (triage) => ({ triage, count: byTriage[triage] ?? 0, text: t(GROUP_TEXT[triage]) }),
  );

  const touched = page.flatMap((it) => [
    it.element?.graph_id ?? "",
    it.concerns?.graph_id ?? "",
    it.lot?.graph_id ?? "",
    it.submission?.graph_id ?? "",
  ]);
  const known = new Map(graphs.map((g) => [g.view.id, g]));
  return {
    items: page,
    next_cursor: next,
    counts: { total: items.length, by_nature: byNature, by_audience: byAudience, by_triage: byTriage },
    groups,
    applying_graphs: await applyingGraphs(ctx, [...graphIds, ...touched], known),
    ...(containedLeftOut > 0 ? { truncated: true, contained_left_out: containedLeftOut } : {}),
  };
}

function viewRef(v: {
  id: string;
  kind: "node" | "link";
  graph_id: string;
  type: string;
  natural_key: string;
  label: string;
  status: Status;
}): PendingElementRef {
  return {
    id: v.id,
    kind: v.kind,
    graph_id: v.graph_id,
    type: v.type,
    natural_key: v.natural_key,
    label: v.label,
    status: v.status,
  };
}

/** Elements by id: nodes in one indexed query, links one by one (workshop items rarely name links). */
async function fetchMany(ctx: ReadContext, ids: readonly string[]): Promise<Map<string, Fetched>> {
  const out = new Map<string, Fetched>();
  const nodeIds = ids.filter((id) => id.startsWith("n-"));
  if (nodeIds.length > 0) {
    const rows = await query(
      ctx,
      "MATCH (n:Node) USING INDEX SEEK n:Node(id) WHERE n.id IN $ids RETURN properties(n) AS n",
      { ids: nodeIds },
    );
    for (const row of rows) {
      const e = storedNode(props(row, "n"));
      if (nodeIds.includes(e.id)) out.set(e.id, { element: e });
    }
  }
  for (const id of ids.filter((x) => !x.startsWith("n-"))) {
    const f = await fetchElement(ctx, id);
    if (f) out.set(id, f);
  }
  return out;
}

/**
 * Elements whose contradiction opposes code and a human: non-overruled code evidence (or a code support family) on
 * one side, and non-overruled human evidence or an active contradicts link from a workshop answer on the other.
 */
async function codeHumanContradictions(ctx: ReadContext, elements: readonly StoredElement[]): Promise<Set<string>> {
  const code = new Set<string>();
  const human = new Set<string>();
  const owner = new Map<string, string[]>();
  for (const e of elements) {
    if (str(e.props, "support_family") === "code") code.add(e.id);
    const ids = Array.isArray(e.props.evidence_ids) ? (e.props.evidence_ids as string[]) : [];
    for (const id of ids.slice(0, LIMITS.pendingElementsPerSource)) owner.set(id, [...(owner.get(id) ?? []), e.id]);
  }
  if (owner.size > 0) {
    const rows = await query(
      ctx,
      "MATCH (e:Evidence) USING INDEX SEEK e:Evidence(id) WHERE e.id IN $ids RETURN properties(e) AS e",
      { ids: [...owner.keys()] },
    );
    for (const row of rows) {
      const ev = props(row, "e");
      if (typeof ev.overruled_by === "string" && ev.overruled_by !== "") continue;
      const family = str(ev, "family");
      for (const id of owner.get(String(ev.id)) ?? []) {
        if (family === "code") code.add(id);
        if (family === "human") human.add(id);
      }
    }
  }
  const nodes = elements.filter((e) => e.kind === "node").map((e) => e.id);
  if (nodes.length > 0) {
    const rows = await query(ctx, hopQuery(REL_TYPE.contradicts, "both"), {
      frontier: nodes,
      include: null,
      exclude: null,
      budget: cypherInt(LIMITS.pendingScoreLinks),
    });
    for (const row of rows) {
      if (str(props(row, "other"), "ontology") === WORKSHOP) human.add(String(row.from_id));
    }
  }
  return new Set([...code].filter((id) => human.has(id)));
}

interface ScoreState {
  seen: Set<string>;
  direct: number;
  chain: number;
  next: Set<string>;
  truncated: boolean;
}

function groupByFrom(rows: readonly Row[]): Map<string, Row[]> {
  const out = new Map<string, Row[]>();
  for (const row of rows) {
    const from = String(row.from_id);
    out.set(from, [...(out.get(from) ?? []), row]);
  }
  return out;
}

/** Counts a hop row for one item: the link and the far node, once each, when below asserted; anchors never. */
function countRow(state: ScoreState, row: Row, hop: "direct" | "chain"): void {
  const link = props(row, "link");
  const linkId = String(link.id);
  if (!state.seen.has(linkId)) {
    state.seen.add(linkId);
    if (isWeak(link)) state[hop]++;
  }
  const other = props(row, "other");
  const otherId = String(other.id);
  if (str(other, "graph_id") === ANCHORS || state.seen.has(otherId)) return;
  state.seen.add(otherId);
  if (isWeak(other)) state[hop]++;
  if (hop === "direct" && other.retired !== true) state.next.add(otherId);
}

/**
 * The unblock score of each element (module header): two hops of dependants below asserted, then the path bonus.
 * Three reads in all, each with at most LIMITS.pendingScoreLinks rows, shared by every element.
 */
export async function scoreElements(
  ctx: ReadContext,
  elements: readonly Fetched[],
): Promise<Map<string, PendingScore>> {
  const out = new Map<string, PendingScore>();
  if (elements.length === 0) return out;
  const explanation = explainElement(textsOf(ctx));
  const budget = LIMITS.pendingScoreLinks;
  const hop = hopQuery(relTypes(SCORE_CLASSES), "both");
  const states = new Map<string, ScoreState>();
  for (const f of elements) {
    const e = f.element;
    if (states.has(e.id)) continue;
    const state: ScoreState = { seen: new Set([e.id]), direct: 0, chain: 0, next: new Set(), truncated: false };
    if (e.kind === "link") {
      for (const end of [f.source, f.target]) {
        if (!end || str(end.props, "graph_id") === ANCHORS || state.seen.has(end.id)) continue;
        state.seen.add(end.id);
        if (isWeak(end.props)) state.direct++;
        if (end.props.retired !== true) state.next.add(end.id);
      }
    }
    states.set(e.id, state);
  }

  async function read(frontier: string[], cypher: string, include: string[] | null) {
    if (frontier.length === 0) return { rows: [] as Row[], truncated: false };
    const rows = await query(ctx, cypher, { frontier, include, exclude: null, budget: cypherInt(budget + 1) });
    return { rows: rows.slice(0, budget), truncated: rows.length > budget };
  }

  // Hop 1 from the node items.
  const nodeItems = elements.filter((f) => f.element.kind === "node").map((f) => f.element.id);
  const first = await read([...new Set(nodeItems)], hop, null);
  const firstRows = groupByFrom(first.rows);
  for (const id of new Set(nodeItems)) {
    const state = states.get(id) as ScoreState;
    if (first.truncated) state.truncated = true;
    for (const row of firstRows.get(id) ?? []) countRow(state, row, "direct");
  }

  // Hop 2 from what hop 1 reached (a link item's endpoints are its hop 1).
  const frontier2 = new Set<string>();
  for (const state of states.values()) for (const id of state.next) frontier2.add(id);
  const second = await read([...frontier2], hop, null);
  const secondRows = groupByFrom(second.rows);
  for (const state of states.values()) {
    if (second.truncated && state.next.size > 0) state.truncated = true;
    for (const from of state.next) for (const row of secondRows.get(from) ?? []) countRow(state, row, "chain");
  }

  // Path bonus: the task of each process task, implemented_by or uses_data item.
  const taskOf = new Map<string, StoredElement>();
  for (const f of elements) {
    const e = f.element;
    const isTask = (x: StoredElement | undefined) =>
      x !== undefined && str(x.props, "ontology") === PROCESS && str(x.props, "type") === "task";
    if (e.kind === "node" && isTask(e)) taskOf.set(e.id, e);
    const linkType = e.kind === "link" ? str(e.props, "link_type") : undefined;
    if (linkType === "implemented_by" && isTask(f.target)) taskOf.set(e.id, f.target as StoredElement);
    if (linkType === "uses_data" && isTask(f.source)) taskOf.set(e.id, f.source as StoredElement);
  }
  const bonus = new Set<string>();
  if (taskOf.size > 0) {
    const tasks = [...new Set([...taskOf.values()].map((t) => t.id))];
    const paths = await read(tasks, hopQuery(`${REL_TYPE.implements}|${REL_TYPE.depends_on}`, "both"), [
      "implemented_by",
      "uses_data",
    ]);
    const byTask = groupByFrom(paths.rows);
    for (const f of elements) {
      const task = taskOf.get(f.element.id);
      if (!task) continue;
      if (paths.truncated) (states.get(f.element.id) as ScoreState).truncated = true;
      if (!isWeak(f.element.props)) continue;
      const rows = byTask.get(task.id) ?? [];
      const steps = (type: string, end: "target_id" | "source_id") =>
        rows
          .filter((r) => str(props(r, "link"), "link_type") === type && String(r[end]) === task.id)
          .map((r) => [props(r, "link"), props(r, "other")]);
      const implemented = steps("implemented_by", "target_id");
      const used = steps("uses_data", "source_id");
      const strongExcept = (p: Props) => String(p.id) === f.element.id || statusOf(p) === "asserted";
      const completes = implemented.some((a) =>
        used.some((b) => [task.props, ...a, ...b].every((p) => strongExcept(p as Props))),
      );
      if (completes) bonus.add(f.element.id);
    }
  }

  for (const [id, s] of states) {
    const pathBonus = bonus.has(id) ? PATH_BONUS : 0;
    out.set(id, {
      total: s.direct + s.chain + pathBonus,
      direct_dependants: s.direct,
      chain_dependants: s.chain,
      path_bonus: pathBonus,
      truncated: s.truncated,
      explanation: explanation,
    });
  }
  return out;
}

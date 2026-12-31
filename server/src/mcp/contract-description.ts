// describe_contract (section 6.6): built from the shared vocabulary only, plus the read-layer access of the
// configuration. It is what lets the onboarding skill adapt a tool without reading the server's code.
import {
  ANCHOR_TYPES,
  COMPLETENESS_KINDS,
  COMPLETENESS_MEANINGS,
  CONFIDENCE_LEVELS,
  type ContractDescription,
  DEFAULT_HINTS,
  ERROR_CODES,
  EVIDENCE_FAMILIES,
  EXPLANATION_CASES,
  FAMILY_CAP,
  FAMILY_VERIFICATION,
  GAP_REASONS,
  LIMITS,
  LINK_STATE_CAUSES,
  LINK_STATE_CONDITIONS,
  LINK_STATES,
  META_ONTOLOGY_VERSION,
  PENDING_NATURE_MEANINGS,
  PENDING_NATURES,
  PENDING_TRIAGE_MEANINGS,
  PENDING_TRIAGES,
  REL_TYPE,
  RELATION_CLASS_DEFINITIONS,
  RELATION_CLASSES,
  RETIRED_CAUSES,
  STATUS_CONDITIONS,
  STATUSES,
  WRITE_CONTRACT_QUESTIONS,
} from "../contract/index.ts";

export const READ_LAYER_DOCUMENTATION = "docs/READ-LAYER.md";
export const READ_ONLY_STATEMENT = "by convention only (Neo4j Community has no role-based access control)";

/** camelCase LIMITS keys become snake_case, the case of every other MCP field (appendItems -> append_items). */
export function snakeCaseLimits(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(LIMITS)) out[k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)] = v;
  return out;
}

export const CONVENTIONS: Readonly<Record<string, string>> = {
  refs: "An element is designated by {id} (kernel id), {key, graph?, link_type?} (natural key; graph defaults to the submission's graph or the graph read; a link by key also needs link_type) or {anchor} (an anchor id such as application:pilot). Every operation that takes an element accepts the three.",
  pagination:
    "Pages are {items, next_cursor}. Pass next_cursor back as cursor to read the next page; null means there is nothing more. Results are ordered by id (keyset); fulltext searches are ordered by score and stop after 1000 results.",
  partition:
    "Every read is bounded by a graph, an anchor or an element: find_elements needs graph_id, list_gaps needs graph_id or anchor_id, and both answer PARTITION_REQUIRED otherwise. Nothing scans the whole hub.",
  retired:
    "Retired elements (tombstones) are never returned unless include_retired is true, except as the far end of an orphaned link, shown with retired: true and never expanded.",
  applying_graphs:
    "Every read result lists in applying_graphs the graphs it touched that are being applied right now: what you read there may be half-applied. An empty answer is an answer: silence means nothing is known, not that nothing exists.",
  errors:
    'A failed call returns isError with the text {"error": {code, message, hint, details?}}; the hint says what to do next. Arguments that do not match the input schema are rejected before the call with a plain text message.',
  writes:
    "Write small deltas with submit (at most 5000 items) or large ones with submission_open, submission_append (seq from 0, at most 5000 items per call, resending a seq is a safe retry) and submission_close, then poll get_submission. Run validate_delta first to check a batch without creating anything. A submission that breaks nothing elsewhere, contradicts nothing and asks for no anchor is approved automatically; otherwise the graph owner reviews its diff.",
  gaps: "When you do not know, declare a gap ({gap: {reason, detail}}) instead of inventing an element or a link: an unresolved target, an external dependency, a file that could not be read are answers.",
  evidence:
    "Every upsert carries at least one evidence. The level an element can reach is capped by the strongest verified family among its supporting evidence (evidence_families); whoami lists the families you may declare.",
  realization:
    "Only a person confirms; the code may assert. A node whose supporting evidence is document or inference only, and that is not a declared gap, is asserted (never confirmed) while an active link of class implements goes to it (the source realises the target) that is neither a gap nor refuted, from an element at asserted or confirmed whose level basis is tool or code: a screen, a service, a method a deterministic reader holds. Its explanation then names realized_by <graph>::<key> (the key, for clients; status_rule and next_step name the realiser by its label and its graph's readable name) and realized_link_level, the best level among the realising links, and says which realisation it is: level_basis realized when at least one realising link is asserted or better, realized_unverified when every realising link is at hypothesis (an agent's inference). Both rise to asserted; a realized_unverified node is listed by list_pending_decisions as agent_work with triage agent_resolvable, whose resolve unfolds the class of the graph's realisations to verify (find_elements {graph_id, kind: node, level_basis: realized_unverified}; the same for every item of the class): an agent checks the link in the code and deposits code, configuration or tool evidence on it, which makes it realized. The level falls back when that link or that element is retired, refuted or lowered; the link itself stays what its evidence makes it. In a process graph a task, a gateway or an event is realised this way (implemented_by, engine_realizes; gateways and events since process@1.2.0), a lane or a process never: they are for a person to confirm.",
  verdicts:
    'A second agentic pass records what it cannot settle. An add_evidence by a tool principal may carry, in an evidence of family inference, verdict "unresolvable" (searched, and nothing settles it without a person) or "resolved" (settled: deposit the evidence that settles it too), with verdict_note saying what was searched or found. The element keeps the newest verdict (get_evidence: verdict {verdict, note, at, by}) until it changes or a later supporting evidence arrives. Every element view carries its verdict {verdict, note, at, by} when it has one, and list_gaps and find_elements take verdict (none, unresolvable, resolved, any: the default): a run starts on none, a panel lists the judged ones with their notes. A run of a batch of lots writes one submission per lot with tool {name: "kanopai-write", version, run_id: "<batch>/<family>/<graph>"} and, in header.evidence_catalog, its report as the note of a shared evidence (target uri "kanopai-write:<run id>") that every verdict of the run cites with {ref}. list_pending_decisions leaves out agent work with a verdict (an agent_work item whose triage is not human: every agent_resolvable item is agent work) and its lots no longer count an unresolvable or a resolved element (the graph counters hold both, counts.unresolvable and counts.resolved; a lot says how many it left out in lot.judged {unresolvable, resolved}, so that its count and its listing with the verdict filter agree); a question_to_ask, a governance_decision or a human item stays listed whatever its verdict, with the verdict in the item (verdict): a verdict never hides what only a person can answer. An element of a process, functional or initiative graph judged unresolvable comes back as a question_to_ask, triage human, audience business, its reason the note of the verdict, its suggested action an interview (above 50 in a graph and status, one lot unfolded with verdict: "unresolvable"); resolved keeps it out.',
  arbitration:
    "A person settles a contradiction with an add_evidence of family human: polarity supports with overrules listing the contrary evidence ids (the claim holds), or polarity contradicts, usually with overrules listing the supporting evidence ids (the claim is false: status refuted). The element then carries arbitration {evidence_id, polarity, by, at}. Refuted elements are settled and leave the default list_gaps work list; ask for statuses [refuted] to list them. Two non-overruled human evidence of opposite polarities settle nothing until one overrules the other.",
  on_behalf_of:
    "A tool or team principal may set header.on_behalf_of to a person or team listed in its acts_for (whoami); the origin of every element records the authenticated principal and that person or team.",
  proposals:
    "A proposal (propose) has one current instruction at a time. Correct an instruction with record_proposal_instruction and supersedes (the instruction it replaces): the older one stops being current and decide_proposal considers the current one only. A commitment names its producers with principal and principals (principal ids of the principals file); decide_proposal refuses a principal that does not exist or may not deposit the committed evidence families.",
  pending_decisions:
    "list_pending_decisions (on a graph or an anchor) is the queue of what awaits a person or an agent: items of four natures (pending_natures) with one or two audiences (business, technical, governance), an unblock score (a bounded structural count of the dependants still below asserted at one then two hops, plus a bonus when the item is the only weak link of a task -> code -> table path; a lot scores its count) and a suggested action. Lots are unfolded with the operation and arguments of lot.unfold. Every item carries a triage (pending_triages): human, agent_resolvable (what needs judgment, always of nature agent_work; its resolve object names the skill kanopai-write and, in resolve.arguments, the lot's unfold verbatim {operation, arguments, cursor: null} plus its family {key, label, ontology, status, gap_reason, kind} and the triage; the lots that share a family across the graphs of the perimeter are what a batch of second passes samples, one lot each; for an element that is not in a lot, the unfold is the class it belongs to, the same for every item of the class: a process node's graph, status and type, a link's graph, status and kind, a realisation to verify's find_elements with level_basis realized_unverified), reader_to_improve (what a deterministic reader of the code guessed or could not resolve although it reads the source: a reading rule to add to the reader, no resolve), reader_to_add, or out_of_perimeter (libraries and platform code, hidden unless the triage filter names it; counts.by_triage still counts them). The triage's sentence is triage_text on the item (null on a human item; for reader_to_improve, the rule the reader lacks), and once per class in the page's groups {triage, count, text}: it is never appended to the reason. reason, suggested_action, triage_text and the groups are written for a client in the server's language: element types, statuses, gap reasons and graphs in words (a graph by its ontology and its anchor's name, else its id in quotes), numbers formatted; read the machine fields (lot, unfold, resolve), never the sentences.",
  views:
    "A stored view is a node of graph views (ontology view@1.1.0): a read-only Cypher query, its parameters declared 'name:type' (string, integer, boolean, anchor, graph; 'name:type?' optional) and a presentation (table, paths, map, diagram, bpmn). Every submission to views is reviewed by a person. Before submitting, try the query with run_view {draft: {cypher, parameters, presentation}}: same checks and limits, nothing stored, for a key that may propose to graph views. run_view binds the parameters as $name, reads the EXPLAIN plan and refuses writing operators, LOAD CSV, procedure calls and plans that do not start from an index seek on the partition (details.refusal), then runs it on the read-layer account with a timeout and a row cap (limits view_timeout_ms, view_rows). The query addresses the schema of docs/READ-LAYER.md. Seed views are in English, client views in the client's language.",
  search_before_create:
    "Before creating a node, look for what already exists under the anchor with search_existing (and find_anchors for anchors): reuse its natural key instead of creating a duplicate.",
};

export function describeContract(cfg: { readLayerUrl: string; readerUser: string }): ContractDescription {
  return {
    meta_ontology_version: META_ONTOLOGY_VERSION,
    relation_classes: RELATION_CLASSES.map((name) => ({
      name,
      neo4j_type: REL_TYPE[name],
      definition: RELATION_CLASS_DEFINITIONS[name],
    })),
    evidence_families: EVIDENCE_FAMILIES.map((name) => ({
      name,
      cap: FAMILY_CAP[name],
      verified_by: FAMILY_VERIFICATION[name],
    })),
    confidence_levels: [...CONFIDENCE_LEVELS],
    statuses: STATUSES.map((name) => ({ name, when: STATUS_CONDITIONS[name] })),
    link_states: LINK_STATES.map((name) => ({ name, when: LINK_STATE_CONDITIONS[name] })),
    link_state_causes: [...LINK_STATE_CAUSES],
    explanation_cases: [...EXPLANATION_CASES],
    retired_causes: [...RETIRED_CAUSES],
    gap_reasons: [...GAP_REASONS],
    anchor_types: [...ANCHOR_TYPES],
    completeness_kinds: COMPLETENESS_KINDS.map((kind) => ({
      kind,
      parameters: [...COMPLETENESS_MEANINGS[kind].parameters],
      meaning: COMPLETENESS_MEANINGS[kind].meaning,
    })),
    write_contract: WRITE_CONTRACT_QUESTIONS.map((q) => ({ question: q.question, answered_by: [...q.answered_by] })),
    pending_natures: PENDING_NATURES.map((name) => ({ name, meaning: PENDING_NATURE_MEANINGS[name] })),
    pending_triages: PENDING_TRIAGES.map((name) => ({ name, meaning: PENDING_TRIAGE_MEANINGS[name] })),
    limits: snakeCaseLimits(),
    errors: ERROR_CODES.map((code) => ({ code, hint: DEFAULT_HINTS[code] })),
    conventions: { ...CONVENTIONS },
    read_layer: {
      bolt_url: cfg.readLayerUrl,
      user: cfg.readerUser,
      documentation: READ_LAYER_DOCUMENTATION,
      read_only: READ_ONLY_STATEMENT,
    },
  };
}
